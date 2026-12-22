/**
 * /api/sports - read is public, changes are admin-only
 */
const router = require('express').Router();
const ctrl = require('../controllers/sportController');
const { protect, authorize } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { uploadImage } = require('../middleware/upload');
const { checkObjectId } = require('../middleware/params');
const { SPORT_CATEGORIES, SPORT_TYPES, SCORING_TYPES, ACTIVE_STATUS } = require('../utils/constants');

router.param('id', checkObjectId);

const rules = (creating) => validate({
  name: { required: creating, maxLength: 40, label: 'Name' },
  category: { required: creating, enum: SPORT_CATEGORIES, label: 'Category' },
  sportType: { required: creating, enum: SPORT_TYPES, label: 'Sport type' },
  scoringType: { required: creating, enum: SCORING_TYPES, label: 'Scoring type' },
  status: { enum: ACTIVE_STATUS, label: 'Status' },
  description: { maxLength: 500, label: 'Description' },
});

router.get('/', ctrl.listSports);
router.get('/:id', ctrl.getSport);
router.post('/', protect, authorize('admin'), rules(true), ctrl.createSport);
router.patch('/:id', protect, authorize('admin'), rules(false), ctrl.updateSport);
router.delete('/:id', protect, authorize('admin'), ctrl.deleteSport);
router.patch('/:id/image', protect, authorize('admin'), uploadImage('sports'), ctrl.uploadImage);

module.exports = router;
