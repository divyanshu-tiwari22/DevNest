package handlers

import (
	"testing"

	"devnest/internal/cache"
	"devnest/internal/models"
	"devnest/internal/worker"
)

func TestWebhookHMACVerification(t *testing.T) {
	secret := "devpulse-webhook-secret-2026"
	payload := []byte(`{"action":"opened","repo_id":1,"title":"Test PR"}`)

	sig := ComputeHMACSignature(payload, secret)
	if !VerifyHMACSignature(payload, sig, secret) {
		t.Fatalf("expected valid HMAC signature to verify")
	}

	if VerifyHMACSignature(payload, "sha256=deadbeef", secret) {
		t.Fatalf("expected invalid HMAC signature to fail verification")
	}
}

func TestAIIssueClassification(t *testing.T) {
	secIssue := &models.Issue{
		Title:  "Webhook HMAC signature validation bypass",
		Body:   "Verify raw bytes before auth check",
		Labels: "security,bug",
	}
	worker.ClassifyIssueStruct(secIssue)
	if secIssue.AICategory != "security" || secIssue.AIPriority != "P0" {
		t.Fatalf("expected security/P0 classification, got %s/%s", secIssue.AICategory, secIssue.AIPriority)
	}

	perfIssue := &models.Issue{
		Title:  "Slow sequential scan on pull_requests index",
		Body:   "Latency spike on dashboard query",
		Labels: "performance",
	}
	worker.ClassifyIssueStruct(perfIssue)
	if perfIssue.AICategory != "performance" || perfIssue.AIPriority != "P1" {
		t.Fatalf("expected performance/P1 classification, got %s/%s", perfIssue.AICategory, perfIssue.AIPriority)
	}
}

func TestCacheAsideAndRateLimiterFallback(t *testing.T) {
	store := cache.Init("localhost:63999") // unreachable port to test graceful fallback
	store.Set("dashboard:user:1:v1", `{"ok":true}`, 60)

	val, hit := store.Get("dashboard:user:1:v1")
	if !hit || val != `{"ok":true}` {
		t.Fatalf("expected cache hit in fallback mode, got hit=%v val=%s", hit, val)
	}

	store.InvalidatePrefix("dashboard:")
	_, hitAfter := store.Get("dashboard:user:1:v1")
	if hitAfter {
		t.Fatalf("expected cache miss after prefix invalidation")
	}

	allowed1, rem1, _ := store.AllowRateLimit("test-client", 2, 60)
	allowed2, rem2, _ := store.AllowRateLimit("test-client", 2, 60)
	allowed3, _, _ := store.AllowRateLimit("test-client", 2, 60)

	if !allowed1 || rem1 != 1 || !allowed2 || rem2 != 0 || allowed3 {
		t.Fatalf("unexpected rate limit behavior: allowed1=%v allowed2=%v allowed3=%v", allowed1, allowed2, allowed3)
	}
}

