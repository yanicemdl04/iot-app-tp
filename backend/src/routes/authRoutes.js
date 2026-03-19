const express = require('express');
const router = express.Router();

const {
  register,
  registerPrivilegedUser,
  generateDevicePairCode,
  exchangeDevicePairCode,
  getUsersForAdmin,
  getCoachesForAdmin,
  getAthletesForAdmin,
  assignCoachToAthlete,
  assignCoachToAthletes,
  login,
  refreshAccessToken,
  logout,
  getProfile,
  updateProfile,
  getManagedAthletesList,
} = require('../controllers/authController');
const { authenticate, authorize } = require('../middlewares/auth');
const { createRateLimiter } = require('../middlewares/rateLimit');
const {
  validateRegister,
  validateAdminUserCreate,
  validateAdminAssignCoach,
  validateAdminBulkAssignCoach,
  validateLogin,
  validateRefreshTokenBody,
  validateDevicePairExchange,
} = require('../middlewares/validation');
const config = require('../config/config');
const { POLICIES } = require('../config/accessPolicies');

const loginRateLimiter = createRateLimiter({
  windowMs: config.security.loginRateLimitWindowMs,
  maxRequests: config.security.loginRateLimitMaxRequests,
  eventName: 'login_rate_limit_exceeded',
});

const deviceExchangeRateLimiter = createRateLimiter({
  windowMs: config.security.deviceExchangeRateLimitWindowMs,
  maxRequests: config.security.deviceExchangeRateLimitMaxRequests,
  eventName: 'device_exchange_rate_limit_exceeded',
});

router.post('/register', validateRegister, register);
router.post('/login', loginRateLimiter, validateLogin, login);
router.post('/refresh', validateRefreshTokenBody, refreshAccessToken);
router.post('/logout', validateRefreshTokenBody, logout);
router.post(
  '/device/pair',
  authenticate,
  authorize('ATHLETE'),
  generateDevicePairCode
);
router.post(
  '/device/exchange',
  deviceExchangeRateLimiter,
  validateDevicePairExchange,
  exchangeDevicePairCode
);
router.post(
  '/admin/users',
  authenticate,
  authorize(...POLICIES.ADMIN_ONLY),
  validateAdminUserCreate,
  registerPrivilegedUser
);
router.get(
  '/admin/users',
  authenticate,
  authorize(...POLICIES.ADMIN_ONLY),
  getUsersForAdmin
);
router.get(
  '/admin/coaches',
  authenticate,
  authorize(...POLICIES.ADMIN_ONLY),
  getCoachesForAdmin
);
router.get(
  '/admin/athletes',
  authenticate,
  authorize(...POLICIES.ADMIN_ONLY),
  getAthletesForAdmin
);
router.post(
  '/admin/athletes/assign',
  authenticate,
  authorize(...POLICIES.ADMIN_ONLY),
  validateAdminBulkAssignCoach,
  assignCoachToAthletes
);
router.patch(
  '/admin/athletes/:athleteId/coach',
  authenticate,
  authorize(...POLICIES.ADMIN_ONLY),
  validateAdminAssignCoach,
  assignCoachToAthlete
);
router.get('/profile', authenticate, getProfile);
router.put('/profile', authenticate, updateProfile);
router.get(
  '/managed-athletes',
  authenticate,
  authorize(...POLICIES.COACH_OR_ADMIN),
  getManagedAthletesList
);

module.exports = router;
