/**
 * Mounts every feature router under /api.
 * New routers are added here as each stage is completed.
 */
const router = require('express').Router();

router.use('/auth', require('./authRoutes'));       // Stage 3
router.use('/sports', require('./sportRoutes'));    // Stage 5
router.use('/players', require('./playerRoutes'));
router.use('/teams', require('./teamRoutes'));
router.use('/tournaments', require('./tournamentRoutes'));     // Stage 6 (+ fixtures, Stage 7)
router.use('/registrations', require('./registrationRoutes'));
router.use('/matches', require('./matchRoutes'));              // Stage 7 + results (Stage 8)
router.use('/stats', require('./statsRoutes'));                // Stage 9
router.use('/reports', require('./reportRoutes'));
router.use('/notifications', require('./notificationRoutes'));

module.exports = router;
