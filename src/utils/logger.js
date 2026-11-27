const pino = require('pino');
const { config } = require('../config/env.js');

const logger = pino({
  level: process.env.NODE_ENV === 'test' ? 'silent' : config.logLevel,
  redact: ['req.headers.authorization', 'req.headers.cookie', 'req.headers["x-webhook-signature"]', 'req.body', 'text', 'to'],
});

module.exports = { logger };
