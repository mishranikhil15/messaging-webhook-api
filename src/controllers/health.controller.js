const { HTTP_STATUS } = require('../utils/constants.js');
const db = require('../db/models/index.js');
const { AppError } = require('../utils/errors.js');
const { sendSuccess } = require('../utils/response.js');

class HealthController {
  static async health(_req, res, next) {
    try {
      await db.sequelize.authenticate();
    } catch {
      return next(new AppError(HTTP_STATUS.SERVICE_UNAVAILABLE, 'DATABASE_DOWN', 'Database is not reachable'));
    }

    sendSuccess(res, { status: 'ok', uptimeSeconds: Math.round(process.uptime()), checks: { database: 'up' } });
  }
}

module.exports = HealthController;
