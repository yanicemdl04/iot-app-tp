require('dotenv').config();

const nodeEnv = process.env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';
const parseInteger = (value, fallback) => {
  const parsed = parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};
const parseCsvList = (value) =>
  String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

const accessSecret = process.env.JWT_SECRET;
const refreshSecret = process.env.JWT_REFRESH_SECRET;

if (isProduction && !accessSecret) {
  throw new Error('JWT_SECRET est obligatoire en production');
}

if (isProduction && !refreshSecret) {
  throw new Error('JWT_REFRESH_SECRET est obligatoire en production');
}

const resolvedAccessSecret = accessSecret || 'dev-access-secret-change-me';
const resolvedRefreshSecret = refreshSecret || `${resolvedAccessSecret}-refresh`;
const corsOrigins = parseCsvList(process.env.CORS_ORIGIN || process.env.CORS_ORIGINS || 'http://localhost:5173');

module.exports = {
  port: parseInteger(process.env.PORT, 3000),
  nodeEnv,
  isProduction,
  database: {
    url: process.env.DATABASE_URL,
  },
  jwt: {
    accessSecret: resolvedAccessSecret,
    refreshSecret: resolvedRefreshSecret,
    accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || process.env.JWT_EXPIRES_IN || '5m',
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '1d',
    issuer: process.env.JWT_ISSUER || 'iot-app-backend',
    audience: process.env.JWT_AUDIENCE || 'iot-app-client',
  },
  security: {
    loginRateLimitWindowMs: parseInteger(process.env.LOGIN_RATE_LIMIT_WINDOW_MS, 60000),
    loginRateLimitMaxRequests: parseInteger(process.env.LOGIN_RATE_LIMIT_MAX_REQUESTS, 10),
    deviceExchangeRateLimitWindowMs: parseInteger(process.env.DEVICE_EXCHANGE_RATE_LIMIT_WINDOW_MS, 60000),
    deviceExchangeRateLimitMaxRequests: parseInteger(process.env.DEVICE_EXCHANGE_RATE_LIMIT_MAX_REQUESTS, 10),
    maxFailedLoginAttempts: parseInteger(process.env.MAX_FAILED_LOGIN_ATTEMPTS, 5),
    loginLockDurationMs: parseInteger(process.env.LOGIN_LOCK_DURATION_MS, 900000),
  },
  ws: {
    authTimeoutMs: parseInteger(process.env.WS_AUTH_TIMEOUT_MS, 5000),
  },
  device: {
    pairCodeLength: parseInteger(process.env.DEVICE_PAIR_CODE_LENGTH, 6),
    pairCodeTtlMs: parseInteger(process.env.DEVICE_PAIR_CODE_TTL_MS, 120000),
    pairVerifierLength: parseInteger(process.env.DEVICE_PAIR_VERIFIER_LENGTH, 6),
    pairCodeMaxAttempts: parseInteger(process.env.DEVICE_PAIR_CODE_MAX_ATTEMPTS, 3),
  },
  cors: {
    origins: corsOrigins,
    allowNoOrigin: process.env.CORS_ALLOW_NO_ORIGIN !== 'false',
  },
  http: {
    trustProxy: process.env.TRUST_PROXY || '1',
  },
};
