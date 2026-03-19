const config = require('../config/config');

const errorHandler = (err, req, res, next) => {
  const statusCode = err.statusCode || 500;
  const logPayload = {
    message: err.message,
    code: err.code,
    stack: config.isProduction ? undefined : err.stack,
  };

  console.error('Erreur API:', logPayload);

  if (err.code === 'P2002') {
    return res.status(409).json({
      success: false,
      message: 'Une ressource avec cette valeur existe deja',
    });
  }

  if (err.code === 'P2025') {
    return res.status(404).json({
      success: false,
      message: 'Ressource non trouvee',
    });
  }

  if (err.name === 'ValidationError') {
    return res.status(400).json({
      success: false,
      message: 'Erreur de validation',
      errors: err.errors,
    });
  }

  if (err.name === 'JsonWebTokenError') {
    return res.status(401).json({
      success: false,
      message: 'Token invalide',
    });
  }

  return res.status(statusCode).json({
    success: false,
    message: statusCode >= 500 && config.isProduction
      ? 'Erreur interne du serveur'
      : (err.message || 'Erreur interne du serveur'),
    ...(config.nodeEnv === 'development' && { stack: err.stack }),
  });
};

module.exports = errorHandler;
