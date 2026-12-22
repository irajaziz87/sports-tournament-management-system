/**
 * /api/notifications - the logged-in user's own notifications
 */
const router = require('express').Router();
const ctrl = require('../controllers/notificationController');
const { protect } = require('../middleware/auth');
const { checkObjectId } = require('../middleware/params');

router.param('id', checkObjectId);
router.use(protect);

router.get('/', ctrl.listNotifications);
router.patch('/read-all', ctrl.markAllRead); // before "/:id/..." so "read-all" is not taken as an id
router.patch('/:id/read', ctrl.markRead);
router.delete('/:id', ctrl.deleteNotification);

module.exports = router;
