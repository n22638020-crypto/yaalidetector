import crypto from 'node:crypto';
import express from 'express';
import { requireAuth } from '../middleware/authMiddleware.js';
import { authRateLimiter } from '../middleware/securityHeaders.js';
import {
  createAuthRecord,
  createUserWithProfile,
  findUserByEmail,
  revokeAuthRecord,
  writeAuditLog,
} from '../services/database.js';
import { verifyFirebaseIdToken } from '../services/firebaseAuth.js';
import { sanitizeText } from '../services/securityPolicyEngine.js';
import {
  generateTokenJti,
  hashPassword,
  signAccessToken,
  verifyPassword,
} from '../utils/crypto.js';

const router = express.Router();

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function formatUserResponse(user) {
  const p = user.profile || {};
  const names = (p.fullName || 'Yaali User').trim().split(/\s+/);
  const initials =
    names.length >= 2
      ? `${names[0][0]}${names[names.length - 1][0]}`.toUpperCase()
      : (names[0] || 'YD').slice(0, 2).toUpperCase();

  return {
    id: user.id,
    email: user.email,
    role: user.role,
    fullName: p.fullName || 'Yaali User',
    plan: p.planTier || 'Free Plan',
    initials,
    timezone: p.timezone || 'America/Los_Angeles (PST)',
    language: p.language || 'English (US)',
    deepScanDefault: p.deepScanDefault ?? true,
    notificationsEnabled: p.notificationsEnabled ?? true,
    notificationSettings: p.notificationPrefs || {},
    securitySettings: p.securityPrefs || {},
  };
}

router.post('/register', authRateLimiter, async (req, res) => {
  try {
    const fullName = sanitizeText(req.body?.fullName || '', 120);
    const email = sanitizeText(req.body?.email || '', 255).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const acceptedTerms = Boolean(req.body?.acceptedTerms);

    if (fullName.length < 2) {
      res.status(400).json({ error: 'Please enter your full name.' });
      return;
    }
    if (!EMAIL_REGEX.test(email)) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters.' });
      return;
    }
    if (!acceptedTerms) {
      res
        .status(400)
        .json({ error: 'Please agree to the Terms of Service and Privacy Policy.' });
      return;
    }

    const existing = await findUserByEmail(email);
    if (existing) {
      await writeAuditLog({
        actorService: 'express-auth',
        action: 'REGISTER_CONFLICT',
        resourceType: 'user',
        policyDecision: 'DENY',
        metadata: { email },
        ipAddress: req.ip,
      });
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const passwordHash = await hashPassword(password);
    // First registered account can hold USER role by default; privileged ADMIN roles are assigned via DB/ADMIN promotion
    const user = await createUserWithProfile({
      email,
      passwordHash,
      fullName,
      role: 'USER',
    });

    const jti = generateTokenJti();
    const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000);
    await createAuthRecord({
      userId: user.id,
      tokenJti: jti,
      ipAddress: req.ip,
      userAgent: sanitizeText(req.headers['user-agent'] || '', 512),
      expiresAt,
    });

    const accessToken = signAccessToken({
      userId: user.id,
      email: user.email,
      role: user.role,
      jti,
    });

    await writeAuditLog({
      userId: user.id,
      actorService: 'express-auth',
      action: 'USER_REGISTERED',
      resourceType: 'user',
      resourceId: user.id,
      policyDecision: 'ALLOW',
      ipAddress: req.ip,
    });

    res.status(201).json({
      accessToken,
      user: formatUserResponse(user),
    });
  } catch (err) {
    if (err?.code === 'DUPLICATE_EMAIL' || err?.code === 'P2002') {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }
    console.error('Register error:', err);
    res.status(500).json({ error: 'Unable to create account right now.' });
  }
});

router.post('/login', authRateLimiter, async (req, res) => {
  try {
    const email = sanitizeText(req.body?.email || '', 255).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!EMAIL_REGEX.test(email) || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const user = await findUserByEmail(email);
    const valid = user ? await verifyPassword(password, user.passwordHash) : false;

    if (!user || !valid || !user.isActive) {
      await writeAuditLog({
        userId: user?.id || null,
        actorService: 'express-auth',
        action: 'LOGIN_FAILED',
        resourceType: 'session',
        policyDecision: 'DENY',
        metadata: { email },
        ipAddress: req.ip,
      });
      res.status(401).json({
        error:
          'Invalid email or password. If you signed up with Google or before a server reset, use Continue with Google or create a new account.',
      });
      return;
    }

    const jti = generateTokenJti();
    const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000);
    await createAuthRecord({
      userId: user.id,
      tokenJti: jti,
      ipAddress: req.ip,
      userAgent: sanitizeText(req.headers['user-agent'] || '', 512),
      expiresAt,
    });

    const accessToken = signAccessToken({
      userId: user.id,
      email: user.email,
      role: user.role,
      jti,
    });

    await writeAuditLog({
      userId: user.id,
      actorService: 'express-auth',
      action: 'USER_LOGGED_IN',
      resourceType: 'session',
      resourceId: jti,
      policyDecision: 'ALLOW',
      ipAddress: req.ip,
    });

    res.json({
      accessToken,
      user: formatUserResponse(user),
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Authentication failed. Please try again.' });
  }
});

router.post('/logout', requireAuth, async (req, res) => {
  try {
    await revokeAuthRecord(req.auth.jti);
    await writeAuditLog({
      userId: req.auth.userId,
      actorService: 'express-auth',
      action: 'USER_LOGGED_OUT',
      resourceType: 'session',
      resourceId: req.auth.jti,
      policyDecision: 'ALLOW',
      ipAddress: req.ip,
    });
    res.json({ success: true });
  } catch (err) {
    console.error('Logout error:', err);
    res.status(500).json({ error: 'Unable to revoke session.' });
  }
});

router.post('/firebase', authRateLimiter, async (req, res) => {
  try {
    const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
    if (!idToken || idToken.length > 8192) {
      res.status(400).json({ error: 'A valid Firebase ID token is required.' });
      return;
    }

    let decoded;
    try {
      decoded = await verifyFirebaseIdToken(idToken);
    } catch (verifyErr) {
      await writeAuditLog({
        actorService: 'express-auth',
        action: 'FIREBASE_TOKEN_INVALID',
        resourceType: 'session',
        policyDecision: 'DENY',
        metadata: { reason: verifyErr?.code || 'VERIFY_FAILED' },
        ipAddress: req.ip,
      });
      res.status(401).json({ error: 'Invalid or expired Google sign-in token. Please sign in again.' });
      return;
    }

    const email = sanitizeText(decoded.email || '', 255).toLowerCase();
    if (!EMAIL_REGEX.test(email)) {
      res.status(400).json({ error: 'Google account did not provide a valid email address.' });
      return;
    }
    if (decoded.email_verified !== true) {
      await writeAuditLog({
        actorService: 'express-auth',
        action: 'FIREBASE_EMAIL_UNVERIFIED',
        resourceType: 'session',
        policyDecision: 'DENY',
        metadata: { email },
        ipAddress: req.ip,
      });
      res.status(403).json({ error: 'Please verify your email address before signing in.' });
      return;
    }

    let isNewUser = false;
    let user = await findUserByEmail(email);
    if (!user) {
      isNewUser = true;
      const derivedName = sanitizeText(
        decoded.name || email.split('@')[0].replace(/[._-]+/g, ' '),
        120
      );
      // Assign an unguessable random password hash for OAuth-provisioned accounts
      const oauthPlaceholderHash = await hashPassword(crypto.randomBytes(32).toString('hex'));
      user = await createUserWithProfile({
        email,
        passwordHash: oauthPlaceholderHash,
        fullName: derivedName.length >= 2 ? derivedName : 'Yaali User',
        role: 'USER',
      });
    }

    if (!user.isActive) {
      res.status(403).json({ error: 'Account is inactive or unavailable.' });
      return;
    }

    const jti = generateTokenJti();
    const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000);
    await createAuthRecord({
      userId: user.id,
      tokenJti: jti,
      ipAddress: req.ip,
      userAgent: sanitizeText(req.headers['user-agent'] || '', 512),
      expiresAt,
    });

    const accessToken = signAccessToken({
      userId: user.id,
      email: user.email,
      role: user.role,
      jti,
    });

    await writeAuditLog({
      userId: user.id,
      actorService: 'express-auth',
      action: isNewUser ? 'USER_REGISTERED_GOOGLE' : 'USER_LOGGED_IN_GOOGLE',
      resourceType: 'session',
      resourceId: jti,
      policyDecision: 'ALLOW',
      ipAddress: req.ip,
    });

    res.json({
      accessToken,
      isNewUser,
      user: {
        ...formatUserResponse(user),
        photoUrl: typeof decoded.picture === 'string' ? decoded.picture : undefined,
      },
    });
  } catch (err) {
    console.error('Firebase auth error:', err);
    res.status(500).json({ error: 'Google sign-in verification failed. Please try again.' });
  }
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: formatUserResponse(req.auth.user) });
});

export default router;
