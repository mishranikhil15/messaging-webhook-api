const express = require('express');
const pinoHttp = require('pino-http');
const { randomUUID } = require('node:crypto');
const { logger } = require('./utils/logger.js');
const routes = require('./routes/index.js');
const { notFoundHandler, errorHandler } = require('./middleware/error.js');

const app = express();

app.use(pinoHttp({
  logger,
  genReqId: (req, res) => {
    const id = req.headers['x-request-id'] || randomUUID();
    res.setHeader('x-request-id', id);
    return id;
  },
}));

app.use(express.json({
  verify: (req, _res, buf) => {
    req.rawBody = buf;
  },
}));

app.use(routes);
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
