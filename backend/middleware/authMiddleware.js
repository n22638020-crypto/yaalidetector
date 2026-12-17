import { findActiveAuthRecord, findUserById, writeAuditLog } from '../services/database.js';
import { verifyAccessToken } from '../utils/crypto.js';

export async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication token is missing.' });
    return;
  }

  try {
    const decoded = verifyAccessToken(token);
    if (!decoded || typeof decoded !== 'object' || !decoded.sub || !decoded.jti) {
      res.status(401).json({ error: 'Invalid authentication token.' });
      return;
    }

    const activeSession = await findActiveAuthRecord(decoded.jti);
    if (!activeSession) {
      res.status(401).json({ error: 'Session expired or revoked. Please sign in again.' });
      return;
    }

    const user = await findUserById(decoded.sub);
    if (!user || !user.isActive) {
      res.status(403).json({ error: 'Account is inactive or unavailable.' });
      return;
    }

    req.auth = {
      userId: user.id,
      email: user.email,
      role: user.role,
      jti: decoded.jti,
      user,
    };
    next();
  } catch (err) {
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
}

export function requireRole(...allowedRoles) {
  return async (req, res, next) => {
    const role = req.auth?.role;
    if (!role || !allowedRoles.includes(role)) {
      await writeAuditLog({
        userId: req.auth?.userId || null,
        actorService: 'express-rbac',
        action: 'RBAC_ACCESS_DENIED',
        resourceType: 'endpoint',
        resourceId: req.originalUrl,
        policyDecision: 'DENY',
        metadata: { requiredRoles: allowedRoles, actualRole: role || 'NONE' },
        ipAddress: req.ip,
      });
      res.status(403).json({ error: 'Forbidden: Insufficient role permissions.' });
      return;
    }
    next();
  };
}
