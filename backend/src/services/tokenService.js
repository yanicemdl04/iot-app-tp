const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const prisma = require('../config/database');
const config = require('../config/config');

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

const signAccessToken = (user) => {
  return jwt.sign(
    {
      sub: user.id,
      userId: user.id,
      email: user.email,
      role: user.role,
      type: 'access',
    },
    config.jwt.accessSecret,
    {
      expiresIn: config.jwt.accessExpiresIn,
      issuer: config.jwt.issuer,
      audience: config.jwt.audience,
    }
  );
};

const signRefreshToken = (user, jti) => {
  return jwt.sign(
    {
      sub: user.id,
      userId: user.id,
      role: user.role,
      type: 'refresh',
      jti,
    },
    config.jwt.refreshSecret,
    {
      expiresIn: config.jwt.refreshExpiresIn,
      issuer: config.jwt.issuer,
      audience: config.jwt.audience,
    }
  );
};

const createRefreshTokenRecord = async (db, user, refreshToken, jti, context = {}) => {
  const decoded = jwt.decode(refreshToken);
  const tokenHash = hashToken(refreshToken);
  const expiresAt = new Date(decoded.exp * 1000);

  await db.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash,
      jti,
      expiresAt,
      ipAddress: context.ipAddress || null,
      userAgent: context.userAgent || null,
    },
  });
};

const issueTokenPair = async (user, context = {}) => {
  const accessToken = signAccessToken(user);
  const jti = crypto.randomUUID();
  const refreshToken = signRefreshToken(user, jti);

  await createRefreshTokenRecord(prisma, user, refreshToken, jti, context);

  return {
    accessToken,
    refreshToken,
  };
};

const verifyRefreshToken = (refreshToken) => {
  const decoded = jwt.verify(refreshToken, config.jwt.refreshSecret, {
    issuer: config.jwt.issuer,
    audience: config.jwt.audience,
  });

  if (decoded.type !== 'refresh' || !decoded.userId || !decoded.jti) {
    throw new Error('INVALID_REFRESH_TOKEN');
  }

  return decoded;
};

const revokeAllRefreshTokensForUser = async (userId, reason = 'manual') => {
  const result = await prisma.refreshToken.updateMany({
    where: {
      userId,
      revokedAt: null,
    },
    data: {
      revokedAt: new Date(),
      revokeReason: reason,
    },
  });

  return result.count;
};

const revokeRefreshToken = async (refreshToken, reason = 'manual') => {
  const tokenHash = hashToken(refreshToken);

  const existing = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    select: { id: true, revokedAt: true },
  });

  if (!existing) {
    return false;
  }

  if (!existing.revokedAt) {
    await prisma.refreshToken.update({
      where: { tokenHash },
      data: {
        revokedAt: new Date(),
        revokeReason: reason,
      },
    });
  }

  return true;
};

const rotateRefreshToken = async (currentRefreshToken, user, context = {}) => {
  const decoded = verifyRefreshToken(currentRefreshToken);
  const currentHash = hashToken(currentRefreshToken);
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const currentRecord = await tx.refreshToken.findUnique({
      where: { tokenHash: currentHash },
    });

    if (!currentRecord) {
      throw new Error('INVALID_REFRESH_TOKEN');
    }

    if (currentRecord.userId !== user.id || currentRecord.jti !== decoded.jti) {
      throw new Error('INVALID_REFRESH_TOKEN');
    }

    if (currentRecord.revokedAt || currentRecord.replacedByTokenHash) {
      await tx.refreshToken.updateMany({
        where: {
          userId: currentRecord.userId,
          revokedAt: null,
        },
        data: {
          revokedAt: now,
          revokeReason: 'token_reuse_detected',
        },
      });
      throw new Error('REFRESH_TOKEN_REUSE_DETECTED');
    }

    if (currentRecord.expiresAt <= now) {
      await tx.refreshToken.update({
        where: { tokenHash: currentHash },
        data: {
          revokedAt: now,
          revokeReason: 'expired',
        },
      });
      throw new Error('REFRESH_TOKEN_EXPIRED');
    }

    const nextAccessToken = signAccessToken(user);
    const nextJti = crypto.randomUUID();
    const nextRefreshToken = signRefreshToken(user, nextJti);
    const nextHash = hashToken(nextRefreshToken);
    const nextDecoded = jwt.decode(nextRefreshToken);

    await tx.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: nextHash,
        jti: nextJti,
        expiresAt: new Date(nextDecoded.exp * 1000),
        ipAddress: context.ipAddress || null,
        userAgent: context.userAgent || null,
      },
    });

    await tx.refreshToken.update({
      where: { tokenHash: currentHash },
      data: {
        revokedAt: now,
        replacedByTokenHash: nextHash,
        revokeReason: 'rotated',
        lastUsedAt: now,
      },
    });

    return {
      accessToken: nextAccessToken,
      refreshToken: nextRefreshToken,
    };
  });
};

module.exports = {
  issueTokenPair,
  verifyRefreshToken,
  rotateRefreshToken,
  revokeRefreshToken,
  revokeAllRefreshTokensForUser,
};
