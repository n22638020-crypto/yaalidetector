import express from 'express';
import { requireAuth } from '../middleware/authMiddleware.js';
import { updateUserProfile, writeAuditLog } from '../services/database.js';
import { sanitizeText } from '../services/securityPolicyEngine.js';

const router = express.Router();

router.patch('/profile', requireAuth, async (req, res) => {
  try {
    const body = req.body || {};
    const patch = {};

    if (typeof body.fullName === 'string' && body.fullName.trim().length >= 2) {
      patch.fullName = sanitizeText(body.fullName, 180);
    }
    if (typeof body.timezone === 'string') {
      patch.timezone = sanitizeText(body.timezone, 100);
    }
    if (typeof body.language === 'string') {
      patch.language = sanitizeText(body.language, 60);
    }
    if (typeof body.deepScanDefault === 'boolean') {
      patch.deepScanDefault = body.deepScanDefault;
    }
    if (typeof body.notificationsEnabled === 'boolean') {
      patch.notificationsEnabled = body.notificationsEnabled;
    }
    if (body.notificationSettings && typeof body.notificationSettings === 'object') {
      patch.notificationPrefs = body.notificationSettings;
    }
    if (body.securitySettings && typeof body.securitySettings === 'object') {
      patch.securityPrefs = body.securitySettings;
    }

    const updated = await updateUserProfile(req.auth.userId, patch);
    if (!updated) {
      res.status(404).json({ error: 'User profile not found.' });
      return;
    }

    await writeAuditLog({
      userId: req.auth.userId,
      actorService: 'express-users',
      action: 'PROFILE_UPDATED',
      resourceType: 'user_profile',
      resourceId: req.auth.userId,
      policyDecision: 'ALLOW',
      ipAddress: req.ip,
    });

    res.json({ profile: updated });
  } catch (err) {
    console.error('Update profile error:', err);
    res.status(500).json({ error: 'Failed to update profile.' });
  }
});

export default router;
