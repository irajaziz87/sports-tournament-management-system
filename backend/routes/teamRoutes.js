/**
 * /api/teams - any logged-in user can browse, only admins change data
 */
const router = require('express').Router();
const ctrl = require('../controllers/teamController');
const { protect, authorize } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { uploadImage } = require('../middleware/upload');
const { checkObjectId } = require('../middleware/params');
const { ACTIVE_STATUS } = require('../utils/constants');

router.param('id', checkObjectId);

const rules = (creating) => validate({
  name: { required: creating, minLength: 2, maxLength: 60, label: 'Team name' },
  sport: { required: creating, objectId: true, label: 'Sport' },
  captain: { objectId: true, label: 'Captain' },
  status: { enum: ACTIVE_STATUS, label: 'Status' },
});

router.use(protect);
router.get('/', ctrl.listTeams);
router.get('/:id', ctrl.getTeam);
router.post('/', authorize('admin'), rules(true), ctrl.createTeam);
router.patch('/:id', authorize('admin'), rules(false), ctrl.updateTeam);
router.delete('/:id', authorize('admin'), ctrl.deleteTeam);
router.patch('/:id/image', authorize('admin'), uploadImage('teams'), ctrl.uploadImage);

module.exports = router;
