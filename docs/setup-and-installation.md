# Setup and Installation Guide

This guide walks through configuring prerequisites, environment variables, and running the DevNest Go backend.

---

## 1. System Requirements

| Requirement                 | Minimum Version      | Notes                              |
| --------------------------- | -------------------- | ---------------------------------- |
| **Go**                      | 1.22+                | Backend runtime and toolchain      |
| **PostgreSQL**              | 15+ (17 recommended) | Database server                    |
| **Docker & Docker Compose** | Latest               | Recommended for running PostgreSQL |

---

## 2. Installing Prerequisites

### Option A: Install Go (Linux / Ubuntu)

```bash
# Download Go tarball
wget https://go.dev/dl/go1.22.5.linux-amd64.tar.gz

# Extract to /usr/local
sudo rm -rf /usr/local/go
sudo tar -C /usr/local -xzf go1.22.5.linux-amd64.tar.gz

# Add Go to PATH (add to ~/.bashrc or ~/.zshrc)
echo 'export PATH=$PATH:/usr/local/go/bin' >> ~/.bashrc
source ~/.bashrc

# Verify installation
go version
```

### Option B: PostgreSQL via Docker (Recommended)

Start the PostgreSQL service using the root `docker-compose.yml`:

```bash
# In the project root:
docker compose up -d

# Verify container is running:
docker compose ps
```

### Option C: PostgreSQL Native Installation

```bash
sudo apt update
sudo apt install postgresql postgresql-contrib

# Start service
sudo systemctl start postgresql
sudo systemctl enable postgresql

# Create database and user
sudo -u postgres psql <<EOF
CREATE USER devpulse WITH PASSWORD 'devpulse';
CREATE DATABASE devpulse OWNER devpulse;
GRANT ALL PRIVILEGES ON DATABASE devpulse TO devpulse;
EOF
```

---

## 3. Environment Configuration

1. In the `backend-go` directory, create a `.env` file from the example template:

   ```bash
   cd backend-go
   cp .env.example .env
   ```

2. Configure environment variables in `backend-go/.env`:

```env
DATABASE_URL=postgres://devpulse:devpulse@localhost:5432/devpulse
SECRET_KEY=your-super-secret-key-change-me
JWT_ALGORITHM=HS256
ACCESS_TOKEN_EXPIRE_MINUTES=30
```

### Environment Variable Details

| Variable                      | Required | Default | Description                                 |
| ----------------------------- | -------- | ------- | ------------------------------------------- |
| `DATABASE_URL`                | **Yes**  | —       | PostgreSQL connection DSN                   |
| `SECRET_KEY`                  | **Yes**  | —       | Secret key used for signing JWT tokens      |
| `JWT_ALGORITHM`               | No       | `HS256` | Algorithm for JWT signature                 |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | No       | `30`    | Expiration time of access tokens in minutes |

---

## 4. Running the Backend Server

```bash
# Navigate to Go backend
cd backend-go

# Download all Go dependencies
go mod tidy

# Run the server in development mode
go run ./cmd/server
```

### Building a Standalone Binary

```bash
cd backend-go
go build -o devnest ./cmd/server
./devnest
```

The server will automatically connect to PostgreSQL, run auto-migrations, and listen on **http://localhost:8000**.
