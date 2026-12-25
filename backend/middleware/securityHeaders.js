import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { env } from '../config/env.js';

export function buildSecurityHeadersMiddleware() {
  return helmet({
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    frameguard: false, // AI Studio preview runs inside an iframe
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'", 'https://apis.google.com'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        mediaSrc: ["'self'", 'data:', 'blob:', 'https:'],
        connectSrc: ["'self'", 'https:', 'ws:', 'wss:'],
        frameSrc: ["'self'", 'https://*.firebaseapp.com', 'https://*.google.com', 'https://accounts.google.com'],
        frameAncestors: ["'self'", 'https://*.google.com', 'https://*.aistudio.google.com', 'https://*.run.app'],
      },
    },
  });
}

export function strictCorsMiddleware(req, res, next) {
  const origin = req.headers.origin;
  if (!origin) {
    next();
    return;
  }

  const allowedSet = new Set([
    ...env.allowedOrigins,
    'http://localhost:3000',
    'http://127.0.0.1:3000',
  ]);
  if (env.appUrl) {
    try {
      allowedSet.add(new URL(env.appUrl).origin);
    } catch {
      // ignore invalid APP_URL
    }
  }

  const hostHeader = req.headers['x-forwarded-host'] || req.headers.host;
  let sameHostOrigin = false;
  if (hostHeader) {
    try {
      const originHost = new URL(origin).host;
      sameHostOrigin = originHost === hostHeader;
    } catch {
      sameHostOrigin = false;
    }
  }

  if (allowedSet.has(origin) || sameHostOrigin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader(
      'Access-Control-Allow-Methods',
      'GET, POST, PATCH, PUT, DELETE, OPTIONS'
    );
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Requested-With'
    );
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
}

export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many authentication attempts. Please wait a few minutes and try again.',
  },
});

export const analysisRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Rate limit exceeded for AI investigations. Please wait briefly before submitting again.',
  },
});
