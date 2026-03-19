const jwt = require('jsonwebtoken');
const config = require('../config/config');
const prisma = require('../config/database');
const { logSecurityEvent } = require('../utils/securityLogger');

const authenticate = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        message: 'Token d\'authentification manquant',
      });
    }

    const token = authHeader.substring(7);
    let decoded;

    try {
      decoded = jwt.verify(token, config.jwt.accessSecret, {
        issuer: config.jwt.issuer,
        audience: config.jwt.audience,
      });
    } catch (error) {
      logSecurityEvent('api_auth_failed_invalid_token', req, {
        reason: error.message,
      });

      return res.status(401).json({
        success: false,
        message: 'Token invalide ou expiré',
      });
    }

    if (decoded.type !== 'access') {
      logSecurityEvent('api_auth_failed_wrong_token_type', req, {
        tokenType: decoded.type,
      });

      return res.status(401).json({
        success: false,
        message: 'Type de token invalide',
      });
    }

    const user = await prisma.user.findUnique({
      where: { id: decoded.userId || decoded.sub },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
      },
    });

    if (!user) {
      logSecurityEvent('api_auth_failed_user_not_found', req, {
        userId: decoded.userId || decoded.sub,
      });

      return res.status(401).json({
        success: false,
        message: 'Utilisateur non trouvé',
      });
    }

    req.user = user;
    next();
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Erreur d\'authentification',
    });
  }
};

const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Non authentifié',
      });
    }

    if (!roles.includes(req.user.role)) {
      logSecurityEvent('api_authorization_denied', req, {
        userId: req.user.id,
        userRole: req.user.role,
        requiredRoles: roles,
      });

      return res.status(403).json({
        success: false,
        message: 'Accès refusé. Rôle insuffisant.',
      });
    }

    next();
  };
};

module.exports = {
  authenticate,
  authorize,
};
