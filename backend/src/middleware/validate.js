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

function parsePositiveIntId(rawValue, label = 'ID') {
  const str = String(rawValue ?? '').trim();
  if (!/^\d+$/.test(str)) {
    throw new AppError(`Invalid ${label}.`, 400);
  }
  const num = Number(str);
  if (!Number.isSafeInteger(num) || num <= 0) {
    throw new AppError(`Invalid ${label}.`, 400);
  }
  return num;
}

module.exports = { validateBody, parsePositiveIntId };
