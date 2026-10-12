package auth

import (
	"errors"
	"fmt"
	"time"

	"devnest/internal/config"

	"github.com/golang-jwt/jwt/v5"
	"golang.org/x/crypto/bcrypt"
)

// HashPassword hashes a plain-text password using bcrypt.
// Mirrors Python's hash_password() from auth/security.py.
func HashPassword(password string) (string, error) {
	bytes, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return "", err
	}
	return string(bytes), nil
}

// VerifyPassword checks a plain password against a bcrypt hash.
// Mirrors Python's verify_password() from auth/security.py.
func VerifyPassword(plain, hashed string) bool {
	err := bcrypt.CompareHashAndPassword([]byte(hashed), []byte(plain))
	return err == nil
}

// Claims holds the JWT payload.
type Claims struct {
	UserID uint `json:"sub"`
	jwt.RegisteredClaims
}

// CreateAccessToken generates a signed JWT for the given user ID.
// Mirrors Python's create_access_token() from auth/security.py.
func CreateAccessToken(userID uint, cfg *config.Settings) (string, error) {
	expiry := time.Now().UTC().Add(time.Duration(cfg.AccessTokenExpireMinutes) * time.Minute)

	claims := jwt.MapClaims{
		"sub": fmt.Sprintf("%d", userID),
		"exp": expiry.Unix(),
	}

	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	return token.SignedString([]byte(cfg.SecretKey))
}

// DecodeAccessToken validates and parses a JWT, returning the user ID.
// Mirrors Python's decode_access_token() from auth/security.py.
func DecodeAccessToken(tokenStr string, cfg *config.Settings) (uint, error) {
	token, err := jwt.Parse(tokenStr, func(t *jwt.Token) (interface{}, error) {
		if _, ok := t.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, fmt.Errorf("unexpected signing method: %v", t.Header["alg"])
		}
		return []byte(cfg.SecretKey), nil
	})

	if err != nil || !token.Valid {
		return 0, errors.New("invalid or expired token")
	}

	claims, ok := token.Claims.(jwt.MapClaims)
	if !ok {
		return 0, errors.New("invalid token claims")
	}

	subStr, ok := claims["sub"].(string)
	if !ok || subStr == "" {
		return 0, errors.New("missing subject in token")
	}

	var userID uint
	if _, err := fmt.Sscanf(subStr, "%d", &userID); err != nil {
		return 0, errors.New("invalid subject in token")
	}

	return userID, nil
}
