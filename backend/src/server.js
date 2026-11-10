const { loadConfig } = require('./config/config');
const { connectDatabase, closeDatabase } = require('./db/database');
const { initCache } = require('./cache/redisCache');
const { startWorkerPool, stopWorkerPool } = require('./worker/backgroundWorker');
const { createApp } = require('./app');

async function startServer() {
  const cfg = loadConfig();

  if (!cfg.databaseUrl) {
    console.error('DATABASE_URL is not set');
    process.exit(1);
  }

  await connectDatabase(cfg.databaseUrl);

  const cacheStore = initCache(cfg.redisUrl);
  const mode = await cacheStore.backendMode();
  console.log(`Cache & Queue store initialized (mode: ${mode})`);

  startWorkerPool(2);

  const app = createApp(cfg);
  const port = Number.parseInt(cfg.port, 10) || 8000;

  const server = app.listen(port, () => {
    console.log(`Starting DevPulse API server on :${port}`);
  });

  const shutdown = async (signal) => {
    console.log(`Received ${signal}, shutting down DevPulse API server gracefully...`);
    stopWorkerPool();
    server.close(async () => {
      await cacheStore.close();
      await closeDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startServer().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});

