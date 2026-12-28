package main

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"
)

// getEnvFraudKeys returns Fraud Check provider API keys from server env ONLY to verified Admins.
func getEnvFraudKeys() map[string]string {
	out := make(map[string]string)
	if v := strings.TrimSpace(os.Getenv("BDCOURIER_API_KEY")); v != "" {
		out["bdcourier"] = v
	}
	if v := strings.TrimSpace(os.Getenv("FRAUDBD_API_KEY")); v != "" {
		out["fraudbd"] = v
	}
	if v := strings.TrimSpace(os.Getenv("HOORIN_API_KEY")); v != "" {
		out["hoorin"] = v
	}
	return out
}

// getEnvMasterAiKey returns the single Master Gemini API key strictly to authenticated Admins.
func getEnvMasterAiKey() string {
	for _, k := range []string{"MASTER_AI_API_KEY", "GEMINI_LIVE_API_KEY", "GEMINI_API_KEY"} {
		if v := strings.TrimSpace(os.Getenv(k)); v != "" {
			return v
		}
	}
	return ""
}

func getAdminSecret() string {
	// Mirror PHP getServerSigningSecret(): Env -> private secret.key -> generate random 64-hex key.
	for _, k := range []string{"ADMIN_SECRET_TOKEN", "JWT_SECRET"} {
		if v := strings.TrimSpace(os.Getenv(k)); len(v) >= 16 {
			return v
		}
	}
	return readOrCreateSigningSecret()
}

// SignAdminToken emits a stateless HMAC-SHA256 token compatible with Cloudflare _auth-helper.js.
func SignAdminToken(payload map[string]any, secret string) (string, error) {
	raw, err := json.Marshal(payload)
	if err != nil {
		return "", err
	}
	data := base64.StdEncoding.EncodeToString(raw)
	mac := hmac.New(sha256.New, []byte(secret))
	_, _ = mac.Write([]byte(data))
	sig := base64.StdEncoding.EncodeToString(mac.Sum(nil))
	return data + "." + sig, nil
}

func decodeBase64Flexible(s string) ([]byte, error) {
	std := strings.NewReplacer("-", "+", "_", "/").Replace(strings.TrimSpace(s))
	for len(std)%4 != 0 {
		std += "="
	}
	return base64.StdEncoding.DecodeString(std)
}

// VerifyAdminToken verifies both 2-part (data.sig) and 3-part (hdr.payload.sig) HMAC-SHA256 tokens.
func VerifyAdminToken(token, secret string) map[string]any {
	token = strings.TrimSpace(token)
	if token == "" || secret == "" {
		return nil
	}
	parts := strings.Split(token, ".")
	var signedPart, bodyB64, sigB64 string
	switch len(parts) {
	case 2:
		signedPart = parts[0]
		bodyB64 = parts[0]
		sigB64 = parts[1]
	case 3:
		signedPart = parts[0] + "." + parts[1]
		bodyB64 = parts[1]
		sigB64 = parts[2]
	default:
		return nil
	}

	gotSig, err := decodeBase64Flexible(sigB64)
	if err != nil {
		return nil
	}
	mac := hmac.New(sha256.New, []byte(secret))
	_, _ = mac.Write([]byte(signedPart))
	wantSig := mac.Sum(nil)
	if subtle.ConstantTimeCompare(gotSig, wantSig) != 1 {
		return nil
	}

	rawBody, err := decodeBase64Flexible(bodyB64)
	if err != nil {
		return nil
	}
	var claims map[string]any
	if err := json.Unmarshal(rawBody, &claims); err != nil {
		return nil
	}
	if expVal, ok := claims["exp"]; ok {
		if expFloat, okNum := toFloat(expVal); okNum && expFloat > 0 {
			// Support ms epoch (JS Date.now()) and seconds epoch
			nowMs := float64(time.Now().UnixMilli())
			if expFloat < 1e12 {
				expFloat *= 1000
			}
			if nowMs > expFloat {
				return nil
			}
		}
	}
	return claims
}

func toFloat(v any) (float64, bool) {
	switch t := v.(type) {
	case float64:
		return t, true
	case int64:
		return float64(t), true
	case int:
		return float64(t), true
	default:
		return 0, false
	}
}

func ExtractBearerToken(r *http.Request, body map[string]any) string {
	hdr := strings.TrimSpace(r.Header.Get("Authorization"))
	if strings.HasPrefix(strings.ToLower(hdr), "bearer ") {
		return strings.TrimSpace(hdr[7:])
	}
	if hdr != "" {
		return hdr
	}
	if xt := strings.TrimSpace(r.Header.Get("X-Admin-Token")); xt != "" {
		return xt
	}
	if body != nil {
		if tok, ok := body["token"].(string); ok && strings.TrimSpace(tok) != "" {
			return strings.TrimSpace(tok)
		}
	}
	return ""
}

func VerifyAdminHTTPRequest(r *http.Request, body map[string]any) map[string]any {
	tok := ExtractBearerToken(r, body)
	if tok == "" {
		return nil
	}
	claims := VerifyAdminToken(tok, getAdminSecret())
	if claims == nil {
		return nil
	}
	// Enforce PHP-parity server-side session lookup, UA binding, and live token_version check.
	if !verifySessionAndVersion(claims, r) {
		return nil
	}
	return claims
}

func HandleAdminLoginNative(ctx context.Context, d1 *D1Client, httpClient *http.Client, r *http.Request, bodyBytes []byte) (int, string, []byte) {
	var body map[string]any
	if err := json.Unmarshal(bodyBytes, &body); err != nil {
		return http.StatusBadRequest, "application/json", []byte(`{"success":false,"error":"invalid JSON"}`)
	}
	ip := clientIPFromRequest(r)
	// Enforce PHP-parity brute-force lockout (5 fails / 300s -> 300s lock in login_rl.json).
	if locked, waitSec := checkLoginRateLimit(ip); locked {
		out, _ := json.Marshal(map[string]any{
			"success": false,
			"error":   "অনেকবার ভুল চেষ্টা করা হয়েছে! নিরাপত্তার জন্য " + strconv.FormatInt(waitSec, 10) + " সেকেন্ড অপেক্ষা করুন।",
		})
		return http.StatusTooManyRequests, "application/json; charset=utf-8", out
	}
	challengeID := strings.TrimSpace(strVal(body["challenge_id"]))
	otpCode := strings.TrimSpace(strVal(body["otp_code"]))
	isVerifyEndpoint := strings.Contains(strings.ToLower(r.URL.Path), "verify-admin-otp")

	// ── PHASE 2: Verify 6-digit Telegram OTP & Issue Session Token ──
	if challengeID != "" || isVerifyEndpoint {
		chRec, errMsg := verifyOtpChallengeNative(challengeID, otpCode, "")
		if chRec == nil {
			recordLoginFailure(ip, "otp-verify")
			out, _ := json.Marshal(map[string]any{"success": false, "error": errMsg})
			return http.StatusUnauthorized, "application/json; charset=utf-8", out
		}
		if chRec.Purpose == "bootstrap_master" {
			if existing := readMasterAdminFile(); existing != nil {
				return http.StatusForbidden, "application/json; charset=utf-8", []byte(`{"success":false,"error":"এই সাইটে ইতিমধ্যে Master Admin তৈরি আছে! পুরনো Master ID ডিলিট না করা পর্যন্ত নতুন Master Admin খোলা যাবে না।"}`)
			}
			_ = writeMasterAdminFile(&MasterAdminRecord{
				Username:     chRec.Username,
				PasswordHash: chRec.PasswordHash,
				TokenVersion: 1,
				CreatedAt:    time.Now().UTC().Format(time.RFC3339),
			})
			if d1 != nil && d1.Enabled() {
				_, _ = d1.Query(ctx, "DELETE FROM admins WHERE lower(email) = 'admin@example.com' OR id = 'admin_1'", nil)
				_, _ = d1.Query(ctx, "INSERT OR REPLACE INTO admins (id, email, password_hash) VALUES ('master_admin', ?, ?)", []any{strings.ToLower(chRec.Username), chRec.PasswordHash})
			}
		}
		sub := "master_admin"
		var perms any = []string{"*"}
		if chRec.Role == "staff" {
			sub = chRec.SID
			perms = chRec.Permissions
		}
		tv := chRec.TokenVersion
		if tv <= 0 {
			tv = 1
		}
		jti := "sess_" + randomHex(8)
		exp := time.Now().Add(24 * time.Hour).UnixMilli()
		claims := map[string]any{
			"jti":         jti,
			"sub":         sub,
			"username":    chRec.Username,
			"email":       chRec.Username,
			"role":        chRec.Role,
			"tv":          tv,
			"permissions": perms,
			"exp":         exp,
		}
		if chRec.Role == "staff" && chRec.SID != "" {
			claims["sid"] = chRec.SID
		}
		tok, err := SignAdminToken(claims, getAdminSecret())
		if err != nil {
			return http.StatusInternalServerError, "application/json", []byte(`{"success":false,"error":"token sign failed"}`)
		}
		recordAdminSession(jti, chRec.Username, chRec.Role, ip, uaLabelFromRequest(r), clientUaHashFromRequest(r), exp)
		clearLoginRateLimit(ip)
		appendAuditLogNative(chRec.Username, chRec.Role, "LOGIN_SUCCESS", chRec.Purpose, "Verified Telegram 2FA", ip)
		out, _ := json.Marshal(map[string]any{
			"success":       true,
			"source":        "go_d1",
			"token":         tok,
			"expires_at":    exp,
			"user":          claims,
			"fraud_keys":    getEnvFraudKeys(),
			"master_ai_key": getEnvMasterAiKey(),
		})
		return http.StatusOK, "application/json; charset=utf-8", out
	}

	// ── PHASE 1: Credentials -> Master Security PIN -> Mandatory Telegram 2FA OTP ──
	user := strings.TrimSpace(strVal(body["username"]))
	if user == "" {
		user = strings.TrimSpace(strVal(body["email"]))
	}
	pass := strVal(body["password"])
	securityPin := strings.TrimSpace(strVal(body["security_pin"]))
	if securityPin == "" {
		securityPin = strings.TrimSpace(strVal(body["pin"]))
	}

	authed := false
	role := "master_admin"
	sid := ""
	var perms any = []string{"*"}
	tokenVersion := 1
	otpPurpose := "login_master"
	targetChatID := ""
	bootstrapHash := ""

	// 1. Existing locked Master Admin (strictly 1 per site — bootstrap NEVER runs until deleted!)
	masterRec := readMasterAdminFile()
	if masterRec != nil {
		if strings.EqualFold(user, strings.TrimSpace(masterRec.Username)) && verifyPasswordNative(pass, masterRec.PasswordHash) {
			if strings.TrimSpace(masterRec.PinHash) != "" {
				if securityPin == "" {
					return http.StatusUnauthorized, "application/json; charset=utf-8", []byte(`{"success":false,"require_pin":true,"error":"🔐 ২য় ধাপ: আপনার Master Security PIN দিন।"}`)
				}
				if !verifyPasswordNative(securityPin, masterRec.PinHash) {
					return http.StatusUnauthorized, "application/json; charset=utf-8", []byte(`{"success":false,"require_pin":true,"error":"ভুল Master Security PIN! আবার চেষ্টা করুন।"}`)
				}
			}
			authed = true
			user = masterRec.Username
			role = "master_admin"
			if masterRec.TokenVersion > 0 {
				tokenVersion = masterRec.TokenVersion
			}
			otpPurpose = "login_master"
		}
	}

	// 2. Check Staff accounts stored in staff.json
	if !authed && user != "" && pass != "" {
		if st, ok := authenticateStaffAccount(user, pass, ip); ok {
			authed = true
			user = st.Email
			role = "staff"
			sid = st.ID
			perms = st.Permissions
			tokenVersion = st.TokenVersion
			if tokenVersion <= 0 {
				tokenVersion = 1
			}
			targetChatID = strings.TrimSpace(st.TelegramChatID)
			otpPurpose = "login_staff"
		}
	}

	// 3. 1-time Master Admin Bootstrap ONLY when NO master_admin.json exists yet
	if !authed && masterRec == nil && user != "" && len(pass) >= 4 {
		authed = true
		role = "master_admin"
		otpPurpose = "bootstrap_master"
		bootstrapHash = hashSecretPbkdf2(pass)
	}

	if !authed {
		recordLoginFailure(ip, user)
		return http.StatusUnauthorized, "application/json", []byte(`{"success":false,"error":"ভুল ইউজারনেম, পাসওয়ার্ড বা PIN প্রদান করা হয়েছে!"}`)
	}

	// Credentials (and PIN if set) matched -> MANDATORY 6-digit Telegram OTP!
	botToken, masterChatID, _ := getTelegram2FaConfigNative(ctx, d1)
	if botToken == "" {
		return http.StatusServiceUnavailable, "application/json; charset=utf-8", []byte(`{"success":false,"error":"Telegram Bot API Token (TELEGRAM_BOT_TOKEN) কনফিগার করা নেই! AlwaysData Env বা D1 settings-এ TELEGRAM_BOT_TOKEN সেট করুন।"}`)
	}
	if role == "staff" {
		if targetChatID == "" {
			return http.StatusForbidden, "application/json; charset=utf-8", []byte(`{"success":false,"error":"এই Staff অ্যাকাউন্টের জন্য Telegram Chat ID সেট করা নেই।"}`)
		}
	} else {
		targetChatID = masterChatID
		if targetChatID == "" {
			return http.StatusServiceUnavailable, "application/json; charset=utf-8", []byte(`{"success":false,"error":"Master Admin-এর Telegram Chat ID (TELEGRAM_CHAT_ID) কনফিগার করা নেই! AlwaysData Env বা D1 settings-এ সেট করুন।"}`)
		}
	}

	purposeLabel := "Master Admin Login"
	if otpPurpose == "bootstrap_master" {
		purposeLabel = "New Master Admin Creation (1-Time)"
	} else if otpPurpose == "login_staff" {
		purposeLabel = "Staff Admin Login"
	}

	chID, otp, expiresIn, err := createOtpChallengeNative(OtpChallengeRecord{
		Purpose:      otpPurpose,
		Username:     user,
		PasswordHash: bootstrapHash,
		Role:         role,
		SID:          sid,
		Permissions:  perms,
		TokenVersion: tokenVersion,
		ChatID:       targetChatID,
	})
	if err != nil {
		return http.StatusInternalServerError, "application/json", []byte(`{"success":false,"error":"OTP challenge save failed"}`)
	}

	siteLabel := strings.Split(envStr("ALLOWED_SITE_URL", "Admin Panel"), ",")[0]
	if err := sendTelegramOtpNative(httpClient, botToken, targetChatID, otp, purposeLabel, user, ip, siteLabel); err != nil {
		out, _ := json.Marshal(map[string]any{"success": false, "error": err.Error()})
		return http.StatusBadGateway, "application/json; charset=utf-8", out
	}

	maskedChat := targetChatID
	if len(targetChatID) > 4 {
		maskedChat = strings.Repeat("•", len(targetChatID)-4) + targetChatID[len(targetChatID)-4:]
	}
	msg := "📲 আপনার Telegram-এ 6-ডিজিটের OTP পাঠানো হয়েছে! কোডটি দিয়ে ভেরিফাই করুন।"
	if otpPurpose == "bootstrap_master" {
		msg = "📲 প্রথমবার Master Admin তৈরির জন্য আপনার Telegram-এ 6-ডিজিটের OTP পাঠানো হয়েছে!"
	}
	out, _ := json.Marshal(map[string]any{
		"success":      false,
		"require_otp":  true,
		"is_bootstrap": otpPurpose == "bootstrap_master",
		"challenge_id": chID,
		"otp_target":   "Telegram (" + maskedChat + ")",
		"expires_in":   expiresIn,
		"message":      msg,
	})
	return http.StatusOK, "application/json; charset=utf-8", out
}

func HandleVerifyTokenNative(r *http.Request, bodyBytes []byte) (int, string, []byte) {
	var body map[string]any
	if len(bodyBytes) > 0 {
		_ = json.Unmarshal(bodyBytes, &body)
	}
	claims := VerifyAdminHTTPRequest(r, body)
	if claims == nil {
		return http.StatusUnauthorized, "application/json", []byte(`{"success":false,"valid":false,"error":"Invalid or expired token"}`)
	}
	out, _ := json.Marshal(map[string]any{
		"success":       true,
		"valid":         true,
		"source":        "go_d1",
		"user":          claims,
		"fraud_keys":    getEnvFraudKeys(),
		"master_ai_key": getEnvMasterAiKey(),
	})
	return http.StatusOK, "application/json; charset=utf-8", out
}
