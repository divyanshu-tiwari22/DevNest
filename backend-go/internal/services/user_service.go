package services

import (
	"errors"
	"fmt"
	"strings"

	"devnest/internal/auth"
	"devnest/internal/db"
	"devnest/internal/models"
	"devnest/internal/schemas"
	"devnest/internal/worker"

	"gorm.io/gorm"
)

type UserService struct {
	db *gorm.DB
}

func NewUserService(database *gorm.DB) *UserService {
	return &UserService{db: database}
}

func (s *UserService) CreateUser(data schemas.UserCreate) (*models.User, error) {
	hash, err := auth.HashPassword(data.Password)
	if err != nil {
		return nil, err
	}

	name := data.Name
	if name == "" {
		name = data.Username
	}
	ghUser := data.GitHubUsername
	if ghUser == "" {
		ghUser = data.Username
	}

	user := &models.User{
		Email:          data.Email,
		Username:       data.Username,
		Name:           name,
		PasswordHash:   hash,
		GitHubUsername: ghUser,
		AvatarURL:      fmt.Sprintf("https://api.dicebear.com/7.x/identicon/svg?seed=%s", data.Username),
	}

	if err := s.db.Create(user).Error; err != nil {
		return nil, err
	}

	if org, err := db.EnsureUserWorkspace(user); err == nil && org != nil {
		worker.RecomputeDeveloperInbox(user.ID, org.ID)
	}
	return user, nil
}

func (s *UserService) GetUsers(page, limit int, search, sortBy, order string) ([]models.User, int64, error) {
	var users []models.User
	var total int64

	query := s.db.Model(&models.User{})

	if search != "" {
		like := "%" + strings.ToLower(search) + "%"
		query = query.Where("LOWER(username) LIKE ? OR LOWER(email) LIKE ?", like, like)
	}

	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}

	allowed := map[string]string{
		"id":         "id",
		"username":   "username",
		"email":      "email",
		"created_at": "created_at",
	}
	col, ok := allowed[sortBy]
	if !ok {
		col = "id"
	}

	dir := "ASC"
	if strings.ToLower(order) == "desc" {
		dir = "DESC"
	}

	offset := (page - 1) * limit
	if err := query.Order(col + " " + dir).Offset(offset).Limit(limit).Find(&users).Error; err != nil {
		return nil, 0, err
	}

	return users, total, nil
}

func (s *UserService) GetUserByID(id uint) (*models.User, error) {
	var user models.User
	if err := s.db.First(&user, id).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return &user, nil
}

func (s *UserService) UpdateUser(user *models.User, data schemas.UserUpdate) (*models.User, error) {
	updates := map[string]interface{}{}
	if data.Email != nil {
		updates["email"] = *data.Email
	}
	if data.Username != nil {
		updates["username"] = *data.Username
	}
	if data.Name != nil {
		updates["name"] = *data.Name
	}
	if data.GitHubUsername != nil {
		updates["github_username"] = *data.GitHubUsername
	}

	if len(updates) == 0 {
		return user, nil
	}

	if err := s.db.Model(user).Updates(updates).Error; err != nil {
		return nil, err
	}
	return user, nil
}

func (s *UserService) DeleteUser(user *models.User) error {
	return s.db.Delete(user).Error
}

func (s *UserService) RegisterUser(data schemas.UserCreate) (*models.User, error) {
	var existing models.User
	err := s.db.Where("email = ? OR username = ?", data.Email, data.Username).First(&existing).Error
	if err == nil {
		return nil, errors.New("User already exists")
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, err
	}

	return s.CreateUser(data)
}

func (s *UserService) AuthenticateUser(usernameOrEmail, password string) (*models.User, error) {
	var user models.User
	if err := s.db.Where("username = ? OR email = ?", usernameOrEmail, usernameOrEmail).First(&user).Error; err != nil {
		return nil, nil
	}

	if !auth.VerifyPassword(password, user.PasswordHash) {
		return nil, nil
	}

	if org, err := db.EnsureUserWorkspace(&user); err == nil && org != nil {
		worker.RecomputeDeveloperInbox(user.ID, org.ID)
	}
	return &user, nil
}

// GetOrCreateDemoUser creates or retrieves the ready-to-use demo engineer account.
func (s *UserService) GetOrCreateDemoUser() (*models.User, error) {
	var user models.User
	if err := s.db.Where("username = ?", "alex-dev").First(&user).Error; err == nil {
		if org, err := db.EnsureUserWorkspace(&user); err == nil && org != nil {
			worker.RecomputeDeveloperInbox(user.ID, org.ID)
		}
		return &user, nil
	}

	return s.CreateUser(schemas.UserCreate{
		Email:          "alex@devpulse.dev",
		Username:       "alex-dev",
		Name:           "Alex Rivera",
		Password:       "demo1234",
		GitHubUsername: "alex-dev",
	})
}
