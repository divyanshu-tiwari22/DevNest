const { getCacheStore } = require('../cache/redisCache');

/**
 * Protects API endpoints with a Redis-backed fixed-window rate limiter per client IP.
 */
function rateLimitMiddleware(limit = 180, windowSeconds = 60) {
  return async (req, res, next) => {
    const cache = getCacheStore();
    if (!cache) {
      return next();
    }

    const clientIp =
      (req.headers['x-forwarded-for'] && String(req.headers['x-forwarded-for']).split(',')[0].trim()) ||
      req.ip ||
      req.socket?.remoteAddress ||
      'local';

    const { allowed, remaining, resetSeconds } = await cache.allowRateLimit(
      clientIp,
      limit,
      windowSeconds
    );

    res.setHeader('X-RateLimit-Limit', String(limit));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(resetSeconds));

    if (!allowed) {
      return res.status(429).json({
        detail: `Rate limit exceeded (${limit} requests per ${windowSeconds}s). Retry in ${resetSeconds}s.`,
      });
    }

    return next();
  };
}

module.exports = {
  rateLimitMiddleware,
};

