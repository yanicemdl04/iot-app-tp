const bcrypt = require('bcryptjs');
const prisma = require('../config/database');
const { issueTokenPair, verifyRefreshToken, rotateRefreshToken, revokeRefreshToken } = require('../services/tokenService');
const { issuePairCode, consumePairCode } = require('../services/devicePairingService');
const { getLockState, registerFailure, clearFailures } = require('../services/loginAttemptService');
const { getClientIp, logSecurityEvent } = require('../utils/securityLogger');
const { getAthletesInScope } = require('../middlewares/managementScope');

const AUTH_ERROR_MESSAGE = 'Identifiants invalides';

const toPublicUser = (user) => ({
  id: user.id,
  email: user.email,
  firstName: user.firstName,
  lastName: user.lastName,
  role: user.role,
  createdAt: user.createdAt,
});

const buildAuthResponse = (user, tokens) => ({
  user: toPublicUser(user),
  token: tokens.accessToken,
  accessToken: tokens.accessToken,
  refreshToken: tokens.refreshToken,
});

const validateCoachId = async (coachId) => {
  if (!coachId) {
    return true;
  }

  const coach = await prisma.user.findUnique({
    where: { id: coachId },
    select: {
      id: true,
      role: true,
    },
  });

  return Boolean(coach && (coach.role === 'COACH' || coach.role === 'ADMIN'));
};

const createUser = async ({
  email,
  password,
  firstName,
  lastName,
  role,
  dateOfBirth,
  phoneNumber,
  coachId,
}) => {
  const hashedPassword = await bcrypt.hash(password, 10);

  return prisma.user.create({
    data: {
      email,
      password: hashedPassword,
      firstName,
      lastName,
      role,
      dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : null,
      phoneNumber,
      coachId: coachId || null,
    },
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      role: true,
      createdAt: true,
    },
  });
};

const register = async (req, res, next) => {
  try {
    const { email, password, firstName, lastName, role, dateOfBirth, phoneNumber, coachId } = req.body;
    const normalizedEmail = String(email || '').trim().toLowerCase();

    if (role && role !== 'ATHLETE') {
      logSecurityEvent('register_role_override_attempt', req, {
        requestedRole: role,
        requestedEmail: normalizedEmail,
      });
    }

    const existingUser = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: 'Cet email est déjà utilisé',
      });
    }

    const coachIsValid = await validateCoachId(coachId);
    if (!coachIsValid) {
      return res.status(400).json({
        success: false,
        message: 'coachId invalide. Le coach doit avoir le rôle COACH ou ADMIN.',
      });
    }

    const user = await createUser({
      email: normalizedEmail,
      password,
      firstName,
      lastName,
      role: 'ATHLETE',
      dateOfBirth,
      phoneNumber,
      coachId,
    });

    const tokens = await issueTokenPair(user, {
      ipAddress: getClientIp(req),
      userAgent: req.get('user-agent'),
    });

    logSecurityEvent('register_success', req, {
      userId: user.id,
      role: user.role,
    });

    res.status(201).json({
      success: true,
      message: 'Utilisateur créé avec succès',
      data: buildAuthResponse(user, tokens),
    });
  } catch (error) {
    next(error);
  }
};

const registerPrivilegedUser = async (req, res, next) => {
  try {
    const { email, password, firstName, lastName, role, dateOfBirth, phoneNumber, coachId } = req.body;
    const normalizedEmail = String(email || '').trim().toLowerCase();

    if (!['ATHLETE', 'COACH', 'ADMIN'].includes(role)) {
      return res.status(400).json({
        success: false,
        message: 'Le rôle doit être ATHLETE, COACH ou ADMIN sur cette route',
      });
    }

    const existingUser = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: 'Cet email est déjà utilisé',
      });
    }

    if (role !== 'ATHLETE' && coachId) {
      return res.status(400).json({
        success: false,
        message: 'coachId est autorisé uniquement pour un utilisateur ATHLETE',
      });
    }

    if (role === 'ATHLETE') {
      const coachIsValid = await validateCoachId(coachId);
      if (!coachIsValid) {
        return res.status(400).json({
          success: false,
          message: 'coachId invalide. Le coach doit avoir le rôle COACH ou ADMIN.',
        });
      }
    }

    const user = await createUser({
      email: normalizedEmail,
      password,
      firstName,
      lastName,
      role,
      dateOfBirth,
      phoneNumber,
      coachId: role === 'ATHLETE' ? coachId : null,
    });

    logSecurityEvent('admin_created_user', req, {
      createdUserId: user.id,
      createdRole: user.role,
      adminUserId: req.user.id,
    });

    res.status(201).json({
      success: true,
      message: `Utilisateur ${role} créé avec succès`,
      data: {
        user: toPublicUser(user),
      },
    });
  } catch (error) {
    next(error);
  }
};

const generateDevicePairCode = async (req, res, next) => {
  try {
    if (req.user.role !== 'ATHLETE') {
      return res.status(403).json({
        success: false,
        message: 'Seuls les profils ATHLETE peuvent appairer un dispositif',
      });
    }

    const pairCode = issuePairCode({ userId: req.user.id });

    logSecurityEvent('device_pair_code_generated', req, {
      userId: req.user.id,
      expiresAt: pairCode.expiresAt.toISOString(),
    });

    res.json({
      success: true,
      message: 'Code d\'appairage gÃ©nÃ©rÃ©',
      data: {
        pairCode: pairCode.code,
        pairVerifier: pairCode.verifier,
        expiresAt: pairCode.expiresAt,
      },
    });
  } catch (error) {
    next(error);
  }
};

const exchangeDevicePairCode = async (req, res, next) => {
  try {
    const { pairCode, pairVerifier } = req.body;

    let consumed;
    try {
      consumed = consumePairCode({ code: pairCode, verifier: pairVerifier });
    } catch (error) {
      const reason = error.message === 'PAIR_CODE_EXPIRED'
        ? 'Code expirÃ©'
        : 'Code d\'appairage ou verificateur invalide';

      logSecurityEvent('device_pair_code_exchange_failed', req, {
        reason: error.message,
      });

      return res.status(401).json({
        success: false,
        message: reason,
      });
    }

    const user = await prisma.user.findUnique({
      where: { id: consumed.userId },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        createdAt: true,
      },
    });

    if (!user || user.role !== 'ATHLETE') {
      logSecurityEvent('device_pair_code_exchange_rejected_role', req, {
        userId: consumed.userId,
        role: user?.role || null,
      });

      return res.status(403).json({
        success: false,
        message: 'Appairage refusÃ©: compte ATHLETE requis',
      });
    }

    const tokens = await issueTokenPair(user, {
      ipAddress: getClientIp(req),
      userAgent: req.get('user-agent') || 'esp32-device',
    });

    logSecurityEvent('device_pair_code_exchanged', req, {
      userId: user.id,
    });

    res.json({
      success: true,
      message: 'Appairage rÃ©ussi',
      data: buildAuthResponse(user, tokens),
    });
  } catch (error) {
    next(error);
  }
};

const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const normalizedEmail = String(email || '').trim().toLowerCase();

    const lockState = await getLockState(normalizedEmail);
    if (lockState.isLocked) {
      const retryAfterSec = Math.ceil(lockState.retryAfterMs / 1000);

      logSecurityEvent('login_blocked_temporarily', req, {
        email: normalizedEmail,
        retryAfterSec,
      });

      return res.status(423).json({
        success: false,
        message: 'Compte temporairement verrouillé après plusieurs échecs',
        retryAfterSec,
      });
    }

    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    const isPasswordValid = user ? await bcrypt.compare(password, user.password) : false;

    if (!user || !isPasswordValid) {
      const failureState = await registerFailure(normalizedEmail);

      if (failureState.isLocked) {
        const retryAfterSec = Math.ceil((failureState.lockUntil.getTime() - Date.now()) / 1000);

        logSecurityEvent('login_locked_after_failures', req, {
          email: normalizedEmail,
          retryAfterSec,
        });

        return res.status(423).json({
          success: false,
          message: 'Compte temporairement verrouillé après plusieurs échecs',
          retryAfterSec,
        });
      }

      logSecurityEvent('login_failed', req, {
        email: normalizedEmail,
        failedAttempts: failureState.failedAttempts,
      });

      return res.status(401).json({
        success: false,
        message: AUTH_ERROR_MESSAGE,
      });
    }

    await clearFailures(normalizedEmail);

    const tokens = await issueTokenPair(user, {
      ipAddress: getClientIp(req),
      userAgent: req.get('user-agent'),
    });

    logSecurityEvent('login_success', req, {
      userId: user.id,
      role: user.role,
    });

    res.json({
      success: true,
      message: 'Connexion réussie',
      data: buildAuthResponse(user, tokens),
    });
  } catch (error) {
    next(error);
  }
};

const refreshAccessToken = async (req, res, next) => {
  try {
    const { refreshToken } = req.body;
    let decoded;

    try {
      decoded = verifyRefreshToken(refreshToken);
    } catch (error) {
      logSecurityEvent('refresh_token_invalid', req, {
        reason: error.message,
      });

      return res.status(401).json({
        success: false,
        message: 'Refresh token invalide',
      });
    }

    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        createdAt: true,
      },
    });

    if (!user) {
      await revokeRefreshToken(refreshToken, 'user_not_found');
      return res.status(401).json({
        success: false,
        message: 'Refresh token invalide',
      });
    }

    let tokens;
    try {
      tokens = await rotateRefreshToken(refreshToken, user, {
        ipAddress: getClientIp(req),
        userAgent: req.get('user-agent'),
      });
    } catch (error) {
      logSecurityEvent('refresh_token_rejected', req, {
        userId: user.id,
        reason: error.message,
      });

      return res.status(401).json({
        success: false,
        message: 'Refresh token invalide ou révoqué',
      });
    }

    logSecurityEvent('refresh_token_rotated', req, {
      userId: user.id,
    });

    res.json({
      success: true,
      message: 'Token rafraîchi avec succès',
      data: buildAuthResponse(user, tokens),
    });
  } catch (error) {
    next(error);
  }
};

const logout = async (req, res, next) => {
  try {
    const { refreshToken } = req.body;
    const revoked = await revokeRefreshToken(refreshToken, 'logout');

    logSecurityEvent('logout', req, {
      refreshTokenRevoked: revoked,
    });

    res.json({
      success: true,
      message: 'Déconnexion réussie',
    });
  } catch (error) {
    next(error);
  }
};

const getProfile = async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        dateOfBirth: true,
        phoneNumber: true,
        createdAt: true,
        coach: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
          },
        },
        coachedUsers: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
          },
        },
      },
    });

    res.json({
      success: true,
      data: user,
    });
  } catch (error) {
    next(error);
  }
};

const updateProfile = async (req, res, next) => {
  try {
    const { firstName, lastName, dateOfBirth, phoneNumber } = req.body;

    const user = await prisma.user.update({
      where: { id: req.user.id },
      data: {
        ...(firstName && { firstName }),
        ...(lastName && { lastName }),
        ...(dateOfBirth && { dateOfBirth: new Date(dateOfBirth) }),
        ...(phoneNumber !== undefined && { phoneNumber }),
      },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        dateOfBirth: true,
        phoneNumber: true,
      },
    });

    res.json({
      success: true,
      message: 'Profil mis à jour avec succès',
      data: user,
    });
  } catch (error) {
    next(error);
  }
};

const getManagedAthletesList = async (req, res, next) => {
  try {
    const athletes = await getAthletesInScope(req.user.id, req.user.role);
    res.json({
      success: true,
      data: athletes,
    });
  } catch (error) {
    next(error);
  }
};

const getUsersForAdmin = async (req, res, next) => {
  try {
    const { role } = req.query;
    const where = {};
    if (role && ['ATHLETE', 'COACH', 'ADMIN'].includes(role)) {
      where.role = role;
    }

    const users = await prisma.user.findMany({
      where,
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        coachId: true,
        coach: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            role: true,
          },
        },
        createdAt: true,
      },
      orderBy: {
        createdAt: 'desc',
      },
    });

    res.json({
      success: true,
      data: users,
    });
  } catch (error) {
    next(error);
  }
};

const getCoachesForAdmin = async (req, res, next) => {
  try {
    const coaches = await prisma.user.findMany({
      where: {
        role: {
          in: ['COACH', 'ADMIN'],
        },
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        role: true,
        _count: {
          select: {
            coachedUsers: true,
          },
        },
      },
      orderBy: {
        createdAt: 'asc',
      },
    });

    res.json({
      success: true,
      data: coaches,
    });
  } catch (error) {
    next(error);
  }
};

const getAthletesForAdmin = async (req, res, next) => {
  try {
    const athletes = await prisma.user.findMany({
      where: {
        role: 'ATHLETE',
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        coachId: true,
        coach: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            role: true,
          },
        },
      },
      orderBy: {
        createdAt: 'asc',
      },
    });

    res.json({
      success: true,
      data: athletes,
    });
  } catch (error) {
    next(error);
  }
};

const assignCoachToAthlete = async (req, res, next) => {
  try {
    const { athleteId } = req.params;
    const { coachId = null } = req.body;

    const athlete = await prisma.user.findUnique({
      where: { id: athleteId },
      select: {
        id: true,
        role: true,
      },
    });

    if (!athlete || athlete.role !== 'ATHLETE') {
      return res.status(404).json({
        success: false,
        message: 'Athlète non trouvé',
      });
    }

    if (coachId) {
      const coach = await prisma.user.findUnique({
        where: { id: coachId },
        select: {
          id: true,
          role: true,
        },
      });

      if (!coach || (coach.role !== 'COACH' && coach.role !== 'ADMIN')) {
        return res.status(400).json({
          success: false,
          message: 'coachId invalide. Le coach doit avoir le rôle COACH ou ADMIN.',
        });
      }
    }

    const updatedAthlete = await prisma.user.update({
      where: { id: athleteId },
      data: {
        coachId,
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        role: true,
        coachId: true,
      },
    });

    logSecurityEvent('admin_assigned_coach_to_athlete', req, {
      adminUserId: req.user.id,
      athleteId,
      coachId: coachId || null,
    });

    res.json({
      success: true,
      message: coachId
        ? 'Coach attribué à l\'athlète avec succès'
        : 'Coach retiré de l\'athlète avec succès',
      data: updatedAthlete,
    });
  } catch (error) {
    next(error);
  }
};

const assignCoachToAthletes = async (req, res, next) => {
  try {
    const { coachId = null, athleteIds } = req.body;
    const uniqueAthleteIds = [...new Set(athleteIds)];

    if (coachId) {
      const coach = await prisma.user.findUnique({
        where: { id: coachId },
        select: {
          id: true,
          role: true,
        },
      });

      if (!coach || (coach.role !== 'COACH' && coach.role !== 'ADMIN')) {
        return res.status(400).json({
          success: false,
          message: 'coachId invalide. Le coach doit avoir le rôle COACH ou ADMIN.',
        });
      }
    }

    const existingAthletesCount = await prisma.user.count({
      where: {
        id: {
          in: uniqueAthleteIds,
        },
        role: 'ATHLETE',
      },
    });

    if (existingAthletesCount !== uniqueAthleteIds.length) {
      return res.status(400).json({
        success: false,
        message: 'Un ou plusieurs athleteIds sont invalides',
      });
    }

    const updateResult = await prisma.user.updateMany({
      where: {
        id: {
          in: uniqueAthleteIds,
        },
        role: 'ATHLETE',
      },
      data: {
        coachId,
      },
    });

    logSecurityEvent('admin_bulk_assigned_coach', req, {
      adminUserId: req.user.id,
      coachId: coachId || null,
      athletesCount: updateResult.count,
    });

    res.json({
      success: true,
      message: coachId
        ? `${updateResult.count} athlète(s) attribué(s) au coach`
        : `${updateResult.count} athlète(s) désattribué(s) du coach`,
      data: {
        updatedCount: updateResult.count,
      },
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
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
};


