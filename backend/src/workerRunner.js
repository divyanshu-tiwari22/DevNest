const { loadConfig } = require('./config/config');
const { connectDatabase, closeDatabase } = require('./db/database');
const { initCache } = require('./cache/redisCache');
const { startWorkerPool, stopWorkerPool } = require('./worker/backgroundWorker');

async function startStandaloneWorker() {
  const cfg = loadConfig();
  await connectDatabase(cfg.databaseUrl);

  const cacheStore = initCache(cfg.redisUrl);
  const mode = await cacheStore.backendMode();
  console.log(`DevPulse standalone worker process started (cache mode: ${mode})`);

  startWorkerPool(4);

  const shutdown = async (signal) => {
    console.log(`DevPulse worker shutting down gracefully (${signal})`);
    stopWorkerPool();
    await cacheStore.close();
    await closeDatabase();
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startStandaloneWorker().catch((err) => {
  console.error('Worker process failed to start:', err);
  process.exit(1);
});

