const { HTTP_STATUS } = require('../utils/constants.js');
const { randomUUID } = require('node:crypto');
const { Op } = require('sequelize');
const db = require('../db/models/index.js');
const { AppError, badRequest, notFound } = require('../utils/errors.js');

async function createMessage(tenantId, { conversationId, to, text, tenantId: bodyTenantId }) {
  if (bodyTenantId !== tenantId) {
    throw new AppError(HTTP_STATUS.FORBIDDEN, 'TENANT_MISMATCH', 'tenantId in body does not match x-tenant-id');
  }

  return db.Message.create({
    messageId: `msg_${randomUUID()}`,
    tenantId,
    conversationId,
    recipient: to,
    body: text,
  });
}

async function getMessage(tenantId, messageId) {
  const message = await db.Message.findOne({ where: { messageId, tenantId } });
  if (!message) throw notFound('Message not found');
  return message;
}

function readCursor(cursor) {
  if (!cursor) return 0;

  let id;
  try {
    ({ id } = JSON.parse(Buffer.from(cursor, 'base64url').toString()));
  } catch {
    throw badRequest('INVALID_CURSOR', 'cursor is malformed');
  }

  if (!Number.isInteger(id) || id < 0) throw badRequest('INVALID_CURSOR', 'cursor is malformed');
  return id;
}

async function listMessages(tenantId, conversationId, { limit, cursor }) {
  const lastId = readCursor(cursor);

  const messages = await db.Message.findAll({
    where: { tenantId, conversationId, id: { [Op.gt]: lastId } },
    order: [['id', 'ASC']],
    limit: limit + 1,
  });

  const hasMore = messages.length > limit;
  if (hasMore) messages.pop();

  const nextCursor = hasMore
    ? Buffer.from(JSON.stringify({ id: messages[messages.length - 1].id })).toString('base64url')
    : null;

  return { messages, hasMore, nextCursor };
}

module.exports = { createMessage, getMessage, listMessages };
