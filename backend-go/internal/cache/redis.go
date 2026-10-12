package cache

import (
	"bufio"
	"fmt"
	"io"
	"net"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

type cacheEntry struct {
	Value     string
	ExpiresAt time.Time
}

type rateCounter struct {
	Count     int
	ExpiresAt time.Time
}

// Store implements Redis Cache-Aside, Fixed-Window Rate Limiting, and Queue transport
// over the Redis RESP protocol with automatic fallback to in-memory storage when Redis is unavailable.
type Store struct {
	addr          string
	mu            sync.RWMutex
	memCache      map[string]cacheEntry
	memRate       map[string]rateCounter
	memQueue      []string
	hits          atomic.Int64
	misses        atomic.Int64
	invalidations atomic.Int64
}

var Default *Store

// Init initializes the global Redis/Fallback cache store.
func Init(addr string) *Store {
	if addr == "" {
		addr = "localhost:6379"
	}
	addr = strings.TrimPrefix(addr, "redis://")
	Default = &Store{
		addr:     addr,
		memCache: make(map[string]cacheEntry),
		memRate:  make(map[string]rateCounter),
		memQueue: make([]string, 0),
	}
	return Default
}

// IsRedisAlive checks if the external Redis server responds to PING.
func (s *Store) IsRedisAlive() bool {
	resp, err := s.execRESP("PING")
	return err == nil && (resp == "PONG" || strings.Contains(resp, "PONG"))
}

// BackendMode returns "redis" if connected to Redis or "memory-fallback" in degraded mode.
func (s *Store) BackendMode() string {
	if s.IsRedisAlive() {
		return "redis"
	}
	return "memory-fallback"
}

// Stats returns cache observability counters.
func (s *Store) Stats() map[string]interface{} {
	s.mu.RLock()
	memKeys := len(s.memCache)
	queueLen := len(s.memQueue)
	s.mu.RUnlock()

	hits := s.hits.Load()
	misses := s.misses.Load()
	total := hits + misses
	hitRate := 0.0
	if total > 0 {
		hitRate = float64(hits) * 100.0 / float64(total)
	}

	return map[string]interface{}{
		"mode":          s.BackendMode(),
		"redis_addr":    s.addr,
		"hits":          hits,
		"misses":        misses,
		"hit_rate_pct":  hitRate,
		"invalidations": s.invalidations.Load(),
		"cached_keys":   memKeys,
		"queue_depth":   queueLen,
	}
}

// Get retrieves a key from Redis (or fallback memory cache).
func (s *Store) Get(key string) (string, bool) {
	if val, err := s.execRESP("GET", key); err == nil && val != "" {
		s.hits.Add(1)
		return val, true
	}

	s.mu.RLock()
	entry, ok := s.memCache[key]
	s.mu.RUnlock()

	if ok && time.Now().Before(entry.ExpiresAt) {
		s.hits.Add(1)
		return entry.Value, true
	}

	if ok {
		s.mu.Lock()
		delete(s.memCache, key)
		s.mu.Unlock()
	}

	s.misses.Add(1)
	return "", false
}

// Set stores a key with a TTL in seconds in both Redis (if reachable) and fallback memory.
func (s *Store) Set(key, value string, ttlSeconds int) {
	if ttlSeconds <= 0 {
		ttlSeconds = 60
	}
	_, _ = s.execRESP("SETEX", key, strconv.Itoa(ttlSeconds), value)

	s.mu.Lock()
	s.memCache[key] = cacheEntry{
		Value:     value,
		ExpiresAt: time.Now().Add(time.Duration(ttlSeconds) * time.Second),
	}
	s.mu.Unlock()
}

// Delete removes a specific key.
func (s *Store) Delete(key string) {
	_, _ = s.execRESP("DEL", key)
	s.mu.Lock()
	delete(s.memCache, key)
	s.mu.Unlock()
	s.invalidations.Add(1)
}

// InvalidatePrefix removes all cached keys matching a prefix (e.g., "dashboard:" or "analytics:").
func (s *Store) InvalidatePrefix(prefix string) int {
	removed := 0
	s.mu.Lock()
	for k := range s.memCache {
		if strings.HasPrefix(k, prefix) {
			delete(s.memCache, k)
			removed++
			_, _ = s.execRESP("DEL", k)
		}
	}
	s.mu.Unlock()
	s.invalidations.Add(int64(maxInt(removed, 1)))
	return removed
}

// AllowRateLimit implements a fixed-window rate limiter per client key.
// Returns (allowed, remaining, resetSeconds).
func (s *Store) AllowRateLimit(clientKey string, limit int, windowSeconds int) (bool, int, int) {
	now := time.Now()
	window := now.Unix() / int64(windowSeconds)
	fullKey := fmt.Sprintf("ratelimit:%s:%d", clientKey, window)
	resetSec := int((window+1)*int64(windowSeconds) - now.Unix())

	// Try Redis INCR + EXPIRE first
	if resp, err := s.execRESP("INCR", fullKey); err == nil {
		if count, convErr := strconv.Atoi(strings.TrimSpace(resp)); convErr == nil {
			if count == 1 {
				_, _ = s.execRESP("EXPIRE", fullKey, strconv.Itoa(windowSeconds))
			}
			rem := limit - count
			if rem < 0 {
				rem = 0
			}
			return count <= limit, rem, resetSec
		}
	}

	// Fallback in-memory counter
	s.mu.Lock()
	defer s.mu.Unlock()

	rc, exists := s.memRate[fullKey]
	if !exists || now.After(rc.ExpiresAt) {
		rc = rateCounter{
			Count:     0,
			ExpiresAt: now.Add(time.Duration(windowSeconds) * time.Second),
		}
	}
	rc.Count++
	s.memRate[fullKey] = rc

	rem := limit - rc.Count
	if rem < 0 {
		rem = 0
	}
	return rc.Count <= limit, rem, resetSec
}

// Enqueue pushes a job ID onto the Redis/memory queue.
func (s *Store) Enqueue(queueName, payload string) {
	_, _ = s.execRESP("LPUSH", queueName, payload)
	s.mu.Lock()
	s.memQueue = append(s.memQueue, payload)
	s.mu.Unlock()
}

// Dequeue pops the next job ID from the queue.
func (s *Store) Dequeue(queueName string) (string, bool) {
	s.mu.Lock()
	if len(s.memQueue) > 0 {
		item := s.memQueue[0]
		s.memQueue = s.memQueue[1:]
		s.mu.Unlock()
		_, _ = s.execRESP("RPOP", queueName)
		return item, true
	}
	s.mu.Unlock()

	if val, err := s.execRESP("RPOP", queueName); err == nil && val != "" {
		return val, true
	}
	return "", false
}

// execRESP sends a single command over Redis Serialization Protocol (RESP) with a fast timeout.
func (s *Store) execRESP(args ...string) (string, error) {
	conn, err := net.DialTimeout("tcp", s.addr, 150*time.Millisecond)
	if err != nil {
		return "", err
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(250 * time.Millisecond))

	var sb strings.Builder
	sb.WriteString(fmt.Sprintf("*%d\r\n", len(args)))
	for _, arg := range args {
		sb.WriteString(fmt.Sprintf("$%d\r\n%s\r\n", len(arg), arg))
	}

	if _, err := conn.Write([]byte(sb.String())); err != nil {
		return "", err
	}

	reader := bufio.NewReader(conn)
	line, err := reader.ReadString('\n')
	if err != nil {
		return "", err
	}
	line = strings.TrimRight(line, "\r\n")
	if len(line) == 0 {
		return "", fmt.Errorf("empty RESP response")
	}

	switch line[0] {
	case '+': // Simple string
		return line[1:], nil
	case ':': // Integer
		return line[1:], nil
	case '-': // Error
		return "", fmt.Errorf("redis error: %s", line[1:])
	case '$': // Bulk string
		length, err := strconv.Atoi(line[1:])
		if err != nil || length < 0 {
			return "", fmt.Errorf("nil bulk string")
		}
		buf := make([]byte, length+2)
		if _, err := io.ReadFull(reader, buf); err != nil {
			return "", err
		}
		return string(buf[:length]), nil
	default:
		return line, nil
	}
}

func maxInt(a, b int) int {
	if a > b {
		return a
	}
	return b
}

