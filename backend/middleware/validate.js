/**
 * Lightweight request-body validation (first line of defence; Mongoose schema
 * validation is the second). Returns 400 with a list of all problems.
 *
 * Usage:
 *   validate({
 *     email:    { required: true, email: true },
 *     password: { required: true, minLength: 6 },
 *     role:     { enum: ['player', 'viewer'] },
 *     age:      { number: true, min: 8, max: 70 },
 *   })
 */
const mongoose = require('mongoose');
const ApiError = require('../utils/ApiError');

const EMAIL_RE = /^\S+@\S+\.\S+$/;

function validate(rules) {
  return (req, res, next) => {
    const body = req.body || {};
    const errors = [];

    for (const [field, rule] of Object.entries(rules)) {
      const value = body[field];
      const label = rule.label || field;
      const empty = value === undefined || value === null || (typeof value === 'string' && value.trim() === '');

      if (empty) {
        if (rule.required) errors.push({ field, message: `${label} is required` });
        continue;
      }
      if (typeof value === 'string' && rule.trim !== false) body[field] = value.trim();

      if (rule.email && !EMAIL_RE.test(value)) errors.push({ field, message: `${label} must be a valid email` });
      if (rule.minLength && String(value).length < rule.minLength) errors.push({ field, message: `${label} must be at least ${rule.minLength} characters` });
      if (rule.maxLength && String(value).length > rule.maxLength) errors.push({ field, message: `${label} cannot exceed ${rule.maxLength} characters` });
      if (rule.enum && !rule.enum.includes(value)) errors.push({ field, message: `${label} must be one of: ${rule.enum.join(', ')}` });
      if (rule.objectId && !mongoose.isValidObjectId(value)) errors.push({ field, message: `${label} is not a valid id` });
      if (rule.date && Number.isNaN(Date.parse(value))) errors.push({ field, message: `${label} must be a valid date` });
      if (rule.number || rule.min !== undefined || rule.max !== undefined) {
        const n = Number(value);
        if (Number.isNaN(n)) errors.push({ field, message: `${label} must be a number` });
        else {
          body[field] = n;
          if (rule.min !== undefined && n < rule.min) errors.push({ field, message: `${label} must be at least ${rule.min}` });
          if (rule.max !== undefined && n > rule.max) errors.push({ field, message: `${label} cannot exceed ${rule.max}` });
        }
      }
    }

    req.body = body;
    if (errors.length) return next(new ApiError(400, errors.map((e) => e.message).join('. '), errors));
    next();
  };
}

module.exports = validate;
