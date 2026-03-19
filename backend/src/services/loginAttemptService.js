const prisma = require('../config/database');
const config = require('../config/config');

const normalizeIdentity = (identity) => String(identity || '').trim().toLowerCase();

const getUserSecurityState = async (identity) => {
  const email = normalizeIdentity(identity);
  if (!email) {
    return null;
  }

  return prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      failedLoginAttempts: true,
      lockUntil: true,
    },
  });
};

const getLockState = async (identity) => {
  const user = await getUserSecurityState(identity);
  if (!user || !user.lockUntil) {
    return {
      isLocked: false,
      retryAfterMs: 0,
    };
  }

  const now = Date.now();
  const lockUntilMs = user.lockUntil.getTime();
  if (lockUntilMs <= now) {
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: 0,
        lockUntil: null,
      },
    });

    return {
      isLocked: false,
      retryAfterMs: 0,
    };
  }

  return {
    isLocked: true,
    retryAfterMs: lockUntilMs - now,
    lockUntil: user.lockUntil,
  };
};

const registerFailure = async (identity) => {
  const user = await getUserSecurityState(identity);
  if (!user) {
    return {
      isLocked: false,
      failedAttempts: 0,
      lockUntil: null,
    };
  }

  const now = Date.now();
  const currentLock = user.lockUntil ? user.lockUntil.getTime() : 0;
  if (currentLock > now) {
    return {
      isLocked: true,
      failedAttempts: user.failedLoginAttempts,
      lockUntil: user.lockUntil,
    };
  }

  const nextAttempts = (user.lockUntil && currentLock <= now ? 0 : user.failedLoginAttempts) + 1;

  if (nextAttempts >= config.security.maxFailedLoginAttempts) {
    const lockUntil = new Date(now + config.security.loginLockDurationMs);

    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: 0,
        lockUntil,
      },
    });

    return {
      isLocked: true,
      failedAttempts: 0,
      lockUntil,
    };
  }

  await prisma.user.update({
    where: { id: user.id },
    data: {
      failedLoginAttempts: nextAttempts,
      lockUntil: null,
    },
  });

  return {
    isLocked: false,
    failedAttempts: nextAttempts,
    lockUntil: null,
  };
};

const clearFailures = async (identity) => {
  const email = normalizeIdentity(identity);
  if (!email) {
    return;
  }

  await prisma.user.updateMany({
    where: {
      email,
      OR: [
        { failedLoginAttempts: { gt: 0 } },
        { lockUntil: { not: null } },
      ],
    },
    data: {
      failedLoginAttempts: 0,
      lockUntil: null,
    },
  });
};

module.exports = {
  getLockState,
  registerFailure,
  clearFailures,
};
