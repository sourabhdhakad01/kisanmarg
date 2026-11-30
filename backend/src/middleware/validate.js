const { AppError } = require('./errorHandler');

function validateBody(schema) {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      const details = parsed.error.errors.map((e) => ({
        field: e.path.join('.'),
        message: e.message,
      }));
      return next(new AppError(details[0]?.message || 'Invalid input data', 400, details));
    }
    req.validated = parsed.data;
    next();
  };
}

module.exports = { validateBody };
