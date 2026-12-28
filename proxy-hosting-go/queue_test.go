package main

import (
	"context"
	"net/http"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestClassifyPriority(t *testing.T) {
	if got := ClassifyPriority("/save-order"); got != PriorityCritical {
		t.Fatalf("/save-order expected Critical, got %d", got)
	}
	if got := ClassifyPriority("/verify-promo?code=SAVE10"); got != PriorityCritical {
		t.Fatalf("/verify-promo expected Critical, got %d", got)
	}
	if got := ClassifyPriority("/checkout-data"); got != PriorityCritical {
		t.Fatalf("/checkout-data expected Critical, got %d", got)
	}
	if got := ClassifyPriority("/add-product"); got != PriorityHigh {
		t.Fatalf("/add-product expected High, got %d", got)
	}
	if got := ClassifyPriority("/search-products?q=fan"); got != PriorityHigh {
		t.Fatalf("/search-products expected High, got %d", got)
	}
	if got := ClassifyPriority("/track-order?phone=017"); got != PriorityLow {
		t.Fatalf("/track-order expected Low, got %d", got)
	}
}

func TestPrioritySchedulerOrderingAndConcurrency(t *testing.T) {
	sched := NewPriorityScheduler(1, 50)
	defer sched.Close()

	gate := make(chan struct{})
	started := make(chan struct{})
	var mu sync.Mutex
	var order []string
	var maxActive atomic.Int64

	record := func(name string) {
		mu.Lock()
		order = append(order, name)
		mu.Unlock()
	}

	// 1. Occupy the single worker so queued items compete strictly by priority.
	go func() {
		_ = sched.Submit(context.Background(), PriorityLow, func(ctx context.Context) {
			close(started)
			<-gate
		})
	}()
	<-started

	var wg sync.WaitGroup
	enqueue := func(name string, prio int) {
		wg.Add(1)
		go func() {
			defer wg.Done()
			err := sched.Submit(context.Background(), prio, func(ctx context.Context) {
				cur := sched.activeWorkers.Load()
				for {
					prev := maxActive.Load()
					if cur <= prev || maxActive.CompareAndSwap(prev, cur) {
						break
					}
				}
				record(name)
			})
			if err != nil {
				t.Errorf("submit %s failed: %v", name, err)
			}
		}()
	}

	// Enqueue Low (track-order) first, then High (admin), then Critical (save-order & verify-promo)
	enqueue("track-1", PriorityLow)
	time.Sleep(8 * time.Millisecond)
	enqueue("admin-1", PriorityHigh)
	time.Sleep(8 * time.Millisecond)
	enqueue("order-1", PriorityCritical)
	time.Sleep(8 * time.Millisecond)
	enqueue("promo-1", PriorityCritical)
	time.Sleep(12 * time.Millisecond)

	close(gate)
	wg.Wait()

	if maxActive.Load() > 1 {
		t.Fatalf("expected max concurrency 1, got %d", maxActive.Load())
	}

	// Expected order: order-1, promo-1 (Critical FIFO), then admin-1 (High), then track-1 (Low)
	expected := []string{"order-1", "promo-1", "admin-1", "track-1"}
	if len(order) != len(expected) {
		t.Fatalf("expected %d results, got %v", len(expected), order)
	}
	for i := range expected {
		if order[i] != expected[i] {
			t.Fatalf("expected order %v, got %v", expected, order)
		}
	}
}

func TestRAMCacheSingleflight(t *testing.T) {
	sched := NewPriorityScheduler(4, 50)
	defer sched.Close()
	cache := NewRAMCache(5*time.Second, sched)

	var upstreamCalls atomic.Int32
	var wg sync.WaitGroup
	for i := 0; i < 25; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			payload, _, err := cache.GetOrLoad(context.Background(), "/checkout-data", func(ctx context.Context) (int, string, []byte, error) {
				upstreamCalls.Add(1)
				time.Sleep(25 * time.Millisecond)
				return http.StatusOK, "application/json", []byte(`{"success":true}`), nil
			})
			if err != nil || payload == nil || payload.status != http.StatusOK {
				t.Errorf("unexpected cache error: %v", err)
			}
		}()
	}
	wg.Wait()

	if upstreamCalls.Load() != 1 {
		t.Fatalf("expected singleflight to trigger 1 upstream call, got %d", upstreamCalls.Load())
	}
}

func TestPaymentStatusAndSecurityGuards(t *testing.T) {
	// 1. Pure COD -> auto 'COD Verified'
	ps, os := NormalizePaymentStatus("COD", 0, "", "", "", "", "Pending")
	if ps != "COD Verified" || os != "Pending" {
		t.Fatalf("expected COD Verified / Pending, got %s / %s", ps, os)
	}
	// 2. Advance / manual trx -> 'Paid Pending' + Pending
	ps2, os2 := NormalizePaymentStatus("bKash", 150, "TRX999", "017", "", "Paid", "Confirmed")
	if ps2 != "Paid" {
		t.Fatalf("expected Paid if verified Paid, got %s", ps2)
	}
	ps3, os3 := NormalizePaymentStatus("Hybrid COD", 150, "TRX999", "017", "", "Paid Pending", "Confirmed")
	if ps3 != "Paid Pending" || os3 != "Pending" {
		t.Fatalf("expected Paid Pending / Pending, got %s / %s", ps3, os3)
	}

	// 3. JWT Sign & Verify roundtrip
	tok, err := SignAdminToken(map[string]any{"sub": "adm_1", "role": "master_admin", "exp": time.Now().Add(time.Hour).UnixMilli()}, "test-secret")
	if err != nil || VerifyAdminToken(tok, "test-secret") == nil {
		t.Fatalf("expected valid HMAC admin token")
	}
	if VerifyAdminToken(tok, "wrong-secret") != nil {
		t.Fatalf("expected invalid secret rejection")
	}

	// 4. D1 query guard blocks non-admin table dumps
	if IsSafePublicOrderLookup("SELECT * FROM settings", nil) {
		t.Fatalf("must reject non-admin query on settings")
	}
	if IsSafePublicOrderLookup("SELECT * FROM orders", nil) {
		t.Fatalf("must reject non-admin bulk orders dump without WHERE")
	}
	if !IsSafePublicOrderLookup("SELECT o.*, b.name as brand_name FROM orders o LEFT JOIN brands b ON b.id = o.brand_id WHERE (o.id = ? OR o.order_group_id = ?) AND o.customer_phone = ?", []any{"ORD1", "ORD1", "017"}) {
		t.Fatalf("must allow valid parameterized public order tracking lookup")
	}

	// 5. PHP-compatible PBKDF2-SHA256 hash & verify roundtrip (master_admin.json / staff.json)
	pb := hashSecretPbkdf2("TestPass123!")
	if !verifyPasswordNative("TestPass123!", pb) {
		t.Fatalf("expected valid PBKDF2 password verification")
	}
	if verifyPasswordNative("WrongPass", pb) {
		t.Fatalf("expected wrong PBKDF2 password rejection")
	}

	// 6. Single-use OTP challenge roundtrip + purpose isolation (delete_master rejected on login)
	tmpDir := t.TempDir()
	t.Setenv("PRIVATE_DATA_DIR", tmpDir)
	chID, otp, _, err := createOtpChallengeNative(OtpChallengeRecord{Purpose: "login_master", Username: "m@example.com", Role: "master_admin"})
	if err != nil || chID == "" || len(otp) != 6 {
		t.Fatalf("expected 6-digit OTP challenge, got err=%v otp=%q", err, otp)
	}
	if rec, _ := verifyOtpChallengeNative(chID, "000000", ""); rec != nil && otp != "000000" {
		t.Fatalf("expected wrong OTP rejection")
	}
	if rec, msg := verifyOtpChallengeNative(chID, otp, ""); rec == nil {
		t.Fatalf("expected valid OTP acceptance, got msg=%s", msg)
	}
	if rec, _ := verifyOtpChallengeNative(chID, otp, ""); rec != nil {
		t.Fatalf("expected consumed OTP reuse rejection")
	}
	delID, delOTP, _, err := createOtpChallengeNative(OtpChallengeRecord{Purpose: "delete_master", Username: "m@example.com", Role: "master_admin"})
	if err != nil {
		t.Fatalf("expected delete_master challenge, got err=%v", err)
	}
	if rec, _ := verifyOtpChallengeNative(delID, delOTP, ""); rec != nil {
		t.Fatalf("expected delete_master OTP to be rejected on login path")
	}
	if rec, msg := verifyOtpChallengeNative(delID, delOTP, "delete_master"); rec == nil {
		t.Fatalf("expected delete_master OTP acceptance for delete_master purpose, got msg=%s", msg)
	}

	// 7. Brute-force login rate limit (5 fails -> 300s lockout)
	for i := 0; i < 5; i++ {
		recordLoginFailure("203.0.113.9", "tester")
	}
	if locked, waitSec := checkLoginRateLimit("203.0.113.9"); !locked || waitSec <= 0 {
		t.Fatalf("expected IP lockout after 5 fails, got locked=%v waitSec=%d", locked, waitSec)
	}
	clearLoginRateLimit("203.0.113.9")
	if locked, _ := checkLoginRateLimit("203.0.113.9"); locked {
		t.Fatalf("expected IP unlock after clearLoginRateLimit")
	}
	_ = os2
}
