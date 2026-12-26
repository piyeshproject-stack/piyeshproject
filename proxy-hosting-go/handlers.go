package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"regexp"
	"strings"
	"sync"
	"time"
)

func strVal(v any) string {
	if v == nil {
		return ""
	}
	s := fmt.Sprint(v)
	if s == "<nil>" {
		return ""
	}
	return s
}

func numVal(v any) float64 {
	if v == nil {
		return 0
	}
	switch t := v.(type) {
	case float64:
		return t
	case int:
		return float64(t)
	case int64:
		return float64(t)
	case string:
		var f float64
		_, _ = fmt.Sscanf(strings.TrimSpace(t), "%f", &f)
		return f
	default:
		return 0
	}
}

func jsonStringOrRaw(v any, def string) string {
	if v == nil {
		return def
	}
	if s, ok := v.(string); ok {
		return s
	}
	b, err := json.Marshal(v)
	if err != nil {
		return def
	}
	return string(b)
}

// NormalizePaymentStatus implements COD Verified vs Paid Pending flow identically across Go & CF Functions.
func NormalizePaymentStatus(method string, advance float64, trxID, sender, proof, reqPayStatus, reqOrderStatus string) (string, string) {
	mLow := strings.ToLower(method)
	hasManualProof := strings.TrimSpace(trxID) != "" || strings.TrimSpace(sender) != "" || strings.TrimSpace(proof) != ""
	isPureCOD := strings.Contains(mLow, "cod") && !strings.Contains(mLow, "hybrid") && advance <= 0 && !hasManualProof
	if isPureCOD {
		st := strings.TrimSpace(reqOrderStatus)
		if st == "" {
			st = "Pending"
		}
		return "COD Verified", st
	}
	if strings.EqualFold(strings.TrimSpace(reqPayStatus), "Paid") {
		st := strings.TrimSpace(reqOrderStatus)
		if st == "" {
			st = "Pending"
		}
		return "Paid", st
	}
	return "Paid Pending", "Pending"
}

var (
	reOrderTable  = regexp.MustCompile(`(?i)\bFROM\s+orders\b`)
	reWhereClause = regexp.MustCompile(`(?i)\bWHERE\b`)
	reUnion       = regexp.MustCompile(`(?i)\bUNION\b`)
	reSensitive   = regexp.MustCompile(`(?i)\b(admins|settings|promos|devtools|verified_payments|audit_logs|sqlite_master|sqlite_schema)\b`)
)

// IsSafePublicOrderLookup validates unauthenticated /d1-query calls so attackers cannot dump tables.
func IsSafePublicOrderLookup(sqlStr string, params []any) bool {
	clean := strings.TrimSpace(sqlStr)
	clean = strings.TrimRight(clean, "; \t\r\n")
	if clean == "" || strings.Contains(clean, ";") {
		return false
	}
	if !strings.HasPrefix(strings.ToUpper(clean), "SELECT") {
		return false
	}
	if reUnion.MatchString(clean) || reSensitive.MatchString(clean) {
		return false
	}
	if !reOrderTable.MatchString(clean) || !reWhereClause.MatchString(clean) {
		return false
	}
	return len(params) >= 1
}

func HandleCheckoutDataNative(ctx context.Context, d1 *D1Client, brandSlug string) (int, string, []byte, error) {
	var (
		wg           sync.WaitGroup
		brands       []map[string]any
		settingsRows []map[string]any
		zones        []map[string]any
		addons       []map[string]any
		promos       []map[string]any
		prodCats     []map[string]any
		addOnce      []map[string]any
		mainErr      error
	)

	wg.Add(6)
	go func() {
		defer wg.Done()
		var err error
		brands, err = d1.Query(ctx, "SELECT * FROM brands WHERE is_active = 1 ORDER BY sort_order ASC, created_at ASC", nil)
		if err != nil && mainErr == nil {
			mainErr = err
		}
	}()
	go func() {
		defer wg.Done()
		var err error
		settingsRows, err = d1.Query(ctx, "SELECT * FROM settings WHERE id = 1 LIMIT 1", nil)
		if err != nil && mainErr == nil {
			mainErr = err
		}
	}()
	go func() {
		defer wg.Done()
		zones, _ = d1.Query(ctx, "SELECT * FROM delivery_zones", nil)
	}()
	go func() {
		defer wg.Done()
		addons, _ = d1.Query(ctx, "SELECT * FROM addons WHERE is_active = 1 ORDER BY created_at", nil)
	}()
	go func() {
		defer wg.Done()
		promos, _ = d1.Query(ctx, "SELECT * FROM promos WHERE is_active = 1 AND LOWER(COALESCE(type, 'public')) = 'public' AND COALESCE(is_repeated_config, 0) = 0 LIMIT 200", nil)
	}()
	go func() {
		defer wg.Done()
		prodCats, _ = d1.Query(ctx, "SELECT product_id, category_id FROM product_categories", nil)
	}()
	wg.Wait()

	if mainErr != nil {
		return http.StatusBadGateway, "application/json", nil, mainErr
	}

	var activeBrand map[string]any
	bsLower := strings.ToLower(strings.TrimSpace(brandSlug))
	for _, b := range brands {
		if bsLower != "" && (strings.ToLower(strVal(b["slug"])) == bsLower || strings.ToLower(strVal(b["id"])) == bsLower) {
			activeBrand = b
			break
		}
	}

	if activeBrand != nil {
		addOnce, _ = d1.Query(ctx, "SELECT id,name,base_price,flash_sale_price,gallery_images,variants,brand_id FROM products WHERE is_add_once = 1 AND is_active = 1 AND brand_id = ?", []any{activeBrand["id"]})
	} else {
		addOnce, _ = d1.Query(ctx, "SELECT id,name,base_price,flash_sale_price,gallery_images,variants,brand_id FROM products WHERE is_add_once = 1 AND is_active = 1 AND (brand_id IS NULL OR brand_id = '' OR COALESCE(show_on_main,0) = 1)", nil)
	}

	mergedSettings := map[string]any{}
	if len(settingsRows) > 0 {
		for k, v := range settingsRows[0] {
			mergedSettings[k] = v
		}
	}
	if activeBrand != nil {
		for _, k := range []string{"tagline", "logo_url", "favicon_url", "footer_text", "support_phone", "whatsapp_number", "facebook_url", "instagram_url", "youtube_url"} {
			if val := strVal(activeBrand[k]); val != "" {
				mergedSettings[k] = val
			}
		}
		if nm := strVal(activeBrand["name"]); nm != "" {
			mergedSettings["store_name"] = nm
		}
		if so := strVal(activeBrand["settings_override"]); so != "" {
			var ov map[string]any
			if json.Unmarshal([]byte(so), &ov) == nil {
				for k, v := range ov {
					if strVal(v) != "" {
						mergedSettings[k] = v
					}
				}
			}
		}
	}

	merchantWallet := strings.TrimSpace(strVal(mergedSettings["web3_wallet_address"]))
	if merchantWallet == "" {
		merchantWallet = strings.TrimSpace(os.Getenv("MERCHANT_WALLET"))
	}
	usdtContract := strings.TrimSpace(os.Getenv("USDT_CONTRACT"))
	if usdtContract == "" {
		usdtContract = "0x55d398326f99059fF775485246999027B3197955"
	}
	usdtDecimals := envInt("USDT_DECIMALS", 18)

	out, err := json.Marshal(map[string]any{
		"success":      true,
		"source":       "go_d1_proxy",
		"proxy_engine": "Ranonex-Go-Native-D1",
		"data": map[string]any{
			"settings":           mergedSettings,
			"brand":              activeBrand,
			"brands":             brands,
			"zones":              zones,
			"addons":             addons,
			"promos":             promos,
			"add_once":           addOnce,
			"product_categories": prodCats,
			"web3_config": map[string]any{
				"reown_project_id": strings.TrimSpace(os.Getenv("REOWN_PROJECT_ID")),
				"merchant_wallet":  merchantWallet,
				"usdt_contract":    usdtContract,
				"usdt_decimals":    usdtDecimals,
				"chain_id":         56,
			},
		},
	})
	return http.StatusOK, "application/json; charset=utf-8", out, err
}

const (
	aiVoucherB36      = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
	minAiSubtotalBDT  = 800.0
	defaultMaxAiDisc  = 50
)

func normalizeBdPhoneGo(raw string) string {
	var b strings.Builder
	for _, r := range raw {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	d := b.String()
	if len(d) == 13 && strings.HasPrefix(d, "880") {
		d = d[2:]
	} else if len(d) == 10 && strings.HasPrefix(d, "1") {
		d = "0" + d
	}
	return d
}

// decodeAiBargainCode decodes the systematic 8-char checksummed AI voucher (RX + s1s2 + e1e2 + c1c2)
// and also accepts legacy RXAI<amount> codes.
func decodeAiBargainCode(raw string) (int, bool) {
	c := strings.ToUpper(strings.TrimSpace(strings.Split(raw, "|v1|")[0]))
	if len(c) == 8 && strings.HasPrefix(c, "RX") {
		idx := make([]int, 6)
		for i := 0; i < 6; i++ {
			pos := strings.IndexByte(aiVoucherB36, c[i+2])
			if pos < 0 {
				return 0, false
			}
			idx[i] = pos
		}
		s1, s2, e1, e2, c1, c2 := idx[0], idx[1], idx[2], idx[3], idx[4], idx[5]
		mask := ((s1*37 + s2*13 + 73) % 899) + 100
		amount := ((e1*36 + e2) - mask + 1296) % 1296
		expectedChk := (s1*17 + s2*29 + amount*43 + 197) % 1296
		if amount < 1 || amount > 500 || expectedChk != (c1*36+c2) {
			return 0, false
		}
		return amount, true
	}
	if strings.HasPrefix(c, "RXAI") && len(c) > 4 && len(c) <= 8 {
		n := 0
		for i := 4; i < len(c); i++ {
			if c[i] < '0' || c[i] > '9' {
				return 0, false
			}
			n = n*10 + int(c[i]-'0')
		}
		if n >= 1 && n <= 9999 {
			return n, true
		}
	}
	return 0, false
}

// validateAiBargainCode checks maxAiDiscount (default 50), product subtotal >= 800, and 1x/phone/30d.
func validateAiBargainCode(ctx context.Context, d1 *D1Client, code string, promoDiscount float64, itemsRaw any, subtotalFallback float64, phone string) (int, float64, string, bool) {
	amt, isAi := decodeAiBargainCode(code)
	if !isAi {
		return 0, 0, "", false
	}
	maxDisc := defaultMaxAiDisc
	if sRows, err := d1.Query(ctx, "SELECT ai_config FROM settings WHERE id = 1", nil); err == nil && len(sRows) > 0 {
		aiStr := strVal(sRows[0]["ai_config"])
		if aiStr != "" {
			var cfg map[string]any
			if json.Unmarshal([]byte(aiStr), &cfg) == nil {
				if mv, ok := cfg["maxAiDiscount"]; ok && mv != nil {
					parsed := int(numVal(mv))
					if parsed >= 0 {
						if parsed > 5000 {
							parsed = 5000
						}
						maxDisc = parsed
					}
				}
			}
		}
	}
	if maxDisc <= 0 {
		return 0, 0, "⛔ AI discount is currently disabled", true
	}
	if amt < 1 || amt > maxDisc {
		return 0, 0, fmt.Sprintf("⛔ Maximum allowed discount is ৳%d", maxDisc), true
	}
	if promoDiscount > float64(amt) || promoDiscount > float64(maxDisc) {
		return 0, 0, fmt.Sprintf("⛔ Invalid AI discount amount (max ৳%d)", maxDisc), true
	}

	var prodSubtotal float64
	var itemsList []any
	switch v := itemsRaw.(type) {
	case []any:
		itemsList = v
	case string:
		_ = json.Unmarshal([]byte(v), &itemsList)
	}
	if len(itemsList) > 0 {
		for _, rawIt := range itemsList {
			if m, ok := rawIt.(map[string]any); ok {
				qty := numVal(m["quantity"])
				if qty < 1 {
					qty = 1
				}
				prodSubtotal += numVal(m["price"]) * qty
			}
		}
	} else {
		prodSubtotal = subtotalFallback
	}

	if prodSubtotal < minAiSubtotalBDT {
		return 0, 0, "⛔ এই ডিসকাউন্ট পেতে প্রোডাক্টের মোট মূল্য কমপক্ষে ৳800 হতে হবে (ডেলিভারি চার্জ ছাড়া)", true
	}
	if prodSubtotal <= float64(amt) {
		return 0, 0, "⛔ Discount cannot exceed product subtotal", true
	}

	normPhone := normalizeBdPhoneGo(phone)
	if len(normPhone) >= 10 {
		cutoff := time.Now().Add(-30 * 24 * time.Hour).UTC().Format(time.RFC3339)
		if recent, err := d1.Query(ctx, "SELECT promo_code, customer_phone FROM orders WHERE promo_code IS NOT NULL AND promo_code != '' AND LOWER(COALESCE(status,'')) != 'cancelled' AND created_at >= ? LIMIT 200", []any{cutoff}); err == nil {
			for _, row := range recent {
				if normalizeBdPhoneGo(strVal(row["customer_phone"])) == normPhone {
					if _, ok := decodeAiBargainCode(strVal(row["promo_code"])); ok {
						return 0, 0, "⛔ এই মোবাইল নাম্বারে গত ৩০ দিনে AI ডিসকাউন্ট একবার ব্যবহার করা হয়েছে। প্রতি মাসে ১ বার প্রযোজ্য।", true
					}
				}
			}
		}
	}

	return amt, prodSubtotal, "", true
}

func HandleVerifyPromoNative(ctx context.Context, d1 *D1Client, bodyBytes []byte) (int, string, []byte) {
	var body map[string]any
	if err := json.Unmarshal(bodyBytes, &body); err != nil {
		return http.StatusBadRequest, "application/json", []byte(`{"success":false,"error":"invalid JSON"}`)
	}
	code := strings.ToUpper(strings.TrimSpace(strVal(body["code"])))
	if code == "" {
		return http.StatusBadRequest, "application/json", []byte(`{"success":false,"error":"Promo code required"}`)
	}

	// Systematic 8-char AI bargain voucher (plus legacy RXAI<amt>) check before DB lookup.
	if amt, prodSub, errMsg, isAi := validateAiBargainCode(ctx, d1, code, 0, body["items"], 0, strVal(body["phone"])); isAi {
		if errMsg != "" {
			out, _ := json.Marshal(map[string]any{"success": false, "valid": false, "error": errMsg})
			return http.StatusBadRequest, "application/json; charset=utf-8", out
		}
		out, _ := json.Marshal(map[string]any{
			"success": true,
			"valid":   true,
			"source":  "go_d1",
			"promo": map[string]any{
				"code":                  code,
				"discount_type":         "fixed",
				"discount_value":        amt,
				"is_active":             true,
				"is_ai_private":         true,
				"applicable_products":   []any{},
				"applicable_categories": []any{},
				"applicable_districts":  []any{},
				"applicable_payments":   []any{},
			},
			"eligible_subtotal": prodSub,
		})
		return http.StatusOK, "application/json; charset=utf-8", out
	}

	rows, err := d1.Query(ctx, "SELECT * FROM promos WHERE UPPER(code) = ? AND is_active = 1 LIMIT 1", []any{code})
	if err != nil {
		return http.StatusBadGateway, "application/json", []byte(`{"success":false,"error":"database unavailable"}`)
	}
	if len(rows) == 0 {
		return http.StatusOK, "application/json; charset=utf-8", []byte(`{"success":false,"valid":false,"error":"Invalid or inactive promo code"}`)
	}
	pr := rows[0]
	if expStr := strings.TrimSpace(strVal(pr["expires_at"])); expStr != "" {
		if t, pErr := time.Parse(time.RFC3339, expStr); pErr == nil && time.Now().After(t) {
			return http.StatusOK, "application/json; charset=utf-8", []byte(`{"success":false,"valid":false,"error":"Promo code has expired"}`)
		}
	}
	lim := int(numVal(pr["usage_limit"]))
	used := int(numVal(pr["used_count"]))
	if lim > 0 && used >= lim {
		return http.StatusOK, "application/json; charset=utf-8", []byte(`{"success":false,"valid":false,"error":"Promo usage limit reached"}`)
	}

	out, _ := json.Marshal(map[string]any{
		"success": true,
		"valid":   true,
		"source":  "go_d1",
		"promo":   pr,
	})
	return http.StatusOK, "application/json; charset=utf-8", out
}

var ensureOrderColsOnce sync.Once

func HandleSaveOrderNative(ctx context.Context, d1 *D1Client, bodyBytes []byte) (int, string, []byte) {
	var raw map[string]any
	if err := json.Unmarshal(bodyBytes, &raw); err != nil {
		return http.StatusBadRequest, "application/json", []byte(`{"success":false,"error":"invalid JSON"}`)
	}

	ensureOrderColsOnce.Do(func() {
		_, _ = d1.Query(ctx, "ALTER TABLE orders ADD COLUMN payment_proof TEXT DEFAULT NULL", nil)
	})

	var ordersList []map[string]any
	if arr, ok := raw["orders"].([]any); ok && len(arr) > 0 {
		for _, item := range arr {
			if m, okM := item.(map[string]any); okM {
				ordersList = append(ordersList, m)
			}
		}
	} else if od, ok := raw["orderData"].(map[string]any); ok {
		ordersList = append(ordersList, od)
	} else {
		ordersList = append(ordersList, raw)
	}

	insertSQL := `INSERT INTO orders (
		id, customer_name, customer_phone, customer_email, division, district, upazila, address,
		items, addons, subtotal, addon_total, delivery_charge, promo_code, promo_discount,
		grand_total, advance_payable, payment_method, payment_status, payment_trx_id, payment_sender, payment_proof,
		status, order_type, brand_id, order_group_id
	) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`

	savedIDs := make([]string, 0, len(ordersList))
	for _, b := range ordersList {
		id := strVal(b["id"])
		if id == "" {
			id = fmt.Sprintf("ORD-%d", time.Now().UnixMilli())
		}
		adv := numVal(b["advance_payable"])
		method := strVal(b["payment_method"])
		trx := strVal(b["payment_trx_id"])
		sender := strVal(b["payment_sender"])
		proof := jsonStringOrRaw(b["payment_proof"], "")
		payStatus, ordStatus := NormalizePaymentStatus(method, adv, trx, sender, proof, strVal(b["payment_status"]), strVal(b["status"]))

		var emailArg, divArg, promoArg, trxArg, senderArg, proofArg, brandArg, grpArg any
		if v := strVal(b["customer_email"]); v != "" {
			emailArg = v
		}
		if v := strVal(b["division"]); v != "" {
			divArg = v
		}
		if v := strVal(b["promo_code"]); v != "" {
			promoArg = v
		}
		if trx != "" {
			trxArg = trx
		}
		if sender != "" {
			senderArg = sender
		}
		if proof != "" {
			proofArg = proof
		}
		if v := strVal(b["brand_id"]); v != "" {
			brandArg = v
		}
		if v := strVal(b["order_group_id"]); v != "" {
			grpArg = v
		}
		orderType := strVal(b["order_type"])
		if orderType == "" {
			orderType = "delivery"
		}

		if promoStr := strVal(b["promo_code"]); promoStr != "" {
			if _, _, errMsg, isAi := validateAiBargainCode(ctx, d1, promoStr, numVal(b["promo_discount"]), b["items"], numVal(b["subtotal"]), strVal(b["customer_phone"])); isAi && errMsg != "" {
				out, _ := json.Marshal(map[string]any{"success": false, "error": errMsg})
				return http.StatusBadRequest, "application/json; charset=utf-8", out
			}
		}

		params := []any{
			id, strVal(b["customer_name"]), strVal(b["customer_phone"]), emailArg, divArg,
			strVal(b["district"]), strVal(b["upazila"]), strVal(b["address"]),
			jsonStringOrRaw(b["items"], "[]"), jsonStringOrRaw(b["addons"], "[]"),
			numVal(b["subtotal"]), numVal(b["addon_total"]), numVal(b["delivery_charge"]),
			promoArg, numVal(b["promo_discount"]), numVal(b["grand_total"]), adv,
			method, payStatus, trxArg, senderArg, proofArg,
			ordStatus, orderType, brandArg, grpArg,
		}
		if _, err := d1.Query(ctx, insertSQL, params); err != nil {
			out, _ := json.Marshal(map[string]any{"success": false, "error": err.Error()})
			return http.StatusInternalServerError, "application/json", out
		}
		if promoStr := strVal(b["promo_code"]); promoStr != "" {
			_, _ = d1.Query(ctx, "UPDATE promos SET used_count = COALESCE(used_count, 0) + 1 WHERE UPPER(code) = ?", []any{strings.ToUpper(promoStr)})
		}
		savedIDs = append(savedIDs, id)
	}

	out, _ := json.Marshal(map[string]any{
		"success":   true,
		"source":    "go_d1",
		"order_ids": savedIDs,
	})
	return http.StatusOK, "application/json; charset=utf-8", out
}

func HandleUpdatePaymentStatusNative(ctx context.Context, d1 *D1Client, r *http.Request, bodyBytes []byte) (int, string, []byte) {
	var body map[string]any
	if err := json.Unmarshal(bodyBytes, &body); err != nil {
		return http.StatusBadRequest, "application/json", []byte(`{"success":false,"error":"invalid JSON"}`)
	}
	adminUser := VerifyAdminHTTPRequest(r, body)
	id := strings.TrimSpace(strVal(body["id"]))
	if id == "" {
		return http.StatusBadRequest, "application/json", []byte(`{"success":false,"error":"Order id required"}`)
	}
	trx := strings.TrimSpace(strVal(body["payment_trx_id"]))

	if adminUser == nil {
		if trx == "" || strings.EqualFold(trx, "AUTO") {
			return http.StatusUnauthorized, "application/json", []byte(`{"success":false,"error":"Unauthorized: Admin verification required"}`)
		}
		if _, err := d1.Query(ctx, "UPDATE orders SET payment_status = 'Paid Pending', payment_trx_id = ?, status = 'Pending' WHERE id = ?", []any{trx, id}); err != nil {
			return http.StatusInternalServerError, "application/json", []byte(`{"success":false,"error":"update failed"}`)
		}
		return http.StatusOK, "application/json; charset=utf-8", []byte(`{"success":true,"source":"go_d1","payment_status":"Paid Pending"}`)
	}

	for _, ddl := range []string{
		"ALTER TABLE orders ADD COLUMN paid_amount REAL DEFAULT 0",
		"ALTER TABLE orders ADD COLUMN verify_note TEXT DEFAULT ''",
		"ALTER TABLE orders ADD COLUMN verified_by TEXT DEFAULT ''",
		"ALTER TABLE orders ADD COLUMN verified_at TEXT DEFAULT ''",
	} {
		_, _ = d1.Query(ctx, ddl, nil)
	}

	finalPayStatus := strings.TrimSpace(strVal(body["payment_status"]))
	var paidAmtArg any
	if _, hasPaid := body["paid_amount"]; hasPaid && body["paid_amount"] != nil {
		pa := numVal(body["paid_amount"])
		paidAmtArg = pa
		if finalPayStatus == "" {
			ord, _ := d1.Query(ctx, "SELECT grand_total FROM orders WHERE id = ? LIMIT 1", []any{id})
			gt := 0.0
			if len(ord) > 0 {
				gt = numVal(ord[0]["grand_total"])
			}
			switch {
			case pa <= 0:
				finalPayStatus = "Unpaid"
			case gt > 0 && pa >= gt:
				finalPayStatus = "Paid"
			default:
				finalPayStatus = "Partial"
			}
		}
	}
	if finalPayStatus == "" {
		finalPayStatus = "Paid"
	}

	var trxArg, statusArg, noteArg any
	if trx != "" {
		trxArg = trx
	}
	if st := strings.TrimSpace(strVal(body["status"])); st != "" {
		statusArg = st
	}
	if nt, ok := body["verify_note"]; ok && nt != nil {
		noteArg = strVal(nt)
	}
	verifiedBy := strVal(adminUser["sub"])
	if verifiedBy == "" {
		verifiedBy = strVal(adminUser["username"])
	}
	if verifiedBy == "" {
		verifiedBy = "admin"
	}

	sql := `UPDATE orders SET payment_status = ?, payment_trx_id = COALESCE(?, payment_trx_id), status = COALESCE(?, status), paid_amount = COALESCE(?, paid_amount), verify_note = COALESCE(?, verify_note), verified_by = ?, verified_at = CURRENT_TIMESTAMP WHERE id = ?`
	if _, err := d1.Query(ctx, sql, []any{finalPayStatus, trxArg, statusArg, paidAmtArg, noteArg, verifiedBy, id}); err != nil {
		out, _ := json.Marshal(map[string]any{"success": false, "error": err.Error()})
		return http.StatusInternalServerError, "application/json", out
	}
	out, _ := json.Marshal(map[string]any{"success": true, "source": "go_d1", "payment_status": finalPayStatus})
	return http.StatusOK, "application/json; charset=utf-8", out
}

func HandleTrackOrderNative(ctx context.Context, d1 *D1Client, r *http.Request) (int, string, []byte) {
	id := strings.TrimSpace(r.URL.Query().Get("id"))
	phone := strings.TrimSpace(r.URL.Query().Get("phone"))
	if id == "" || phone == "" {
		return http.StatusBadRequest, "application/json", []byte(`{"success":false,"error":"Order id and phone required"}`)
	}
	rows, err := d1.Query(ctx,
		`SELECT o.*, b.name as brand_name FROM orders o LEFT JOIN brands b ON b.id = o.brand_id WHERE (o.id = ? OR o.order_group_id = ?) AND o.customer_phone = ? ORDER BY CASE WHEN o.id = ? THEN 0 ELSE 1 END`,
		[]any{id, id, phone, id},
	)
	if err != nil {
		return http.StatusBadGateway, "application/json", []byte(`{"success":false,"error":"tracking query failed"}`)
	}
	out, _ := json.Marshal(map[string]any{"success": true, "source": "go_d1", "orders": rows})
	return http.StatusOK, "application/json; charset=utf-8", out
}

func HandleD1QueryNative(ctx context.Context, d1 *D1Client, r *http.Request, bodyBytes []byte) (int, string, []byte) {
	var body map[string]any
	if err := json.Unmarshal(bodyBytes, &body); err != nil {
		return http.StatusBadRequest, "application/json", []byte(`{"success":false,"error":"invalid JSON"}`)
	}
	adminUser := VerifyAdminHTTPRequest(r, body)

	if queriesRaw, ok := body["queries"].([]any); ok {
		results := make([]map[string]any, 0, len(queriesRaw))
		for _, qAny := range queriesRaw {
			qm, _ := qAny.(map[string]any)
			sqlStr := strings.TrimSpace(strVal(qm["sql"]))
			params, _ := qm["params"].([]any)
			if !strings.HasPrefix(strings.ToUpper(sqlStr), "SELECT") {
				return http.StatusForbidden, "application/json", []byte(`{"success":false,"error":"Only SELECT queries allowed"}`)
			}
			if adminUser == nil && !IsSafePublicOrderLookup(sqlStr, params) {
				return http.StatusUnauthorized, "application/json", []byte(`{"success":false,"error":"Unauthorized query access"}`)
			}
			rows, err := d1.Query(ctx, sqlStr, params)
			if err != nil {
				out, _ := json.Marshal(map[string]any{"success": false, "error": err.Error()})
				return http.StatusInternalServerError, "application/json", out
			}
			results = append(results, map[string]any{"results": rows})
		}
		out, _ := json.Marshal(map[string]any{"success": true, "source": "go_d1", "result": results})
		return http.StatusOK, "application/json; charset=utf-8", out
	}

	sqlStr := strings.TrimSpace(strVal(body["sql"]))
	params, _ := body["params"].([]any)
	if !strings.HasPrefix(strings.ToUpper(sqlStr), "SELECT") {
		return http.StatusForbidden, "application/json", []byte(`{"success":false,"error":"Only SELECT queries allowed"}`)
	}
	if adminUser == nil && !IsSafePublicOrderLookup(sqlStr, params) {
		return http.StatusUnauthorized, "application/json", []byte(`{"success":false,"error":"Unauthorized query access"}`)
	}
	rows, err := d1.Query(ctx, sqlStr, params)
	if err != nil {
		out, _ := json.Marshal(map[string]any{"success": false, "error": err.Error()})
		return http.StatusInternalServerError, "application/json", out
	}
	out, _ := json.Marshal(map[string]any{"success": true, "source": "go_d1", "result": []map[string]any{{"results": rows}}})
	return http.StatusOK, "application/json; charset=utf-8", out
}

func HandleAdminQueryNative(ctx context.Context, d1 *D1Client, r *http.Request, bodyBytes []byte) (int, string, []byte) {
	var body map[string]any
	if err := json.Unmarshal(bodyBytes, &body); err != nil {
		return http.StatusBadRequest, "application/json", []byte(`{"success":false,"error":"invalid JSON"}`)
	}
	if VerifyAdminHTTPRequest(r, body) == nil {
		return http.StatusUnauthorized, "application/json", []byte(`{"success":false,"error":"Unauthorized: Valid Admin session token required"}`)
	}

	if queriesRaw, ok := body["queries"].([]any); ok {
		results := make([]map[string]any, 0, len(queriesRaw))
		for _, qAny := range queriesRaw {
			qm, _ := qAny.(map[string]any)
			sqlStr := strings.TrimSpace(strVal(qm["sql"]))
			params, _ := qm["params"].([]any)
			if sqlStr == "" {
				continue
			}
			rows, err := d1.Query(ctx, sqlStr, params)
			if err != nil {
				out, _ := json.Marshal(map[string]any{"success": false, "error": err.Error()})
				return http.StatusInternalServerError, "application/json", out
			}
			results = append(results, map[string]any{"results": rows})
		}
		out, _ := json.Marshal(map[string]any{"success": true, "source": "go_d1", "result": results})
		return http.StatusOK, "application/json; charset=utf-8", out
	}

	sqlStr := strings.TrimSpace(strVal(body["sql"]))
	params, _ := body["params"].([]any)
	rows, err := d1.Query(ctx, sqlStr, params)
	if err != nil {
		out, _ := json.Marshal(map[string]any{"success": false, "error": err.Error()})
		return http.StatusInternalServerError, "application/json", out
	}
	out, _ := json.Marshal(map[string]any{"success": true, "source": "go_d1", "result": []map[string]any{{"results": rows}}})
	return http.StatusOK, "application/json; charset=utf-8", out
}

func HandlePublicReviewsNative(ctx context.Context, d1 *D1Client, r *http.Request) (int, string, []byte) {
	pid := strings.TrimSpace(r.URL.Query().Get("product_id"))
	if pid == "" {
		return http.StatusOK, "application/json; charset=utf-8", []byte(`{"success":true,"data":[]}`)
	}
	rows, err := d1.Query(ctx, "SELECT * FROM reviews WHERE product_id = ? AND is_approved = 1 ORDER BY created_at DESC LIMIT 50", []any{pid})
	if err != nil {
		return http.StatusBadGateway, "application/json", []byte(`{"success":false,"error":"failed to fetch reviews"}`)
	}
	out, _ := json.Marshal(map[string]any{"success": true, "source": "go_d1", "data": rows})
	return http.StatusOK, "application/json; charset=utf-8", out
}

func HandleSaveReviewNative(ctx context.Context, d1 *D1Client, bodyBytes []byte) (int, string, []byte) {
	var b map[string]any
	if err := json.Unmarshal(bodyBytes, &b); err != nil {
		return http.StatusBadRequest, "application/json", []byte(`{"success":false,"error":"invalid JSON"}`)
	}
	id := fmt.Sprintf("rev_%d", time.Now().UnixMilli())
	pid := strVal(b["product_id"])
	name := strings.TrimSpace(strVal(b["customer_name"]))
	rating := int(numVal(b["rating"]))
	if rating < 1 || rating > 5 {
		rating = 5
	}
	comment := strings.TrimSpace(strVal(b["comment"]))
	imgs := jsonStringOrRaw(b["images"], "[]")
	if pid == "" || name == "" {
		return http.StatusBadRequest, "application/json", []byte(`{"success":false,"error":"product_id and customer_name required"}`)
	}
	_, err := d1.Query(ctx,
		"INSERT INTO reviews (id, product_id, customer_name, rating, comment, images, is_approved) VALUES (?, ?, ?, ?, ?, ?, 0)",
		[]any{id, pid, name, rating, comment, imgs},
	)
	if err != nil {
		out, _ := json.Marshal(map[string]any{"success": false, "error": err.Error()})
		return http.StatusInternalServerError, "application/json", out
	}
	out, _ := json.Marshal(map[string]any{"success": true, "source": "go_d1", "id": id})
	return http.StatusOK, "application/json; charset=utf-8", out
}
