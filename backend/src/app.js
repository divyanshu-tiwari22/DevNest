const express = require('express');
const helmet = require('helmet');
const morgan = require('morgan');

const { getCacheStore } = require('./cache/redisCache');
const { pingDatabase } = require('./db/database');
const { corsMiddleware } = require('./middleware/corsMiddleware');
const { rateLimitMiddleware } = require('./middleware/rateLimitMiddleware');
const { createAuthMiddleware } = require('./middleware/authMiddleware');
const { UserService } = require('./services/userService');
const { createAuthRouter } = require('./routes/authRoutes');
const { createUsersRouter } = require('./routes/userRoutes');
const { createOrganizationsRouter } = require('./routes/organizationRoutes');
const { createRepositoriesRouter } = require('./routes/repositoryRoutes');
const { createWebhooksRouter } = require('./routes/webhookRoutes');
const { createIntelligenceRouter } = require('./routes/intelligenceRoutes');

/**
 * Constructs and configures the Express application instance.
 */
function createApp(cfg, options = {}) {
  const app = express();
  const rateLimitMax = options.rateLimitMax ?? 180;
  const rateLimitWindowSec = options.rateLimitWindowSec ?? 60;

  app.set('trust proxy', true);

  app.use(
    helmet({
      crossOriginResourcePolicy: false,
      crossOriginOpenerPolicy: false,
    })
  );
  app.use(corsMiddleware);

  if (process.env.NODE_ENV !== 'test') {
    app.use(morgan('combined'));
  }

  app.use(rateLimitMiddleware(rateLimitMax, rateLimitWindowSec));

  const userService = new UserService();
  const authMW = createAuthMiddleware(cfg);

  // Liveness probe
  app.get('/health', async (req, res) => {
    const cache = getCacheStore();
    res.status(200).json({
      status: 'ok',
      service: 'devpulse-api',
      version: '1.0.0',
      cache_mode: cache ? await cache.backendMode() : 'memory-fallback',
    });
  });

  // Readiness probe (PostgreSQL & Redis)
  app.get('/ready', async (req, res) => {
    const cache = getCacheStore();
    const cacheMode = cache ? await cache.backendMode() : 'memory-fallback';

    try {
      await pingDatabase();
    } catch (err) {
      return res.status(503).json({
        status: 'degraded',
        database: err.message,
        redis: cacheMode,
      });
    }

    return res.status(200).json({
      status: 'ready',
      database: 'connected',
      redis: cacheMode,
      cache_stats: cache ? await cache.stats() : null,
    });
  });

  // Mount /webhooks BEFORE global express.json() so POST /webhooks/github keeps exact raw bytes
  app.use('/webhooks', createWebhooksRouter(cfg, authMW));

  // Global JSON and URL-encoded body parsers
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));

  // Auth routes (/auth/* and /me)
  const { router: authRouter, controller: authController } = createAuthRouter(
    userService,
    cfg,
    authMW
  );
  app.use('/auth', authRouter);
  app.get('/me', authMW, authController.getMe);

  // Users CRUD routes (/users/*)
  app.use('/users', createUsersRouter(userService));

  // Organizations, RBAC Members, Projects & Tasks routes
  app.use('/', createOrganizationsRouter(authMW));

  // Repositories, Sync, Issues & Pull Requests routes
  app.use('/repositories', createRepositoriesRouter(authMW));

  // Product Intelligence: Inbox, Dashboard, Analytics, Notifications, Jobs, AI
  app.use('/', createIntelligenceRouter(authMW));

  // 404 handler
  app.use((req, res) => {
    res.status(404).json({ detail: `Route not found: ${req.method} ${req.originalUrl}` });
  });

  // Centralized error handler
  app.use((err, req, res, _next) => {
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ detail: 'Malformed JSON request body' });
    }
    const status = err.statusCode || 500;
    if (process.env.NODE_ENV !== 'test') {
      console.error('[API Error]', err);
    }
    return res.status(status).json({
      detail: err.message || 'Internal server error',
    });
  });

  return app;
}

module.exports = {
  createApp,
};

