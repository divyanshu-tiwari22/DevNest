package middleware

import (
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"devnest/internal/auth"
	"devnest/internal/cache"
	"devnest/internal/config"
	"devnest/internal/db"
	"devnest/internal/models"

	"github.com/gin-gonic/gin"
)

// CORSMiddleware configures CORS headers for local and production React clients.
func CORSMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		origin := c.GetHeader("Origin")
		if origin == "" {
			origin = "*"
		}
		c.Header("Access-Control-Allow-Origin", origin)
		c.Header("Access-Control-Allow-Credentials", "true")
		c.Header("Access-Control-Allow-Headers", "Content-Type, Content-Length, Accept-Encoding, Authorization, accept, origin, Cache-Control, X-Requested-With, X-GitHub-Event, X-GitHub-Delivery, X-Hub-Signature-256")
		c.Header("Access-Control-Allow-Methods", "POST, OPTIONS, GET, PUT, PATCH, DELETE")
		c.Header("Access-Control-Expose-Headers", "X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, X-Cache")

		if c.Request.Method == "OPTIONS" {
			c.AbortWithStatus(http.StatusNoContent)
			return
		}
		c.Next()
	}
}

// RateLimitMiddleware protects API endpoints with a Redis-backed fixed-window counter.
func RateLimitMiddleware(limit int, windowSeconds int) gin.HandlerFunc {
	return func(c *gin.Context) {
		if cache.Default == nil {
			c.Next()
			return
		}
		clientIP := c.ClientIP()
		if clientIP == "" {
			clientIP = "local"
		}
		allowed, remaining, resetSec := cache.Default.AllowRateLimit(clientIP, limit, windowSeconds)
		c.Header("X-RateLimit-Limit", strconv.Itoa(limit))
		c.Header("X-RateLimit-Remaining", strconv.Itoa(remaining))
		c.Header("X-RateLimit-Reset", strconv.Itoa(resetSec))

		if !allowed {
			c.AbortWithStatusJSON(http.StatusTooManyRequests, gin.H{
				"detail": fmt.Sprintf("Rate limit exceeded (%d requests per %ds). Retry in %ds.", limit, windowSeconds, resetSec),
			})
			return
		}
		c.Next()
	}
}

// AuthMiddleware validates the Bearer JWT from the Authorization header
// and stores the authenticated *models.User in the Gin context.
func AuthMiddleware(cfg *config.Settings) gin.HandlerFunc {
	return func(c *gin.Context) {
		authHeader := c.GetHeader("Authorization")
		if authHeader == "" || !strings.HasPrefix(authHeader, "Bearer ") {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{
				"detail": "Could not validate credentials",
			})
			return
		}

		tokenStr := strings.TrimPrefix(authHeader, "Bearer ")
		userID, err := auth.DecodeAccessToken(tokenStr, cfg)
		if err != nil {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{
				"detail": "Could not validate credentials",
			})
			return
		}

		var user models.User
		if result := db.DB.First(&user, userID); result.Error != nil {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{
				"detail": "User not found",
			})
			return
		}

		c.Set("currentUser", &user)
		c.Next()
	}
}

// GetCurrentUser retrieves the authenticated user from context.
func GetCurrentUser(c *gin.Context) *models.User {
	val, exists := c.Get("currentUser")
	if !exists || val == nil {
		return nil
	}
	user, _ := val.(*models.User)
	return user
}

// CheckOrgMembership verifies that the user belongs to the organization (RBAC).
// Returns the member's role ("owner", "admin", "member") or empty string if unauthorized.
func CheckOrgMembership(userID, orgID uint) (string, bool) {
	var member models.OrganizationMember
	if err := db.DB.Where("org_id = ? AND user_id = ?", orgID, userID).First(&member).Error; err != nil {
		return "", false
	}
	return member.Role, true
}
