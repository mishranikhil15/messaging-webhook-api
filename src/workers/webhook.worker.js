const { webhookQueue, JOB_PROCESS_WEBHOOK_EVENT } = require('../queues/webhook.queue.js');
const { processEvent, markEventDead } = require('../services/processEvent.service.js');
const { logger } = require('../utils/logger.js');

async function handleWebhookJob(job) {
  const outcome = await processEvent(job.data.eventId);
  logger.info({ eventId: job.data.eventId, outcome }, 'webhook event processed');
  return outcome;
}

async function handleWebhookFailure(job, err) {
  if (job.attemptsMade >= job.opts.attempts) {
    await markEventDead(job.data.eventId, err);
    logger.error({ eventId: job.data.eventId }, 'webhook event moved to dead letter');
  }
}

function startWebhookWorker() {
  webhookQueue.process(JOB_PROCESS_WEBHOOK_EVENT, 1, handleWebhookJob);
  webhookQueue.on('failed', handleWebhookFailure);
}

module.exports = { handleWebhookJob, handleWebhookFailure, startWebhookWorker };
