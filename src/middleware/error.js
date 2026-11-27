const { HTTP_STATUS } = require('../utils/constants.js');
const { AppError, toAppError } = require('../utils/errors.js');
const { sendError } = require('../utils/response.js');

function notFoundHandler(_req, _res, next) {
  next(new AppError(HTTP_STATUS.NOT_FOUND, 'ROUTE_NOT_FOUND', 'Route not found'));
}

function errorHandler(err, req, res, _next) {
  const error = toAppError(err);

  if (error.status >= HTTP_STATUS.INTERNAL_SERVER_ERROR) {
    req.log.error({ err: { message: err.message, stack: err.stack } }, 'unhandled error');
  }

  sendError(req, res, error);
}

module.exports = { notFoundHandler, errorHandler };
