/**
 * Authentication & role-based access control (RBAC).
 *
 *   router.get('/x', protect, handler)                    -> any logged-in user
 *   router.post('/x', protect, authorize('admin'), handler) -> admins only
 *   router.get('/x', optionalAuth, handler)               -> public, but req.user set if logged in
 */
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const { verifyToken } = require('../utils/jwt');

function extractToken(req) {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : null;
}

/** Requires a valid token. Loads the user from MongoDB so a deleted/deactivated
 *  account or a changed role takes effect immediately, even with an old token. */
async function protect(req, res, next) {
  const token = extractToken(req);
  if (!token) throw new ApiError(401, 'Not logged in - please log in to continue');

  const payload = verifyToken(token);
  const user = await User.findById(payload.id);
  if (!user) throw new ApiError(401, 'The account for this token no longer exists');
  if (!user.isActive) throw new ApiError(403, 'Your account has been deactivated');

  req.user = user;
  next();
}

/** Like protect, but never rejects: used on public pages that show extra info to logged-in users. */
async function optionalAuth(req, res, next) {
  const token = extractToken(req);
  if (token) {
    try {
      const user = await User.findById(verifyToken(token).id);
      if (user && user.isActive) req.user = user;
    } catch {
      /* invalid token on a public route -> treat as guest */
    }
  }
  next();
}

/** Allows only the listed roles. Must be used after protect. */
function authorize(...roles) {
  return (req, res, next) => {
    if (!req.user) return next(new ApiError(401, 'Not logged in'));
    if (!roles.includes(req.user.role)) {
      return next(new ApiError(403, `Access denied - requires role: ${roles.join(' or ')}`));
    }
    next();
  };
}

module.exports = { protect, optionalAuth, authorize };
