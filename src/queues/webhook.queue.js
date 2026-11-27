const Bull = require('bull');
const { config } = require('../config/env.js');
const { logger } = require('../utils/logger.js');

const JOB_PROCESS_WEBHOOK_EVENT = 'JobProcessWebhookEvent';

const webhookQueue = new Bull('Webhook-Queue', {
  redis: config.redis,
  defaultJobOptions: {
    attempts: 5,
    backoff: { type: 'exponential', delay: 1000 },
    removeOnComplete: true,
    removeOnFail: false,
  },
});

webhookQueue.on('active', (job) => {
  logger.info({ jobId: job.id }, '[Queue] job started');
});

webhookQueue.on('completed', (job) => {
  logger.info({ jobId: job.id }, '[Queue] job completed');
});

webhookQueue.on('failed', (job, err) => {
  logger.error({ jobId: job.id, attempt: job.attemptsMade, err: err.message }, '[Queue] job failed');
});

webhookQueue.on('error', (err) => {
  logger.error({ err: err.code || err.message }, '[Queue] redis error');
});

module.exports = { JOB_PROCESS_WEBHOOK_EVENT, webhookQueue };
