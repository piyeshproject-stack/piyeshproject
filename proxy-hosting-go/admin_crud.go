package main

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"sync"
)

// Native Go + D1 handlers for Admin Panel & Storefront CRUD routes so AlwaysData
// deployments running without UPSTREAM_PHP_URL never return 503 UPSTREAM_PHP_URL not configured.

var (
	settingsMigOnce sync.Once
	productsMigOnce sync.Once
	ordersMigOnce   sync.Once
	brandsMigOnce   sync.Once
)

func jsonFieldStr(v any, fallback string) string {
	if v == nil {
		return fallback
	}
	if s, ok := v.(string); ok {
		return s
	}
	b, err := json.Marshal(v)
	if err != nil {
		return fallback
	}
	return string(b)
}

func boolToInt(v any) int {
	switch t := v.(type) {
	case bool:
		if t {
			return 1
		}
		return 0
	case float64:
		if t != 0 {
			return 1
		}
		return 0
	case int:
		if t != 0 {
			return 1
		}
		return 0
	case string:
		s := strings.ToLower(strings.TrimSpace(t))
		if s == "1" || s == "true" || s == "yes" || s == "on" {
			return 1
		}
		return 0
	default:
		return 0
	}
}

func ensureSettingsColumns(ctx context.Context, d1 *D1Client) {
	settingsMigOnce.Do(func() {
		cols := []string{
			`seo_title TEXT DEFAULT ""`,
			`seo_description TEXT DEFAULT ""`,
			`seo_keywords TEXT DEFAULT ""`,
			`seo_og_image TEXT DEFAULT ""`,
			`google_site_verification TEXT DEFAULT ""`,
			`site_url TEXT DEFAULT ""`,
			`ai_config TEXT DEFAULT ""`,
			`web3_wallet_address TEXT DEFAULT ""`,
			`custom_payment_methods TEXT DEFAULT "[]"`,
		}
		for _, col := range cols {
			_, _ = d1.Query(ctx, "ALTER TABLE settings ADD COLUMN "+col, nil)
		}
	})
}

func ensureProductsColumns(ctx context.Context, d1 *D1Client) {
	productsMigOnce.Do(func() {
		cols := []string{
			`cost_price REAL DEFAULT 0`,
			`flash_sale_end TEXT DEFAULT NULL`,
			`video_url TEXT DEFAULT ""`,
			`video_type TEXT DEFAULT "auto"`,
			`model_3d_url TEXT DEFAULT ""`,
			`model_3d_ios_url TEXT DEFAULT ""`,
			`sku TEXT DEFAULT NULL`,
			`size_guide TEXT DEFAULT NULL`,
			`is_add_once INTEGER DEFAULT 0`,
			`tags TEXT DEFAULT ""`,
			`seo_keywords TEXT DEFAULT ""`,
			`seo_title TEXT DEFAULT ""`,
			`seo_description TEXT DEFAULT ""`,
			`slug TEXT DEFAULT ""`,
			`brand_id TEXT DEFAULT NULL`,
			`show_on_main INTEGER DEFAULT 0`,
		}
		for _, col := range cols {
			_, _ = d1.Query(ctx, "ALTER TABLE products ADD COLUMN "+col, nil)
		}
	})
}

func ensureOrdersColumns(ctx context.Context, d1 *D1Client) {
	ordersMigOnce.Do(func() {
		cols := []string{
			`courier_name TEXT`,
			`tracking_number TEXT`,
			`tracking_url TEXT`,
			`admin_note TEXT`,
			`cancel_reason TEXT`,
			`advance_payable REAL DEFAULT 0`,
			`payment_trx_id TEXT`,
		}
		for _, col := range cols {
			_, _ = d1.Query(ctx, "ALTER TABLE orders ADD COLUMN "+col, nil)
		}
	})
}

func ensureBrandsTable(ctx context.Context, d1 *D1Client) {
	brandsMigOnce.Do(func() {
		_, _ = d1.Query(ctx, `
			CREATE TABLE IF NOT EXISTS brands (
				id TEXT PRIMARY KEY,
				slug TEXT NOT NULL UNIQUE,
				name TEXT NOT NULL,
				tagline TEXT DEFAULT '',
				logo_url TEXT DEFAULT '',
				favicon_url TEXT DEFAULT '',
				theme_colors TEXT DEFAULT '{}',
				seo_title TEXT DEFAULT '',
				seo_description TEXT DEFAULT '',
				seo_keywords TEXT DEFAULT '',
				seo_og_image TEXT DEFAULT '',
				footer_text TEXT DEFAULT '',
				settings_override TEXT DEFAULT '{}',
				is_active INTEGER DEFAULT 1,
				sort_order INTEGER DEFAULT 0,
				created_at TEXT DEFAULT CURRENT_TIMESTAMP
			)
		`, nil)
		// Self-heal older D1 `brands` tables that may be missing newer columns
		for _, col := range []string{
			"slug TEXT DEFAULT ''",
			"name TEXT DEFAULT ''",
			"tagline TEXT DEFAULT ''",
			"logo_url TEXT DEFAULT ''",
			"favicon_url TEXT DEFAULT ''",
			"theme_colors TEXT DEFAULT '{}'",
			"seo_title TEXT DEFAULT ''",
			"seo_description TEXT DEFAULT ''",
			"seo_keywords TEXT DEFAULT ''",
			"seo_og_image TEXT DEFAULT ''",
			"footer_text TEXT DEFAULT ''",
			"settings_override TEXT DEFAULT '{}'",
			"is_active INTEGER DEFAULT 1",
			"sort_order INTEGER DEFAULT 0",
			"created_at TEXT DEFAULT CURRENT_TIMESTAMP",
		} {
			_, _ = d1.Query(ctx, "ALTER TABLE brands ADD COLUMN "+col, nil)
		}
	})
}

var settingsAllowedCols = []string{
	"store_name", "logo_url", "favicon_url", "footer_text", "whatsapp_number",
	"facebook_url", "instagram_url", "youtube_url", "bkash_number", "nagad_number",
	"binance_manual_uid", "gateway_api_key", "gateway_api_key_v2", "gateway_version",
	"allow_cod", "enable_fun_checkbox", "allow_whatsapp_order", "allow_msg_order",
	"advance_amount", "advance_method", "telegram_main_bot", "telegram_main_chats",
	"telegram_draft_bot", "telegram_draft_chat", "messaging_apps", "allow_pickup",
	"store_address", "store_map_link", "pickup_bot_token", "pickup_chat_id",
	"binance_pay_uid", "binance_proxy_url", "binance_api_key", "binance_api_secret",
	"web3_wallet_address", "usd_to_bdt_rate", "verify_mode", "supabase_edge_url",
	"hf_api_url", "crypto_coins", "custom_payment_methods", "review_imgbb_key",
	"seo_title", "seo_description", "seo_keywords", "seo_og_image",
	"google_site_verification", "site_url", "ai_config",
}

var settingsBoolCols = map[string]bool{
	"allow_cod":            true,
	"enable_fun_checkbox":  true,
	"allow_whatsapp_order": true,
	"allow_msg_order":      true,
	"allow_pickup":         true,
}

var settingsJSONCols = map[string]string{
	"telegram_main_chats":    "[]",
	"messaging_apps":         "[]",
	"crypto_coins":           "[]",
	"custom_payment_methods": "[]",
	"ai_config":              "{}",
}

// HandleUpdateSettingsNative serves POST /update-settings directly against D1.
func HandleUpdateSettingsNative(ctx context.Context, d1 *D1Client, r *http.Request, bodyBytes []byte) (int, string, []byte) {
	var body map[string]any
	if err := json.Unmarshal(bodyBytes, &body); err != nil {
		return jsonOut(http.StatusBadRequest, map[string]any{"success": false, "error": "Invalid JSON"})
	}
	if VerifyAdminHTTPRequest(r, body) == nil {
		return jsonOut(http.StatusUnauthorized, map[string]any{"success": false, "error": "Unauthorized"})
	}
	ensureSettingsColumns(ctx, d1)
	_, _ = d1.Query(ctx, "INSERT OR IGNORE INTO settings (id) VALUES (1)", nil)

	sets := make([]string, 0, len(settingsAllowedCols))
	params := make([]any, 0, len(settingsAllowedCols))
	for _, col := range settingsAllowedCols {
		raw, exists := body[col]
		if !exists {
			continue
		}
		var val any
		switch {
		case settingsBoolCols[col]:
			val = boolToInt(raw)
		case col == "site_url":
			s := strings.TrimRight(strings.TrimSpace(strVal(raw)), "/")
			if s != "" && !strings.HasPrefix(strings.ToLower(s), "http") {
				s = "https://" + s
			}
			val = s
		case col == "web3_wallet_address":
			val = strings.TrimSpace(strVal(raw))
		default:
			if def, isJSON := settingsJSONCols[col]; isJSON {
				val = jsonFieldStr(raw, def)
			} else {
				val = raw
			}
		}
		sets = append(sets, col+" = ?")
		params = append(params, val)
	}
	if len(sets) == 0 {
		return jsonOut(http.StatusOK, map[string]any{"success": true, "source": "go_d1"})
	}
	sql := "UPDATE settings SET " + strings.Join(sets, ", ") + " WHERE id = 1"
	if _, err := d1.Query(ctx, sql, params); err != nil {
		return jsonOut(http.StatusInternalServerError, map[string]any{"success": false, "error": err.Error()})
	}
	return jsonOut(http.StatusOK, map[string]any{"success": true, "source": "go_d1"})
}

func nullableStr(v any) any {
	s := strings.TrimSpace(strVal(v))
	if s == "" {
		return nil
	}
	return s
}

func syncProductCategories(ctx context.Context, d1 *D1Client, productID string, rawCats any) {
	catSlice, ok := rawCats.([]any)
	if !ok {
		return
	}
	_, _ = d1.Query(ctx, "DELETE FROM product_categories WHERE product_id = ?", []any{productID})
	for _, rc := range catSlice {
		cid := strings.TrimSpace(strVal(rc))
		if cid == "" {
			continue
		}
		_, _ = d1.Query(ctx, "INSERT OR IGNORE INTO product_categories (product_id, category_id) VALUES (?, ?)", []any{productID, cid})
	}
}

// HandleAddProductNative serves POST /add-product directly against D1.
func HandleAddProductNative(ctx context.Context, d1 *D1Client, r *http.Request, bodyBytes []byte) (int, string, []byte) {
	var body map[string]any
	if err := json.Unmarshal(bodyBytes, &body); err != nil {
		return jsonOut(http.StatusBadRequest, map[string]any{"success": false, "error": "Invalid JSON"})
	}
	if VerifyAdminHTTPRequest(r, body) == nil {
		return jsonOut(http.StatusUnauthorized, map[string]any{"success": false, "error": "Unauthorized"})
	}
	ensureProductsColumns(ctx, d1)

	name := strings.TrimSpace(strVal(body["name"]))
	if name == "" {
		return jsonOut(http.StatusBadRequest, map[string]any{"success": false, "error": "Product name is required"})
	}
	prodID := strings.TrimSpace(strVal(body["id"]))
	if prodID == "" {
		prodID = "prod_" + randomHex(6)
	}
	brandID := nullableStr(body["brand_id"])
	showOnMain := 0
	if brandID != nil && boolToInt(body["show_on_main"]) == 1 {
		showOnMain = 1
	}
	var sizeGuide any
	if rawSG, ok := body["size_guide"]; ok && rawSG != nil {
		sgStr := strings.TrimSpace(jsonFieldStr(rawSG, ""))
		if sgStr != "" {
			sizeGuide = sgStr
		}
	}
	isActive := 1
	if _, ok := body["is_active"]; ok {
		isActive = boolToInt(body["is_active"])
	}

	sql := `INSERT INTO products (
		id, name, description, base_price, cost_price, flash_sale_price, flash_sale_end,
		gallery_images, video_url, video_type, model_3d_url, model_3d_ios_url, sku, variants, size_guide,
		is_active, is_featured, is_add_once,
		tags, seo_keywords, seo_title, seo_description, slug,
		brand_id, show_on_main, created_at
	) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`
	params := []any{
		prodID,
		name,
		strVal(body["description"]),
		numVal(body["base_price"]),
		numVal(body["cost_price"]),
		numVal(body["flash_sale_price"]),
		nullableStr(body["flash_sale_end"]),
		jsonFieldStr(body["gallery_images"], "[]"),
		strVal(body["video_url"]),
		defaultStr(strVal(body["video_type"]), "auto"),
		strVal(body["model_3d_url"]),
		strVal(body["model_3d_ios_url"]),
		nullableStr(body["sku"]),
		jsonFieldStr(body["variants"], "[]"),
		sizeGuide,
		isActive,
		boolToInt(body["is_featured"]),
		boolToInt(body["is_add_once"]),
		strVal(body["tags"]),
		strVal(body["seo_keywords"]),
		strVal(body["seo_title"]),
		strVal(body["seo_description"]),
		strVal(body["slug"]),
		brandID,
		showOnMain,
	}
	if _, err := d1.Query(ctx, sql, params); err != nil {
		return jsonOut(http.StatusInternalServerError, map[string]any{"success": false, "error": err.Error()})
	}
	if rawCats, ok := body["category_ids"]; ok {
		syncProductCategories(ctx, d1, prodID, rawCats)
	}
	return jsonOut(http.StatusOK, map[string]any{"success": true, "id": prodID, "source": "go_d1"})
}

func defaultStr(s, def string) string {
	if strings.TrimSpace(s) == "" {
		return def
	}
	return s
}

// HandleUpdateProductNative serves POST /update-product directly against D1.
func HandleUpdateProductNative(ctx context.Context, d1 *D1Client, r *http.Request, bodyBytes []byte) (int, string, []byte) {
	var body map[string]any
	if err := json.Unmarshal(bodyBytes, &body); err != nil {
		return jsonOut(http.StatusBadRequest, map[string]any{"success": false, "error": "Invalid JSON"})
	}
	if VerifyAdminHTTPRequest(r, body) == nil {
		return jsonOut(http.StatusUnauthorized, map[string]any{"success": false, "error": "Unauthorized"})
	}
	prodID := strings.TrimSpace(strVal(body["id"]))
	if prodID == "" {
		return jsonOut(http.StatusBadRequest, map[string]any{"success": false, "error": "Product ID is required"})
	}
	ensureProductsColumns(ctx, d1)

	brandID := nullableStr(body["brand_id"])
	showOnMain := 0
	if brandID != nil && boolToInt(body["show_on_main"]) == 1 {
		showOnMain = 1
	}
	var sizeGuide any
	if rawSG, ok := body["size_guide"]; ok && rawSG != nil {
		sgStr := strings.TrimSpace(jsonFieldStr(rawSG, ""))
		if sgStr != "" {
			sizeGuide = sgStr
		}
	}

	sql := `UPDATE products SET
		name = ?, description = ?, base_price = ?, cost_price = ?, flash_sale_price = ?, flash_sale_end = ?,
		gallery_images = ?, video_url = ?, video_type = ?, model_3d_url = ?, model_3d_ios_url = ?, sku = ?, variants = ?, size_guide = ?,
		is_active = ?, is_featured = ?, is_add_once = ?,
		tags = ?, seo_keywords = ?, seo_title = ?, seo_description = ?, slug = ?,
		brand_id = ?, show_on_main = ?
		WHERE id = ?`
	params := []any{
		strings.TrimSpace(strVal(body["name"])),
		strVal(body["description"]),
		numVal(body["base_price"]),
		numVal(body["cost_price"]),
		numVal(body["flash_sale_price"]),
		nullableStr(body["flash_sale_end"]),
		jsonFieldStr(body["gallery_images"], "[]"),
		strVal(body["video_url"]),
		defaultStr(strVal(body["video_type"]), "auto"),
		strVal(body["model_3d_url"]),
		strVal(body["model_3d_ios_url"]),
		nullableStr(body["sku"]),
		jsonFieldStr(body["variants"], "[]"),
		sizeGuide,
		boolToInt(body["is_active"]),
		boolToInt(body["is_featured"]),
		boolToInt(body["is_add_once"]),
		strVal(body["tags"]),
		strVal(body["seo_keywords"]),
		strVal(body["seo_title"]),
		strVal(body["seo_description"]),
		strVal(body["slug"]),
		brandID,
		showOnMain,
		prodID,
	}
	if _, err := d1.Query(ctx, sql, params); err != nil {
		return jsonOut(http.StatusInternalServerError, map[string]any{"success": false, "error": err.Error()})
	}
	if rawCats, ok := body["category_ids"]; ok {
		syncProductCategories(ctx, d1, prodID, rawCats)
	}
	return jsonOut(http.StatusOK, map[string]any{"success": true, "id": prodID, "source": "go_d1"})
}

// HandleDeleteProductNative serves POST /delete-product directly against D1.
func HandleDeleteProductNative(ctx context.Context, d1 *D1Client, r *http.Request, bodyBytes []byte) (int, string, []byte) {
	var body map[string]any
	if err := json.Unmarshal(bodyBytes, &body); err != nil {
		return jsonOut(http.StatusBadRequest, map[string]any{"success": false, "error": "Invalid JSON"})
	}
	if VerifyAdminHTTPRequest(r, body) == nil {
		return jsonOut(http.StatusUnauthorized, map[string]any{"success": false, "error": "Unauthorized"})
	}
	prodID := strings.TrimSpace(strVal(body["id"]))
	if prodID == "" {
		return jsonOut(http.StatusBadRequest, map[string]any{"success": false, "error": "Product ID is required"})
	}
	_, _ = d1.Query(ctx, "DELETE FROM product_categories WHERE product_id = ?", []any{prodID})
	if _, err := d1.Query(ctx, "DELETE FROM products WHERE id = ?", []any{prodID}); err != nil {
		return jsonOut(http.StatusInternalServerError, map[string]any{"success": false, "error": err.Error()})
	}
	return jsonOut(http.StatusOK, map[string]any{"success": true, "source": "go_d1"})
}

var orderAllowedCols = []string{
	"status", "payment_status", "advance_payable", "payment_trx_id",
	"courier_name", "tracking_number", "tracking_url", "admin_note", "cancel_reason",
}

// HandleUpdateOrderNative serves POST /update-order directly against D1.
func HandleUpdateOrderNative(ctx context.Context, d1 *D1Client, r *http.Request, bodyBytes []byte) (int, string, []byte) {
	var body map[string]any
	if err := json.Unmarshal(bodyBytes, &body); err != nil {
		return jsonOut(http.StatusBadRequest, map[string]any{"success": false, "error": "Invalid JSON"})
	}
	if VerifyAdminHTTPRequest(r, body) == nil {
		return jsonOut(http.StatusUnauthorized, map[string]any{"success": false, "error": "Unauthorized"})
	}
	orderID := strings.TrimSpace(strVal(body["id"]))
	if orderID == "" {
		return jsonOut(http.StatusBadRequest, map[string]any{"success": false, "error": "Order ID is required"})
	}
	ensureOrdersColumns(ctx, d1)

	src := body
	if up, ok := body["upData"].(map[string]any); ok && len(up) > 0 {
		src = up
	}
	sets := make([]string, 0, len(orderAllowedCols))
	params := make([]any, 0, len(orderAllowedCols)+1)
	for _, col := range orderAllowedCols {
		if val, exists := src[col]; exists {
			sets = append(sets, col+" = ?")
			params = append(params, val)
		}
	}
	if len(sets) == 0 {
		return jsonOut(http.StatusOK, map[string]any{"success": true, "source": "go_d1"})
	}
	params = append(params, orderID)
	sql := "UPDATE orders SET " + strings.Join(sets, ", ") + " WHERE id = ?"
	if _, err := d1.Query(ctx, sql, params); err != nil {
		return jsonOut(http.StatusInternalServerError, map[string]any{"success": false, "error": err.Error()})
	}
	return jsonOut(http.StatusOK, map[string]any{"success": true, "source": "go_d1"})
}

// HandleDeleteOrderNative serves POST /delete-order directly against D1.
func HandleDeleteOrderNative(ctx context.Context, d1 *D1Client, r *http.Request, bodyBytes []byte) (int, string, []byte) {
	var body map[string]any
	if err := json.Unmarshal(bodyBytes, &body); err != nil {
		return jsonOut(http.StatusBadRequest, map[string]any{"success": false, "error": "Invalid JSON"})
	}
	if VerifyAdminHTTPRequest(r, body) == nil {
		return jsonOut(http.StatusUnauthorized, map[string]any{"success": false, "error": "Unauthorized"})
	}
	orderID := strings.TrimSpace(strVal(body["id"]))
	if orderID == "" {
		return jsonOut(http.StatusBadRequest, map[string]any{"success": false, "error": "Order ID is required"})
	}
	if _, err := d1.Query(ctx, "DELETE FROM orders WHERE id = ?", []any{orderID}); err != nil {
		return jsonOut(http.StatusInternalServerError, map[string]any{"success": false, "error": err.Error()})
	}
	return jsonOut(http.StatusOK, map[string]any{"success": true, "source": "go_d1"})
}

// HandleBrandsNative serves GET (public active list) and POST (admin list/save/delete) /brands.
func HandleBrandsNative(ctx context.Context, d1 *D1Client, r *http.Request, bodyBytes []byte) (int, string, []byte) {
	ensureBrandsTable(ctx, d1)

	if r.Method == http.MethodGet {
		rows, err := d1.Query(ctx, "SELECT * FROM brands WHERE is_active = 1 ORDER BY sort_order ASC, name ASC", nil)
		if err != nil {
			return jsonOut(http.StatusInternalServerError, map[string]any{"success": false, "error": err.Error()})
		}
		if rows == nil {
			rows = []map[string]any{}
		}
		return jsonOut(http.StatusOK, map[string]any{"success": true, "brands": rows, "source": "go_d1"})
	}

	var body map[string]any
	if len(bodyBytes) > 0 {
		_ = json.Unmarshal(bodyBytes, &body)
	}
	if VerifyAdminHTTPRequest(r, body) == nil {
		return jsonOut(http.StatusUnauthorized, map[string]any{"success": false, "error": "Unauthorized"})
	}

	action := strings.ToLower(strings.TrimSpace(strVal(body["action"])))
	if action == "" {
		action = "save"
	}

	switch action {
	case "list":
		rows, err := d1.Query(ctx, "SELECT * FROM brands ORDER BY sort_order ASC, name ASC", nil)
		if err != nil {
			return jsonOut(http.StatusInternalServerError, map[string]any{"success": false, "error": err.Error()})
		}
		if rows == nil {
			rows = []map[string]any{}
		}
		return jsonOut(http.StatusOK, map[string]any{"success": true, "brands": rows, "source": "go_d1"})

	case "delete":
		brandID := strings.TrimSpace(strVal(body["id"]))
		if brandID == "" {
			return jsonOut(http.StatusBadRequest, map[string]any{"success": false, "error": "Brand ID is required"})
		}
		_, _ = d1.Query(ctx, "UPDATE products SET brand_id = NULL WHERE brand_id = ?", []any{brandID})
		_, _ = d1.Query(ctx, "UPDATE categories SET brand_id = NULL WHERE brand_id = ?", []any{brandID})
		if _, err := d1.Query(ctx, "DELETE FROM brands WHERE id = ?", []any{brandID}); err != nil {
			return jsonOut(http.StatusInternalServerError, map[string]any{"success": false, "error": err.Error()})
		}
		return jsonOut(http.StatusOK, map[string]any{"success": true, "source": "go_d1"})

	case "check_slug":
		slug := strings.ToLower(strings.TrimSpace(strVal(body["slug"])))
		excludeID := strings.TrimSpace(strVal(body["exclude_id"]))
		if slug == "" {
			return jsonOut(http.StatusOK, map[string]any{"success": true, "valid": false, "available": false, "reason": "Slug is required"})
		}
		rows, _ := d1.Query(ctx, "SELECT id FROM brands WHERE lower(slug) = ? LIMIT 1", []any{slug})
		if len(rows) > 0 && strings.TrimSpace(strVal(rows[0]["id"])) != excludeID {
			return jsonOut(http.StatusOK, map[string]any{"success": true, "valid": false, "available": false, "reason": "Slug already in use"})
		}
		return jsonOut(http.StatusOK, map[string]any{"success": true, "valid": true, "available": true, "slug": slug})

	case "save":
		name := strings.TrimSpace(strVal(body["name"]))
		slug := strings.ToLower(strings.TrimSpace(strVal(body["slug"])))
		if name == "" || slug == "" {
			return jsonOut(http.StatusBadRequest, map[string]any{"success": false, "error": "Brand name and slug are required"})
		}
		brandID := strings.TrimSpace(strVal(body["id"]))
		if brandID == "" {
			brandID = "brand_" + randomHex(5)
		}
		isActive := 1
		if _, ok := body["is_active"]; ok {
			isActive = boolToInt(body["is_active"])
		}
		// Pack social/contact overrides into settings_override JSON to match the real D1 brands schema
		ovObj := map[string]any{}
		if rawOv, ok := body["settings_override"].(map[string]any); ok {
			for k, v := range rawOv {
				ovObj[k] = v
			}
		} else if rawOvStr := strings.TrimSpace(strVal(body["settings_override"])); strings.HasPrefix(rawOvStr, "{") {
			_ = json.Unmarshal([]byte(rawOvStr), &ovObj)
		}
		for _, k := range []string{"whatsapp_number", "facebook_url", "instagram_url", "youtube_url", "tiktok_url", "support_email"} {
			if v, ok := body[k]; ok {
				ovObj[k] = v
			}
		}
		settingsOverrideBytes, _ := json.Marshal(ovObj)

		sql := `INSERT OR REPLACE INTO brands (
			id, slug, name, tagline, logo_url, favicon_url, theme_colors,
			seo_title, seo_description, seo_keywords, seo_og_image, footer_text,
			settings_override, is_active, sort_order
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
		params := []any{
			brandID,
			slug,
			name,
			strVal(body["tagline"]),
			strVal(body["logo_url"]),
			strVal(body["favicon_url"]),
			jsonFieldStr(body["theme_colors"], "{}"),
			strVal(body["seo_title"]),
			strVal(body["seo_description"]),
			strVal(body["seo_keywords"]),
			strVal(body["seo_og_image"]),
			strVal(body["footer_text"]),
			string(settingsOverrideBytes),
			isActive,
			int(numVal(body["sort_order"])),
		}
		if _, err := d1.Query(ctx, sql, params); err != nil {
			return jsonOut(http.StatusInternalServerError, map[string]any{"success": false, "error": err.Error()})
		}
		return jsonOut(http.StatusOK, map[string]any{
			"success": true,
			"source":  "go_d1",
			"brand": map[string]any{
				"id":   brandID,
				"slug": slug,
				"name": name,
			},
		})

	default:
		return jsonOut(http.StatusBadRequest, map[string]any{"success": false, "error": "Unsupported brand action"})
	}
}
