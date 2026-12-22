/**
 * /api/matches - schedule (admin), results (admin), browse (logged in)
 * Fixture generation is POST /api/tournaments/:id/generate-fixtures
 */
const router = require('express').Router();
const ctrl = require('../controllers/matchController');
const { protect, authorize } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { checkObjectId } = require('../middleware/params');
const { MATCH_STATUS, RESULT_TYPES } = require('../utils/constants');

router.param('id', checkObjectId);
router.use(protect);

router.get('/', ctrl.listMatches);
router.get('/:id', ctrl.getMatch);
router.post('/', authorize('admin'), validate({
  tournament: { required: true, objectId: true, label: 'Tournament' },
  participantA: { required: true, objectId: true, label: 'Participant A' },
  participantB: { required: true, objectId: true, label: 'Participant B' },
  scheduledAt: { date: true, label: 'Date' },
  round: { min: 1, label: 'Round' },
}), ctrl.createMatch);
router.patch('/:id', authorize('admin'), validate({
  scheduledAt: { date: true, label: 'Date' },
  venue: { maxLength: 100, label: 'Venue' },
  status: { enum: MATCH_STATUS, label: 'Status' },
}), ctrl.updateMatch);
router.delete('/:id', authorize('admin'), ctrl.deleteMatch);
router.post('/:id/result', authorize('admin'), validate({
  resultType: { enum: RESULT_TYPES.filter((t) => t !== 'bye'), label: 'Result type' },
  notes: { maxLength: 300, label: 'Notes' },
}), ctrl.saveResult);

module.exports = router;
