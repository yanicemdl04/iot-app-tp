const express = require('express');
const router = express.Router();
const {
  createSensorData,
  createMultipleSensorData,
  getSensorData,
  getLatestSensorData,
  getLatestSensorDataForCurrentUser,
  getLatestSensorDataForManagedAthlete,
  getLatestSensorDataForManagedAthletes,
  getSensorDataStats,
} = require('../controllers/sensorDataController');
const { authenticate, authorize } = require('../middlewares/auth');
const { validateSensorData } = require('../middlewares/validation');
const { ensureManagedAthleteAccess } = require('../middlewares/managementScope');
const { POLICIES } = require('../config/accessPolicies');

router.get('/latest/me', authenticate, getLatestSensorDataForCurrentUser);
router.get(
  '/latest/managed',
  authenticate,
  authorize(...POLICIES.COACH_OR_ADMIN),
  getLatestSensorDataForManagedAthletes
);
router.get(
  '/latest/users/:userId',
  authenticate,
  authorize(...POLICIES.COACH_OR_ADMIN),
  ensureManagedAthleteAccess,
  getLatestSensorDataForManagedAthlete
);

router.post('/:sessionId', authenticate, validateSensorData, createSensorData);
router.post('/:sessionId/batch', authenticate, createMultipleSensorData);
router.get('/:sessionId', authenticate, getSensorData);
router.get('/:sessionId/latest', authenticate, getLatestSensorData);
router.get('/:sessionId/stats', authenticate, getSensorDataStats);

module.exports = router;
