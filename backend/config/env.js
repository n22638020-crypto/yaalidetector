import crypto from 'node:crypto';

const runtimeJwtSecret = crypto.randomBytes(32).toString('hex');
const runtimeHmacSecret = crypto.randomBytes(32).toString('hex');

export const env = {
  port: Number(process.env.PORT) || 3000,
  nodeEnv: process.env.NODE_ENV || 'development',
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  geminiModel: (process.env.GEMINI_MODEL || 'gemini-4-hydrogen').trim(),
  databaseUrl: (process.env.DATABASE_URL || '').trim(),
  appUrl: (process.env.APP_URL || '').trim(),
  allowedOrigins: (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  javaSecurityServiceUrl: (process.env.JAVA_SECURITY_SERVICE_URL || '').trim(),
  pythonAiServiceUrl: (process.env.PYTHON_AI_SERVICE_URL || '').trim(),
  jwtSecret: (process.env.JWT_SECRET || '').trim() || runtimeJwtSecret,
  internalHmacSecret:
    (process.env.INTERNAL_HMAC_SECRET || '').trim() || runtimeHmacSecret,
};
