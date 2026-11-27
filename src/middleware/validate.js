const { badRequest } = require('../utils/errors.js');

const options = { abortEarly: false, stripUnknown: true };

const formatErrors = (error) =>
  error.details.map((d) => ({ field: d.path.join('.') || '(body)', message: d.message }));

const validateBody = (schema) => (req, _res, next) => {
  const { error, value } = schema.validate(req.body ?? {}, options);
  if (error) return next(badRequest('VALIDATION_ERROR', 'Invalid request body', formatErrors(error)));
  req.body = value;
  next();
};

const validateQuery = (schema) => (req, _res, next) => {
  const { error, value } = schema.validate(req.query, options);
  if (error) return next(badRequest('VALIDATION_ERROR', 'Invalid query parameters', formatErrors(error)));
  req.validQuery = value;
  next();
};

module.exports = { validateBody, validateQuery };
