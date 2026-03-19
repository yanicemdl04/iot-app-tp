const express = require('express');
const router = express.Router();
const {
  createSession,
  getSessions,
  getSessionById,
  updateSession,
  deleteSession,
} = require('../controllers/sessionController');
const { authenticate, authorize } = require('../middlewares/auth');
const { validateSession } = require('../middlewares/validation');
const { ensureManagedAthleteAccess } = require('../middlewares/managementScope');
const { POLICIES } = require('../config/accessPolicies');

router.post('/', authenticate, validateSession, createSession);
router.get('/', authenticate, getSessions);
router.get(
  '/users/:userId',
  authenticate,
  authorize(...POLICIES.COACH_OR_ADMIN),
  ensureManagedAthleteAccess,
  getSessions
);
router.get('/:id', authenticate, getSessionById);
router.get(
  '/users/:userId/:id',
  authenticate,
  authorize(...POLICIES.COACH_OR_ADMIN),
  ensureManagedAthleteAccess,
  getSessionById
);
router.put('/:id', authenticate, updateSession);
router.delete('/:id', authenticate, deleteSession);

module.exports = router;
