const { HTTP_STATUS } = require('./constants.js');
class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const badRequest = (code, message, details) => new AppError(HTTP_STATUS.BAD_REQUEST, code, message, details);
const notFound = (message = 'Resource not found') => new AppError(HTTP_STATUS.NOT_FOUND, 'NOT_FOUND', message);
const conflict = (code, message) => new AppError(HTTP_STATUS.CONFLICT, code, message);

function toAppError(err) {
  if (err instanceof AppError) return err;
  if (err.type === 'entity.parse.failed') return badRequest('INVALID_JSON', 'Request body is not valid JSON');
  if (err.type === 'entity.too.large') return new AppError(HTTP_STATUS.PAYLOAD_TOO_LARGE, 'PAYLOAD_TOO_LARGE', 'Request body too large');
  return new AppError(HTTP_STATUS.INTERNAL_SERVER_ERROR, 'INTERNAL_ERROR', 'Internal server error');
}

module.exports = { AppError, badRequest, notFound, conflict, toAppError };
