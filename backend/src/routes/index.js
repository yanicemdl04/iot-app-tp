const express = require('express');
const prisma = require('../config/database');
const config = require('../config/config');

const router = express.Router();

const authRoutes = require('./authRoutes');
const sessionRoutes = require('./sessionRoutes');
const sensorDataRoutes = require('./sensorDataRoutes');
const activityRoutes = require('./activityRoutes');
const goalRoutes = require('./goalRoutes');
const statisticsRoutes = require('./statisticsRoutes');

router.use('/auth', authRoutes);
router.use('/sessions', sessionRoutes);
router.use('/sensor-data', sensorDataRoutes);
router.use('/activities', activityRoutes);
router.use('/goals', goalRoutes);
router.use('/statistics', statisticsRoutes);

router.get('/health', async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;

    return res.json({
      success: true,
      message: 'API Brassard IoT - Serveur operationnel',
      environment: config.nodeEnv,
      timestamp: new Date().toISOString(),
      services: {
        api: 'ok',
        database: 'ok',
      },
    });
  } catch (error) {
    return res.status(503).json({
      success: false,
      message: 'API Brassard IoT - Service degrade',
      environment: config.nodeEnv,
      timestamp: new Date().toISOString(),
      services: {
        api: 'ok',
        database: 'error',
      },
    });
  }
});

module.exports = router;
