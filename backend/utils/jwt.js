/**
 * JSON Web Token helpers.
 * The token payload holds only the user id and role - never sensitive data.
 * It is signed with JWT_SECRET from .env, so the client cannot forge or edit it.
 */
const jwt = require('jsonwebtoken');
const { jwtSecret, jwtExpiresIn } = require('../config/env');

function signToken(user) {
  return jwt.sign({ id: String(user._id), role: user.role }, jwtSecret, { expiresIn: jwtExpiresIn });
}

function verifyToken(token) {
  return jwt.verify(token, jwtSecret); // throws JsonWebTokenError / TokenExpiredError
}

module.exports = { signToken, verifyToken };
