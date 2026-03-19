const prisma = require('../config/database');

const createSession = async (req, res, next) => {
  try {
    const { activityType, notes } = req.body;

    const session = await prisma.session.create({
      data: {
        userId: req.user.id,
        activityType,
        notes,
      },
      include: {
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
          },
        },
      },
    });

    res.status(201).json({
      success: true,
      message: 'Session créée avec succès',
      data: session,
    });
  } catch (error) {
    next(error);
  }
};

const getSessions = async (req, res, next) => {
  try {
    const { startDate, endDate, activityType, limit = 50, offset = 0 } = req.query;
    const targetUserId = req.targetUserId || req.user.id;

    const where = {
      userId: targetUserId,
    };

    if (startDate || endDate) {
      where.startTime = {};
      if (startDate) where.startTime.gte = new Date(startDate);
      if (endDate) where.startTime.lte = new Date(endDate);
    }

    if (activityType) {
      where.activityType = activityType;
    }

    const [sessions, total] = await Promise.all([
      prisma.session.findMany({
        where,
        include: {
          user: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
            },
          },
          _count: {
            select: {
              sensorData: true,
              activities: true,
            },
          },
        },
        orderBy: {
          startTime: 'desc',
        },
        take: parseInt(limit, 10),
        skip: parseInt(offset, 10),
      }),
      prisma.session.count({ where }),
    ]);

    res.json({
      success: true,
      data: sessions,
      pagination: {
        total,
        limit: parseInt(limit, 10),
        offset: parseInt(offset, 10),
      },
    });
  } catch (error) {
    next(error);
  }
};

const getSessionById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const targetUserId = req.targetUserId || req.user.id;

    const session = await prisma.session.findFirst({
      where: {
        id,
        userId: targetUserId,
      },
      include: {
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
          },
        },
        sensorData: {
          orderBy: {
            timestamp: 'asc',
          },
          take: 1000,
        },
        activities: true,
      },
    });

    if (!session) {
      return res.status(404).json({
        success: false,
        message: 'Session non trouvée',
      });
    }

    res.json({
      success: true,
      data: session,
    });
  } catch (error) {
    next(error);
  }
};

const updateSession = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { endTime, duration, activityType, notes } = req.body;

    const existingSession = await prisma.session.findFirst({
      where: {
        id,
        userId: req.user.id,
      },
    });

    if (!existingSession) {
      return res.status(404).json({
        success: false,
        message: 'Session non trouvée',
      });
    }

    const session = await prisma.session.update({
      where: { id },
      data: {
        ...(endTime && { endTime: new Date(endTime) }),
        ...(duration !== undefined && { duration }),
        ...(activityType && { activityType }),
        ...(notes !== undefined && { notes }),
      },
    });

    res.json({
      success: true,
      message: 'Session mise à jour avec succès',
      data: session,
    });
  } catch (error) {
    next(error);
  }
};

const deleteSession = async (req, res, next) => {
  try {
    const { id } = req.params;

    const existingSession = await prisma.session.findFirst({
      where: {
        id,
        userId: req.user.id,
      },
    });

    if (!existingSession) {
      return res.status(404).json({
        success: false,
        message: 'Session non trouvée',
      });
    }

    await prisma.session.delete({
      where: { id },
    });

    res.json({
      success: true,
      message: 'Session supprimée avec succès',
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createSession,
  getSessions,
  getSessionById,
  updateSession,
  deleteSession,
};
