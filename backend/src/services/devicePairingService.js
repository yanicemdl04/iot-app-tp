const crypto = require('crypto');
const config = require('../config/config');

const pairCodeStore = new Map();

const generateNumericCode = (length) => {
  const max = 10 ** length;
  const value = crypto.randomInt(0, max);
  return String(value).padStart(length, '0');
};

const safeEquals = (left, right) => {
  const leftBuffer = Buffer.from(String(left || ''), 'utf8');
  const rightBuffer = Buffer.from(String(right || ''), 'utf8');

  if (leftBuffer.length !== rightBuffer.length || leftBuffer.length === 0) {
    return false;
  }

  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
};

const cleanupExpiredCodes = () => {
  const now = Date.now();
  for (const [code, entry] of pairCodeStore.entries()) {
    if (entry.expiresAt <= now || entry.usedAt) {
      pairCodeStore.delete(code);
    }
  }
};

const issuePairCode = ({ userId }) => {
  cleanupExpiredCodes();

  for (const [code, entry] of pairCodeStore.entries()) {
    if (entry.userId === userId && !entry.usedAt && entry.expiresAt > Date.now()) {
      pairCodeStore.delete(code);
    }
  }

  let code = generateNumericCode(config.device.pairCodeLength);
  while (pairCodeStore.has(code)) {
    code = generateNumericCode(config.device.pairCodeLength);
  }

  const verifier = generateNumericCode(config.device.pairVerifierLength);
  const expiresAt = Date.now() + config.device.pairCodeTtlMs;

  pairCodeStore.set(code, {
    userId,
    expiresAt,
    verifier,
    failedAttempts: 0,
    usedAt: null,
  });

  return {
    code,
    verifier,
    expiresAt: new Date(expiresAt),
  };
};

const consumePairCode = ({ code, verifier }) => {
  cleanupExpiredCodes();

  const key = String(code || '').trim();
  const entry = pairCodeStore.get(key);
  if (!entry) {
    throw new Error('PAIR_CODE_INVALID');
  }

  if (entry.usedAt) {
    pairCodeStore.delete(key);
    throw new Error('PAIR_CODE_ALREADY_USED');
  }

  if (entry.expiresAt <= Date.now()) {
    pairCodeStore.delete(key);
    throw new Error('PAIR_CODE_EXPIRED');
  }

  if (!safeEquals(entry.verifier, String(verifier || '').trim())) {
    entry.failedAttempts += 1;
    if (entry.failedAttempts >= config.device.pairCodeMaxAttempts) {
      pairCodeStore.delete(key);
    } else {
      pairCodeStore.set(key, entry);
    }
    throw new Error('PAIR_CODE_VERIFIER_INVALID');
  }

  entry.usedAt = Date.now();
  pairCodeStore.delete(key);

  return {
    userId: entry.userId,
  };
};

module.exports = {
  issuePairCode,
  consumePairCode,
};
