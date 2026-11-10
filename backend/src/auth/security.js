const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const BCRYPT_ROUNDS = 10;

/**
 * Hashes a plain-text password with bcrypt.
 */
async function hashPassword(password) {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

/**
 * Verifies a plain-text password against a bcrypt hash.
 */
async function verifyPassword(plainPassword, passwordHash) {
  if (!plainPassword || !passwordHash) {
    return false;
  }
  return bcrypt.compare(plainPassword, passwordHash);
}

/**
 * Signs an HS256 JWT access token with user ID stored as string in the "sub" claim.
 */
function createAccessToken(userId, cfg) {
  const expiresInSeconds = (cfg.accessTokenExpireMinutes || 1440) * 60;
  return jwt.sign(
    {
      sub: String(userId),
    },
    cfg.secretKey,
    {
      algorithm: cfg.jwtAlgorithm || 'HS256',
      expiresIn: expiresInSeconds,
    }
  );
}

/**
 * Verifies a JWT access token and extracts the numeric user ID from "sub".
 */
function decodeAccessToken(tokenStr, cfg) {
  if (!tokenStr || typeof tokenStr !== 'string') {
    throw new Error('Invalid or expired token');
  }

  let claims;
  try {
    claims = jwt.verify(tokenStr, cfg.secretKey, {
      algorithms: [cfg.jwtAlgorithm || 'HS256'],
    });
  } catch {
    throw new Error('Invalid or expired token');
  }

  if (!claims || typeof claims !== 'object' || !claims.sub) {
    throw new Error('Missing subject in token');
  }

  const userId = Number.parseInt(String(claims.sub), 10);
  if (!Number.isFinite(userId) || userId <= 0) {
    throw new Error('Invalid subject in token');
  }

  return userId;
}

module.exports = {
  hashPassword,
  verifyPassword,
  createAccessToken,
  decodeAccessToken,
};

