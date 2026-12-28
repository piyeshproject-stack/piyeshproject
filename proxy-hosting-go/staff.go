package main

import (
	"bytes"
	"context"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Native Go private-storage handlers for /staff, /staff-logs, and /master-security.
// AlwaysData "User program" sites run this Go binary without UPSTREAM_PHP_URL, so these
// admin endpoints must execute natively instead of proxying to PHP.

var (
	privateStoreMu sync.Mutex
	tgChatIDRegex  = regexp.MustCompile(`^-?\d{5,20}$`)
)

// StaffRecord stores a staff account in private JSON storage (staff.json).
type StaffRecord struct {
	ID             string         `json:"id"`
	Name           string         `json:"name"`
	Email          string         `json:"email"`
	TelegramChatID string         `json:"telegram_chat_id"`
	PasswordHash   string         `json:"password_hash,omitempty"`
	Permissions    map[string]any `json:"permissions"`
	IsActive       bool           `json:"is_active"`
	TokenVersion   int            `json:"token_version"`
	CreatedAt      string         `json:"created_at"`
	UpdatedAt      string         `json:"updated_at,omitempty"`
	LastLogin      *string        `json:"last_login"`
}

// AuditLogRecord records staff and master security events (staff_logs.json).
type AuditLogRecord struct {
	ID        string `json:"id"`
	CreatedAt string `json:"created_at"`
	Actor     string `json:"actor"`
	Role      string `json:"role"`
	Action    string `json:"action"`
	Target    string `json:"target"`
	Details   string `json:"details"`
	IP        string `json:"ip"`
}

// AdminSessionRecord tracks active issued admin/staff JWT sessions (admin_sessions.json).
type AdminSessionRecord struct {
	JTI       string `json:"jti"`
	Sub       string `json:"sub"`
	Role      string `json:"role"`
	IP        string `json:"ip"`
	UALabel   string `json:"ua_label"`
	UAHash    string `json:"ua_hash,omitempty"`
	CreatedAt string `json:"created_at"`
	ExpiresAt int64  `json:"expires_at"`
}

// LoginRateLimitEntry tracks brute-force failed login counts per IP (login_rl.json).
type LoginRateLimitEntry struct {
	Fails     int   `json:"fails"`
	ResetAt   int64 `json:"reset_at"`
	LockUntil int64 `json:"lock_until"`
}

// TelegramConfigRecord persists Telegram 2FA bot configuration (telegram_config.json).
type TelegramConfigRecord struct {
	BotToken     string `json:"bot_token"`
	MasterChatID string `json:"master_chat_id"`
	UpdatedAt    string `json:"updated_at,omitempty"`
}

func privateDataDir() string {
	if d := strings.TrimSpace(os.Getenv("PRIVATE_DATA_DIR")); d != "" {
		if err := os.MkdirAll(d, 0700); err == nil {
			return d
		}
	}
	if exe, err := os.Executable(); err == nil && exe != "" {
		d := filepath.Join(filepath.Dir(exe), ".ranonex_private")
		if err := os.MkdirAll(d, 0700); err == nil {
			return d
		}
	}
	if home := strings.TrimSpace(os.Getenv("HOME")); home != "" {
		d := filepath.Join(home, ".ranonex_private")
		_ = os.MkdirAll(d, 0700)
		return d
	}
	d := ".ranonex_private"
	_ = os.MkdirAll(d, 0700)
	return d
}

func readPrivateJSONLocked(filename string, out any) error {
	path := filepath.Join(privateDataDir(), filename)
	b, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	return json.Unmarshal(b, out)
}

func writePrivateJSONLocked(filename string, val any) error {
	dir := privateDataDir()
	path := filepath.Join(dir, filename)
	tmp := path + ".tmp"
	b, err := json.MarshalIndent(val, "", "  ")
	if err != nil {
		return err
	}
	if err := os.WriteFile(tmp, b, 0600); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}

func randomHex(nBytes int) string {
	b := make([]byte, nBytes)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// MasterAdminRecord stores the single locked Master Admin account in master_admin.json
// (compatible with the PHP proxy engine's PBKDF2-SHA256 format).
type MasterAdminRecord struct {
	Username       string `json:"username"`
	PasswordHash   string `json:"password_hash"`
	PinHash        string `json:"pin_hash,omitempty"`
	TelegramChatID string `json:"telegram_chat_id,omitempty"`
	TokenVersion   int    `json:"token_version,omitempty"`
	CreatedAt      string `json:"created_at,omitempty"`
	UpdatedAt      string `json:"updated_at,omitempty"`
}

func readMasterAdminFile() *MasterAdminRecord {
	privateStoreMu.Lock()
	defer privateStoreMu.Unlock()
	var rec MasterAdminRecord
	if err := readPrivateJSONLocked("master_admin.json", &rec); err != nil {
		return nil
	}
	if strings.TrimSpace(rec.Username) == "" || strings.TrimSpace(rec.PasswordHash) == "" {
		return nil
	}
	return &rec
}

func writeMasterAdminFile(rec *MasterAdminRecord) error {
	privateStoreMu.Lock()
	defer privateStoreMu.Unlock()
	return writePrivateJSONLocked("master_admin.json", rec)
}

// hashSecretPbkdf2 emits PHP-compatible "saltHex:hashHex" (SHA-256, 100k iters, 32-byte key = 64 hex chars).
func hashSecretPbkdf2(plain string) string {
	salt := make([]byte, 16)
	_, _ = rand.Read(salt)
	key, err := pbkdf2.Key(sha256.New, plain, salt, 100000, 32)
	if err != nil {
		return hashPasswordNative(plain)
	}
	return hex.EncodeToString(salt) + ":" + hex.EncodeToString(key)
}

func verifySecretPbkdf2(plain, stored string) bool {
	parts := strings.SplitN(stored, ":", 2)
	if len(parts) != 2 {
		return false
	}
	saltBin, err := hex.DecodeString(strings.TrimSpace(parts[0]))
	if err != nil || len(saltBin) == 0 {
		return false
	}
	wantHex := strings.ToLower(strings.TrimSpace(parts[1]))
	calc, err := pbkdf2.Key(sha256.New, plain, saltBin, 100000, len(wantHex)/2)
	if err != nil {
		return false
	}
	gotHex := hex.EncodeToString(calc)
	return subtle.ConstantTimeCompare([]byte(gotHex), []byte(wantHex)) == 1
}

func hashPasswordNative(plain string) string {
	salt := randomHex(16)
	sum := sha256.Sum256([]byte(salt + ":" + plain))
	return "sha256$" + salt + "$" + hex.EncodeToString(sum[:])
}

func verifyPasswordNative(plain, stored string) bool {
	if stored == "" || plain == "" {
		return false
	}
	if strings.HasPrefix(stored, "sha256$") {
		parts := strings.Split(stored, "$")
		if len(parts) != 3 {
			return false
		}
		sum := sha256.Sum256([]byte(parts[1] + ":" + plain))
		got := hex.EncodeToString(sum[:])
		return subtle.ConstantTimeCompare([]byte(got), []byte(parts[2])) == 1
	}
	// PHP hash_pbkdf2('sha256', ..., 100000, 64, false) format: "<saltHex>:<hashHex>"
	if strings.Contains(stored, ":") {
		return verifySecretPbkdf2(plain, stored)
	}
	return subtle.ConstantTimeCompare([]byte(plain), []byte(stored)) == 1
}

func clientIPFromRequest(r *http.Request) string {
	if r == nil {
		return ""
	}
	for _, h := range []string{"CF-Connecting-IP", "X-Forwarded-For", "X-Real-IP"} {
		if v := strings.TrimSpace(r.Header.Get(h)); v != "" {
			if idx := strings.IndexByte(v, ','); idx >= 0 {
				v = strings.TrimSpace(v[:idx])
			}
			return v
		}
	}
	return r.RemoteAddr
}

func uaLabelFromRequest(r *http.Request) string {
	if r == nil {
		return "Browser"
	}
	ua := r.UserAgent()
	browser := "Browser"
	switch {
	case strings.Contains(ua, "Edg/"):
		browser = "Edge"
	case strings.Contains(ua, "Chrome/"):
		browser = "Chrome"
	case strings.Contains(ua, "Firefox/"):
		browser = "Firefox"
	case strings.Contains(ua, "Safari/"):
		browser = "Safari"
	}
	osName := "Desktop"
	switch {
	case strings.Contains(ua, "Android"):
		osName = "Android"
	case strings.Contains(ua, "iPhone"), strings.Contains(ua, "iPad"):
		osName = "iOS"
	case strings.Contains(ua, "Windows"):
		osName = "Windows"
	case strings.Contains(ua, "Macintosh"):
		osName = "macOS"
	case strings.Contains(ua, "Linux"):
		osName = "Linux"
	}
	return browser + " • " + osName
}

func jsonOut(status int, payload any) (int, string, []byte) {
	b, _ := json.Marshal(payload)
	return status, "application/json; charset=utf-8", b
}

func appendAuditLogLocked(actor, role, action, target, details, ip string) {
	var logs []AuditLogRecord
	_ = readPrivateJSONLocked("staff_logs.json", &logs)
	entry := AuditLogRecord{
		ID:        "log_" + randomHex(5),
		CreatedAt: time.Now().UTC().Format(time.RFC3339),
		Actor:     actor,
		Role:      role,
		Action:    action,
		Target:    target,
		Details:   details,
		IP:        ip,
	}
	logs = append([]AuditLogRecord{entry}, logs...)
	if len(logs) > 500 {
		logs = logs[:500]
	}
	_ = writePrivateJSONLocked("staff_logs.json", logs)
}

func clientUaHashFromRequest(r *http.Request) string {
	ua := "unknown"
	if r != nil {
		if trimmed := strings.TrimSpace(r.UserAgent()); trimmed != "" {
			ua = trimmed
		}
	}
	sum := sha256.Sum256([]byte(ua))
	// Match PHP getClientUaHash(): first 24 hex chars of sha256(trimmed User-Agent).
	return hex.EncodeToString(sum[:])[:24]
}

// readOrCreateSigningSecret mirrors PHP getServerSigningSecret() using secret.key.
func readOrCreateSigningSecret() string {
	privateStoreMu.Lock()
	defer privateStoreMu.Unlock()
	keyPath := filepath.Join(privateDataDir(), "secret.key")
	if b, err := os.ReadFile(keyPath); err == nil {
		if k := strings.TrimSpace(string(b)); len(k) >= 32 {
			return k
		}
	}
	newKey := randomHex(32)
	tmp := keyPath + ".tmp"
	if err := os.WriteFile(tmp, []byte(newKey), 0600); err == nil {
		_ = os.Rename(tmp, keyPath)
	}
	return newKey
}

func rotateSigningSecretLocked() string {
	keyPath := filepath.Join(privateDataDir(), "secret.key")
	newKey := randomHex(32)
	tmp := keyPath + ".tmp"
	if err := os.WriteFile(tmp, []byte(newKey), 0600); err == nil {
		_ = os.Rename(tmp, keyPath)
	}
	return newKey
}

func appendAuditLogNative(actor, role, action, target, details, ip string) {
	privateStoreMu.Lock()
	defer privateStoreMu.Unlock()
	appendAuditLogLocked(actor, role, action, target, details, ip)
}

func checkLoginRateLimit(ip string) (bool, int64) {
	privateStoreMu.Lock()
	defer privateStoreMu.Unlock()
	var rlMap map[string]LoginRateLimitEntry
	_ = readPrivateJSONLocked("login_rl.json", &rlMap)
	if rlMap == nil {
		return false, 0
	}
	nowSec := time.Now().Unix()
	changed := false
	for k, e := range rlMap {
		if e.ResetAt < nowSec && e.LockUntil < nowSec {
			delete(rlMap, k)
			changed = true
		}
	}
	if changed {
		_ = writePrivateJSONLocked("login_rl.json", rlMap)
	}
	if rec, ok := rlMap[ip]; ok && rec.LockUntil > nowSec {
		return true, rec.LockUntil - nowSec
	}
	return false, 0
}

func recordLoginFailure(ip, actor string) {
	privateStoreMu.Lock()
	defer privateStoreMu.Unlock()
	var rlMap map[string]LoginRateLimitEntry
	_ = readPrivateJSONLocked("login_rl.json", &rlMap)
	if rlMap == nil {
		rlMap = make(map[string]LoginRateLimitEntry)
	}
	nowSec := time.Now().Unix()
	rec := rlMap[ip]
	fails := 1
	if rec.ResetAt > nowSec {
		fails = rec.Fails + 1
	}
	var lockUntil int64
	if fails >= 5 {
		// Mirror PHP brute-force rule: 5 failures within 300s lock the IP for 300s.
		lockUntil = nowSec + 300
		fails = 0
	}
	rlMap[ip] = LoginRateLimitEntry{
		Fails:     fails,
		ResetAt:   nowSec + 300,
		LockUntil: lockUntil,
	}
	_ = writePrivateJSONLocked("login_rl.json", rlMap)
	appendAuditLogLocked(actor, "anonymous", "LOGIN_FAILED", "admin-login", fmt.Sprintf("Failed attempts: %d", fails), ip)
}

func clearLoginRateLimit(ip string) {
	privateStoreMu.Lock()
	defer privateStoreMu.Unlock()
	var rlMap map[string]LoginRateLimitEntry
	if err := readPrivateJSONLocked("login_rl.json", &rlMap); err != nil || rlMap == nil {
		return
	}
	if _, ok := rlMap[ip]; ok {
		delete(rlMap, ip)
		_ = writePrivateJSONLocked("login_rl.json", rlMap)
	}
}

func recordAdminSession(jti, sub, role, ip, ua, uaHash string, expiresAt int64) {
	privateStoreMu.Lock()
	defer privateStoreMu.Unlock()
	var sessions []AdminSessionRecord
	_ = readPrivateJSONLocked("admin_sessions.json", &sessions)
	nowMs := time.Now().UnixMilli()
	kept := make([]AdminSessionRecord, 0, len(sessions)+1)
	for _, s := range sessions {
		if s.ExpiresAt > nowMs && s.JTI != jti {
			kept = append(kept, s)
		}
	}
	kept = append([]AdminSessionRecord{{
		JTI:       jti,
		Sub:       sub,
		Role:      role,
		IP:        ip,
		UALabel:   ua,
		UAHash:    uaHash,
		CreatedAt: time.Now().UTC().Format(time.RFC3339),
		ExpiresAt: expiresAt,
	}}, kept...)
	if len(kept) > 100 {
		kept = kept[:100]
	}
	_ = writePrivateJSONLocked("admin_sessions.json", kept)
}

// verifySessionAndVersion mirrors PHP verifyAdminToken()'s server-side checks:
// active jti in admin_sessions.json, optional UA hash binding, and live token_version.
func verifySessionAndVersion(claims map[string]any, r *http.Request) bool {
	jti := strings.TrimSpace(strVal(claims["jti"]))
	if jti == "" {
		return false
	}
	privateStoreMu.Lock()
	defer privateStoreMu.Unlock()
	var sessions []AdminSessionRecord
	if err := readPrivateJSONLocked("admin_sessions.json", &sessions); err != nil {
		return false
	}
	nowMs := time.Now().UnixMilli()
	var matched *AdminSessionRecord
	for i := range sessions {
		if sessions[i].JTI == jti && sessions[i].ExpiresAt > nowMs {
			matched = &sessions[i]
			break
		}
	}
	if matched == nil {
		return false
	}
	if matched.UAHash != "" && r != nil {
		want := clientUaHashFromRequest(r)
		if subtle.ConstantTimeCompare([]byte(matched.UAHash), []byte(want)) != 1 {
			return false
		}
	}
	role := strings.ToLower(strings.TrimSpace(strVal(claims["role"])))
	tv := 1
	if f, ok := toFloat(claims["tv"]); ok && int(f) > 0 {
		tv = int(f)
	}
	sid := strings.TrimSpace(strVal(claims["sid"]))
	if role == "staff" && sid != "" {
		var staffList []StaffRecord
		if err := readPrivateJSONLocked("staff.json", &staffList); err != nil {
			return false
		}
		var st *StaffRecord
		for i := range staffList {
			if staffList[i].ID == sid {
				st = &staffList[i]
				break
			}
		}
		if st == nil || !st.IsActive {
			return false
		}
		curTV := st.TokenVersion
		if curTV <= 0 {
			curTV = 1
		}
		if curTV != tv {
			return false
		}
		// Refresh live staff permissions so Admin edits take effect without re-login.
		claims["permissions"] = st.Permissions
		return true
	}
	var master MasterAdminRecord
	if err := readPrivateJSONLocked("master_admin.json", &master); err == nil && strings.TrimSpace(master.Username) != "" {
		curTV := master.TokenVersion
		if curTV <= 0 {
			curTV = 1
		}
		if curTV != tv {
			return false
		}
	}
	return true
}

func authenticateStaffAccount(email, pass, ip string) (*StaffRecord, bool) {
	email = strings.ToLower(strings.TrimSpace(email))
	if email == "" || pass == "" {
		return nil, false
	}
	privateStoreMu.Lock()
	defer privateStoreMu.Unlock()
	var list []StaffRecord
	if err := readPrivateJSONLocked("staff.json", &list); err != nil {
		return nil, false
	}
	for i := range list {
		if strings.ToLower(strings.TrimSpace(list[i].Email)) == email && list[i].IsActive {
			if verifyPasswordNative(pass, list[i].PasswordHash) {
				now := time.Now().UTC().Format(time.RFC3339)
				list[i].LastLogin = &now
				_ = writePrivateJSONLocked("staff.json", list)
				appendAuditLogLocked(email, "staff", "STAFF_LOGIN", email, "Native Go login", ip)
				copyRec := list[i]
				copyRec.PasswordHash = ""
				return &copyRec, true
			}
			return nil, false
		}
	}
	return nil, false
}

func requireMasterAdmin(r *http.Request, body map[string]any) (map[string]any, int, []byte) {
	claims := VerifyAdminHTTPRequest(r, body)
	if claims == nil {
		return nil, http.StatusUnauthorized, []byte(`{"success":false,"error":"Unauthorized"}`)
	}
	role := strings.ToLower(strings.TrimSpace(strVal(claims["role"])))
	if role == "staff" {
		return nil, http.StatusForbidden, []byte(`{"success":false,"error":"Master Admin permission required"}`)
	}
	return claims, 0, nil
}

func summarizePerms(perms map[string]any) string {
	enabled := make([]string, 0)
	for mod, raw := range perms {
		if m, ok := raw.(map[string]any); ok {
			if b, okB := m["view"].(bool); okB && b {
				enabled = append(enabled, mod)
			}
		}
	}
	if len(enabled) == 0 {
		return "none"
	}
	return strings.Join(enabled, ", ")
}

func defaultStaffPermissions() map[string]any {
	return map[string]any{
		"orders": map[string]any{"view": true, "create": false, "edit": true, "delete": false},
	}
}

// HandleStaffNative serves GET/POST /staff natively from private JSON storage.
func HandleStaffNative(r *http.Request, bodyBytes []byte) (int, string, []byte) {
	var body map[string]any
	if len(bodyBytes) > 0 {
		_ = json.Unmarshal(bodyBytes, &body)
	}
	claims, errStatus, errBody := requireMasterAdmin(r, body)
	if errStatus != 0 {
		return errStatus, "application/json; charset=utf-8", errBody
	}
	actor := strVal(claims["sub"])
	if actor == "" {
		actor = strVal(claims["email"])
	}
	ip := clientIPFromRequest(r)
	action := strings.ToLower(strings.TrimSpace(strVal(body["action"])))

	privateStoreMu.Lock()
	defer privateStoreMu.Unlock()

	var list []StaffRecord
	_ = readPrivateJSONLocked("staff.json", &list)
	if list == nil {
		list = []StaffRecord{}
	}

	if r.Method == http.MethodGet || action == "list" {
		safe := make([]StaffRecord, 0, len(list))
		for _, s := range list {
			s.PasswordHash = ""
			if s.Permissions == nil {
				s.Permissions = defaultStaffPermissions()
			}
			safe = append(safe, s)
		}
		return jsonOut(http.StatusOK, map[string]any{
			"success":             true,
			"staff":               safe,
			"default_permissions": defaultStaffPermissions(),
		})
	}

	if r.Method != http.MethodPost {
		return jsonOut(http.StatusMethodNotAllowed, map[string]any{"success": false, "error": "Method not allowed"})
	}

	if action == "" {
		action = "save"
	}

	switch action {
	case "toggle":
		sid := strings.TrimSpace(strVal(body["id"]))
		for i := range list {
			if list[i].ID == sid {
				list[i].IsActive = !list[i].IsActive
				list[i].TokenVersion++
				list[i].UpdatedAt = time.Now().UTC().Format(time.RFC3339)
				if err := writePrivateJSONLocked("staff.json", list); err != nil {
					return jsonOut(http.StatusInternalServerError, map[string]any{"success": false, "error": "Failed to save staff store"})
				}
				state := "0"
				if list[i].IsActive {
					state = "1"
				}
				appendAuditLogLocked(actor, "master_admin", "STAFF_TOGGLE", list[i].Email, "is_active="+state, ip)
				return jsonOut(http.StatusOK, map[string]any{"success": true, "is_active": list[i].IsActive})
			}
		}
		return jsonOut(http.StatusNotFound, map[string]any{"success": false, "error": "Staff not found"})

	case "delete":
		sid := strings.TrimSpace(strVal(body["id"]))
		filtered := make([]StaffRecord, 0, len(list))
		deletedEmail := sid
		for _, s := range list {
			if s.ID == sid {
				deletedEmail = s.Email
				continue
			}
			filtered = append(filtered, s)
		}
		if err := writePrivateJSONLocked("staff.json", filtered); err != nil {
			return jsonOut(http.StatusInternalServerError, map[string]any{"success": false, "error": "Failed to save staff store"})
		}
		appendAuditLogLocked(actor, "master_admin", "STAFF_DELETE", deletedEmail, "Staff removed", ip)
		return jsonOut(http.StatusOK, map[string]any{"success": true})

	case "save":
		sid := strings.TrimSpace(strVal(body["id"]))
		name := strings.TrimSpace(strVal(body["name"]))
		if len([]rune(name)) > 80 {
			name = string([]rune(name)[:80])
		}
		email := strings.ToLower(strings.TrimSpace(strVal(body["email"])))
		pass := strVal(body["password"])
		tgChatID := strings.TrimSpace(strVal(body["telegram_chat_id"]))
		perms, hasPerms := body["permissions"].(map[string]any)

		if name == "" || email == "" {
			return jsonOut(http.StatusBadRequest, map[string]any{"success": false, "error": "Name and login email are required"})
		}
		if tgChatID == "" || !tgChatIDRegex.MatchString(tgChatID) {
			return jsonOut(http.StatusBadRequest, map[string]any{"success": false, "error": "Enter a valid numeric Telegram Chat ID (5-20 digits)"})
		}

		foundIdx := -1
		for i, s := range list {
			if sid != "" && s.ID == sid {
				foundIdx = i
			} else if strings.ToLower(strings.TrimSpace(s.Email)) == email && s.ID != sid {
				return jsonOut(http.StatusBadRequest, map[string]any{"success": false, "error": "A staff account with this email already exists"})
			}
		}

		if foundIdx >= 0 {
			list[foundIdx].Name = name
			list[foundIdx].Email = email
			list[foundIdx].TelegramChatID = tgChatID
			if hasPerms {
				list[foundIdx].Permissions = perms
			}
			if pass != "" {
				if len(pass) < 6 {
					return jsonOut(http.StatusBadRequest, map[string]any{"success": false, "error": "Password must be at least 6 characters"})
				}
				list[foundIdx].PasswordHash = hashPasswordNative(pass)
				list[foundIdx].TokenVersion++
			}
			list[foundIdx].UpdatedAt = time.Now().UTC().Format(time.RFC3339)
			if err := writePrivateJSONLocked("staff.json", list); err != nil {
				return jsonOut(http.StatusInternalServerError, map[string]any{"success": false, "error": "Failed to update staff account"})
			}
			appendAuditLogLocked(actor, "master_admin", "STAFF_UPDATE", email, "TG:"+tgChatID+" | Perms: "+summarizePerms(list[foundIdx].Permissions), ip)
			return jsonOut(http.StatusOK, map[string]any{"success": true, "id": list[foundIdx].ID})
		}

		if len(pass) < 6 {
			return jsonOut(http.StatusBadRequest, map[string]any{"success": false, "error": "Password must be at least 6 characters"})
		}
		if !hasPerms || perms == nil {
			perms = defaultStaffPermissions()
		}
		newStaff := StaffRecord{
			ID:             "stf_" + randomHex(5),
			Name:           name,
			Email:          email,
			TelegramChatID: tgChatID,
			PasswordHash:   hashPasswordNative(pass),
			Permissions:    perms,
			IsActive:       true,
			TokenVersion:   1,
			CreatedAt:      time.Now().UTC().Format(time.RFC3339),
			LastLogin:      nil,
		}
		list = append(list, newStaff)
		if err := writePrivateJSONLocked("staff.json", list); err != nil {
			return jsonOut(http.StatusInternalServerError, map[string]any{"success": false, "error": "Failed to create staff account"})
		}
		appendAuditLogLocked(actor, "master_admin", "STAFF_CREATE", email, "TG:"+tgChatID+" | Perms: "+summarizePerms(perms), ip)
		return jsonOut(http.StatusOK, map[string]any{"success": true, "id": newStaff.ID})

	default:
		return jsonOut(http.StatusBadRequest, map[string]any{"success": false, "error": "Unsupported staff action"})
	}
}

// HandleStaffLogsNative serves GET/POST /staff-logs natively from private JSON storage.
func HandleStaffLogsNative(r *http.Request, bodyBytes []byte) (int, string, []byte) {
	var body map[string]any
	if len(bodyBytes) > 0 {
		_ = json.Unmarshal(bodyBytes, &body)
	}
	claims, errStatus, errBody := requireMasterAdmin(r, body)
	if errStatus != 0 {
		return errStatus, "application/json; charset=utf-8", errBody
	}
	actor := strVal(claims["sub"])
	if actor == "" {
		actor = strVal(claims["email"])
	}
	ip := clientIPFromRequest(r)
	action := strings.ToLower(strings.TrimSpace(strVal(body["action"])))

	privateStoreMu.Lock()
	defer privateStoreMu.Unlock()

	if r.Method == http.MethodPost && action == "clear" {
		_ = writePrivateJSONLocked("staff_logs.json", []AuditLogRecord{})
		appendAuditLogLocked(actor, "master_admin", "LOGS_CLEARED", "staff_logs.json", "Master Admin cleared logs", ip)
		return jsonOut(http.StatusOK, map[string]any{"success": true})
	}

	var logs []AuditLogRecord
	_ = readPrivateJSONLocked("staff_logs.json", &logs)
	if logs == nil {
		logs = []AuditLogRecord{}
	}
	limit := 200
	if lRaw := strings.TrimSpace(r.URL.Query().Get("limit")); lRaw != "" {
		if n, err := strconv.Atoi(lRaw); err == nil {
			limit = n
		}
	} else if f, ok := toFloat(body["limit"]); ok {
		limit = int(f)
	}
	if limit < 10 {
		limit = 10
	}
	if limit > 500 {
		limit = 500
	}
	total := len(logs)
	if len(logs) > limit {
		logs = logs[:limit]
	}
	return jsonOut(http.StatusOK, map[string]any{
		"success": true,
		"logs":    logs,
		"total":   total,
	})
}

func getTelegramEnvVars() (envTok, envChat string) {
	// Mirror PHP getTelegram2FaConfig() alias list so AlwaysData Env locks work identically.
	for _, k := range []string{"TELEGRAM_BOT_TOKEN", "ADMIN_TELEGRAM_BOT_TOKEN", "TG_BOT_TOKEN", "TELEGRAM_BOT_API", "BOT_TOKEN"} {
		if v := strings.TrimSpace(os.Getenv(k)); v != "" {
			envTok = v
			break
		}
	}
	for _, k := range []string{"TELEGRAM_CHAT_ID", "ADMIN_TELEGRAM_CHAT_ID", "TG_CHAT_ID", "MASTER_TELEGRAM_CHAT_ID", "ADMIN_CHAT_ID", "CHAT_ID"} {
		if v := strings.TrimSpace(os.Getenv(k)); v != "" {
			envChat = v
			break
		}
	}
	return envTok, envChat
}

func getTelegramConfigLocked() (botToken, masterChatID, source string) {
	var saved TelegramConfigRecord
	_ = readPrivateJSONLocked("telegram_config.json", &saved)
	envTok, envChat := getTelegramEnvVars()
	// Env vars take priority over telegram_config.json to match PHP getTelegram2FaConfig().
	if envTok != "" {
		botToken = envTok
	} else {
		botToken = strings.TrimSpace(saved.BotToken)
	}
	if envChat != "" {
		masterChatID = envChat
	} else {
		masterChatID = strings.TrimSpace(saved.MasterChatID)
	}
	switch {
	case envTok != "" && envChat != "":
		source = "env"
	case botToken != "" && masterChatID != "":
		source = "alwaysdata_storage"
	case botToken != "" || masterChatID != "":
		source = "partial"
	default:
		source = "none"
	}
	return botToken, masterChatID, source
}

// getTelegram2FaConfigNative mirrors PHP getTelegram2FaConfig():
// Env -> telegram_config.json -> D1 settings(telegram_main_bot, telegram_main_chats).
func getTelegram2FaConfigNative(ctx context.Context, d1 *D1Client) (botToken, masterChatID, source string) {
	privateStoreMu.Lock()
	botToken, masterChatID, source = getTelegramConfigLocked()
	privateStoreMu.Unlock()

	if (botToken == "" || masterChatID == "") && d1 != nil && d1.Enabled() {
		rows, err := d1.Query(ctx, "SELECT telegram_main_bot, telegram_main_chats FROM settings WHERE id = 1 LIMIT 1", nil)
		if err == nil && len(rows) > 0 {
			if botToken == "" {
				if v := strings.TrimSpace(strVal(rows[0]["telegram_main_bot"])); v != "" {
					botToken = v
					source = "d1_settings_fallback"
				}
			}
			if masterChatID == "" {
				rawChats := strings.TrimSpace(strVal(rows[0]["telegram_main_chats"]))
				if strings.HasPrefix(rawChats, "[") {
					var arr []any
					if json.Unmarshal([]byte(rawChats), &arr) == nil && len(arr) > 0 {
						masterChatID = strings.TrimSpace(strVal(arr[0]))
					}
				} else if rawChats != "" {
					parts := strings.Split(rawChats, ",")
					masterChatID = strings.TrimSpace(parts[0])
				}
			}
		}
	}
	return botToken, masterChatID, source
}

// OtpChallengeRecord persists a 5-minute single-use 2FA OTP challenge in otp_challenges.json.
type OtpChallengeRecord struct {
	ChallengeID  string `json:"challenge_id"`
	Purpose      string `json:"purpose"`
	Username     string `json:"username"`
	PasswordHash string `json:"password_hash,omitempty"`
	Role         string `json:"role"`
	SID          string `json:"sid,omitempty"`
	Permissions  any    `json:"permissions,omitempty"`
	TokenVersion int    `json:"token_version,omitempty"`
	ChatID       string `json:"chat_id,omitempty"`
	OTPHash      string `json:"otp_hash"`
	Attempts     int    `json:"attempts"`
	ExpiresAt    int64  `json:"expires_at"`
}

func random6DigitOTP() string {
	buf := make([]byte, 4)
	_, _ = rand.Read(buf)
	n := (uint32(buf[0])<<24 | uint32(buf[1])<<16 | uint32(buf[2])<<8 | uint32(buf[3])) % 1000000
	return fmt.Sprintf("%06d", n)
}

func createOtpChallengeNative(meta OtpChallengeRecord) (challengeID, otp string, expiresIn int, err error) {
	privateStoreMu.Lock()
	defer privateStoreMu.Unlock()
	var list []OtpChallengeRecord
	_ = readPrivateJSONLocked("otp_challenges.json", &list)
	now := time.Now().Unix()
	active := make([]OtpChallengeRecord, 0, len(list)+1)
	for _, c := range list {
		if c.ChallengeID != "" && c.ExpiresAt > now {
			active = append(active, c)
		}
	}
	otp = random6DigitOTP()
	challengeID = "otp_" + randomHex(12)
	expiresIn = 300
	meta.ChallengeID = challengeID
	meta.OTPHash = hashSecretPbkdf2(otp)
	meta.Attempts = 0
	meta.ExpiresAt = now + int64(expiresIn)
	active = append(active, meta)
	if len(active) > 50 {
		active = active[len(active)-50:]
	}
	if err = writePrivateJSONLocked("otp_challenges.json", active); err != nil {
		return "", "", 0, err
	}
	return challengeID, otp, expiresIn, nil
}

func verifyOtpChallengeNative(challengeID, otpCode, expectedPurpose string) (*OtpChallengeRecord, string) {
	challengeID = strings.TrimSpace(challengeID)
	otpCode = strings.TrimSpace(otpCode)
	expectedPurpose = strings.TrimSpace(expectedPurpose)
	if challengeID == "" || otpCode == "" {
		return nil, "OTP কোড প্রদান করুন।"
	}
	privateStoreMu.Lock()
	defer privateStoreMu.Unlock()
	var list []OtpChallengeRecord
	_ = readPrivateJSONLocked("otp_challenges.json", &list)
	now := time.Now().Unix()
	var matched *OtpChallengeRecord
	remaining := make([]OtpChallengeRecord, 0, len(list))
	errMsg := "OTP মেয়াদ শেষ বা অবৈধ।"
	for i := range list {
		c := list[i]
		if c.ExpiresAt <= now {
			continue
		}
		if c.ChallengeID == challengeID {
			if c.Attempts >= 5 {
				errMsg = "অনেকবার ভুল OTP দেওয়া হয়েছে। আবার লগইন করুন।"
				continue
			}
			// Isolate sensitive action OTPs (e.g. delete_master) from login verification.
			if (expectedPurpose != "" && c.Purpose != expectedPurpose) || (expectedPurpose == "" && c.Purpose == "delete_master") {
				errMsg = "এই OTP কোডটি এই কাজের জন্য প্রযোজ্য নয়।"
				remaining = append(remaining, c)
				continue
			}
			if verifyPasswordNative(otpCode, c.OTPHash) {
				cp := c
				matched = &cp
				continue // consume single-use challenge
			}
			c.Attempts++
			errMsg = "ভুল OTP কোড।"
			remaining = append(remaining, c)
			continue
		}
		remaining = append(remaining, c)
	}
	_ = writePrivateJSONLocked("otp_challenges.json", remaining)
	if matched != nil {
		return matched, ""
	}
	return nil, errMsg
}

func sendTelegramOtpNative(httpClient *http.Client, botToken, chatID, otp, purposeLabel, accountEmail, clientIP, siteURL string) error {
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 12 * time.Second}
	}
	escHTML := func(s string) string {
		r := strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;")
		return r.Replace(s)
	}
	if siteURL == "" {
		siteURL = "Admin Panel"
	}
	text := fmt.Sprintf(
		"🔐 <b>Admin 2FA Verification Code</b>\n\n📌 <b>Action:</b> %s\n👤 <b>Account:</b> <code>%s</code>\n🌐 <b>Site:</b> %s\n📡 <b>IP:</b> <code>%s</code>\n\n🔢 <b>Your OTP Code:</b> <code>%s</code>\n⏳ <i>Valid for 5 minutes. কাউকে এই কোড শেয়ার করবেন না।</i>",
		escHTML(purposeLabel), escHTML(accountEmail), escHTML(siteURL), escHTML(clientIP), escHTML(otp),
	)
	payload, _ := json.Marshal(map[string]any{
		"chat_id":                  chatID,
		"text":                     text,
		"parse_mode":               "HTML",
		"disable_web_page_preview": true,
	})
	endpoint := "https://api.telegram.org/bot" + botToken + "/sendMessage"
	req, err := http.NewRequest(http.MethodPost, endpoint, bytes.NewReader(payload))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("Telegram API সংযোগ ব্যর্থ: %v", err)
	}
	defer resp.Body.Close()
	var parsed struct {
		OK          bool   `json:"ok"`
		Description string `json:"description"`
	}
	_ = json.NewDecoder(resp.Body).Decode(&parsed)
	if resp.StatusCode != http.StatusOK || !parsed.OK {
		if parsed.Description != "" {
			return fmt.Errorf("Telegram OTP পাঠানো যায়নি: %s", parsed.Description)
		}
		return fmt.Errorf("Telegram OTP পাঠানো যায়নি: HTTP %d", resp.StatusCode)
	}
	return nil
}

func verifyMasterPassword(ctx context.Context, d1 *D1Client, claims map[string]any, curPass string) bool {
	if curPass == "" {
		return false
	}
	// Check locked master_admin.json (PHP PBKDF2-SHA256) first so Master Security
	// actions verify against the real stored Master Admin password before env/D1 fallbacks.
	if master := readMasterAdminFile(); master != nil && strings.TrimSpace(master.PasswordHash) != "" {
		return verifyPasswordNative(curPass, master.PasswordHash)
	}
	envPass := os.Getenv("ADMIN_PASSWORD")
	if envPass != "" && subtle.ConstantTimeCompare([]byte(curPass), []byte(envPass)) == 1 {
		return true
	}
	if d1 != nil && d1.Enabled() {
		email := strings.ToLower(strings.TrimSpace(strVal(claims["email"])))
		if email == "" {
			email = strings.ToLower(strings.TrimSpace(strVal(claims["username"])))
		}
		var rows []map[string]any
		var err error
		if email != "" {
			rows, err = d1.Query(ctx, "SELECT id, password_hash FROM admins WHERE lower(email) = ? LIMIT 1", []any{email})
		}
		if err != nil || len(rows) == 0 {
			rows, err = d1.Query(ctx, "SELECT id, password_hash FROM admins WHERE id = 'master_admin' LIMIT 1", nil)
		}
		if err == nil && len(rows) > 0 {
			return verifyPasswordNative(curPass, strVal(rows[0]["password_hash"]))
		}
	}
	return false
}

// HandleMasterSecurityNative serves POST /master-security natively in Go.
func HandleMasterSecurityNative(ctx context.Context, d1 *D1Client, client *http.Client, r *http.Request, bodyBytes []byte) (int, string, []byte) {
	var body map[string]any
	if len(bodyBytes) > 0 {
		_ = json.Unmarshal(bodyBytes, &body)
	}
	claims, errStatus, errBody := requireMasterAdmin(r, body)
	if errStatus != 0 {
		return errStatus, "application/json; charset=utf-8", errBody
	}
	action := strings.ToLower(strings.TrimSpace(strVal(body["action"])))
	if action == "" {
		action = "status"
	}
	actor := strVal(claims["sub"])
	if actor == "" {
		actor = strVal(claims["email"])
	}
	curJTI := strVal(claims["jti"])
	ip := clientIPFromRequest(r)

	switch action {
	case "status":
		master := readMasterAdminFile()
		botTok, chatID, src := getTelegram2FaConfigNative(ctx, d1)
		envTok, envChat := getTelegramEnvVars()
		// Match PHP index.php: UI hides/locks manual Bot/Chat editing when Env provides both.
		envLocked := envTok != "" && envChat != ""
		masked := chatID
		if len(chatID) > 4 {
			masked = strings.Repeat("•", len(chatID)-4) + chatID[len(chatID)-4:]
		}
		username := strVal(claims["email"])
		if username == "" {
			username = strVal(claims["username"])
		}
		if username == "" {
			username = actor
		}
		hasPin := false
		tokenVersion := 1
		var updatedAt any = nil
		if master != nil {
			if strings.TrimSpace(master.Username) != "" {
				username = master.Username
			}
			hasPin = strings.TrimSpace(master.PinHash) != ""
			if master.TokenVersion > 0 {
				tokenVersion = master.TokenVersion
			}
			if strings.TrimSpace(master.UpdatedAt) != "" {
				updatedAt = master.UpdatedAt
			}
		}
		return jsonOut(http.StatusOK, map[string]any{
			"success": true,
			"data": map[string]any{
				"username":      username,
				"has_pin":       hasPin,
				"token_version": tokenVersion,
				"updated_at":    updatedAt,
				"telegram": map[string]any{
					"configured":         botTok != "" && chatID != "",
					"has_bot_token":      botTok != "",
					"master_chat_masked": masked,
					"env_locked":         envLocked,
					"source":             src,
				},
			},
		})

	case "list_sessions":
		privateStoreMu.Lock()
		var sessions []AdminSessionRecord
		_ = readPrivateJSONLocked("admin_sessions.json", &sessions)
		privateStoreMu.Unlock()
		nowMs := time.Now().UnixMilli()
		out := make([]map[string]any, 0, len(sessions))
		for _, s := range sessions {
			if s.ExpiresAt <= nowMs {
				continue
			}
			out = append(out, map[string]any{
				"jti":        s.JTI,
				"sub":        s.Sub,
				"role":       s.Role,
				"ip":         s.IP,
				"ua_label":   s.UALabel,
				"created_at": s.CreatedAt,
				"expires_at": s.ExpiresAt,
				"is_current": curJTI != "" && s.JTI == curJTI,
			})
		}
		return jsonOut(http.StatusOK, map[string]any{"success": true, "sessions": out})

	case "revoke_session":
		targetJTI := strings.TrimSpace(strVal(body["jti"]))
		privateStoreMu.Lock()
		var sessions []AdminSessionRecord
		_ = readPrivateJSONLocked("admin_sessions.json", &sessions)
		kept := make([]AdminSessionRecord, 0, len(sessions))
		revoked := false
		for _, s := range sessions {
			if s.JTI == targetJTI {
				revoked = true
				continue
			}
			kept = append(kept, s)
		}
		_ = writePrivateJSONLocked("admin_sessions.json", kept)
		if revoked {
			short := targetJTI
			if len(short) > 10 {
				short = short[:10]
			}
			appendAuditLogLocked(actor, "master_admin", "REVOKE_SESSION", short, "", ip)
		}
		privateStoreMu.Unlock()
		return jsonOut(http.StatusOK, map[string]any{"success": true, "revoked": revoked})

	case "revoke_all":
		privateStoreMu.Lock()
		var master MasterAdminRecord
		if err := readPrivateJSONLocked("master_admin.json", &master); err == nil && strings.TrimSpace(master.Username) != "" {
			if master.TokenVersion <= 0 {
				master.TokenVersion = 1
			}
			master.TokenVersion++
			master.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
			_ = writePrivateJSONLocked("master_admin.json", &master)
		}
		_ = writePrivateJSONLocked("admin_sessions.json", []AdminSessionRecord{})
		// Rotate signing key too so all previously issued tokens die immediately (PHP parity).
		_ = rotateSigningSecretLocked()
		appendAuditLogLocked(actor, "master_admin", "REVOKE_ALL_SESSIONS", "admin_sessions.json", "Cleared sessions, rotated secret & bumped token_version", ip)
		privateStoreMu.Unlock()
		return jsonOut(http.StatusOK, map[string]any{"success": true, "message": "সকল ডিভাইস থেকে লগআউট সম্পন্ন হয়েছে!"})

	case "request_delete_otp":
		curPass := strVal(body["current_password"])
		if !verifyMasterPassword(ctx, d1, claims, curPass) {
			return jsonOut(http.StatusUnauthorized, map[string]any{"success": false, "error": "বর্তমান Master পাসওয়ার্ড সঠিক নয়।"})
		}
		botTok, masterChatID, _ := getTelegram2FaConfigNative(ctx, d1)
		if botTok == "" || masterChatID == "" {
			return jsonOut(http.StatusServiceUnavailable, map[string]any{"success": false, "error": "Master Telegram 2FA কনফিগার করা নেই!"})
		}
		master := readMasterAdminFile()
		targetUser := actor
		if master != nil && strings.TrimSpace(master.Username) != "" {
			targetUser = master.Username
		}
		chID, otp, _, err := createOtpChallengeNative(OtpChallengeRecord{
			Purpose:  "delete_master",
			Username: targetUser,
			Role:     "master_admin",
		})
		if err != nil {
			return jsonOut(http.StatusInternalServerError, map[string]any{"success": false, "error": "OTP চ্যালেঞ্জ তৈরি করা যায়নি।"})
		}
		siteLabel := strings.Split(envStr("ALLOWED_SITE_URL", "Admin Panel"), ",")[0]
		if err := sendTelegramOtpNative(client, botTok, masterChatID, otp, "DELETE Master Admin ID", targetUser, ip, siteLabel); err != nil {
			return jsonOut(http.StatusBadGateway, map[string]any{"success": false, "error": err.Error()})
		}
		return jsonOut(http.StatusOK, map[string]any{"success": true, "challenge_id": chID, "message": "Master ID ডিলিটের OTP আপনার Telegram-এ পাঠানো হয়েছে।"})

	case "delete_master":
		curPass := strVal(body["current_password"])
		if !verifyMasterPassword(ctx, d1, claims, curPass) {
			return jsonOut(http.StatusUnauthorized, map[string]any{"success": false, "error": "বর্তমান Master পাসওয়ার্ড সঠিক নয়।"})
		}
		chRec, errMsg := verifyOtpChallengeNative(strVal(body["challenge_id"]), strVal(body["otp_code"]), "delete_master")
		if chRec == nil {
			return jsonOut(http.StatusUnauthorized, map[string]any{"success": false, "error": errMsg})
		}
		privateStoreMu.Lock()
		var master MasterAdminRecord
		_ = readPrivateJSONLocked("master_admin.json", &master)
		deletedUser := master.Username
		if deletedUser == "" {
			deletedUser = actor
		}
		_ = os.Remove(filepath.Join(privateDataDir(), "master_admin.json"))
		_ = writePrivateJSONLocked("admin_sessions.json", []AdminSessionRecord{})
		appendAuditLogLocked(actor, "master_admin", "MASTER_DELETED", deletedUser, "Master Admin ID deleted — 1-time bootstrap unlocked", ip)
		privateStoreMu.Unlock()
		return jsonOut(http.StatusOK, map[string]any{"success": true, "message": "Master Admin ID ডিলিট করা হয়েছে। এখন ১ বার নতুন Master Admin সেট করা যাবে।"})

	case "save_telegram":
		curPass := strVal(body["current_password"])
		if !verifyMasterPassword(ctx, d1, claims, curPass) {
			return jsonOut(http.StatusUnauthorized, map[string]any{"success": false, "error": "Current Master password is incorrect"})
		}
		privateStoreMu.Lock()
		var existing TelegramConfigRecord
		_ = readPrivateJSONLocked("telegram_config.json", &existing)
		privateStoreMu.Unlock()

		botTok := strings.TrimSpace(strVal(body["bot_token"]))
		chatID := strings.TrimSpace(strVal(body["master_chat_id"]))
		if botTok == "" {
			botTok = existing.BotToken
		}
		if chatID == "" {
			chatID = existing.MasterChatID
		}
		if botTok == "" || chatID == "" || !tgChatIDRegex.MatchString(chatID) {
			return jsonOut(http.StatusBadRequest, map[string]any{"success": false, "error": "Enter a valid Telegram Bot Token and numeric Chat ID"})
		}

		msgPayload, _ := json.Marshal(map[string]any{
			"chat_id": chatID,
			"text":    fmt.Sprintf("✅ Ranonex Admin Telegram 2FA test successful (%s)", ip),
		})
		tgURL := fmt.Sprintf("https://api.telegram.org/bot%s/sendMessage", botTok)
		tgReq, err := http.NewRequestWithContext(ctx, http.MethodPost, tgURL, bytes.NewReader(msgPayload))
		if err != nil {
			return jsonOut(http.StatusBadRequest, map[string]any{"success": false, "error": "Failed to build Telegram request"})
		}
		tgReq.Header.Set("Content-Type", "application/json")
		resp, err := client.Do(tgReq)
		if err != nil {
			return jsonOut(http.StatusBadGateway, map[string]any{"success": false, "error": "Could not reach Telegram API"})
		}
		defer resp.Body.Close()
		if resp.StatusCode >= 300 {
			return jsonOut(http.StatusBadRequest, map[string]any{"success": false, "error": "Telegram API rejected Bot Token or Chat ID"})
		}

		privateStoreMu.Lock()
		_ = writePrivateJSONLocked("telegram_config.json", TelegramConfigRecord{
			BotToken:     botTok,
			MasterChatID: chatID,
			UpdatedAt:    time.Now().UTC().Format(time.RFC3339),
		})
		appendAuditLogLocked(actor, "master_admin", "UPDATE_TELEGRAM_2FA", chatID, "Verified Telegram Bot 2FA", ip)
		privateStoreMu.Unlock()
		return jsonOut(http.StatusOK, map[string]any{"success": true, "message": "Telegram 2FA saved & test message sent!"})

	case "update_credentials":
		curPass := strVal(body["current_password"])
		if !verifyMasterPassword(ctx, d1, claims, curPass) {
			return jsonOut(http.StatusUnauthorized, map[string]any{"success": false, "error": "Current Master password is incorrect"})
		}
		master := readMasterAdminFile()
		newUser := strings.ToLower(strings.TrimSpace(strVal(body["new_username"])))
		if newUser == "" {
			if master != nil && strings.TrimSpace(master.Username) != "" {
				newUser = strings.ToLower(strings.TrimSpace(master.Username))
			} else {
				newUser = strings.ToLower(strings.TrimSpace(strVal(claims["email"])))
			}
		}
		newPass := strVal(body["new_password"])
		if newPass != "" && len(newPass) < 8 {
			return jsonOut(http.StatusBadRequest, map[string]any{"success": false, "error": "New password must be at least 8 characters"})
		}
		newPin := strings.TrimSpace(strVal(body["new_pin"]))
		clearPin, _ := body["clear_pin"].(bool)
		if !clearPin && newPin != "" {
			if !regexp.MustCompile(`^\d{4,8}$`).MatchString(newPin) {
				return jsonOut(http.StatusBadRequest, map[string]any{"success": false, "error": "Security PIN must be 4 to 8 digits"})
			}
		}

		// Persist credential/PIN updates atomically to master_admin.json (PBKDF2-SHA256)
		// to keep full parity with PHP index.php and bump token_version to invalidate old JWTs.
		hasPin := false
		if master != nil {
			if newUser != "" {
				master.Username = newUser
			}
			if newPass != "" {
				master.PasswordHash = hashSecretPbkdf2(newPass)
			}
			if clearPin {
				master.PinHash = ""
			} else if newPin != "" {
				master.PinHash = hashSecretPbkdf2(newPin)
			}
			if master.TokenVersion <= 0 {
				master.TokenVersion = 1
			}
			master.TokenVersion++
			master.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
			hasPin = strings.TrimSpace(master.PinHash) != ""
			if err := writeMasterAdminFile(master); err != nil {
				return jsonOut(http.StatusInternalServerError, map[string]any{"success": false, "error": "Failed to update Master Admin record"})
			}
		} else if d1 != nil && d1.Enabled() {
			if newPass != "" {
				_, _ = d1.Query(ctx, "INSERT OR REPLACE INTO admins (id, email, password_hash) VALUES ('master_admin', ?, ?)", []any{newUser, hashSecretPbkdf2(newPass)})
			} else if newUser != "" {
				_, _ = d1.Query(ctx, "UPDATE admins SET email = ? WHERE id = 'master_admin' OR lower(email) = ?", []any{newUser, strings.ToLower(strVal(claims["email"]))})
			}
		}

		jti := "sess_" + randomHex(8)
		exp := time.Now().Add(24 * time.Hour).UnixMilli()
		newClaims := map[string]any{
			"jti":         jti,
			"sub":         "master_admin",
			"username":    newUser,
			"email":       newUser,
			"role":        "master_admin",
			"permissions": []string{"*"},
			"exp":         exp,
		}
		if master != nil {
			newClaims["tv"] = master.TokenVersion
		}
		tok, err := SignAdminToken(newClaims, getAdminSecret())
		if err != nil {
			return jsonOut(http.StatusInternalServerError, map[string]any{"success": false, "error": "Token sign failed"})
		}
		privateStoreMu.Lock()
		_ = writePrivateJSONLocked("admin_sessions.json", []AdminSessionRecord{})
		appendAuditLogLocked(actor, "master_admin", "UPDATE_MASTER_SECURITY", newUser, "Updated Master credentials", ip)
		privateStoreMu.Unlock()
		recordAdminSession(jti, newUser, "master_admin", ip, uaLabelFromRequest(r), clientUaHashFromRequest(r), exp)

		return jsonOut(http.StatusOK, map[string]any{
			"success":    true,
			"token":      tok,
			"expires_at": exp,
			"username":   newUser,
			"has_pin":    hasPin,
			"message":    "Master Admin credentials updated!",
		})

	default:
		return jsonOut(http.StatusBadRequest, map[string]any{"success": false, "error": "Action not supported in native Go mode"})
	}
}
