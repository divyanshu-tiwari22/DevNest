package handlers

import (
	"net/http"

	"devnest/internal/auth"
	"devnest/internal/config"
	"devnest/internal/db"
	"devnest/internal/middleware"
	"devnest/internal/models"
	"devnest/internal/schemas"
	"devnest/internal/services"
	"devnest/internal/worker"

	"github.com/gin-gonic/gin"
)

type AuthHandler struct {
	svc *services.UserService
	cfg *config.Settings
}

func NewAuthHandler(svc *services.UserService, cfg *config.Settings) *AuthHandler {
	return &AuthHandler{svc: svc, cfg: cfg}
}

func (h *AuthHandler) RegisterRoutes(rg *gin.RouterGroup, authMW gin.HandlerFunc) {
	rg.POST("/register", h.Register)
	rg.POST("/login", h.Login)
	rg.POST("/demo", h.DemoLogin)
	rg.GET("/me", authMW, h.GetMe)
}

func toUserResp(u *models.User) schemas.UserResponse {
	return schemas.UserResponse{
		ID:             u.ID,
		Email:          u.Email,
		Username:       u.Username,
		Name:           u.Name,
		GitHubUsername: u.GitHubUsername,
		AvatarURL:      u.AvatarURL,
		CreatedAt:      u.CreatedAt,
	}
}

// Register handles POST /auth/register
func (h *AuthHandler) Register(c *gin.Context) {
	var body schemas.UserCreate
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusUnprocessableEntity, gin.H{"detail": err.Error()})
		return
	}

	user, err := h.svc.RegisterUser(body)
	if err != nil {
		c.JSON(http.StatusConflict, gin.H{"detail": err.Error()})
		return
	}

	c.JSON(http.StatusCreated, toUserResp(user))
}

// Login handles POST /auth/login (supports both JSON and form-urlencoded)
func (h *AuthHandler) Login(c *gin.Context) {
	var body schemas.LoginRequest
	if err := c.ShouldBind(&body); err != nil {
		username := c.PostForm("username")
		password := c.PostForm("password")
		if username == "" || password == "" {
			c.JSON(http.StatusUnprocessableEntity, gin.H{"detail": "username and password are required"})
			return
		}
		body.Username = username
		body.Password = password
	}

	user, err := h.svc.AuthenticateUser(body.Username, body.Password)
	if err != nil || user == nil {
		c.JSON(http.StatusUnauthorized, gin.H{
			"detail": "Incorrect username or password",
		})
		return
	}

	token, err := auth.CreateAccessToken(user.ID, h.cfg)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"detail": "Could not create token"})
		return
	}

	c.JSON(http.StatusOK, schemas.Token{
		AccessToken: token,
		TokenType:   "bearer",
		User:        toUserResp(user),
	})
}

// DemoLogin handles POST /auth/demo — logs in or creates the pre-seeded demo engineer workspace.
func (h *AuthHandler) DemoLogin(c *gin.Context) {
	user, err := h.svc.GetOrCreateDemoUser()
	if err != nil || user == nil {
		c.JSON(http.StatusInternalServerError, gin.H{"detail": "Failed to provision demo workspace"})
		return
	}

	token, err := auth.CreateAccessToken(user.ID, h.cfg)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"detail": "Could not create token"})
		return
	}

	c.JSON(http.StatusOK, schemas.Token{
		AccessToken: token,
		TokenType:   "bearer",
		User:        toUserResp(user),
	})
}

// GetMe handles GET /auth/me and GET /me
func (h *AuthHandler) GetMe(c *gin.Context) {
	user := middleware.GetCurrentUser(c)
	if user == nil {
		c.JSON(http.StatusUnauthorized, gin.H{"detail": "Unauthorized"})
		return
	}
	if org, err := db.EnsureUserWorkspace(user); err == nil && org != nil {
		worker.RecomputeDeveloperInbox(user.ID, org.ID)
	}
	c.JSON(http.StatusOK, toUserResp(user))
}
