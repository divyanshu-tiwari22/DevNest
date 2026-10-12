package handlers

import (
	"math"
	"net/http"
	"strconv"
	"strings"

	"devnest/internal/schemas"
	"devnest/internal/services"

	"github.com/gin-gonic/gin"
)

type UserHandler struct {
	svc *services.UserService
}

func NewUserHandler(svc *services.UserService) *UserHandler {
	return &UserHandler{svc: svc}
}

func (h *UserHandler) RegisterRoutes(rg *gin.RouterGroup) {
	rg.POST("", h.CreateUser)
	rg.POST("/", h.CreateUser)
	rg.GET("", h.GetUsers)
	rg.GET("/", h.GetUsers)
	rg.GET("/:id", h.GetUserByID)
	rg.PATCH("/:id", h.UpdateUser)
	rg.DELETE("/:id", h.DeleteUser)
}

func (h *UserHandler) CreateUser(c *gin.Context) {
	var body schemas.UserCreate
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusUnprocessableEntity, gin.H{"detail": err.Error()})
		return
	}

	user, err := h.svc.CreateUser(body)
	if err != nil {
		errMsg := err.Error()
		if strings.Contains(errMsg, "users_username_key") || (strings.Contains(errMsg, "unique") && strings.Contains(errMsg, "username")) {
			c.JSON(http.StatusConflict, gin.H{"detail": "Username already exists"})
			return
		}
		if strings.Contains(errMsg, "users_email_key") || (strings.Contains(errMsg, "unique") && strings.Contains(errMsg, "email")) {
			c.JSON(http.StatusConflict, gin.H{"detail": "Email already exists"})
			return
		}
		c.JSON(http.StatusConflict, gin.H{"detail": "User already exists"})
		return
	}

	c.JSON(http.StatusCreated, toUserResp(user))
}

func (h *UserHandler) GetUsers(c *gin.Context) {
	page := queryInt(c, "page", 1)
	limit := queryInt(c, "limit", 20)
	search := c.Query("search")
	sortBy := queryStr(c, "sort_by", "id")
	order := queryStr(c, "order", "asc")

	if page < 1 {
		c.JSON(http.StatusBadRequest, gin.H{"detail": "Page must be greater than or equal to 1"})
		return
	}
	if limit < 1 || limit > 100 {
		c.JSON(http.StatusBadRequest, gin.H{"detail": "Limit must be between 1 and 100"})
		return
	}
	if order != "asc" && order != "desc" {
		c.JSON(http.StatusBadRequest, gin.H{"detail": "Order must be 'asc' or 'desc'"})
		return
	}

	users, total, err := h.svc.GetUsers(page, limit, search, sortBy, order)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"detail": err.Error()})
		return
	}

	items := make([]schemas.UserResponse, len(users))
	for i := range users {
		items[i] = toUserResp(&users[i])
	}

	totalPages := int(math.Ceil(float64(total) / float64(limit)))

	c.JSON(http.StatusOK, schemas.UserListResponse{
		Items:      items,
		Page:       page,
		Limit:      limit,
		Total:      total,
		TotalPages: totalPages,
	})
}

func (h *UserHandler) GetUserByID(c *gin.Context) {
	id, err := parseID(c)
	if err != nil {
		return
	}

	user, err := h.svc.GetUserByID(uint(id))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"detail": err.Error()})
		return
	}
	if user == nil {
		c.JSON(http.StatusNotFound, gin.H{"detail": "User not found"})
		return
	}

	c.JSON(http.StatusOK, toUserResp(user))
}

func (h *UserHandler) UpdateUser(c *gin.Context) {
	id, err := parseID(c)
	if err != nil {
		return
	}

	user, err := h.svc.GetUserByID(uint(id))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"detail": err.Error()})
		return
	}
	if user == nil {
		c.JSON(http.StatusNotFound, gin.H{"detail": "User not found"})
		return
	}

	var body schemas.UserUpdate
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusUnprocessableEntity, gin.H{"detail": err.Error()})
		return
	}

	updated, err := h.svc.UpdateUser(user, body)
	if err != nil {
		errMsg := err.Error()
		if strings.Contains(errMsg, "users_username_key") {
			c.JSON(http.StatusConflict, gin.H{"detail": "Username already exists"})
			return
		}
		if strings.Contains(errMsg, "users_email_key") {
			c.JSON(http.StatusConflict, gin.H{"detail": "Email already exists"})
			return
		}
		c.JSON(http.StatusConflict, gin.H{"detail": "Update conflicts with existing user data"})
		return
	}

	c.JSON(http.StatusOK, toUserResp(updated))
}

func (h *UserHandler) DeleteUser(c *gin.Context) {
	id, err := parseID(c)
	if err != nil {
		return
	}

	user, err := h.svc.GetUserByID(uint(id))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"detail": err.Error()})
		return
	}
	if user == nil {
		c.JSON(http.StatusNotFound, gin.H{"detail": "User not found"})
		return
	}

	if err := h.svc.DeleteUser(user); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"detail": err.Error()})
		return
	}

	c.Status(http.StatusNoContent)
}

func parseID(c *gin.Context) (int64, error) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"detail": "Invalid ID"})
		return 0, err
	}
	return id, nil
}

func queryInt(c *gin.Context, key string, def int) int {
	v := c.Query(key)
	if v == "" {
		return def
	}
	n, err := strconv.Atoi(v)
	if err != nil {
		return def
	}
	return n
}

func queryStr(c *gin.Context, key, def string) string {
	if v := c.Query(key); v != "" {
		return v
	}
	return def
}
