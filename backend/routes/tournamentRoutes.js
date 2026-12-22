/**
 * /api/tournaments - browse publicly; admins manage; players register
 */
const router = require('express').Router();
const ctrl = require('../controllers/tournamentController');
const regs = require('../controllers/registrationController');
const matches = require('../controllers/matchController');
const { protect, optionalAuth, authorize } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { uploadImage } = require('../middleware/upload');
const { checkObjectId } = require('../middleware/params');
const { TOURNAMENT_FORMATS, TOURNAMENT_STATUS } = require('../utils/constants');

router.param('id', checkObjectId);

const rules = (creating) => validate({
  name: { required: creating, minLength: 3, maxLength: 100, label: 'Tournament name' },
  sport: { required: creating, objectId: true, label: 'Sport' },
  format: { required: creating, enum: TOURNAMENT_FORMATS, label: 'Format' },
  status: { enum: TOURNAMENT_STATUS, label: 'Status' },
  startDate: { required: creating, date: true, label: 'Start date' },
  endDate: { required: creating, date: true, label: 'End date' },
  registrationDeadline: { required: creating, date: true, label: 'Registration deadline' },
  maxParticipants: { required: creating, min: 2, max: 64, label: 'Max participants' },
  entryFee: { min: 0, label: 'Entry fee' },
  description: { maxLength: 1000, label: 'Description' },
});

// public
router.get('/', ctrl.listTournaments);
router.get('/:id', optionalAuth, ctrl.getTournament);
router.get('/:id/matches', matches.listForTournament);

// logged in
router.get('/:id/registrations', protect, regs.listForTournament);
router.post('/:id/register', protect, authorize('player'), regs.register);

// admin
router.post('/', protect, authorize('admin'), rules(true), ctrl.createTournament);
router.patch('/:id', protect, authorize('admin'), rules(false), ctrl.updateTournament);
router.patch('/:id/status', protect, authorize('admin'), validate({ status: { required: true, enum: TOURNAMENT_STATUS, label: 'Status' } }), ctrl.changeStatus);
router.patch('/:id/image', protect, authorize('admin'), uploadImage('banners'), ctrl.uploadImage);
router.post('/:id/generate-fixtures', protect, authorize('admin'), validate({ stage: { enum: ['knockout'], label: 'Stage' } }), matches.generate);
router.delete('/:id', protect, authorize('admin'), ctrl.deleteTournament);

module.exports = router;
