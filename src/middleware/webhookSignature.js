const { createHmac, timingSafeEqual } = require('node:crypto');
const { config } = require('../config/env.js');
const { AppError } = require('../utils/errors.js');
const { HTTP_STATUS } = require('../utils/constants.js');

const invalid = () => new AppError(HTTP_STATUS.UNAUTHORIZED, 'INVALID_SIGNATURE', 'Missing or invalid webhook signature');

function verifyWebhookSignature(req, _res, next) {
  if (!config.webhookSecret) {
    return next(new AppError(HTTP_STATUS.INTERNAL_SERVER_ERROR, 'INTERNAL_ERROR', 'Internal server error'));
  }

  const header = req.get('x-webhook-signature');
  if (!header || !req.rawBody) return next(invalid());

  const expected = createHmac('sha256', config.webhookSecret).update(req.rawBody).digest();
  const given = Buffer.from(header.replace(/^sha256=/, ''), 'hex');

  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return next(invalid());
  next();
}

module.exports = { verifyWebhookSignature };
