/**
 * /api/reports/:type  (admin) - add ?format=csv to download
 */
const router = require('express').Router();
const { getReport } = require('../controllers/reportController');
const { protect, authorize } = require('../middleware/auth');

router.get('/:type', protect, authorize('admin'), getReport);

module.exports = router;
