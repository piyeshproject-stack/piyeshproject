package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"
)

// loadDotEnv loads KEY=VALUE pairs from .env without overriding already-set OS env vars.
// AlwaysData "User program" sites invoke the Go binary directly without a shell wrapper, so
// loading .env next to the binary or in $HOME ensures D1 credentials always initialize.
func loadDotEnv() {
	candidates := []string{".env"}
	if exe, err := os.Executable(); err == nil && exe != "" {
		candidates = append(candidates, filepath.Join(filepath.Dir(exe), ".env"))
	}
	if home := strings.TrimSpace(os.Getenv("HOME")); home != "" {
		candidates = append(candidates, filepath.Join(home, ".env"))
	}
	seen := make(map[string]bool)
	for _, path := range candidates {
		abs, err := filepath.Abs(path)
		if err == nil {
			path = abs
		}
		if seen[path] {
			continue
		}
		seen[path] = true

		f, err := os.Open(path)
		if err != nil {
			continue
		}
		sc := bufio.NewScanner(f)
		for sc.Scan() {
			line := strings.TrimSpace(sc.Text())
			if line == "" || strings.HasPrefix(line, "#") {
				continue
			}
			if strings.HasPrefix(line, "export ") {
				line = strings.TrimSpace(line[7:])
			}
			eq := strings.IndexByte(line, '=')
			if eq <= 0 {
				continue
			}
			key := strings.TrimSpace(line[:eq])
			val := strings.TrimSpace(line[eq+1:])
			if len(val) >= 2 && ((val[0] == '"' && val[len(val)-1] == '"') || (val[0] == '\'' && val[len(val)-1] == '\'')) {
				val = val[1 : len(val)-1]
			}
			if key != "" && os.Getenv(key) == "" {
				_ = os.Setenv(key, val)
			}
		}
		_ = f.Close()
	}
}

func envInt(key string, def int) int {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return def
	}
	n, err := strconv.Atoi(v)
	if err != nil || n <= 0 {
		return def
	}
	return n
}

func envStr(key, def string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return def
}

func shouldInvalidateRAMCache(path string) bool {
	p := strings.ToLower(path)
	return strings.HasPrefix(p, "/add-") ||
		strings.HasPrefix(p, "/update-") ||
		strings.HasPrefix(p, "/delete-") ||
		strings.HasPrefix(p, "/save-order") ||
		strings.HasPrefix(p, "/brands") ||
		strings.HasPrefix(p, "/d1-query") ||
		strings.HasPrefix(p, "/clear-cache")
}

func isAllowedOrigin(origin, referer, allowedSite string) (string, bool) {
	// Support comma-separated domains (e.g. "https://lestronbd.shop,https://sofik.ranonex.shop")
	parts := strings.Split(allowedSite, ",")
	var allowedHosts []string
	fallbackOrigin := ""
	for _, raw := range parts {
		entry := strings.TrimSpace(raw)
		if entry == "" {
			continue
		}
		if fallbackOrigin == "" {
			fallbackOrigin = entry
		}
		if !strings.Contains(entry, "://") {
			entry = "https://" + entry
		}
		if u, err := url.Parse(entry); err == nil {
			if h := strings.TrimPrefix(strings.ToLower(u.Hostname()), "www."); h != "" {
				allowedHosts = append(allowedHosts, h)
			}
		}
	}
	if fallbackOrigin == "" {
		fallbackOrigin = "*"
	}

	reqURL := origin
	if reqURL == "" {
		reqURL = referer
	}
	if reqURL == "" {
		return fallbackOrigin, true
	}
	uReq, err := url.Parse(reqURL)
	if err != nil {
		return fallbackOrigin, false
	}
	reqHost := strings.TrimPrefix(strings.ToLower(uReq.Hostname()), "www.")
	if len(allowedHosts) == 0 {
		return originOr(origin, fallbackOrigin), true
	}
	for _, ah := range allowedHosts {
		if ah == "your-domain.com" || reqHost == ah || strings.HasSuffix(reqHost, "."+ah) {
			return originOr(origin, fallbackOrigin), true
		}
	}
	if strings.Contains(reqHost, "alwaysdata.net") ||
		strings.Contains(reqHost, "pages.dev") ||
		reqHost == "localhost" ||
		reqHost == "127.0.0.1" {
		return originOr(origin, fallbackOrigin), true
	}
	return fallbackOrigin, false
}

func originOr(origin, fallback string) string {
	if origin != "" {
		return origin
	}
	return fallback
}

func main() {
	loadDotEnv()

	ip := envStr("IP", "0.0.0.0")
	port := envStr("PORT", "8100")
	addr := net.JoinHostPort(ip, port)

	allowedSite := envStr("ALLOWED_SITE_URL", "https://ranonex.shop")
	upstreamBase := strings.TrimRight(envStr("UPSTREAM_PHP_URL", ""), "/")
	workers := envInt("MAX_WORKERS", 6)
	maxQueue := envInt("MAX_QUEUE", 500)
	reqTimeout := time.Duration(envInt("QUEUE_TIMEOUT_SEC", 25)) * time.Second
	cacheTTL := time.Duration(envInt("CHECKOUT_CACHE_TTL_SEC", 20)) * time.Second

	if upstreamBase == "" {
		log.Println("[WARN] UPSTREAM_PHP_URL is not set — set it to your internal PHP proxy URL (e.g. https://ranonex1.alwaysdata.net/php-api)")
	}

	sched := NewPriorityScheduler(workers, maxQueue)
	defer sched.Close()
	ramCache := NewRAMCache(cacheTTL, sched)
	searchCache := NewRAMCache(15*time.Second, sched)

	transport := &http.Transport{
		Proxy:                 http.ProxyFromEnvironment,
		DialContext:           (&net.Dialer{Timeout: 8 * time.Second, KeepAlive: 30 * time.Second}).DialContext,
		MaxIdleConns:          128,
		MaxIdleConnsPerHost:   64,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   8 * time.Second,
		ExpectContinueTimeout: 1 * time.Second,
	}
	client := &http.Client{
		Transport: transport,
		Timeout:   22 * time.Second,
	}
	d1Client := NewD1ClientFromEnv(client)

	forwardRequest := func(ctx context.Context, r *http.Request, bodyBytes []byte) (int, string, []byte, error) {
		if upstreamBase == "" {
			return http.StatusServiceUnavailable, "application/json", []byte(`{"success":false,"error":"UPSTREAM_PHP_URL not configured"}`), nil
		}
		target := upstreamBase + r.URL.Path
		if r.URL.RawQuery != "" {
			target += "?" + r.URL.RawQuery
		}
		var bodyReader io.Reader
		if len(bodyBytes) > 0 {
			bodyReader = strings.NewReader(string(bodyBytes))
		}
		upReq, err := http.NewRequestWithContext(ctx, r.Method, target, bodyReader)
		if err != nil {
			return http.StatusBadGateway, "application/json", []byte(`{"success":false,"error":"invalid upstream request"}`), err
		}
		for _, hdr := range []string{"Content-Type", "Authorization", "X-Admin-Token", "X-Requested-With", "Origin", "Referer"} {
			if val := r.Header.Get(hdr); val != "" {
				upReq.Header.Set(hdr, val)
			}
		}
		upReq.Header.Set("X-Proxy-Queue-Engine", "Ranonex-Go-Priority")

		resp, err := client.Do(upReq)
		if err != nil {
			return http.StatusBadGateway, "application/json", []byte(`{"success":false,"error":"upstream unavailable"}`), err
		}
		defer resp.Body.Close()
		out, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
		if err != nil {
			return http.StatusBadGateway, "application/json", []byte(`{"success":false,"error":"upstream read failed"}`), err
		}
		ct := resp.Header.Get("Content-Type")
		if ct == "" {
			ct = "application/json; charset=utf-8"
		}
		return resp.StatusCode, ct, out, nil
	}

	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := strings.TrimSpace(r.Header.Get("Origin"))
		referer := strings.TrimSpace(r.Header.Get("Referer"))
		corsOrigin, ok := isAllowedOrigin(origin, referer, allowedSite)

		w.Header().Set("Access-Control-Allow-Origin", corsOrigin)
		w.Header().Add("Vary", "Origin")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Admin-Token, X-Requested-With")
		w.Header().Set("X-Proxy-Engine", "Ranonex-Go-Priority")

		if r.Method == http.MethodOptions {
			w.Header().Set("Access-Control-Max-Age", "86400")
			w.WriteHeader(http.StatusNoContent)
			return
		}
		if !ok {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.WriteHeader(http.StatusForbidden)
			_, _ = w.Write([]byte(`{"success":false,"error":"Forbidden: Origin not whitelisted"}`))
			return
		}

		// Health, root status & real-time queue stats bypass queue
		if r.Method == http.MethodGet && (r.URL.Path == "/" || r.URL.Path == "") {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"ok":         true,
				"service":    "ranonex-go-proxy",
				"d1_enabled": d1Client.Enabled(),
			})
			return
		}
		if r.URL.Path == "/health" || r.URL.Path == "/queue-stats" {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"ok":    true,
				"stats": sched.Stats(),
			})
			return
		}

		bodyBytes, err := io.ReadAll(io.LimitReader(r.Body, 4<<20))
		if err != nil {
			http.Error(w, `{"success":false,"error":"invalid request body"}`, http.StatusBadRequest)
			return
		}

		ctx, cancel := context.WithTimeout(r.Context(), reqTimeout)
		defer cancel()

		pathLower := strings.ToLower(r.URL.Path)
		prio := ClassifyPriority(pathLower)
		w.Header().Set("X-Queue-Priority", strconv.Itoa(prio))

		// RAM Cache + Singleflight on GET /checkout-data (unless bypassed with nocache=1)
		if r.Method == http.MethodGet && strings.HasPrefix(pathLower, "/checkout-data") && r.URL.Query().Get("nocache") != "1" {
			cacheKey := r.URL.RequestURI()
			brandStr := strings.TrimSpace(r.URL.Query().Get("brand"))
			if brandStr == "" {
				brandStr = strings.TrimSpace(r.URL.Query().Get("brand_id"))
			}
			payload, hit, err := ramCache.GetOrLoad(ctx, cacheKey, func(loadCtx context.Context) (int, string, []byte, error) {
				var st int
				var ct string
				var b []byte
				var fErr error
				qErr := sched.Submit(loadCtx, PriorityCritical, func(workCtx context.Context) {
					if d1Client.Enabled() {
						st, ct, b, fErr = HandleCheckoutDataNative(workCtx, d1Client, brandStr)
						if fErr == nil {
							return
						}
					}
					st, ct, b, fErr = forwardRequest(workCtx, r, nil)
				})
				if qErr != nil {
					return http.StatusServiceUnavailable, "application/json", nil, qErr
				}
				return st, ct, b, fErr
			})
			if err != nil {
				status := http.StatusBadGateway
				if errors.Is(err, ErrQueueFull) || errors.Is(err, ErrRequestTimeout) {
					status = http.StatusServiceUnavailable
				}
				w.Header().Set("Content-Type", "application/json; charset=utf-8")
				w.WriteHeader(status)
				_ = json.NewEncoder(w).Encode(map[string]any{"success": false, "error": err.Error()})
				return
			}
			if hit {
				w.Header().Set("X-RAM-Cache", "HIT")
			} else {
				w.Header().Set("X-RAM-Cache", "MISS")
			}
			w.Header().Set("Content-Type", payload.contentType)
			w.WriteHeader(payload.status)
			_, _ = w.Write(payload.body)
			return
		}

		if shouldInvalidateRAMCache(pathLower) {
			ramCache.InvalidateAll()
			searchCache.InvalidateAll()
		}

		// Native Go + D1 search with 15s RAM singleflight cache (falls back to PHP upstream if D1 env unset)
		if r.Method == http.MethodGet && strings.HasPrefix(pathLower, "/search-products") {
			qStr := strings.TrimSpace(r.URL.Query().Get("q"))
			if qStr == "" {
				qStr = strings.TrimSpace(r.URL.Query().Get("search"))
			}
			brandStr := strings.TrimSpace(r.URL.Query().Get("brand"))
			if brandStr == "" {
				brandStr = strings.TrimSpace(r.URL.Query().Get("brand_id"))
			}
			lim := 60
			if lv, convErr := strconv.Atoi(strings.TrimSpace(r.URL.Query().Get("limit"))); convErr == nil && lv > 0 {
				lim = lv
			}

			cacheKey := "search:" + r.URL.RequestURI()
			loadSearch := func(loadCtx context.Context) (int, string, []byte, error) {
				var st int
				var ct string
				var b []byte
				var fErr error
				qErr := sched.Submit(loadCtx, PriorityHigh, func(workCtx context.Context) {
					if d1Client.Enabled() {
						b, fErr = d1Client.SearchProducts(workCtx, qStr, brandStr, lim)
						if fErr == nil {
							st = http.StatusOK
							ct = "application/json; charset=utf-8"
							return
						}
					}
					st, ct, b, fErr = forwardRequest(workCtx, r, nil)
				})
				if qErr != nil {
					return http.StatusServiceUnavailable, "application/json", nil, qErr
				}
				return st, ct, b, fErr
			}

			payload, hit, sErr := searchCache.GetOrLoad(ctx, cacheKey, loadSearch)
			if sErr != nil {
				status := http.StatusBadGateway
				if errors.Is(sErr, ErrQueueFull) || errors.Is(sErr, ErrRequestTimeout) {
					status = http.StatusServiceUnavailable
				}
				w.Header().Set("Content-Type", "application/json; charset=utf-8")
				w.WriteHeader(status)
				_ = json.NewEncoder(w).Encode(map[string]any{"success": false, "error": sErr.Error()})
				return
			}
			if hit {
				w.Header().Set("X-RAM-Cache", "HIT")
			} else {
				w.Header().Set("X-RAM-Cache", "MISS")
			}
			w.Header().Set("Content-Type", payload.contentType)
			w.WriteHeader(payload.status)
			_, _ = w.Write(payload.body)
			return
		}

		var st int
		var ct string
		var out []byte
		qErr := sched.Submit(ctx, prio, func(workCtx context.Context) {
			// Handle staff, audit log, and master security routes natively in Go so AlwaysData
			// deployments running without UPSTREAM_PHP_URL don't return 503.
			switch {
			case strings.HasPrefix(pathLower, "/staff-logs"):
				st, ct, out = HandleStaffLogsNative(r, bodyBytes)
				return
			case strings.HasPrefix(pathLower, "/staff"):
				st, ct, out = HandleStaffNative(r, bodyBytes)
				return
			case r.Method == http.MethodPost && strings.HasPrefix(pathLower, "/master-security"):
				st, ct, out = HandleMasterSecurityNative(workCtx, d1Client, client, r, bodyBytes)
				return
			}
			if d1Client.Enabled() {
				switch {
				case r.Method == http.MethodPost && (strings.HasPrefix(pathLower, "/admin-login") || strings.HasPrefix(pathLower, "/verify-admin-otp")):
					st, ct, out = HandleAdminLoginNative(workCtx, d1Client, client, r, bodyBytes)
					return
				case strings.HasPrefix(pathLower, "/verify-token"):
					st, ct, out = HandleVerifyTokenNative(r, bodyBytes)
					return
				case r.Method == http.MethodPost && strings.HasPrefix(pathLower, "/clear-cache"):
					var bMap map[string]any
					_ = json.Unmarshal(bodyBytes, &bMap)
					if VerifyAdminHTTPRequest(r, bMap) == nil {
						st, ct, out = http.StatusUnauthorized, "application/json", []byte(`{"success":false,"error":"Unauthorized"}`)
						return
					}
					ramCache.InvalidateAll()
					searchCache.InvalidateAll()
					st, ct, out = http.StatusOK, "application/json; charset=utf-8", []byte(`{"success":true,"source":"go_d1","message":"RAM cache cleared"}`)
					return
				case r.Method == http.MethodPost && strings.HasPrefix(pathLower, "/verify-promo"):
					st, ct, out = HandleVerifyPromoNative(workCtx, d1Client, bodyBytes)
					return
				case r.Method == http.MethodPost && strings.HasPrefix(pathLower, "/save-order"):
					st, ct, out = HandleSaveOrderNative(workCtx, d1Client, bodyBytes)
					return
				case r.Method == http.MethodPost && strings.HasPrefix(pathLower, "/update-payment-status"):
					st, ct, out = HandleUpdatePaymentStatusNative(workCtx, d1Client, r, bodyBytes)
					return
				// Native Go + D1 admin CRUD routes so AlwaysData without UPSTREAM_PHP_URL never returns 503
				case r.Method == http.MethodPost && strings.HasPrefix(pathLower, "/update-settings"):
					st, ct, out = HandleUpdateSettingsNative(workCtx, d1Client, r, bodyBytes)
					return
				case r.Method == http.MethodPost && strings.HasPrefix(pathLower, "/add-product"):
					st, ct, out = HandleAddProductNative(workCtx, d1Client, r, bodyBytes)
					return
				case r.Method == http.MethodPost && strings.HasPrefix(pathLower, "/update-product"):
					st, ct, out = HandleUpdateProductNative(workCtx, d1Client, r, bodyBytes)
					return
				case r.Method == http.MethodPost && strings.HasPrefix(pathLower, "/delete-product"):
					st, ct, out = HandleDeleteProductNative(workCtx, d1Client, r, bodyBytes)
					return
				case r.Method == http.MethodPost && strings.HasPrefix(pathLower, "/update-order"):
					st, ct, out = HandleUpdateOrderNative(workCtx, d1Client, r, bodyBytes)
					return
				case r.Method == http.MethodPost && strings.HasPrefix(pathLower, "/delete-order"):
					st, ct, out = HandleDeleteOrderNative(workCtx, d1Client, r, bodyBytes)
					return
				case strings.HasPrefix(pathLower, "/brands"):
					st, ct, out = HandleBrandsNative(workCtx, d1Client, r, bodyBytes)
					return
				case r.Method == http.MethodGet && strings.HasPrefix(pathLower, "/track-order"):
					st, ct, out = HandleTrackOrderNative(workCtx, d1Client, r)
					return
				case r.Method == http.MethodPost && strings.HasPrefix(pathLower, "/d1-query"):
					st, ct, out = HandleD1QueryNative(workCtx, d1Client, r, bodyBytes)
					return
				case r.Method == http.MethodPost && (strings.HasPrefix(pathLower, "/admin-query") || strings.HasPrefix(pathLower, "/dev-query")):
					st, ct, out = HandleAdminQueryNative(workCtx, d1Client, r, bodyBytes)
					return
				case r.Method == http.MethodGet && strings.HasPrefix(pathLower, "/public-reviews"):
					st, ct, out = HandlePublicReviewsNative(workCtx, d1Client, r)
					return
				case r.Method == http.MethodPost && strings.HasPrefix(pathLower, "/save-review"):
					st, ct, out = HandleSaveReviewNative(workCtx, d1Client, bodyBytes)
					return
				case r.Method == http.MethodGet && strings.HasPrefix(pathLower, "/checkout-data"):
					brandStr := strings.TrimSpace(r.URL.Query().Get("brand"))
					var cErr error
					st, ct, out, cErr = HandleCheckoutDataNative(workCtx, d1Client, brandStr)
					if cErr == nil {
						return
					}
				}
			}
			st, ct, out, _ = forwardRequest(workCtx, r, bodyBytes)
		})
		if qErr != nil {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.WriteHeader(http.StatusServiceUnavailable)
			_ = json.NewEncoder(w).Encode(map[string]any{"success": false, "error": qErr.Error()})
			return
		}

		w.Header().Set("Content-Type", ct)
		w.WriteHeader(st)
		_, _ = w.Write(out)
	})

	srv := &http.Server{
		Addr:              addr,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      35 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	go func() {
		log.Printf("Ranonex Go Priority Proxy listening on http://%s (workers=%d, maxQueue=%d, cacheTTL=%s)", addr, workers, maxQueue, cacheTTL)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("server error: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = srv.Shutdown(shutdownCtx)
}
