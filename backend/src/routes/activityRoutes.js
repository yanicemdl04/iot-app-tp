const express = require('express');
const router = express.Router();
const {
  createActivity,
  getActivities,
  getActivityById,
  updateActivity,
  deleteActivity,
} = require('../controllers/activityController');
const { authenticate, authorize } = require('../middlewares/auth');
const { validateActivity } = require('../middlewares/validation');
const { ensureManagedAthleteAccess } = require('../middlewares/managementScope');
const { POLICIES } = require('../config/accessPolicies');

router.post('/', authenticate, validateActivity, createActivity);
router.get('/', authenticate, getActivities);
router.get(
  '/users/:userId',
  authenticate,
  authorize(...POLICIES.COACH_OR_ADMIN),
  ensureManagedAthleteAccess,
  getActivities
);
router.get('/:id', authenticate, getActivityById);
router.get(
  '/users/:userId/:id',
  authenticate,
  authorize(...POLICIES.COACH_OR_ADMIN),
  ensureManagedAthleteAccess,
  getActivityById
);
router.put('/:id', authenticate, updateActivity);
router.delete('/:id', authenticate, deleteActivity);

module.exports = router;
