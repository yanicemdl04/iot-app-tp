const express = require('express');
const cors = require('cors');
const config = require('./config/config');
const errorHandler = require('./middlewares/errorHandler');
const routes = require('./routes');

const app = express();

app.disable('x-powered-by');
app.set('trust proxy', config.http.trustProxy);

const isAllowedOrigin = (origin) => config.cors.origins.includes(origin);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(self)');

  const forwardedProto = req.headers['x-forwarded-proto'];
  if (req.secure || forwardedProto === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  }

  next();
});

// Middlewares
app.use(cors({
  origin(origin, callback) {
    if (!origin) {
      return callback(null, config.cors.allowNoOrigin);
    }

    if (isAllowedOrigin(origin)) {
      return callback(null, true);
    }

    return callback(new Error(`Origine CORS refusee: ${origin}`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

app.use(express.json({ limit: '256kb' }));
app.use(express.urlencoded({ extended: true }));

// Routes
app.use('/api', routes);

// Route par défaut
app.get('/', (req, res) => {
  res.json({
    success: true,
    message: 'API Brassard IoT - Suivi des performances sportives',
    version: '1.0.0',
    environment: config.nodeEnv,
    endpoints: {
      health: '/api/health',
      auth: '/api/auth',
      sessions: '/api/sessions',
      sensorData: '/api/sensor-data',
      activities: '/api/activities',
      goals: '/api/goals',
      statistics: '/api/statistics',
    },
  });
});

// Gestion des erreurs
app.use(errorHandler);

// Route 404
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: 'Route non trouvée',
  });
});

module.exports = app;
