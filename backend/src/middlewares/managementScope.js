const prisma = require('../config/database');
const { logSecurityEvent } = require('../utils/securityLogger');

const ensureManagedAthleteAccess = async (req, res, next) => {
  try {
    const targetUserId = req.params.userId;

    const targetUser = await prisma.user.findUnique({
      where: { id: targetUserId },
      select: {
        id: true,
        role: true,
        coachId: true,
        firstName: true,
        lastName: true,
      },
    });

    if (!targetUser) {
      return res.status(404).json({
        success: false,
        message: 'Athlète non trouvé',
      });
    }

    if (targetUser.role !== 'ATHLETE') {
      return res.status(403).json({
        success: false,
        message: 'Accès autorisé uniquement aux profils ATHLETE',
      });
    }

    const isAdmin = req.user.role === 'ADMIN';
    if (!isAdmin && targetUser.coachId !== req.user.id) {
      logSecurityEvent('managed_athlete_access_denied', req, {
        requesterId: req.user.id,
        targetUserId,
      });

      return res.status(403).json({
        success: false,
        message: 'Athlète non attribué à ce coach/admin',
      });
    }

    req.targetUserId = targetUser.id;
    req.targetAthlete = targetUser;
    next();
  } catch (error) {
    next(error);
  }
};

const getManagedAthletes = async (coachUserId) => {
  return prisma.user.findMany({
    where: {
      coachId: coachUserId,
      role: 'ATHLETE',
    },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
    },
    orderBy: {
      createdAt: 'asc',
    },
  });
};

const getAthletesInScope = async (requesterUserId, requesterRole) => {
  const where = requesterRole === 'ADMIN'
    ? { role: 'ATHLETE' }
    : { role: 'ATHLETE', coachId: requesterUserId };

  return prisma.user.findMany({
    where,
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
};

module.exports = {
  ensureManagedAthleteAccess,
  getManagedAthletes,
  getAthletesInScope,
};
