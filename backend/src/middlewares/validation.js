const { body, validationResult } = require('express-validator');

const handleValidationErrors = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      message: 'Erreurs de validation',
      errors: errors.array(),
    });
  }
  next();
};

const validateRegister = [
  body('email').isEmail().withMessage('Email invalide').normalizeEmail(),
  body('password')
    .isLength({ min: 6 })
    .withMessage('Le mot de passe doit contenir au moins 6 caractères'),
  body('firstName').notEmpty().withMessage('Le prénom est requis'),
  body('lastName').notEmpty().withMessage('Le nom est requis'),
  handleValidationErrors,
];

const validateAdminUserCreate = [
  body('email').isEmail().withMessage('Email invalide').normalizeEmail(),
  body('password')
    .isLength({ min: 8 })
    .withMessage('Le mot de passe doit contenir au moins 8 caractères'),
  body('firstName').notEmpty().withMessage('Le prénom est requis'),
  body('lastName').notEmpty().withMessage('Le nom est requis'),
  body('role')
    .isIn(['ATHLETE', 'COACH', 'ADMIN'])
    .withMessage('Le rôle doit être ATHLETE, COACH ou ADMIN'),
  body('coachId')
    .optional({ nullable: true, checkFalsy: true })
    .isUUID()
    .withMessage('coachId doit être un UUID valide'),
  handleValidationErrors,
];

const validateAdminAssignCoach = [
  body('coachId')
    .optional({ nullable: true, checkFalsy: true })
    .isUUID()
    .withMessage('coachId doit être un UUID valide'),
  handleValidationErrors,
];

const validateAdminBulkAssignCoach = [
  body('coachId')
    .optional({ nullable: true, checkFalsy: true })
    .isUUID()
    .withMessage('coachId doit être un UUID valide'),
  body('athleteIds')
    .isArray({ min: 1 })
    .withMessage('athleteIds doit contenir au moins un identifiant'),
  body('athleteIds.*')
    .isUUID()
    .withMessage('Chaque athleteId doit être un UUID valide'),
  handleValidationErrors,
];

const validateLogin = [
  body('email').isEmail().withMessage('Email invalide').normalizeEmail(),
  body('password').notEmpty().withMessage('Le mot de passe est requis'),
  handleValidationErrors,
];

const validateRefreshTokenBody = [
  body('refreshToken').isString().notEmpty().withMessage('refreshToken requis'),
  handleValidationErrors,
];

const validateDevicePairExchange = [
  body('pairCode')
    .isString()
    .trim()
    .isLength({ min: 4, max: 10 })
    .matches(/^\d+$/)
    .withMessage('pairCode invalide'),
  body('pairVerifier')
    .isString()
    .trim()
    .isLength({ min: 4, max: 12 })
    .matches(/^\d+$/)
    .withMessage('pairVerifier invalide'),
  handleValidationErrors,
];

const validateSession = [
  body('activityType').optional().isIn(['RUNNING', 'CYCLING', 'WALKING', 'SWIMMING', 'GYM', 'OTHER']),
  handleValidationErrors,
];

const validateSensorData = [
  body('heartRate').optional().isFloat({ min: 0, max: 250 }),
  body('temperature').optional().isFloat({ min: 30, max: 45 }),
  body('spo2').optional().isFloat({ min: 0, max: 100 }),
  body('latitude').optional().isFloat({ min: -90, max: 90 }),
  body('longitude').optional().isFloat({ min: -180, max: 180 }),
  body('altitude').optional().isFloat(),
  body('speed').optional().isFloat({ min: 0 }),
  body('totalDistance').optional().isFloat({ min: 0 }),
  body('elevationGain').optional().isFloat({ min: 0 }),
  body('ecgValue').optional().isFloat(),
  body('ecgLeadsOff').optional().isInt({ min: 0, max: 1 }),
  body('heartZone').optional().isInt({ min: 0, max: 5 }),
  body('cardioScore').optional().isInt({ min: 0 }),
  body('vfc').optional().isFloat({ min: 0 }),
  handleValidationErrors,
];

const validateActivity = [
  body('activityType').isIn(['RUNNING', 'CYCLING', 'WALKING', 'SWIMMING', 'GYM', 'OTHER']),
  body('name').notEmpty().withMessage('Le nom de l\'activité est requis'),
  body('startTime').isISO8601().withMessage('Date de début invalide'),
  body('endTime').optional().isISO8601(),
  body('distance').optional().isFloat({ min: 0 }),
  body('calories').optional().isFloat({ min: 0 }),
  handleValidationErrors,
];

const validateGoal = [
  body('title').notEmpty().withMessage('Le titre est requis'),
  body('metric')
    .isIn([
      'HEART_RATE_BPM',
      'HRV_RMSSD_MS',
      'BODY_TEMPERATURE_C',
      'GPS_SPEED_KMH',
      'GPS_DISTANCE_M',
      'GPS_ELEVATION_GAIN_M',
    ])
    .withMessage('La metrique doit etre une metrique capteur supportee'),
  body('direction')
    .optional()
    .isIn(['AT_LEAST', 'AT_MOST'])
    .withMessage('La direction doit etre AT_LEAST ou AT_MOST'),
  body('targetValue').isFloat({ min: 0 }).withMessage('La valeur cible doit etre positive'),
  body('currentValue').optional().isFloat({ min: 0 }).withMessage('La valeur courante doit etre positive'),
  body('targetDate').isISO8601().withMessage('Date cible invalide'),
  handleValidationErrors,
];

module.exports = {
  validateRegister,
  validateAdminUserCreate,
  validateAdminAssignCoach,
  validateAdminBulkAssignCoach,
  validateLogin,
  validateRefreshTokenBody,
  validateDevicePairExchange,
  validateSession,
  validateSensorData,
  validateActivity,
  validateGoal,
  handleValidationErrors,
};


