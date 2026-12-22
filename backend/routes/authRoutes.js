/**
 * /api/auth routes
 */
const router = require('express').Router();
const ctrl = require('../controllers/authController');
const { protect } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { GENDERS } = require('../utils/constants');

router.post(
  '/register',
  validate({
    name: { required: true, minLength: 2, maxLength: 60, label: 'Name' },
    email: { required: true, email: true, label: 'Email' },
    password: { required: true, minLength: 6, label: 'Password', trim: false },
    role: { enum: ['player', 'viewer'], label: 'Role' }, // admin cannot self-register
  }),
  // Extra fields required only when registering as a player
  (req, res, next) => {
    if (req.body.role !== 'player') return next();
    return validate({
      sport: { required: true, objectId: true, label: 'Sport' },
      age: { required: true, min: 8, max: 70, label: 'Age' },
      gender: { required: true, enum: GENDERS, label: 'Gender' },
      city: { required: true, maxLength: 50, label: 'City' },
    })(req, res, next);
  },
  ctrl.register
);

router.post(
  '/login',
  validate({
    email: { required: true, email: true, label: 'Email' },
    password: { required: true, label: 'Password', trim: false },
  }),
  ctrl.login
);

router.get('/me', protect, ctrl.getMe);
router.patch('/me', protect, validate({ name: { minLength: 2, maxLength: 60, label: 'Name' } }), ctrl.updateMe);
router.patch(
  '/password',
  protect,
  validate({
    currentPassword: { required: true, label: 'Current password', trim: false },
    newPassword: { required: true, minLength: 6, label: 'New password', trim: false },
  }),
  ctrl.changePassword
);

module.exports = router;
