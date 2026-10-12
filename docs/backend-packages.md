# Go Backend Package Reference

The Go backend (`backend-go`) is organized into clean, decoupled internal packages following standard Go best practices.

---

## 1. `cmd/server/main.go`

The entrypoint of the application:

- Loads configuration via `config.Load()`
- Initializes database connection via `db.Connect()`
- Sets up the Gin router and registers route groups (`/users`, `/auth`, `/health`)
- Attaches middleware (`middleware.AuthMiddleware`)
- Starts the HTTP server on port `8000`

---

## 2. `internal/config`

Package `config` provides application settings management:

- Loads environment variables directly and via `.env` files using `godotenv`.
- Exposes `Settings` struct with defaults.

---

## 3. `internal/db`

Package `db` manages the PostgreSQL lifecycle:

- Connects using `gorm.io/driver/postgres`.
- Holds the singleton `db.DB` GORM instance.
- Automatically runs `DB.AutoMigrate(&models.User{})` on startup.

---

## 4. `internal/models`

Package `models` contains database entity definitions:

- **`User`**:
  - `ID`: uint primary key
  - `Email`: varchar(255), unique, not null
  - `Username`: varchar(50), unique, not null
  - `PasswordHash`: varchar(255), not null
  - `CreatedAt`: timestamp, auto create time

---

## 5. `internal/schemas`

Package `schemas` contains request and response Data Transfer Objects (DTOs) with validation tags:

- `UserCreate`: input validation with `binding:"required,email"` and `binding:"required"`
- `UserUpdate`: optional pointer fields (`*string`)
- `UserResponse`: output serialization (omits sensitive data like password hash)
- `UserListResponse`: paginated list response
- `Token`: JWT token response (`access_token`, `token_type`)
- `LoginRequest`: credentials input (`username`, `password`)

---

## 6. `internal/auth`

Package `auth` implements security helpers:

- `HashPassword(password string) (string, error)`: bcrypt hashing with default cost
- `VerifyPassword(plain, hashed string) bool`: bcrypt hash comparison
- `CreateAccessToken(userID uint, cfg *config.Settings) (string, error)`: Signs standard JWT HS256 tokens
- `DecodeAccessToken(tokenStr string, cfg *config.Settings) (uint, error)`: Validates claims and parses user ID

---

## 7. `internal/middleware`

Package `middleware` contains HTTP interceptors:

- `AuthMiddleware(cfg *config.Settings)`:
  - Extracts the `Bearer` token from `Authorization` header
  - Validates the token using `auth.DecodeAccessToken`
  - Retrieves the user from the database
  - Attaches `*models.User` to Gin context (`c.Set("currentUser", user)`)
- `GetCurrentUser(c *gin.Context) *models.User`: helper function to extract current authenticated user.

---

## 8. `internal/services`

Package `services` encapsulates core business operations:

- `UserService`:
  - `CreateUser(data schemas.UserCreate) (*models.User, error)`
  - `GetUsers(page, limit int, search, sortBy, order string) ([]models.User, int64, error)`
  - `GetUserByID(id uint) (*models.User, error)`
  - `UpdateUser(user *models.User, data schemas.UserUpdate) (*models.User, error)`
  - `DeleteUser(user *models.User) error`
  - `RegisterUser(data schemas.UserCreate) (*models.User, error)`
  - `AuthenticateUser(username, password string) (*models.User, error)`

---

## 9. `internal/handlers`

Package `handlers` implements HTTP request controllers:

- `UserHandler`: handles `/users` CRUD operations, query parsing, and response status codes
- `AuthHandler`: handles `/auth/register`, `/auth/login`, and `/auth/me` endpoints
