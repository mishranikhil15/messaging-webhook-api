const { UniqueConstraintError } = require('sequelize');
const db = require('../db/models/index.js');
const { webhookQueue, JOB_PROCESS_WEBHOOK_EVENT } = require('../queues/webhook.queue.js');
const { config } = require('../config/env.js');
const { EVENT_STATE, HTTP_STATUS } = require('../utils/constants.js');
const { AppError, conflict, notFound } = require('../utils/errors.js');

async function findExistingEvent({ eventId, messageId, status }) {
  const existing = await db.WebhookEvent.findOne({ where: { eventId } });
  if (!existing) return null;

  if (existing.messageId !== messageId || existing.status !== status) {
    throw conflict('EVENT_ID_REUSED', 'eventId was already used with a different payload');
  }
  return existing;
}

async function addToQueue(event) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new AppError(HTTP_STATUS.SERVICE_UNAVAILABLE, 'QUEUE_UNAVAILABLE', 'Queue is not reachable, please retry')),
      config.queueTimeoutMs,
    );
  });
  const add = webhookQueue.add(JOB_PROCESS_WEBHOOK_EVENT, { eventId: event.eventId }, { jobId: event.eventId });

  try {
    await Promise.race([add, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function receiveWebhook(payload, rawPayload) {
  const message = await db.Message.findOne({ where: { messageId: payload.messageId } });
  if (!message) throw notFound('Unknown messageId');

  const existing = await findExistingEvent(payload);
  if (existing) {
    if (existing.state === EVENT_STATE.PENDING) await addToQueue(existing);
    return { duplicate: true, event: existing };
  }

  let event;
  try {
    event = await db.WebhookEvent.create({
      eventId: payload.eventId,
      messageId: payload.messageId,
      status: payload.status,
      occurredAt: new Date(payload.occurredAt),
      rawPayload,
    });
  } catch (err) {
    if (err instanceof UniqueConstraintError) {
      const saved = await findExistingEvent(payload);
      if (saved) return { duplicate: true, event: saved };
    }
    throw err;
  }

  await addToQueue(event);
  return { duplicate: false, event };
}

module.exports = { receiveWebhook };
