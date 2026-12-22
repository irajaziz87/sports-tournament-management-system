/**
 * Custom error with an HTTP status code.
 * Throw it from controllers/services:  throw new ApiError(404, 'Player not found');
 */
class ApiError extends Error {
  constructor(statusCode, message, details) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
  }
}

module.exports = ApiError;
