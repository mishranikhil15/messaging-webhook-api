const { config } = require('./config/env.js');
const db = require('./db/models/index.js');
const app = require('./app.js');
const { startWorkers } = require('./workers/index.js');
const { webhookQueue } = require('./queues/webhook.queue.js');
const { logger } = require('./utils/logger.js');

async function main() {
  try {
    await db.sequelize.authenticate();
  } catch (err) {
    logger.fatal({ err: err.message }, 'cannot connect to PostgreSQL - check DB_* env vars');
    process.exit(1);
  }

  if (!config.webhookSecret) {
    logger.fatal('WEBHOOK_SECRET is not set');
    process.exit(1);
  }

  if (config.runWorker) startWorkers();

  const server = app.listen(config.port, () => {
    logger.info({ port: config.port, worker: config.runWorker }, 'server listening');
  });

  function shutdown(signal) {
    logger.info({ signal }, 'shutting down');
    server.close(async () => {
      await webhookQueue.close();
      await db.sequelize.close();
      process.exit(0);
    });
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main();
