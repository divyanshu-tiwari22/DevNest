const dotenv = require('dotenv');

let loaded = false;

/**
 * Loads application configuration from .env and process environment variables.
 * Preserves defaults matching the DevPulse platform specification.
 */
function loadConfig() {
  if (!loaded) {
    const result = dotenv.config();
    if (result.error && process.env.NODE_ENV !== 'test') {
      console.log('No .env file found, reading configuration from environment');
    }
    loaded = true;
  }

  const rawExpire =
    process.env.ACCESS_TOKEN_EXPIRE_MINUTES ||
    process.env.ACESS_TOKEN_EXPIRE_MINUTES ||
    '1440';
  const parsedExpire = Number.parseInt(rawExpire, 10);

  return {
    databaseUrl:
      process.env.DATABASE_URL ||
      'postgres://devpulse:devpulse@localhost:5432/devpulse?sslmode=disable',
    redisUrl: process.env.REDIS_URL || 'localhost:6379',
    secretKey: process.env.SECRET_KEY || 'devpulse-super-secret-jwt-key-2026',
    jwtAlgorithm: process.env.JWT_ALGORITHM || 'HS256',
    accessTokenExpireMinutes: Number.isFinite(parsedExpire) && parsedExpire > 0 ? parsedExpire : 1440,
    githubClientId: process.env.GITHUB_CLIENT_ID || '',
    githubClientSecret: process.env.GITHUB_CLIENT_SECRET || '',
    githubToken: process.env.GITHUB_TOKEN || '',
    githubWebhookSecret:
      process.env.GITHUB_WEBHOOK_SECRET || 'devpulse-webhook-secret-2026',
    frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
    port: process.env.PORT || '8000',
  };
}

module.exports = {
  loadConfig,
};

