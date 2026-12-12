# Ranonex Go Priority-Queue & RAM-Cache Backend (AlwaysData Edition)

Zero-dependency Go (`net/http` + `container/heap`) concurrency front-end designed for AlwaysData shared CPU/RAM environments.

## Why This Exists
1. **Priority Queue (`container/heap`)**:
   - **Priority 0 (Critical)**: `/save-order`, `/verify-promo`, `/checkout-data`, `/admin-login`, `/verify-token` — always run **first**.
   - **Priority 1 (High)**: Admin writes (`/add-product`, `/update-product`, `/update-order`, `/save-review`, etc.).
   - **Priority 2 (Low)**: `/track-order`, `/public-reviews`, fallback routes — automatically wait behind checkout & order confirmation when traffic spikes.
2. **Bounded Worker Pool (`MAX_WORKERS=6`) & Bounded RAM Queue (`MAX_QUEUE=500`)**:
   - Prevents CPU thrashing or out-of-memory crashes during flash sales; smoothly queues bursts in RAM and processes them sequentially without overloading AlwaysData.
3. **In-Memory RAM Cache + Singleflight (`/checkout-data`)**:
   - Multiple concurrent checkout visitors share a single live upstream query (`CHECKOUT_CACHE_TTL_SEC=20`, invalidated immediately on any admin/order mutation).

## Build for AlwaysData (Linux x86_64)
From PowerShell on Windows:
```powershell
cd proxy-hosting-go
$env:GOOS = "linux"
$env:GOARCH = "amd64"
$env:CGO_ENABLED = "0"
go build -ldflags="-s -w" -o ranonex-proxy .
```

## Deploy Standalone Go Backend on AlwaysData (No PHP Required!)
When `CF_ACCOUNT_ID`, `CF_D1_DATABASE_ID`, and `CF_API_TOKEN` are set, the Go binary natively handles `/checkout-data`, `/verify-promo`, `/save-order`, `/update-payment-status`, `/search-products`, `/track-order`, `/d1-query`, `/admin-query`, `/admin-login`, `/verify-token`, `/public-reviews`, `/save-review`, and `/clear-cache` directly against Cloudflare D1 (zero PHP process overhead!).

1. Upload the compiled `ranonex-proxy` binary to `/home/<account>/ranonex-proxy` (`chmod +x ranonex-proxy`).
2. In **AlwaysData Dashboard → Web → Sites → Add / Edit Site**:
   - **Type:** `User program`
   - **Command:** `/home/<account>/ranonex-proxy`
   - **Environment variables:**
     - `ALLOWED_SITE_URL=https://ranonex.shop`
     - `CF_ACCOUNT_ID=...`
     - `CF_D1_DATABASE_ID=...`
     - `CF_API_TOKEN=...`
     - `ADMIN_SECRET_TOKEN=...`
     - `ADMIN_USERNAME=...` / `ADMIN_PASSWORD=...`
     - `MAX_WORKERS=6`
     - `MAX_QUEUE=500`
     - `CHECKOUT_CACHE_TTL_SEC=20`
     - `UPSTREAM_PHP_URL=...` *(optional fallback only for legacy PHP-only routes like `/add-product`)*
3. Verify live status & queue metrics at `/health` or `/queue-stats`.
