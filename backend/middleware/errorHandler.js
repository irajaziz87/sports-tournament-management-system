/**
 * Central error handling. Express 5 automatically forwards errors thrown in
 * async route handlers here, so controllers do not need try/catch blocks.
 * Converts Mongoose / MongoDB errors into clear JSON responses.
 */
const ApiError = require('../utils/ApiError');
const { nodeEnv } = require('../config/env');

function notFound(req, res, next) {
  next(new ApiError(404, `Route not found: ${req.method} ${req.originalUrl}`));
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  let status = err.statusCode || 500;
  let message = err.message || 'Internal server error';
  let details = err.details;

  // Mongoose schema validation (required, enum, min/max, custom validators)
  if (err.name === 'ValidationError') {
    status = 400;
    details = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }));
    message = details.map((d) => d.message).join('. ');
  }

  // Invalid ObjectId in a URL parameter, e.g. /api/players/abc
  if (err.name === 'CastError') {
    status = 400;
    message = `Invalid value for ${err.path}: ${err.value}`;
  }

  // Unique index violation (E11000)
  if (err.code === 11000) {
    status = 409;
    const fields = Object.keys(err.keyValue || err.keyPattern || {});
    message = `Duplicate value for ${fields.join(', ')} - a record with this value already exists`;
    details = err.keyValue;
  }

  if (err.name === 'JsonWebTokenError') { status = 401; message = 'Invalid token'; }
  if (err.name === 'TokenExpiredError') { status = 401; message = 'Session expired, please log in again'; }
  if (err.type === 'entity.parse.failed') { status = 400; message = 'Malformed JSON in request body'; }

  if (status >= 500) console.error(err);

  res.status(status).json({
    success: false,
    message,
    ...(details && { details }),
    ...(nodeEnv === 'development' && status >= 500 && { stack: err.stack }),
  });
}

module.exports = { notFound, errorHandler };
