const { HTTP_STATUS } = require('../utils/constants.js');
const { tenantHeaderSchema } = require('../validators/schemas.js');
const { AppError } = require('../utils/errors.js');

function requireTenant(req, _res, next) {
  const { error, value } = tenantHeaderSchema.validate(req.get('x-tenant-id'));
  if (error) {
    return next(new AppError(HTTP_STATUS.UNAUTHORIZED, 'MISSING_TENANT', 'A valid x-tenant-id header is required'));
  }
  req.tenantId = value;
  next();
}

module.exports = { requireTenant };
