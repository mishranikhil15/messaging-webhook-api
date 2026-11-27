const db = require('../db/models/index.js');
const { EVENT_OUTCOME, EVENT_STATE } = require('../utils/constants.js');

const RANK = { QUEUED: 0, SENT: 1, DELIVERED: 2, READ: 3 };
const TIME_FIELD = { SENT: 'sentAt', DELIVERED: 'deliveredAt', READ: 'readAt', FAILED: 'failedAt' };

function decide(current, incoming) {
  if (current === 'FAILED') return EVENT_OUTCOME.INVALID;
  if (incoming === 'FAILED') {
    return current === 'QUEUED' || current === 'SENT' ? EVENT_OUTCOME.APPLIED : EVENT_OUTCOME.INVALID;
  }
  return RANK[incoming] > RANK[current] ? EVENT_OUTCOME.APPLIED : EVENT_OUTCOME.STALE;
}

async function processEvent(eventId) {
  const transaction = await db.sequelize.transaction();

  try {
    const event = await db.WebhookEvent.findOne({ where: { eventId }, transaction, lock: transaction.LOCK.UPDATE });
    if (!event) throw new Error('event not found');

    if (event.state === EVENT_STATE.DONE) {
      await transaction.commit();
      return event.outcome;
    }

    const message = await db.Message.findOne({
      where: { messageId: event.messageId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!message) throw new Error('message not found');

    const outcome = decide(message.status, event.status);
    const field = TIME_FIELD[event.status];

    if (outcome === EVENT_OUTCOME.APPLIED) {
      message.status = event.status;
      message[field] = message[field] ?? event.occurredAt;
      message.version += 1;
      await message.save({ transaction });
    } else if (outcome === EVENT_OUTCOME.STALE && event.status !== 'FAILED') {
      message[field] = message[field] ?? event.occurredAt;
      await message.save({ transaction });
    }

    event.outcome = outcome;
    event.state = EVENT_STATE.DONE;
    event.lastError = null;
    await event.save({ transaction });

    await transaction.commit();
    return outcome;
  } catch (error) {
    if (!transaction.finished) await transaction.rollback();
    throw error;
  }
}

async function markEventDead(eventId, error) {
  await db.WebhookEvent.update(
    { state: EVENT_STATE.DEAD, lastError: error.message },
    { where: { eventId } },
  );
}

module.exports = { processEvent, markEventDead };
