package main

import (
	"log"
	"net/http"

	"devnest/internal/cache"
	"devnest/internal/config"
	"devnest/internal/db"
	"devnest/internal/handlers"
	"devnest/internal/middleware"
	"devnest/internal/services"
	"devnest/internal/worker"

	"github.com/gin-gonic/gin"
)

func main() {
	cfg := config.Load()

	if cfg.DatabaseURL == "" {
		log.Fatal("DATABASE_URL is not set")
	}

	// Connect to PostgreSQL and auto-migrate all 14 tables
	db.Connect(cfg.DatabaseURL)

	// Initialize Redis Cache-Aside, Rate Limiter, and Queue Store (with graceful fallback)
	cacheStore := cache.Init(cfg.RedisURL)
	log.Printf("Cache & Queue store initialized (mode: %s)", cacheStore.BackendMode())

	// Start background worker pool
	worker.StartPool(2)

	r := gin.Default()
	r.Use(middleware.CORSMiddleware())
	r.Use(middleware.RateLimitMiddleware(180, 60))

	// Liveness probe
	r.GET("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{
			"status":     "ok",
			"service":    "devpulse-api",
			"version":    "1.0.0",
			"cache_mode": cacheStore.BackendMode(),
		})
	})

	// Readiness probe (checks PostgreSQL and Redis)
	r.GET("/ready", func(c *gin.Context) {
		dbErr := db.Ping()
		if dbErr != nil {
			c.JSON(http.StatusServiceUnavailable, gin.H{
				"status":   "degraded",
				"database": dbErr.Error(),
				"redis":    cacheStore.BackendMode(),
			})
			return
		}
		c.JSON(http.StatusOK, gin.H{
			"status":      "ready",
			"database":    "connected",
			"redis":       cacheStore.BackendMode(),
			"cache_stats": cacheStore.Stats(),
		})
	})

	userSvc := services.NewUserService(db.DB)
	authMW := middleware.AuthMiddleware(cfg)

	// Auth routes (/auth/* and /me)
	authHandler := handlers.NewAuthHandler(userSvc, cfg)
	authGroup := r.Group("/auth")
	authHandler.RegisterRoutes(authGroup, authMW)
	r.GET("/me", authMW, authHandler.GetMe)

	// Users CRUD routes (/users/*)
	userHandler := handlers.NewUserHandler(userSvc)
	usersGroup := r.Group("/users")
	userHandler.RegisterRoutes(usersGroup)

	// Organizations, RBAC Members, Projects & Tasks routes
	wsHandler := handlers.NewWorkspaceHandler()
	r.GET("/organizations", authMW, wsHandler.ListOrganizations)
	r.POST("/organizations", authMW, wsHandler.CreateOrganization)
	r.GET("/organizations/:id/members", authMW, wsHandler.ListMembers)
	r.POST("/organizations/:id/members", authMW, wsHandler.AddMember)

	r.GET("/projects", authMW, wsHandler.ListProjects)
	r.POST("/projects", authMW, wsHandler.CreateProject)

	r.GET("/tasks", authMW, wsHandler.ListTasks)
	r.POST("/tasks", authMW, wsHandler.CreateTask)
	r.PATCH("/tasks/:id", authMW, wsHandler.UpdateTask)
	r.DELETE("/tasks/:id", authMW, wsHandler.DeleteTask)

	// Repositories, Sync, Issues & Pull Requests routes
	repoHandler := handlers.NewRepositoryHandler()
	r.GET("/repositories", authMW, repoHandler.ListRepositories)
	r.POST("/repositories", authMW, repoHandler.ConnectRepository)
	r.GET("/repositories/:id", authMW, repoHandler.GetRepository)
	r.POST("/repositories/:id/sync", authMW, repoHandler.SyncRepository)
	r.GET("/repositories/:id/issues", authMW, repoHandler.ListIssues)
	r.POST("/repositories/:id/issues", authMW, repoHandler.CreateIssue)
	r.PATCH("/repositories/:id/issues/:issueId", authMW, repoHandler.UpdateIssue)
	r.GET("/repositories/:id/pull-requests", authMW, repoHandler.ListPullRequests)

	// GitHub Webhook receiver & simulator routes
	webhookHandler := handlers.NewWebhookHandler(cfg)
	r.POST("/webhooks/github", webhookHandler.HandleGitHubWebhook)
	r.POST("/webhooks/github/simulate", authMW, webhookHandler.SimulateWebhook)
	r.GET("/webhooks/events", authMW, webhookHandler.ListWebhookEvents)

	// Product Intelligence: Developer Inbox, Dashboard, Analytics, Notifications, Jobs, AI
	intelHandler := handlers.NewIntelligenceHandler()
	r.GET("/inbox", authMW, intelHandler.GetInbox)
	r.PATCH("/inbox/:id", authMW, intelHandler.UpdateInboxItem)
	r.POST("/inbox/recompute", authMW, intelHandler.RecomputeInbox)

	r.GET("/dashboard", authMW, intelHandler.GetDashboard)
	r.POST("/dashboard/invalidate-cache", authMW, intelHandler.InvalidateDashboardCache)

	r.GET("/analytics/repositories/:id", authMW, intelHandler.GetRepositoryAnalytics)

	r.GET("/notifications", authMW, intelHandler.ListNotifications)
	r.PATCH("/notifications/:id/read", authMW, intelHandler.MarkNotificationRead)
	r.POST("/notifications/read-all", authMW, intelHandler.MarkAllNotificationsRead)

	r.GET("/jobs", authMW, intelHandler.ListJobs)
	r.POST("/jobs/trigger", authMW, intelHandler.TriggerJob)
	r.POST("/jobs/:id/retry", authMW, intelHandler.RetryJob)

	r.POST("/ai/classify-issue/:id", authMW, intelHandler.ClassifyIssueAI)

	addr := ":" + cfg.Port
	log.Printf("Starting DevPulse API server on %s", addr)
	if err := r.Run(addr); err != nil {
		log.Fatalf("Server failed: %v", err)
	}
}
