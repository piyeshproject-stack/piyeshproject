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
	CreatedAt string `json:"created_at"`
	ExpiresAt int64  `json:"expires_at"`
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

func recordAdminSession(jti, sub, role, ip, ua string, expiresAt int64) {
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
		CreatedAt: time.Now().UTC().Format(time.RFC3339),
		ExpiresAt: expiresAt,
	}}, kept...)
	if len(kept) > 100 {
		kept = kept[:100]
	}
	_ = writePrivateJSONLocked("admin_sessions.json", kept)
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

func getTelegramConfigLocked() (botToken, masterChatID, source string) {
	var saved TelegramConfigRecord
	_ = readPrivateJSONLocked("telegram_config.json", &saved)
	envTok := strings.TrimSpace(os.Getenv("TELEGRAM_BOT_TOKEN"))
	envChat := strings.TrimSpace(os.Getenv("TELEGRAM_CHAT_ID"))
	if envChat == "" {
		envChat = strings.TrimSpace(os.Getenv("MASTER_TELEGRAM_CHAT_ID"))
	}
	if saved.BotToken != "" && saved.MasterChatID != "" {
		return saved.BotToken, saved.MasterChatID, "store"
	}
	if envTok != "" && envChat != "" {
		return envTok, envChat, "env"
	}
	if saved.BotToken != "" || saved.MasterChatID != "" {
		return saved.BotToken, saved.MasterChatID, "store"
	}
	if envTok != "" || envChat != "" {
		return envTok, envChat, "env"
	}
	return "", "", "none"
}

func verifyMasterPassword(ctx context.Context, d1 *D1Client, claims map[string]any, curPass string) bool {
	if curPass == "" {
		return false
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
		privateStoreMu.Lock()
		botTok, chatID, src := getTelegramConfigLocked()
		privateStoreMu.Unlock()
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
		return jsonOut(http.StatusOK, map[string]any{
			"success": true,
			"data": map[string]any{
				"username":      username,
				"has_pin":       false,
				"token_version": 1,
				"updated_at":    nil,
				"telegram": map[string]any{
					"configured":         botTok != "" && chatID != "",
					"has_bot_token":      botTok != "",
					"master_chat_masked": masked,
					"env_locked":         false,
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
		_ = writePrivateJSONLocked("admin_sessions.json", []AdminSessionRecord{})
		appendAuditLogLocked(actor, "master_admin", "REVOKE_ALL_SESSIONS", "admin_sessions.json", "Cleared active sessions", ip)
		privateStoreMu.Unlock()
		return jsonOut(http.StatusOK, map[string]any{"success": true, "message": "All devices signed out"})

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
		newUser := strings.ToLower(strings.TrimSpace(strVal(body["new_username"])))
		if newUser == "" {
			newUser = strings.ToLower(strings.TrimSpace(strVal(claims["email"])))
		}
		newPass := strVal(body["new_password"])
		if newPass != "" && len(newPass) < 8 {
			return jsonOut(http.StatusBadRequest, map[string]any{"success": false, "error": "New password must be at least 8 characters"})
		}

		if d1 != nil && d1.Enabled() {
			if newPass != "" {
				_, _ = d1.Query(ctx, "INSERT OR REPLACE INTO admins (id, email, password_hash) VALUES ('master_admin', ?, ?)", []any{newUser, newPass})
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
		tok, err := SignAdminToken(newClaims, getAdminSecret())
		if err != nil {
			return jsonOut(http.StatusInternalServerError, map[string]any{"success": false, "error": "Token sign failed"})
		}
		privateStoreMu.Lock()
		_ = writePrivateJSONLocked("admin_sessions.json", []AdminSessionRecord{})
		appendAuditLogLocked(actor, "master_admin", "UPDATE_MASTER_SECURITY", newUser, "Updated Master credentials", ip)
		privateStoreMu.Unlock()
		recordAdminSession(jti, newUser, "master_admin", ip, uaLabelFromRequest(r), exp)

		return jsonOut(http.StatusOK, map[string]any{
			"success":    true,
			"token":      tok,
			"expires_at": exp,
			"username":   newUser,
			"has_pin":    false,
			"message":    "Master Admin credentials updated!",
		})

	default:
		return jsonOut(http.StatusBadRequest, map[string]any{"success": false, "error": "Action not supported in native Go mode"})
	}
}
