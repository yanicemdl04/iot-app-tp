const prisma = require('../config/database');
const { getAthletesInScope } = require('../middlewares/managementScope');

const SENSOR_DATA_FIELDS = [
  'heartRate',
  'temperature',
  'spo2',
  'latitude',
  'longitude',
  'altitude',
  'speed',
  'totalDistance',
  'elevationGain',
  'ecgValue',
  'ecgLeadsOff',
  'heartZone',
  'cardioScore',
  'vfc',
  'timestamp',
];

const pickSensorDataFields = (payload = {}) => {
  return SENSOR_DATA_FIELDS.reduce((acc, field) => {
    if (payload[field] !== undefined) {
      acc[field] = payload[field];
    }
    return acc;
  }, {});
};

const findUserOwnedSession = async (sessionId, userId) => {
  return prisma.session.findFirst({
    where: {
      id: sessionId,
      userId,
    },
  });
};

const fetchLatestSensorDataForUser = async (userId) => {
  return prisma.sensorData.findFirst({
    where: {
      session: {
        userId,
      },
    },
    orderBy: {
      timestamp: 'desc',
    },
    include: {
      session: {
        select: {
          id: true,
          userId: true,
          activityType: true,
          startTime: true,
          endTime: true,
        },
      },
    },
  });
};

const createSensorData = async (req, res, next) => {
  try {
    const { sessionId } = req.params;
    const sensorData = pickSensorDataFields(req.body);

    const session = await findUserOwnedSession(sessionId, req.user.id);
    if (!session) {
      return res.status(404).json({
        success: false,
        message: 'Session non trouvée',
      });
    }

    const data = await prisma.sensorData.create({
      data: {
        sessionId,
        ...sensorData,
      },
    });

    res.status(201).json({
      success: true,
      message: 'Données de capteur enregistrées avec succès',
      data,
    });
  } catch (error) {
    next(error);
  }
};

const createMultipleSensorData = async (req, res, next) => {
  try {
    const { sessionId } = req.params;
    const { data: sensorDataArray } = req.body;

    const session = await findUserOwnedSession(sessionId, req.user.id);
    if (!session) {
      return res.status(404).json({
        success: false,
        message: 'Session non trouvée',
      });
    }

    const data = await prisma.sensorData.createMany({
      data: sensorDataArray.map((item) => ({
        sessionId,
        ...pickSensorDataFields(item),
      })),
    });

    res.status(201).json({
      success: true,
      message: `${data.count} données de capteur enregistrées avec succès`,
      data: { count: data.count },
    });
  } catch (error) {
    next(error);
  }
};

const getSensorData = async (req, res, next) => {
  try {
    const { sessionId } = req.params;
    const { startDate, endDate, limit = 1000, offset = 0 } = req.query;

    const session = await findUserOwnedSession(sessionId, req.user.id);
    if (!session) {
      return res.status(404).json({
        success: false,
        message: 'Session non trouvée',
      });
    }

    const where = { sessionId };
    if (startDate || endDate) {
      where.timestamp = {};
      if (startDate) where.timestamp.gte = new Date(startDate);
      if (endDate) where.timestamp.lte = new Date(endDate);
    }

    const [data, total] = await Promise.all([
      prisma.sensorData.findMany({
        where,
        orderBy: {
          timestamp: 'asc',
        },
        take: parseInt(limit, 10),
        skip: parseInt(offset, 10),
      }),
      prisma.sensorData.count({ where }),
    ]);

    res.json({
      success: true,
      data,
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

const getLatestSensorData = async (req, res, next) => {
  try {
    const { sessionId } = req.params;

    const session = await findUserOwnedSession(sessionId, req.user.id);
    if (!session) {
      return res.status(404).json({
        success: false,
        message: 'Session non trouvée',
      });
    }

    const data = await prisma.sensorData.findFirst({
      where: { sessionId },
      orderBy: {
        timestamp: 'desc',
      },
    });

    res.json({
      success: true,
      data: data || null,
    });
  } catch (error) {
    next(error);
  }
};

const getLatestSensorDataForCurrentUser = async (req, res, next) => {
  try {
    const data = await fetchLatestSensorDataForUser(req.user.id);
    res.json({
      success: true,
      data: data || null,
    });
  } catch (error) {
    next(error);
  }
};

const getLatestSensorDataForManagedAthlete = async (req, res, next) => {
  try {
    const targetUserId = req.targetUserId;
    const data = await fetchLatestSensorDataForUser(targetUserId);

    res.json({
      success: true,
      data: data || null,
    });
  } catch (error) {
    next(error);
  }
};

const getLatestSensorDataForManagedAthletes = async (req, res, next) => {
  try {
    const managedAthletes = await getAthletesInScope(req.user.id, req.user.role);

    const latestByAthlete = await Promise.all(
      managedAthletes.map(async (athlete) => {
        const latestData = await fetchLatestSensorDataForUser(athlete.id);
        return {
          athlete,
          latestData: latestData || null,
        };
      })
    );

    res.json({
      success: true,
      data: latestByAthlete,
    });
  } catch (error) {
    next(error);
  }
};

const getSensorDataStats = async (req, res, next) => {
  try {
    const { sessionId } = req.params;

    const session = await findUserOwnedSession(sessionId, req.user.id);
    if (!session) {
      return res.status(404).json({
        success: false,
        message: 'Session non trouvée',
      });
    }

    const allData = await prisma.sensorData.findMany({
      where: { sessionId },
      select: {
        heartRate: true,
        temperature: true,
        spo2: true,
        vfc: true,
        speed: true,
        totalDistance: true,
        elevationGain: true,
      },
    });

    const computeStats = (values) => {
      const numericValues = values.filter((value) => value !== null);
      if (numericValues.length === 0) {
        return {
          min: null,
          max: null,
          avg: null,
        };
      }

      return {
        min: Math.min(...numericValues),
        max: Math.max(...numericValues),
        avg: numericValues.reduce((sum, value) => sum + value, 0) / numericValues.length,
      };
    };

    const stats = {
      heartRate: computeStats(allData.map((d) => d.heartRate)),
      temperature: computeStats(allData.map((d) => d.temperature)),
      spo2: computeStats(allData.map((d) => d.spo2)),
      vfc: computeStats(allData.map((d) => d.vfc)),
      speed: computeStats(allData.map((d) => d.speed)),
      totalDistance: computeStats(allData.map((d) => d.totalDistance)),
      elevationGain: computeStats(allData.map((d) => d.elevationGain)),
    };

    res.json({
      success: true,
      data: stats,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createSensorData,
  createMultipleSensorData,
  getSensorData,
  getLatestSensorData,
  getLatestSensorDataForCurrentUser,
  getLatestSensorDataForManagedAthlete,
  getLatestSensorDataForManagedAthletes,
  getSensorDataStats,
};
