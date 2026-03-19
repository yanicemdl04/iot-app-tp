const prisma = require('../config/database');
const { getManagedAthletes } = require('../middlewares/managementScope');

const GOAL_METRIC_UNITS = Object.freeze({
  HEART_RATE_BPM: 'bpm',
  HRV_RMSSD_MS: 'ms',
  BODY_TEMPERATURE_C: 'C',
  GPS_SPEED_KMH: 'km/h',
  GPS_DISTANCE_M: 'm',
  GPS_ELEVATION_GAIN_M: 'm',
});

const toSafeNumber = (value) => {
  if (value === undefined || value === null || value === '') {
    return null;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const buildGoalPayload = (payload, userId) => {
  const nextPayload = {
    userId,
    title: payload.title,
    description: payload.description,
    metric: payload.metric,
    direction: payload.direction || 'AT_LEAST',
    targetValue: Number(payload.targetValue),
    targetDate: new Date(payload.targetDate),
  };

  const currentValue = toSafeNumber(payload.currentValue);
  if (currentValue !== null) {
    nextPayload.currentValue = currentValue;
  }

  return nextPayload;
};

const computeProgress = (goal) => {
  const targetValue = toSafeNumber(goal.targetValue);
  const currentValue = toSafeNumber(goal.currentValue);

  if (targetValue === null || targetValue <= 0 || currentValue === null || currentValue < 0) {
    return 0;
  }

  if (goal.direction === 'AT_MOST') {
    if (currentValue <= targetValue) {
      return 100;
    }

    return Math.max(0, Math.min(100, (targetValue / currentValue) * 100));
  }

  return Math.max(0, Math.min(100, (currentValue / targetValue) * 100));
};

const resolveStatusFromGoal = (goal) => {
  const targetValue = toSafeNumber(goal.targetValue);
  const currentValue = toSafeNumber(goal.currentValue);

  if (targetValue === null || targetValue <= 0 || currentValue === null || currentValue < 0) {
    return 'PENDING';
  }

  if (goal.direction === 'AT_MOST') {
    if (currentValue <= targetValue) {
      return 'COMPLETED';
    }

    return currentValue > 0 ? 'IN_PROGRESS' : 'PENDING';
  }

  if (currentValue >= targetValue) {
    return 'COMPLETED';
  }

  return currentValue > 0 ? 'IN_PROGRESS' : 'PENDING';
};

const enrichGoal = (goal) => ({
  ...goal,
  unit: GOAL_METRIC_UNITS[goal.metric] || '',
  progress: computeProgress(goal),
});

const createGoal = async (req, res, next) => {
  try {
    const goal = await prisma.goal.create({
      data: buildGoalPayload(req.body, req.user.id),
    });

    res.status(201).json({
      success: true,
      message: 'Objectif cree avec succes',
      data: enrichGoal(goal),
    });
  } catch (error) {
    next(error);
  }
};

const createGoalForManagedAthlete = async (req, res, next) => {
  try {
    const targetUserId = req.targetUserId;

    const goal = await prisma.goal.create({
      data: buildGoalPayload(req.body, targetUserId),
    });

    res.status(201).json({
      success: true,
      message: 'Objectif cree pour l athlète',
      data: enrichGoal(goal),
    });
  } catch (error) {
    next(error);
  }
};

const createGoalForAllManagedAthletes = async (req, res, next) => {
  try {
    const managedAthletes = await getManagedAthletes(req.user.id);

    if (managedAthletes.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Aucun athlète attribue',
      });
    }

    const goals = await prisma.$transaction(
      managedAthletes.map((athlete) =>
        prisma.goal.create({
          data: buildGoalPayload(req.body, athlete.id),
          select: {
            id: true,
            userId: true,
            title: true,
            description: true,
            metric: true,
            direction: true,
            targetValue: true,
            currentValue: true,
            targetDate: true,
            status: true,
            createdAt: true,
            updatedAt: true,
          },
        })
      )
    );

    res.status(201).json({
      success: true,
      message: `Objectif cree pour ${goals.length} athlète(s)`,
      data: goals.map(enrichGoal),
    });
  } catch (error) {
    next(error);
  }
};

const getGoals = async (req, res, next) => {
  try {
    const { status, metric } = req.query;
    const targetUserId = req.targetUserId || req.user.id;

    const where = {
      userId: targetUserId,
    };

    if (status) {
      where.status = status;
    }

    if (metric) {
      where.metric = metric;
    }

    const goals = await prisma.goal.findMany({
      where,
      include: {
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
          },
        },
      },
      orderBy: {
        targetDate: 'asc',
      },
    });

    res.json({
      success: true,
      data: goals.map(enrichGoal),
    });
  } catch (error) {
    next(error);
  }
};

const getGoalById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const targetUserId = req.targetUserId || req.user.id;

    const goal = await prisma.goal.findFirst({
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
      },
    });

    if (!goal) {
      return res.status(404).json({
        success: false,
        message: 'Objectif non trouve',
      });
    }

    res.json({
      success: true,
      data: enrichGoal(goal),
    });
  } catch (error) {
    next(error);
  }
};

const updateGoal = async (req, res, next) => {
  try {
    const { id } = req.params;
    const targetUserId = req.targetUserId || req.user.id;

    const existingGoal = await prisma.goal.findFirst({
      where: {
        id,
        userId: targetUserId,
      },
    });

    if (!existingGoal) {
      return res.status(404).json({
        success: false,
        message: 'Objectif non trouve',
      });
    }

    const updateData = { ...req.body };
    delete updateData.userId;
    delete updateData.id;
    delete updateData.createdAt;
    delete updateData.updatedAt;

    if (updateData.targetDate) {
      updateData.targetDate = new Date(updateData.targetDate);
    }

    if (updateData.targetValue !== undefined) {
      updateData.targetValue = Number(updateData.targetValue);
    }

    if (updateData.currentValue !== undefined) {
      updateData.currentValue = Number(updateData.currentValue);
    }

    const nextGoal = {
      ...existingGoal,
      ...updateData,
    };

    if (updateData.currentValue !== undefined || updateData.targetValue !== undefined || updateData.direction) {
      updateData.status = resolveStatusFromGoal(nextGoal);
    }

    const goal = await prisma.goal.update({
      where: { id },
      data: updateData,
    });

    res.json({
      success: true,
      message: 'Objectif mis a jour avec succes',
      data: enrichGoal(goal),
    });
  } catch (error) {
    next(error);
  }
};

const deleteGoal = async (req, res, next) => {
  try {
    const { id } = req.params;
    const targetUserId = req.targetUserId || req.user.id;

    const existingGoal = await prisma.goal.findFirst({
      where: {
        id,
        userId: targetUserId,
      },
      select: {
        id: true,
      },
    });

    if (!existingGoal) {
      return res.status(404).json({
        success: false,
        message: 'Objectif non trouve',
      });
    }

    await prisma.goal.delete({
      where: { id },
    });

    res.json({
      success: true,
      message: 'Objectif supprime avec succes',
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createGoal,
  createGoalForManagedAthlete,
  createGoalForAllManagedAthletes,
  getGoals,
  getGoalById,
  updateGoal,
  deleteGoal,
};
