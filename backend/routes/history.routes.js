import express from 'express';
import { requireAuth } from '../middleware/authMiddleware.js';
import {
  deleteUserReport,
  listUserReports,
  toggleSavedReport,
  writeAuditLog,
} from '../services/database.js';

const router = express.Router();

router.get('/history', requireAuth, async (req, res) => {
  try {
    const items = await listUserReports(req.auth.userId);
    res.json({ investigations: items });
  } catch (err) {
    console.error('List history error:', err);
    res.status(500).json({ error: 'Unable to load investigation history.' });
  }
});

router.patch('/reports/:reportId/save', requireAuth, async (req, res) => {
  try {
    const updated = await toggleSavedReport(req.auth.userId, req.params.reportId);
    if (!updated) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    await writeAuditLog({
      userId: req.auth.userId,
      actorService: 'express-reports',
      action: updated.saved ? 'REPORT_SAVED' : 'REPORT_UNSAVED',
      resourceType: 'final_report',
      resourceId: req.params.reportId,
      policyDecision: 'ALLOW',
      ipAddress: req.ip,
    });
    res.json(updated);
  } catch (err) {
    console.error('Toggle save error:', err);
    res.status(500).json({ error: 'Unable to update report bookmark.' });
  }
});

router.delete('/reports/:reportId', requireAuth, async (req, res) => {
  try {
    const result = await deleteUserReport(
      req.auth.userId,
      req.auth.role,
      req.params.reportId
    );
    if (!result.deleted) {
      res.status(result.status || 404).json({ error: 'Unable to delete report.' });
      return;
    }
    await writeAuditLog({
      userId: req.auth.userId,
      actorService: 'express-reports',
      action: 'REPORT_DELETED',
      resourceType: 'final_report',
      resourceId: req.params.reportId,
      policyDecision: 'ALLOW',
      ipAddress: req.ip,
    });
    res.json({ deleted: true });
  } catch (err) {
    console.error('Delete report error:', err);
    res.status(500).json({ error: 'Unable to delete report.' });
  }
});

export default router;
