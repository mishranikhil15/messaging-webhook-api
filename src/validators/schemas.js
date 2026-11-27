const Joi = require('joi');
const { WEBHOOK_STATUSES } = require('../utils/constants.js');

const createMessageSchema = Joi.object({
  tenantId: Joi.string().max(64).required(),
  conversationId: Joi.string().max(64).required(),
  to: Joi.string().pattern(/^\+[1-9]\d{6,14}$/).required().messages({
    'string.pattern.base': 'must be a phone number like +919876543210',
  }),
  text: Joi.string().max(1000).required(),
});

const webhookSchema = Joi.object({
  eventId: Joi.string().max(128).required(),
  messageId: Joi.string().max(64).required(),
  status: Joi.string().valid(...WEBHOOK_STATUSES).required(),
  occurredAt: Joi.string().isoDate().required(),
});

const listQuerySchema = Joi.object({
  limit: Joi.number().integer().min(1).max(100).default(20),
  cursor: Joi.string().max(200).allow(''),
});

const tenantHeaderSchema = Joi.string().max(64).required();

module.exports = { createMessageSchema, webhookSchema, listQuerySchema, tenantHeaderSchema };
