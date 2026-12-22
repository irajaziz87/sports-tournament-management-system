/**
 * /api/registrations - review (admin) and withdraw (owner)
 * Registering itself is POST /api/tournaments/:id/register
 */
const router = require('express').Router();
const ctrl = require('../controllers/registrationController');
const { protect, authorize } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { checkObjectId } = require('../middleware/params');
const { PAYMENT_STATUS } = require('../utils/constants');

router.param('id', checkObjectId);
router.use(protect);

router.get('/', ctrl.listRegistrations);
router.patch('/:id/approve', authorize('admin'), ctrl.approve);
router.patch('/:id/reject', authorize('admin'), validate({ remarks: { maxLength: 300, label: 'Remarks' } }), ctrl.reject);
router.patch('/:id/withdraw', ctrl.withdraw);
router.patch('/:id', authorize('admin'), validate({
  seed: { min: 1, max: 64, label: 'Seed' },
  paymentStatus: { enum: PAYMENT_STATUS, label: 'Payment status' },
}), ctrl.updateRegistration);

module.exports = router;
