import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

const BCRYPT_ROUNDS = 12;

export async function hashPassword(plainPassword) {
  return bcrypt.hash(plainPassword, BCRYPT_ROUNDS);
}

export async function verifyPassword(plainPassword, hash) {
  return bcrypt.compare(plainPassword, hash);
}

export function generateTokenJti() {
  return crypto.randomUUID();
}

export function signAccessToken(payload) {
  return jwt.sign(
    {
      sub: payload.userId,
      email: payload.email,
      role: payload.role,
      jti: payload.jti,
    },
    env.jwtSecret,
    {
      algorithm: 'HS256',
      expiresIn: '2h',
      issuer: 'yali-detector-gateway',
    }
  );
}

export function verifyAccessToken(token) {
  return jwt.verify(token, env.jwtSecret, {
    algorithms: ['HS256'],
    issuer: 'yali-detector-gateway',
  });
}

export function signServiceHeaders(serviceName, bodyObj) {
  const timestamp = String(Date.now());
  const payload = JSON.stringify(bodyObj ?? {});
  const signature = crypto
    .createHmac('sha256', env.internalHmacSecret)
    .update(`${serviceName}:${timestamp}:${payload}`)
    .digest('hex');

  return {
    'X-Service-Name': serviceName,
    'X-Service-Timestamp': timestamp,
    'X-Service-Signature': signature,
  };
}

export function verifyServiceSignature({ serviceName, timestamp, signature, bodyObj }) {
  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum) || Math.abs(Date.now() - tsNum) > 300_000) {
    return false;
  }
  const payload = JSON.stringify(bodyObj ?? {});
  const expected = crypto
    .createHmac('sha256', env.internalHmacSecret)
    .update(`${serviceName}:${timestamp}:${payload}`)
    .digest('hex');
  const sigBuf = Buffer.from(String(signature || ''), 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}
