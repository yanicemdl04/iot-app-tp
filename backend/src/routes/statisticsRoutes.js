const express = require('express');
const router = express.Router();
const {
  getStatistics,
  getProgressChart,
} = require('../controllers/statisticsController');
const { authenticate, authorize } = require('../middlewares/auth');
const { ensureManagedAthleteAccess } = require('../middlewares/managementScope');
const { POLICIES } = require('../config/accessPolicies');

router.get('/', authenticate, getStatistics);
router.get('/chart', authenticate, getProgressChart);
router.get(
  '/users/:userId',
  authenticate,
  authorize(...POLICIES.COACH_OR_ADMIN),
  ensureManagedAthleteAccess,
  getStatistics
);
router.get(
  '/users/:userId/chart',
  authenticate,
  authorize(...POLICIES.COACH_OR_ADMIN),
  ensureManagedAthleteAccess,
  getProgressChart
);

module.exports = router;
