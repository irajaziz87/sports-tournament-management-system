/**
 * /api/players - any logged-in user can browse, only admins change data.
 * A player may change their own profile picture.
 */
const router = require('express').Router();
const ctrl = require('../controllers/playerController');
const { protect, authorize } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { uploadImage } = require('../middleware/upload');
const { checkObjectId } = require('../middleware/params');
const ApiError = require('../utils/ApiError');
const { GENDERS, PLAYER_STATUS } = require('../utils/constants');

router.param('id', checkObjectId);

const rules = (creating) => validate({
  name: { required: creating, minLength: 2, maxLength: 60, label: 'Name' },
  email: { required: creating, email: true, label: 'Email' },
  age: { required: creating, min: 8, max: 70, label: 'Age' },
  gender: { required: creating, enum: GENDERS, label: 'Gender' },
  city: { required: creating, maxLength: 50, label: 'City' },
  sport: { required: creating, objectId: true, label: 'Sport' },
  status: { enum: PLAYER_STATUS, label: 'Status' },
});

/** Admin, or the player whose profile it is */
function selfOrAdmin(req, res, next) {
  if (req.user.role === 'admin' || String(req.user.player) === req.params.id) return next();
  next(new ApiError(403, 'You can only change your own profile picture'));
}

router.use(protect);
router.get('/', ctrl.listPlayers);
router.get('/:id', ctrl.getPlayer);
router.post('/', authorize('admin'), rules(true), ctrl.createPlayer);
router.patch('/:id', authorize('admin'), rules(false), ctrl.updatePlayer);
router.delete('/:id', authorize('admin'), ctrl.deletePlayer);
router.patch('/:id/image', selfOrAdmin, uploadImage('players'), ctrl.uploadImage);

module.exports = router;
