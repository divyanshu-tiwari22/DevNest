package config

import (
	"log"
	"os"
	"strconv"

	"github.com/joho/godotenv"
)

// Settings holds all application configuration loaded from environment variables.
type Settings struct {
	DatabaseURL              string
	RedisURL                 string
	SecretKey                string
	JWTAlgorithm             string
	AccessTokenExpireMinutes int
	GitHubClientID           string
	GitHubClientSecret       string
	GitHubToken              string
	GitHubWebhookSecret      string
	FrontendURL              string
	Port                     string
}

// Load reads the .env file and returns a populated Settings struct.
func Load() *Settings {
	if err := godotenv.Load(); err != nil {
		log.Println("No .env file found, reading from environment")
	}

	expireMinutes := 1440
	if v := os.Getenv("ACCESS_TOKEN_EXPIRE_MINUTES"); v != "" {
		if parsed, err := strconv.Atoi(v); err == nil {
			expireMinutes = parsed
		}
	} else if v := os.Getenv("ACESS_TOKEN_EXPIRE_MINUTES"); v != "" {
		if parsed, err := strconv.Atoi(v); err == nil {
			expireMinutes = parsed
		}
	}

	return &Settings{
		DatabaseURL:              getEnvOrDefault("DATABASE_URL", "postgres://devpulse:devpulse@localhost:5432/devpulse?sslmode=disable"),
		RedisURL:                 getEnvOrDefault("REDIS_URL", "localhost:6379"),
		SecretKey:                getEnvOrDefault("SECRET_KEY", "devpulse-super-secret-jwt-key-2026"),
		JWTAlgorithm:             getEnvOrDefault("JWT_ALGORITHM", "HS256"),
		AccessTokenExpireMinutes: expireMinutes,
		GitHubClientID:           os.Getenv("GITHUB_CLIENT_ID"),
		GitHubClientSecret:       os.Getenv("GITHUB_CLIENT_SECRET"),
		GitHubToken:              os.Getenv("GITHUB_TOKEN"),
		GitHubWebhookSecret:      getEnvOrDefault("GITHUB_WEBHOOK_SECRET", "devpulse-webhook-secret-2026"),
		FrontendURL:              getEnvOrDefault("FRONTEND_URL", "http://localhost:5173"),
		Port:                     getEnvOrDefault("PORT", "8000"),
	}
}

func getEnvOrDefault(key, defaultVal string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return defaultVal
}
