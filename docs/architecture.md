# Architecture & System Overview

> **Project Name:** DevNest  
> **Codename:** Devpulse  
> **Backend:** Go 1.22 (Gin + GORM)  
> **Frontend:** React 18 + TypeScript + Vite  
> **Database:** PostgreSQL 17  

---

## High-Level Architecture

The platform follows a layered clean-architecture design:

```
                  ┌────────────────────────┐
                  │ Client (React / Vite)  │
                  └───────────┬────────────┘
                              │ HTTP / JSON
                              ▼
                  ┌────────────────────────┐
                  │  Gin Engine (:8000)    │
                  └───────────┬────────────┘
                              │
               ┌──────────────┴──────────────┐
               │                             │
    ┌──────────▼──────────┐       ┌──────────▼──────────┐
    │  Auth Middleware    │       │   Public Handlers   │
    │  (JWT Validation)   │       │  (/health, /auth)   │
    └──────────┬──────────┘       └──────────┬──────────┘
               │                             │
    ┌──────────▼──────────┐                  │
    │ Protected Handlers  │                  │
    │ (/users, /auth/me)  │                  │
    └──────────┬──────────┘                  │
               │                             │
               └──────────────┬──────────────┘
                              ▼
                  ┌────────────────────────┐
                  │    Service Layer       │
                  │     (UserService)      │
                  └───────────┬────────────┘
                              ▼
                  ┌────────────────────────┐
                  │  GORM & PostgreSQL 17  │
                  └────────────────────────┘
```

---

## Directory Structure

```
DevNest/
├── backend/                     # Original Python/FastAPI backend (archived for reference)
│   └── app/
│       ├── main.py
│       ├── core/config.py
│       ├── db/session.py
│       ├── models/user.py
│       ├── schemas/user.py
│       ├── schemas/auth.py
│       ├── routers/usersRoute.py
│       ├── services/user_service.py
│       ├── auth/router.py
│       ├── auth/service.py
│       ├── auth/security.py
│       └── auth/dependencies.py
│
├── backend-go/                  # Go Backend Implementation
│   ├── cmd/
│   │   └── server/
│   │       └── main.go          # Application Entrypoint
│   ├── internal/
│   │   ├── config/
│   │   │   └── config.go        # Environment and Settings Loader
│   │   ├── db/
│   │   │   └── db.go            # GORM PostgreSQL Connection
│   │   ├── models/
│   │   │   └── user.go          # GORM Database Models
│   │   ├── schemas/
│   │   │   └── user.go          # Request & Response DTOs
│   │   ├── auth/
│   │   │   └── security.go      # JWT and Bcrypt Helper Functions
│   │   ├── services/
│   │   │   └── user_service.go  # Business Logic
│   │   ├── handlers/
│   │   │   ├── users.go         # /users HTTP Handlers
│   │   │   └── auth.go          # /auth HTTP Handlers
│   │   └── middleware/
│   │       └── auth.go          # JWT Auth Middleware
│   ├── go.mod
│   ├── go.sum                   # Dependency Checksums
│   └── .env.example
│
├── frontend/                    # React 18 + Vite Frontend
│   ├── src/
│   │   ├── App.tsx
│   │   └── main.tsx
│   ├── package.json
│   └── vite.config.ts
│
├── docs/                        # Modular Project Documentation
│   ├── README.md
│   ├── architecture.md
│   ├── setup-and-installation.md
│   ├── backend-packages.md
│   ├── api-reference.md
│   ├── database.md
│   ├── migration-guide.md
│   ├── frontend.md
│   └── changelog.md
│
├── docker-compose.yml           # Local PostgreSQL 17 Service
└── README.md
```
