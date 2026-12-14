from __future__ import annotations

import logging
import threading
import time
from collections import deque
from dataclasses import dataclass
from typing import Any

import redis
from redis.backoff import NoBackoff
from redis.retry import Retry

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class RateLimitDecision:
    allowed: bool
    remaining: int
    reset_seconds: int


class HybridCacheStore:
    """Hybrid Redis + thread-safe in-memory fallback cache, rate limiter, and FIFO job queue."""

    def __init__(self, raw_redis_url: str = "localhost:6379") -> None:
        raw = (raw_redis_url or "").strip() or "localhost:6379"
        self._full_url: str | None = raw if "://" in raw else None

        cleaned = raw
        if "://" in cleaned:
            cleaned = cleaned.split("://", 1)[1]
        if "@" in cleaned:
            cleaned = cleaned.rsplit("@", 1)[1]
        if "/" in cleaned:
            cleaned = cleaned.split("/", 1)[0]
        self.redis_addr = cleaned

        host = "localhost"
        port = 6379
        if ":" in cleaned:
            host_part, port_part = cleaned.rsplit(":", 1)
            if host_part:
                host = host_part
            try:
                port = int(port_part)
            except ValueError:
                port = 6379
        elif cleaned:
            host = cleaned

        self._host = host
        self._port = port
        self._lock = threading.RLock()
        self._client: redis.Redis | None = None
        self._next_reconnect_at: float = 0.0

        self._mem_cache: dict[str, tuple[str, float]] = {}
        self._mem_rate: dict[str, list[Any]] = {}
        self._mem_queues: dict[str, deque[str]] = {}

        self._hits = 0
        self._misses = 0
        self._invalidations = 0

        self._try_connect_quietly()

    def _try_connect_quietly(self) -> None:
        now = time.monotonic()
        with self._lock:
            if self._client is not None:
                return
            if now < self._next_reconnect_at:
                return
            try:
                no_retry = Retry(NoBackoff(), 0)
                if self._full_url:
                    client = redis.Redis.from_url(
                        self._full_url,
                        socket_connect_timeout=0.25,
                        socket_timeout=0.5,
                        retry=no_retry,
                        decode_responses=True,
                    )
                else:
                    client = redis.Redis(
                        host=self._host,
                        port=self._port,
                        socket_connect_timeout=0.25,
                        socket_timeout=0.5,
                        retry=no_retry,
                        decode_responses=True,
                    )
                if client.ping():
                    self._client = client
                    logger.info("Connected to Redis at %s", self.redis_addr)
            except Exception:
                self._client = None
                self._next_reconnect_at = now + 5.0

    def _client_or_none(self) -> redis.Redis | None:
        with self._lock:
            if self._client is None:
                self._try_connect_quietly()
            return self._client

    def _close_client(self) -> None:
        with self._lock:
            client = self._client
            self._client = None
            self._next_reconnect_at = time.monotonic() + 5.0
        if client is not None:
            try:
                client.close()
            except Exception:
                pass

    def is_redis_alive(self) -> bool:
        client = self._client_or_none()
        if client is None:
            return False
        try:
            return bool(client.ping())
        except Exception:
            self._close_client()
            return False

    def backend_mode(self) -> str:
        return "redis" if self.is_redis_alive() else "memory-fallback"

    def get(self, key: str) -> str | None:
        client = self._client_or_none()
        if client is not None:
            try:
                val = client.get(key)
                if val is not None:
                    with self._lock:
                        self._hits += 1
                    return str(val)
            except Exception:
                self._close_client()

        now = time.time()
        with self._lock:
            entry = self._mem_cache.get(key)
            if entry is not None:
                value, expires_at = entry
                if expires_at > now:
                    self._hits += 1
                    return value
                self._mem_cache.pop(key, None)
            self._misses += 1
        return None

    def set(self, key: str, value: str, ttl_seconds: int = 60) -> None:
        ttl = ttl_seconds if ttl_seconds > 0 else 60
        with self._lock:
            self._mem_cache[key] = (value, time.time() + ttl)

        client = self._client_or_none()
        if client is not None:
            try:
                client.setex(key, ttl, value)
            except Exception:
                self._close_client()

    def delete(self, key: str) -> None:
        with self._lock:
            self._mem_cache.pop(key, None)
        client = self._client_or_none()
        if client is not None:
            try:
                client.delete(key)
            except Exception:
                self._close_client()

    def invalidate_prefix(self, prefix: str) -> int:
        removed = 0
        with self._lock:
            matching = [k for k in self._mem_cache if k.startswith(prefix)]
            for key in matching:
                if self._mem_cache.pop(key, None) is not None:
                    removed += 1

        client = self._client_or_none()
        if client is not None:
            try:
                redis_keys = list(client.scan_iter(match=f"{prefix}*"))
                if redis_keys:
                    deleted = int(client.delete(*redis_keys))
                    if deleted > removed:
                        removed = deleted
            except Exception:
                self._close_client()

        with self._lock:
            self._invalidations += 1
        return removed

    def allow_rate_limit(self, client_key: str, limit: int, window_seconds: int) -> RateLimitDecision:
        win = max(1, window_seconds)
        now_sec = int(time.time())
        window_idx = now_sec // win
        reset_sec = (window_idx + 1) * win - now_sec
        bucket_key = f"ratelimit:{client_key}:{window_idx}"

        client = self._client_or_none()
        if client is not None:
            try:
                count = int(client.incr(bucket_key))
                if count == 1:
                    client.expire(bucket_key, win)
                return RateLimitDecision(
                    allowed=count <= limit,
                    remaining=max(0, limit - count),
                    reset_seconds=reset_sec,
                )
            except Exception:
                self._close_client()

        now = time.time()
        expires_at = now + reset_sec + 1.0
        with self._lock:
            counter = self._mem_rate.get(bucket_key)
            if counter is None or counter[1] <= now:
                counter = [1, expires_at]
                self._mem_rate[bucket_key] = counter
            else:
                counter[0] += 1

            if len(self._mem_rate) > 1000:
                expired = [k for k, v in self._mem_rate.items() if v[1] <= now]
                for k in expired:
                    self._mem_rate.pop(k, None)

            current = int(counter[0])
        return RateLimitDecision(
            allowed=current <= limit,
            remaining=max(0, limit - current),
            reset_seconds=reset_sec,
        )

    def enqueue(self, queue_name: str, payload: str) -> None:
        client = self._client_or_none()
        if client is not None:
            try:
                client.lpush(queue_name, payload)
                return
            except Exception:
                self._close_client()

        with self._lock:
            q = self._mem_queues.setdefault(queue_name, deque())
            q.append(payload)

    def dequeue(self, queue_name: str) -> str | None:
        with self._lock:
            q = self._mem_queues.get(queue_name)
            if q:
                return q.popleft()

        client = self._client_or_none()
        if client is not None:
            try:
                item = client.rpop(queue_name)
                if item is not None:
                    return str(item)
            except Exception:
                self._close_client()
        return None

    def stats(self) -> dict[str, Any]:
        now = time.time()
        with self._lock:
            expired = [k for k, (_, exp) in self._mem_cache.items() if exp <= now]
            for k in expired:
                self._mem_cache.pop(k, None)
            hits = self._hits
            misses = self._misses
            invalidations = self._invalidations
            cached_keys = len(self._mem_cache)
            queue_depth = sum(len(q) for q in self._mem_queues.values())

        total = hits + misses
        hit_rate = round((hits / total) * 100.0, 1) if total > 0 else 0.0

        client = self._client_or_none()
        if client is not None:
            try:
                queue_depth += int(client.llen("devnest:jobs:v1"))
            except Exception:
                pass

        return {
            "mode": self.backend_mode(),
            "redis_addr": self.redis_addr,
            "hits": hits,
            "misses": misses,
            "hit_rate_pct": hit_rate,
            "invalidations": invalidations,
            "cached_keys": cached_keys,
            "queue_depth": queue_depth,
        }

    def close(self) -> None:
        self._close_client()
