import express from 'express';
import { requireAuth, requireRole } from '../middleware/authMiddleware.js';
import { listAuditLogs } from '../services/database.js';

const router = express.Router();

router.get('/audit-logs', requireAuth, requireRole('ADMIN'), async (req, res) => {
  try {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    const logs = await listAuditLogs(limit);
    res.json({ auditLogs: logs });
  } catch (err) {
    console.error('Audit logs error:', err);
    res.status(500).json({ error: 'Unable to retrieve audit logs.' });
  }
});

export default router;
