const Redis = require('ioredis');

/**
 * CacheStore implements Redis Cache-Aside, Fixed-Window Rate Limiting, and Queue transport
 * using ioredis with automatic fallback to in-memory storage when Redis is unavailable.
 */
class CacheStore {
  constructor(redisUrl = 'localhost:6379') {
    const cleanAddr = (redisUrl || 'localhost:6379').replace(/^redis:\/\//, '');
    this.addr = cleanAddr;
    this.memCache = new Map();
    this.memRate = new Map();
    this.memQueue = [];
    this.hits = 0;
    this.misses = 0;
    this.invalidations = 0;
    this.redisConnected = false;
    this.client = null;

    this._initRedisClient(cleanAddr);
  }

  _initRedisClient(addr) {
    // Allow synthetic unreachable port / disabled mode without noisy retries
    const [hostPart, portPart] = addr.split(':');
    const host = hostPart || 'localhost';
    const port = Number.parseInt(portPart || '6379', 10);

    try {
      this.client = new Redis({
        host,
        port: Number.isFinite(port) ? port : 6379,
        lazyConnect: true,
        connectTimeout: 200,
        commandTimeout: 250,
        maxRetriesPerRequest: 0,
        enableOfflineQueue: false,
        retryStrategy: (times) => {
          if (times > 1) return null;
          return 250;
        },
      });

      this.client.on('ready', () => {
        this.redisConnected = true;
      });
      this.client.on('error', () => {
        this.redisConnected = false;
      });
      this.client.on('close', () => {
        this.redisConnected = false;
      });

      this.client.connect().catch(() => {
        this.redisConnected = false;
      });
    } catch {
      this.redisConnected = false;
      this.client = null;
    }
  }

  async isRedisAlive() {
    if (!this.client) return false;
    try {
      if (this.client.status !== 'ready') {
        await this.client.connect().catch(() => {});
      }
      if (this.client.status !== 'ready') {
        this.redisConnected = false;
        return false;
      }
      const pong = await this.client.ping();
      this.redisConnected = pong === 'PONG' || String(pong).includes('PONG');
      return this.redisConnected;
    } catch {
      this.redisConnected = false;
      return false;
    }
  }

  async backendMode() {
    const alive = await this.isRedisAlive();
    return alive ? 'redis' : 'memory-fallback';
  }

  async stats() {
    const mode = await this.backendMode();
    const total = this.hits + this.misses;
    const hitRatePct = total > 0 ? (this.hits * 100.0) / total : 0.0;

    return {
      mode,
      redis_addr: this.addr,
      hits: this.hits,
      misses: this.misses,
      hit_rate_pct: hitRatePct,
      invalidations: this.invalidations,
      cached_keys: this.memCache.size,
      queue_depth: this.memQueue.length,
    };
  }

  async get(key) {
    if (this.client && this.client.status === 'ready') {
      try {
        const val = await this.client.get(key);
        if (val !== null && val !== '') {
          this.hits += 1;
          return { value: val, hit: true };
        }
      } catch {
        // Fallback to memory cache
      }
    }

    const entry = this.memCache.get(key);
    if (entry && Date.now() < entry.expiresAt) {
      this.hits += 1;
      return { value: entry.value, hit: true };
    }

    if (entry) {
      this.memCache.delete(key);
    }

    this.misses += 1;
    return { value: '', hit: false };
  }

  async set(key, value, ttlSeconds = 60) {
    const ttl = ttlSeconds > 0 ? ttlSeconds : 60;
    if (this.client && this.client.status === 'ready') {
      try {
        await this.client.setex(key, ttl, value);
      } catch {
        // Fallback to memory cache
      }
    }

    this.memCache.set(key, {
      value,
      expiresAt: Date.now() + ttl * 1000,
    });
  }

  async del(key) {
    if (this.client && this.client.status === 'ready') {
      try {
        await this.client.del(key);
      } catch {
        // Ignore Redis error
      }
    }
    this.memCache.delete(key);
    this.invalidations += 1;
  }

  async invalidatePrefix(prefix) {
    let removed = 0;
    for (const key of Array.from(this.memCache.keys())) {
      if (key.startsWith(prefix)) {
        this.memCache.delete(key);
        removed += 1;
        if (this.client && this.client.status === 'ready') {
          try {
            await this.client.del(key);
          } catch {
            // Ignore Redis error
          }
        }
      }
    }
    this.invalidations += Math.max(removed, 1);
    return removed;
  }

  async allowRateLimit(clientKey, limit, windowSeconds) {
    const nowMs = Date.now();
    const nowSec = Math.floor(nowMs / 1000);
    const windowIdx = Math.floor(nowSec / windowSeconds);
    const fullKey = `ratelimit:${clientKey}:${windowIdx}`;
    const resetSec = (windowIdx + 1) * windowSeconds - nowSec;

    if (this.client && this.client.status === 'ready') {
      try {
        const count = await this.client.incr(fullKey);
        if (count === 1) {
          await this.client.expire(fullKey, windowSeconds);
        }
        const remaining = Math.max(0, limit - count);
        return {
          allowed: count <= limit,
          remaining,
          resetSeconds: resetSec,
        };
      } catch {
        // Fallback to in-memory limiter
      }
    }

    let counter = this.memRate.get(fullKey);
    if (!counter || nowMs > counter.expiresAt) {
      counter = {
        count: 0,
        expiresAt: nowMs + windowSeconds * 1000,
      };
    }
    counter.count += 1;
    this.memRate.set(fullKey, counter);

    const remaining = Math.max(0, limit - counter.count);
    return {
      allowed: counter.count <= limit,
      remaining,
      resetSeconds: resetSec,
    };
  }

  async enqueue(queueName, payload) {
    if (this.client && this.client.status === 'ready') {
      try {
        await this.client.lpush(queueName, payload);
      } catch {
        // Ignore Redis error
      }
    }
    this.memQueue.push(payload);
  }

  async dequeue(queueName) {
    if (this.memQueue.length > 0) {
      const item = this.memQueue.shift();
      if (this.client && this.client.status === 'ready') {
        try {
          await this.client.rpop(queueName);
        } catch {
          // Ignore Redis error
        }
      }
      return { value: item, ok: true };
    }

    if (this.client && this.client.status === 'ready') {
      try {
        const val = await this.client.rpop(queueName);
        if (val !== null && val !== '') {
          return { value: val, ok: true };
        }
      } catch {
        // Ignore Redis error
      }
    }

    return { value: '', ok: false };
  }

  async close() {
    if (this.client) {
      try {
        await this.client.quit();
      } catch {
        this.client.disconnect();
      }
      this.client = null;
    }
  }
}

let defaultStore = null;

function initCache(redisUrl) {
  if (defaultStore) {
    defaultStore.close().catch(() => {});
  }
  defaultStore = new CacheStore(redisUrl);
  return defaultStore;
}

function getCacheStore() {
  if (!defaultStore) {
    defaultStore = new CacheStore('localhost:6379');
  }
  return defaultStore;
}

module.exports = {
  CacheStore,
  initCache,
  getCacheStore,
};

