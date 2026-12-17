import express from 'express';
import { requireAuth } from '../middleware/authMiddleware.js';
import { analysisRateLimiter } from '../middleware/securityHeaders.js';
import { runSevenAgentOrchestrator } from '../services/aiOrchestratorClient.js';
import {
  mapDbRecordToInvestigation,
  persistAnalysisPipeline,
  searchUserReports,
  writeAuditLog,
} from '../services/database.js';
import {
  sanitizeText,
  validateWithSecurityService,
} from '../services/securityPolicyEngine.js';

const router = express.Router();

function formatSearchError(err) {
  const status =
    err?.statusCode && Number.isInteger(err.statusCode) ? err.statusCode : 500;
  const rawMessage =
    err instanceof Error ? err.message : 'Unable to complete search request.';

  if (
    status === 429 ||
    rawMessage.includes('HTTP 429') ||
    rawMessage.toLowerCase().includes('quota')
  ) {
    return {
      status: 429,
      friendlyMessage:
        'AI search service is temporarily rate-limited. Please wait a few seconds and try again.',
    };
  }
  if (status === 504 || rawMessage.toLowerCase().includes('timed out')) {
    return {
      status: 504,
      friendlyMessage: 'Search request timed out while waiting for AI verification.',
    };
  }
  return { status, friendlyMessage: rawMessage };
}

function isLikelyHttpUrl(value) {
  if (/^https?:\/\//i.test(value)) return true;
  try {
    const parsed = new URL(value);
    return Boolean(parsed.protocol);
  } catch {
    return false;
  }
}

async function handleSearchRequest(req, res) {
  try {
    const rawQuery =
      typeof req.body?.query === 'string'
        ? req.body.query
        : typeof req.query?.q === 'string'
          ? req.query.q
          : '';
    const query = sanitizeText(rawQuery, 1000);

    if (!query) {
      res.status(400).json({
        error: 'Please enter a topic, claim, or URL to search.',
      });
      return;
    }

    const forceAi = Boolean(req.body?.forceAi);
    const skipAi = Boolean(req.body?.skipAi || req.query?.skipAi === 'true');
    const urlInput = isLikelyHttpUrl(query);

    if (urlInput) {
      const urlPolicy = await validateWithSecurityService({
        userId: req.auth.userId,
        role: req.auth.role,
        mode: 'url',
        url: query,
        toolFocus: 'Global Search Verification',
      });
      if (urlPolicy.decision !== 'ALLOW' || !urlPolicy.sanitizedPayload) {
        await writeAuditLog({
          userId: req.auth.userId,
          actorService: urlPolicy.actorService || 'express-security-policy',
          action: 'SEARCH_POLICY_DENIED',
          resourceType: 'search_query',
          policyDecision: 'DENY',
          metadata: { reason: urlPolicy.reason, query: query.slice(0, 120) },
          ipAddress: req.ip,
        });
        res.status(400).json({
          error: urlPolicy.reason || 'Search query rejected by security policy.',
        });
        return;
      }
    }

    const dbMatches = await searchUserReports(req.auth.userId, query);

    if ((dbMatches.length > 0 && !forceAi) || skipAi) {
      await writeAuditLog({
        userId: req.auth.userId,
        actorService: 'express-search',
        action: 'SEARCH_EXECUTED',
        resourceType: 'search_query',
        policyDecision: 'ALLOW',
        metadata: {
          query: query.slice(0, 120),
          matchCount: dbMatches.length,
          source: 'database',
        },
        ipAddress: req.ip,
      });

      res.json({
        query,
        results: dbMatches,
        aiGenerated: false,
        source: 'database',
      });
      return;
    }

    const policy = await validateWithSecurityService({
      userId: req.auth.userId,
      role: req.auth.role,
      mode: urlInput ? 'url' : 'claim',
      url: urlInput ? query : '',
      claim: urlInput ? '' : query,
      toolFocus: 'Global Search Verification',
    });

    if (policy.decision !== 'ALLOW' || !policy.sanitizedPayload) {
      await writeAuditLog({
        userId: req.auth.userId,
        actorService: policy.actorService || 'express-security-policy',
        action: 'SEARCH_POLICY_DENIED',
        resourceType: 'search_query',
        policyDecision: 'DENY',
        metadata: { reason: policy.reason },
        ipAddress: req.ip,
      });
      res.status(400).json({
        error: policy.reason || 'Search query rejected by security policy.',
      });
      return;
    }

    const orchestrationResult = await runSevenAgentOrchestrator(
      policy.sanitizedPayload
    );

    const { request, verificationResult, report } = await persistAnalysisPipeline({
      userId: req.auth.userId,
      requestInput: policy.sanitizedPayload,
      orchestrationResult,
    });

    const aiInvestigation = mapDbRecordToInvestigation(
      request,
      verificationResult,
      report,
      false,
      orchestrationResult.agentExecutions || []
    );

    await writeAuditLog({
      userId: req.auth.userId,
      actorService: 'express-search',
      action: 'SEARCH_AI_VERIFIED',
      resourceType: 'final_report',
      resourceId: report.id,
      policyDecision: 'ALLOW',
      metadata: {
        query: query.slice(0, 120),
        requestId: request.id,
        verdict: verificationResult.verdict,
      },
      ipAddress: req.ip,
    });

    res.json({
      query,
      results: [aiInvestigation, ...dbMatches],
      aiGenerated: true,
      aiInvestigation,
      source: 'ai-orchestrator',
    });
  } catch (err) {
    console.error('Yaali Detector /api/v1/search error:', err);
    const { status, friendlyMessage } = formatSearchError(err);
    res.status(status).json({ error: friendlyMessage });
  }
}

router.get('/', requireAuth, analysisRateLimiter, handleSearchRequest);
router.post('/', requireAuth, analysisRateLimiter, handleSearchRequest);

export default router;
