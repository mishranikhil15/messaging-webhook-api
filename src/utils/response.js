const { HTTP_STATUS } = require('./constants.js');

function sendSuccess(res, data, status = HTTP_STATUS.OK, extra = {}) {
  res.status(status).json({ data, ...extra });
}

function sendError(req, res, error) {
  const { status, code, message, details } = error;
  res.status(status).json({ error: { code, message, details, requestId: req.id } });
}

module.exports = { sendSuccess, sendError };
