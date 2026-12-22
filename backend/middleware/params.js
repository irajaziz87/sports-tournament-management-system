/**
 * Route-parameter helpers.
 *   router.param('id', checkObjectId)  -> every ":id" in that router must be a valid ObjectId (else 400)
 */
const mongoose = require('mongoose');
const ApiError = require('../utils/ApiError');

function checkObjectId(req, res, next, value, name) {
  if (!mongoose.isValidObjectId(value)) return next(new ApiError(400, `Invalid ${name}: ${value}`));
  next();
}

module.exports = { checkObjectId };
