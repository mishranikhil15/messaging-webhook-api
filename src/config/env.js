require('dotenv/config');
const dbConfig = require('./database.config.cjs');

const nodeEnv = process.env.NODE_ENV || 'development';

const config = {
  nodeEnv,
  port: Number(process.env.PORT) || 3000,
  logLevel: process.env.LOG_LEVEL || 'info',
  webhookSecret: process.env.WEBHOOK_SECRET || '',
  redis: {
    host: process.env.REDIS_HOST || 'localhost',
    port: Number(process.env.REDIS_PORT) || 6379,
    password: process.env.REDIS_PASSWORD || undefined,
  },
  queueTimeoutMs: Number(process.env.QUEUE_TIMEOUT_MS) || 3000,
  runWorker: process.env.RUN_WORKER !== 'false',
  db: dbConfig[nodeEnv] || dbConfig.development,
};

module.exports = { config };
