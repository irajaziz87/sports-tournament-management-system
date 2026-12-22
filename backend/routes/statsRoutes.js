/**
 * /api/stats and /api/reports
 */
const router = require('express').Router();
const stats = require('../controllers/statsController');
const { protect, authorize } = require('../middleware/auth');

router.get('/public', stats.publicStats);
router.get('/rankings/players', stats.playerRankings);
router.get('/rankings/teams', stats.teamRankings);
router.get('/dashboard', protect, authorize('admin'), stats.dashboard);

module.exports = router;
