const express = require('express');
const router = express.Router();
const {
  createGoal,
  createGoalForManagedAthlete,
  createGoalForAllManagedAthletes,
  getGoals,
  getGoalById,
  updateGoal,
  deleteGoal,
} = require('../controllers/goalController');
const { authenticate, authorize } = require('../middlewares/auth');
const { validateGoal } = require('../middlewares/validation');
const { ensureManagedAthleteAccess } = require('../middlewares/managementScope');
const { POLICIES } = require('../config/accessPolicies');

router.post('/', authenticate, validateGoal, createGoal);
router.get('/', authenticate, getGoals);

router.post(
  '/users/all-managed',
  authenticate,
  authorize(...POLICIES.COACH_OR_ADMIN),
  validateGoal,
  createGoalForAllManagedAthletes
);

router.post(
  '/users/:userId',
  authenticate,
  authorize(...POLICIES.COACH_OR_ADMIN),
  ensureManagedAthleteAccess,
  validateGoal,
  createGoalForManagedAthlete
);

router.get(
  '/users/:userId',
  authenticate,
  authorize(...POLICIES.COACH_OR_ADMIN),
  ensureManagedAthleteAccess,
  getGoals
);

router.get('/:id', authenticate, getGoalById);

router.get(
  '/users/:userId/:id',
  authenticate,
  authorize(...POLICIES.COACH_OR_ADMIN),
  ensureManagedAthleteAccess,
  getGoalById
);

router.put(
  '/users/:userId/:id',
  authenticate,
  authorize(...POLICIES.COACH_OR_ADMIN),
  ensureManagedAthleteAccess,
  updateGoal
);

router.delete(
  '/users/:userId/:id',
  authenticate,
  authorize(...POLICIES.COACH_OR_ADMIN),
  ensureManagedAthleteAccess,
  deleteGoal
);

router.put('/:id', authenticate, updateGoal);
router.delete('/:id', authenticate, deleteGoal);

module.exports = router;
