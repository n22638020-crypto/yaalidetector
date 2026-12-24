import express from 'express';
import { requireAuth } from '../middleware/authMiddleware.js';
import { analysisRateLimiter } from '../middleware/securityHeaders.js';
import {
  runSevenAgentOrchestrator,
  runSevenAgentOrchestratorStream,
} from '../services/aiOrchestratorClient.js';
import {
  mapDbRecordToInvestigation,
  persistAnalysisPipeline,
  writeAuditLog,
} from '../services/database.js';
import { validateWithSecurityService } from '../services/securityPolicyEngine.js';

const router = express.Router();

function formatAnalysisError(err) {
  const rawMessage = err instanceof Error ? err.message : 'Verification request failed.';
  const errorCode = typeof err?.errorCode === 'string' ? err.errorCode : '';
  const requiresUpload = Boolean(
    err?.requiresUpload ||
      errorCode === 'VIDEO_ACCESS_UNAVAILABLE' ||
      rawMessage.includes('Video access unavailable')
  );
  const status =
    err?.statusCode && Number.isInteger(err.statusCode)
      ? err.statusCode
      : requiresUpload
        ? 422
        : 500;
  const friendlyMessage =
    status === 429 || rawMessage.includes('HTTP 429') || rawMessage.toLowerCase().includes('quota')
      ? 'AI verification service is temporarily rate-limited. Please wait a few seconds and try again.'
      : rawMessage;
  const errorDetail = typeof err?.errorDetail === 'string' ? err.errorDetail : '';
  return {
    status,
    friendlyMessage,
    errorCode: errorCode || (requiresUpload ? 'VIDEO_ACCESS_UNAVAILABLE' : ''),
    requiresUpload,
    errorDetail,
  };
}

function logAnalysisFailure(label, err, info) {
  if (info.errorCode === 'VIDEO_ACCESS_UNAVAILABLE' || info.requiresUpload) {
    console.info(`${label} (${info.status} ${info.errorCode || 'UPLOAD_REQUIRED'}): ${info.friendlyMessage}`);
    return;
  }
  console.error(`${label}:`, err);
}

async function authorizeAndValidateRequest(req) {
  const policy = await validateWithSecurityService({
    userId: req.auth.userId,
    role: req.auth.role,
    mode: req.body?.mode || 'url',
    url: req.body?.url,
    claim: req.body?.claim,
    fileName: req.body?.fileName,
    mimeType: req.body?.mimeType,
    fileDataBase64: req.body?.fileDataBase64,
    toolFocus: req.body?.toolFocus,
  });

  if (policy.decision !== 'ALLOW' || !policy.sanitizedPayload) {
    await writeAuditLog({
      userId: req.auth.userId,
      actorService: policy.actorService || 'security-policy',
      action: 'ANALYSIS_POLICY_DENIED',
      resourceType: 'analysis_request',
      policyDecision: 'DENY',
      metadata: { reason: policy.reason },
      ipAddress: req.ip,
    });
    return { allowed: false, reason: policy.reason || 'Request rejected by security policy.' };
  }

  return { allowed: true, sanitizedPayload: policy.sanitizedPayload };
}

async function persistAndFormatResult(req, sanitizedPayload, orchestrationResult) {
  const { request, verificationResult, report } = await persistAnalysisPipeline({
    userId: req.auth.userId,
    requestInput: sanitizedPayload,
    orchestrationResult,
  });

  await writeAuditLog({
    userId: req.auth.userId,
    actorService: 'express-analysis',
    action: 'ANALYSIS_COMPLETED',
    resourceType: 'final_report',
    resourceId: report.id,
    policyDecision: 'ALLOW',
    metadata: {
      requestId: request.id,
      verdict: verificationResult.verdict,
      confidence: verificationResult.confidenceScore,
    },
    ipAddress: req.ip,
  });

  return mapDbRecordToInvestigation(
    request,
    verificationResult,
    report,
    false,
    orchestrationResult.agentExecutions || []
  );
}

router.post('/', requireAuth, analysisRateLimiter, async (req, res) => {
  try {
    const check = await authorizeAndValidateRequest(req);
    if (!check.allowed) {
      res.status(400).json({ error: check.reason });
      return;
    }

    const orchestrationResult = await runSevenAgentOrchestrator(check.sanitizedPayload);
    const investigation = await persistAndFormatResult(
      req,
      check.sanitizedPayload,
      orchestrationResult
    );
    res.status(201).json(investigation);
  } catch (err) {
    const info = formatAnalysisError(err);
    logAnalysisFailure('Yaali Detector /api/v1/analysis', err, info);
    res.status(info.status).json({
      error: info.friendlyMessage,
      ...(info.errorCode ? { errorCode: info.errorCode } : {}),
      ...(info.requiresUpload ? { requiresUpload: info.requiresUpload } : {}),
      ...(info.errorDetail ? { errorDetail: info.errorDetail } : {}),
    });
  }
});

router.post('/stream', requireAuth, analysisRateLimiter, async (req, res) => {
  try {
    const check = await authorizeAndValidateRequest(req);
    if (!check.allowed) {
      res.status(400).json({ error: check.reason });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    const sendSse = (eventName, data) => {
      if (!res.writableEnded) {
        res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };

    try {
      const orchestrationResult = await runSevenAgentOrchestratorStream(
        check.sanitizedPayload,
        (agentEvt) => {
          sendSse('agent', agentEvt);
        }
      );

      const investigation = await persistAndFormatResult(
        req,
        check.sanitizedPayload,
        orchestrationResult
      );
      sendSse('complete', investigation);
      res.end();
    } catch (err) {
      const info = formatAnalysisError(err);
      logAnalysisFailure('Yaali Detector /api/v1/analysis/stream', err, info);
      sendSse('error', {
        error: info.friendlyMessage,
        statusCode: info.status,
        ...(info.errorCode ? { errorCode: info.errorCode } : {}),
        ...(info.requiresUpload ? { requiresUpload: info.requiresUpload } : {}),
        ...(info.errorDetail ? { errorDetail: info.errorDetail } : {}),
      });
      res.end();
    }
  } catch (err) {
    const info = formatAnalysisError(err);
    logAnalysisFailure('Yaali Detector /api/v1/analysis/stream outer', err, info);
    if (!res.headersSent) {
      res.status(info.status).json({
        error: info.friendlyMessage,
        ...(info.errorCode ? { errorCode: info.errorCode } : {}),
        ...(info.requiresUpload ? { requiresUpload: info.requiresUpload } : {}),
      });
    } else if (!res.writableEnded) {
      res.end();
    }
  }
});

export default router;
