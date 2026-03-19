const getClientIp = (req) => {
  const forwardedFor = req.headers['x-forwarded-for'];
  if (forwardedFor) {
    return String(forwardedFor).split(',')[0].trim();
  }

  return req.ip || req.socket?.remoteAddress || 'unknown';
};

const logSecurityEvent = (event, req, details = {}) => {
  const payload = {
    type: 'security',
    event,
    timestamp: new Date().toISOString(),
    ip: getClientIp(req),
    method: req.method,
    path: req.originalUrl,
    ...details,
  };

  console.warn(JSON.stringify(payload));
};

module.exports = {
  getClientIp,
  logSecurityEvent,
};
