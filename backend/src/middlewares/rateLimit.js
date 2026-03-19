const { getClientIp, logSecurityEvent } = require('../utils/securityLogger');

const requestBuckets = new Map();
let cleanupCounter = 0;

const cleanupExpiredBuckets = (now) => {
  cleanupCounter += 1;
  if (cleanupCounter % 100 !== 0) {
    return;
  }

  for (const [key, bucket] of requestBuckets.entries()) {
    if (bucket.resetTime <= now) {
      requestBuckets.delete(key);
    }
  }
};

const createRateLimiter = ({ windowMs, maxRequests, keyGenerator, eventName = 'rate_limit_exceeded' }) => {
  return (req, res, next) => {
    const key = keyGenerator ? keyGenerator(req) : getClientIp(req);
    const now = Date.now();

    cleanupExpiredBuckets(now);

    const current = requestBuckets.get(key);
    if (!current || current.resetTime <= now) {
      requestBuckets.set(key, {
        count: 1,
        resetTime: now + windowMs,
      });
      return next();
    }

    current.count += 1;
    requestBuckets.set(key, current);

    if (current.count <= maxRequests) {
      return next();
    }

    const retryAfterMs = Math.max(0, current.resetTime - now);
    const retryAfterSec = Math.ceil(retryAfterMs / 1000);

    logSecurityEvent(eventName, req, {
      key,
      retryAfterSec,
    });

    return res.status(429).json({
      success: false,
      message: 'Trop de tentatives. Reessayez plus tard.',
      retryAfterSec,
    });
  };
};

module.exports = {
  createRateLimiter,
};
