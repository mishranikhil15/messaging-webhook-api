const { HTTP_STATUS } = require('../utils/constants.js');
const { createMessage, getMessage, listMessages } = require('../services/message.service.js');
const { sendSuccess } = require('../utils/response.js');

function toResponse(m) {
  return {
    id: m.messageId,
    tenantId: m.tenantId,
    conversationId: m.conversationId,
    to: m.recipient,
    text: m.body,
    status: m.status,
    timestamps: {
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
      sentAt: m.sentAt,
      deliveredAt: m.deliveredAt,
      readAt: m.readAt,
      failedAt: m.failedAt,
    },
  };
}

class MessageController {
  static async create(req, res, next) {
    try {
      const message = await createMessage(req.tenantId, req.body);
      req.log.info({ messageId: message.messageId, tenantId: req.tenantId }, 'message created');
      sendSuccess(res, toResponse(message), HTTP_STATUS.CREATED);
    } catch (error) {
      next(error);
    }
  }

  static async get(req, res, next) {
    try {
      const message = await getMessage(req.tenantId, req.params.messageId);
      sendSuccess(res, toResponse(message));
    } catch (error) {
      next(error);
    }
  }

  static async listByConversation(req, res, next) {
    try {
      const { messages, hasMore, nextCursor } = await listMessages(
        req.tenantId,
        req.params.conversationId,
        req.validQuery,
      );
      sendSuccess(res, messages.map(toResponse), HTTP_STATUS.OK, {
        pagination: { limit: req.validQuery.limit, hasMore, nextCursor },
      });
    } catch (error) {
      next(error);
    }
  }
}

module.exports = MessageController;
