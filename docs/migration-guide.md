# Python to Go Migration Guide

This document outlines the conversion of the original Python/FastAPI backend to the Go 1.22 (Gin + GORM) backend.

---

## 1. File-by-File Mapping

| Python Source File (`backend/app/`) | Go Target File (`backend-go/`)      | Responsibility                                       |
| ----------------------------------- | ----------------------------------- | ---------------------------------------------------- |
| `main.py`                           | `cmd/server/main.go`                | Application setup, routing, server startup           |
| `core/config.py`                    | `internal/config/config.go`         | Environment variables loading and settings struct    |
| `db/session.py`                     | `internal/db/db.go`                 | Database engine connection and session management    |
| `models/user.py`                    | `internal/models/user.go`           | Database entity definitions (SQLAlchemy → GORM)      |
| `schemas/user.py`                   | `internal/schemas/user.go`          | Request and response DTO definitions                 |
| `schemas/auth.py`                   | `internal/schemas/user.go`          | Auth token response schemas                          |
| `routers/usersRoute.py`             | `internal/handlers/users.go`        | Users HTTP handler and routing                       |
| `services/user_service.py`          | `internal/services/user_service.go` | Users CRUD business logic                            |
| `auth/router.py`                    | `internal/handlers/auth.go`         | Authentication HTTP routes (/register, /login, /me)  |
| `auth/service.py`                   | `internal/services/user_service.go` | Authentication operations (register, authenticate)   |
| `auth/security.py`                  | `internal/auth/security.go`         | Bcrypt password hashing and JWT signing/verification |
| `auth/dependencies.py`              | `internal/middleware/auth.go`       | JWT authentication middleware for protected routes   |

---

## 2. Library & Technology Equivalents

| Capability                | Python Ecosystem       | Go Ecosystem                                |
| ------------------------- | ---------------------- | ------------------------------------------- |
| **Web Framework**         | FastAPI + Starlette    | Gin (`github.com/gin-gonic/gin`)            |
| **ORM / Database Access** | SQLAlchemy 2.0         | GORM (`gorm.io/gorm`)                       |
| **PostgreSQL Driver**     | `asyncpg` / `psycopg2` | `gorm.io/driver/postgres`                   |
| **Request Validation**    | Pydantic v2            | Go struct tags (`binding:"required,email"`) |
| **Password Hashing**      | `pwdlib` (bcrypt)      | `golang.org/x/crypto/bcrypt`                |
| **JWT Tokens**            | PyJWT / python-jose    | `github.com/golang-jwt/jwt/v5`              |
| **Environment Config**    | `python-dotenv`        | `github.com/joho/godotenv`                  |
| **HTTP Server Engine**    | Uvicorn (ASGI)         | Native Go `net/http` (encapsulated by Gin)  |

---

## 3. Key Architectural Changes

1. **Authentication Payload:**
   - In Python, `/auth/login` accepted standard form-encoded data (`OAuth2PasswordRequestForm`).
   - In Go, `/auth/login` accepts a clean JSON payload (`{"username": "...", "password": "..."}`).

2. **Middleware Pattern:**
   - In Python, auth dependency injection was managed with `Depends(get_current_user)`.
   - In Go, a Gin middleware function (`middleware.AuthMiddleware`) checks the JWT header and injects `currentUser` into the Gin context.

3. **Performance & Concurrency:**
   - Go compiles to a native standalone binary, drastically reducing memory footprint and startup time compared to Python/Uvicorn.
