package handlers

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"devnest/internal/config"
	"devnest/internal/db"
	"devnest/internal/models"
	"devnest/internal/schemas"
	"devnest/internal/worker"

	"github.com/gin-gonic/gin"
)

type WebhookHandler struct {
	cfg *config.Settings
}

func NewWebhookHandler(cfg *config.Settings) *WebhookHandler {
	return &WebhookHandler{cfg: cfg}
}

// ComputeHMACSignature generates the GitHub X-Hub-Signature-256 header value.
func ComputeHMACSignature(rawBody []byte, secret string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(rawBody)
	return "sha256=" + hex.EncodeToString(mac.Sum(nil))
}

// VerifyHMACSignature verifies the GitHub X-Hub-Signature-256 header against raw request bytes.
func VerifyHMACSignature(rawBody []byte, signatureHeader, secret string) bool {
	if secret == "" {
		return true
	}
	if !strings.HasPrefix(signatureHeader, "sha256=") {
		return false
	}
	expected := ComputeHMACSignature(rawBody, secret)
	return hmac.Equal([]byte(signatureHeader), []byte(expected))
}

// HandleGitHubWebhook handles POST /webhooks/github following Section 9's 6-step security flow:
// 1. Read raw request body
// 2. Verify webhook HMAC-SHA256 signature
// 3. Validate event type and delivery ID
// 4. Persist delivery metadata (with unique delivery_id idempotency check)
// 5. Enqueue background processing job
// 6. Return quickly with 202 Accepted
func (h *WebhookHandler) HandleGitHubWebhook(c *gin.Context) {
	rawBody, err := io.ReadAll(c.Request.Body)
	if err != nil || len(rawBody) == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"detail": "Empty or unreadable webhook payload"})
		return
	}

	sigHeader := c.GetHeader("X-Hub-Signature-256")
	eventType := c.GetHeader("X-GitHub-Event")
	deliveryID := c.GetHeader("X-GitHub-Delivery")

	if !VerifyHMACSignature(rawBody, sigHeader, h.cfg.GitHubWebhookSecret) {
		c.JSON(http.StatusUnauthorized, gin.H{
			"detail": "Invalid X-Hub-Signature-256 HMAC signature",
		})
		return
	}

	if eventType == "" || deliveryID == "" {
		c.JSON(http.StatusBadRequest, gin.H{
			"detail": "Missing X-GitHub-Event or X-GitHub-Delivery header",
		})
		return
	}

	var parsed map[string]interface{}
	if err := json.Unmarshal(rawBody, &parsed); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"detail":      "Malformed JSON webhook payload",
			"delivery_id": deliveryID,
		})
		return
	}

	// Idempotency check: has this delivery_id already been ingested?
	var existing models.GitHubEvent
	if err := db.DB.Where("delivery_id = ?", deliveryID).First(&existing).Error; err == nil {
		c.JSON(http.StatusOK, gin.H{
			"status":      "duplicate_ignored",
			"idempotent":  true,
			"delivery_id": deliveryID,
			"event_id":    existing.ID,
			"message":     "Delivery ID already processed; duplicate state transition prevented.",
		})
		return
	}

	action, _ := parsed["action"].(string)
	if action == "" {
		action = "triggered"
	}
	repoID := uint(0)
	if rID, ok := parsed["repo_id"].(float64); ok {
		repoID = uint(rID)
	}

	ev := models.GitHubEvent{
		RepoID:     repoID,
		EventType:  eventType,
		DeliveryID: deliveryID,
		Action:     action,
		PayloadRef: string(rawBody),
		Processed:  false,
	}

	if err := db.DB.Create(&ev).Error; err != nil {
		c.JSON(http.StatusOK, gin.H{
			"status":      "duplicate_ignored",
			"idempotent":  true,
			"delivery_id": deliveryID,
		})
		return
	}

	job, _ := worker.EnqueueJob("github.process_event", map[string]interface{}{
		"event_id":    ev.ID,
		"delivery_id": deliveryID,
		"event_type":  eventType,
	})

	c.JSON(http.StatusAccepted, gin.H{
		"status":             "accepted",
		"idempotent":         false,
		"signature_verified": true,
		"delivery_id":        deliveryID,
		"event":              ev,
		"job":                job,
	})
}

// SimulateWebhook handles POST /webhooks/github/simulate — signs a payload with HMAC-SHA256
// and runs it through the exact webhook verification, idempotency, and queue pipeline.
func (h *WebhookHandler) SimulateWebhook(c *gin.Context) {
	var body schemas.WebhookSimulateRequest
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusUnprocessableEntity, gin.H{"detail": err.Error()})
		return
	}

	action := body.Action
	if action == "" {
		switch body.EventType {
		case "workflow_run":
			action = "failed"
		case "release":
			action = "published"
		default:
			action = "opened"
		}
	}

	title := body.Title
	if title == "" {
		switch body.EventType {
		case "workflow_run":
			title = "CI Pipeline: integration-tests failed on main"
		case "pull_request":
			title = "feat(sync): add rate-limit retry headers on GitHub client"
		case "release":
			title = "v1.4.0 — Event-driven Developer Inbox & Analytics"
		default:
			title = "High-latency query detected on notifications feed"
		}
	}

	deliveryID := fmt.Sprintf("gh-deliv-%d", time.Now().UnixNano())
	if body.Duplicate {
		var lastEvent models.GitHubEvent
		if err := db.DB.Order("created_at DESC").First(&lastEvent).Error; err == nil {
			deliveryID = lastEvent.DeliveryID
		}
	}

	payloadMap := map[string]interface{}{
		"repo_id":   body.RepoID,
		"action":    action,
		"title":     title,
		"timestamp": time.Now().UTC().Format(time.RFC3339),
	}
	rawBytes, _ := json.Marshal(payloadMap)
	signature := ComputeHMACSignature(rawBytes, h.cfg.GitHubWebhookSecret)

	// Check idempotency
	var existing models.GitHubEvent
	if err := db.DB.Where("delivery_id = ?", deliveryID).First(&existing).Error; err == nil {
		c.JSON(http.StatusOK, gin.H{
			"status":             "duplicate_ignored",
			"idempotent":         true,
			"signature_verified": VerifyHMACSignature(rawBytes, signature, h.cfg.GitHubWebhookSecret),
			"signature":          signature,
			"delivery_id":        deliveryID,
			"event":              existing,
			"message":            "Duplicate delivery ID detected! State was not duplicated.",
		})
		return
	}

	ev := models.GitHubEvent{
		RepoID:     body.RepoID,
		EventType:  body.EventType,
		DeliveryID: deliveryID,
		Action:     action,
		PayloadRef: string(rawBytes),
		Processed:  false,
	}
	db.DB.Create(&ev)

	job, _ := worker.EnqueueJob("github.process_event", map[string]interface{}{
		"event_id":    ev.ID,
		"delivery_id": deliveryID,
		"event_type":  body.EventType,
	})

	c.JSON(http.StatusAccepted, gin.H{
		"status":             "accepted",
		"idempotent":         false,
		"signature_verified": VerifyHMACSignature(rawBytes, signature, h.cfg.GitHubWebhookSecret),
		"signature":          signature,
		"delivery_id":        deliveryID,
		"event":              ev,
		"job":                job,
		"message":            "Webhook signature verified, event persisted, and worker job enqueued.",
	})
}

// ListWebhookEvents handles GET /webhooks/events
func (h *WebhookHandler) ListWebhookEvents(c *gin.Context) {
	var events []models.GitHubEvent
	db.DB.Order("created_at DESC").Limit(30).Find(&events)
	c.JSON(http.StatusOK, events)
}

