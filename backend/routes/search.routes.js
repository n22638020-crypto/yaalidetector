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
  const errorCode = typeof err?.errorCode === 'string' ? err.errorCode : '';
  const requiresUpload = Boolean(
    err?.requiresUpload ||
      errorCode === 'VIDEO_ACCESS_UNAVAILABLE' ||
      rawMessage.includes('Video access unavailable')
  );

  if (
    status === 429 ||
    rawMessage.includes('HTTP 429') ||
    rawMessage.toLowerCase().includes('quota')
  ) {
    return {
      status: 429,
      friendlyMessage:
        'AI search service is temporarily rate-limited. Please wait a few seconds and try again.',
      errorCode,
      requiresUpload: false,
    };
  }
  if (status === 504 || rawMessage.toLowerCase().includes('timed out')) {
    return {
      status: 504,
      friendlyMessage: 'Search request timed out while waiting for AI verification.',
      errorCode,
      requiresUpload: false,
    };
  }
  const errorDetail = typeof err?.errorDetail === 'string' ? err.errorDetail : '';
  return { status, friendlyMessage: rawMessage, errorCode, requiresUpload, errorDetail };
}

const KNOWN_SOCIAL_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
  'instagram.com',
  'www.instagram.com',
  'm.instagram.com',
  'instagr.am',
  'www.instagr.am',
  'tiktok.com',
  'www.tiktok.com',
  'm.tiktok.com',
  'vm.tiktok.com',
  'vt.tiktok.com',
  'vimeo.com',
  'www.vimeo.com',
  'player.vimeo.com',
  'facebook.com',
  'www.facebook.com',
  'm.facebook.com',
  'web.facebook.com',
  'fb.watch',
  'fb.com',
  'www.fb.com',
  'ig.me',
  'x.com',
  'www.x.com',
  'twitter.com',
  'www.twitter.com',
  'mobile.twitter.com',
  't.co',
  'video.twimg.com',
  'threads.net',
  'www.threads.net',
  'reddit.com',
  'www.reddit.com',
  'old.reddit.com',
  'v.redd.it',
  'dailymotion.com',
  'www.dailymotion.com',
  'dai.ly',
  'snapchat.com',
  'www.snapchat.com',
  't.snapchat.com',
  'story.snapchat.com',
  'pinterest.com',
  'www.pinterest.com',
  'pin.it',
  'linkedin.com',
  'www.linkedin.com',
  'lnkd.in',
  'twitch.tv',
  'www.twitch.tv',
  'm.twitch.tv',
  'clips.twitch.tv',
  'streamable.com',
  'www.streamable.com',
  'rumble.com',
  'www.rumble.com',
  'bitchute.com',
  'www.bitchute.com',
  'odysee.com',
  'www.odysee.com',
  'bilibili.com',
  'www.bilibili.com',
  'b23.tv',
  'loom.com',
  'www.loom.com',
  'wistia.com',
  'fast.wistia.net',
  'ted.com',
  'www.ted.com',
  't.me',
  'telegram.me',
  'sharechat.com',
  'www.sharechat.com',
  'mojapp.in',
  'www.mojapp.in',
  'josh.in',
  'www.josh.in',
  'kwai.com',
  'www.kwai.com',
  'bsky.app',
  'tumblr.com',
  'www.tumblr.com',
  'vk.com',
  'www.vk.com',
  'ok.ru',
  'rutube.ru',
  'imdb.com',
  'www.imdb.com',
  'drive.google.com',
  'dropbox.com',
  'www.dropbox.com',
  'dl.dropboxusercontent.com',
]);

const DIRECT_VIDEO_EXT_RE = /\.(mp4|mov|webm|mkv|m4v|avi|ogv|3gp|flv|ts|m3u8|mpd)(\?|#|$)/i;
const BARE_DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(?::\d{1,5})?(?:[/?#].*)?$/i;
const EMBEDDED_HTTP_URL_RE = /https?:\/\/[^\s<>"']+/i;

function matchesKnownSocialHost(hostname) {
  const lower = String(hostname || '').toLowerCase().replace(/\.$/, '');
  for (const known of KNOWN_SOCIAL_HOSTS) {
    if (lower === known || lower.endsWith(`.${known}`)) return true;
  }
  return false;
}

function normalizePossibleUrl(value) {
  const trimmed = String(value || '').trim();
  if (!trimmed) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return trimmed;
  if (trimmed.includes(' ')) {
    const match = trimmed.match(EMBEDDED_HTTP_URL_RE);
    if (match) {
      const cleaned = match[0].replace(/[),.;!?]+$/, '');
      try {
        const parsed = new URL(cleaned);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return cleaned;
      } catch {
        // Fall through as text query
      }
    }
    return trimmed;
  }
  const hostCandidate = trimmed.split(/[/?#]/)[0].toLowerCase().replace(/:\d+$/, '');
  if (
    matchesKnownSocialHost(hostCandidate) ||
    BARE_DOMAIN_RE.test(trimmed) ||
    DIRECT_VIDEO_EXT_RE.test(trimmed)
  ) {
    try {
      const candidate = `https://${trimmed}`;
      const parsed = new URL(candidate);
      if (parsed.protocol === 'https:') return candidate;
    } catch {
      return trimmed;
    }
  }
  return trimmed;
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
    const normalizedQuery = normalizePossibleUrl(query);
    const urlInput = isLikelyHttpUrl(normalizedQuery);
    const effectiveQuery = urlInput ? normalizedQuery : query;

    if (urlInput) {
      const urlPolicy = await validateWithSecurityService({
        userId: req.auth.userId,
        role: req.auth.role,
        mode: 'url',
        url: effectiveQuery,
        toolFocus: 'Global Search Verification',
      });
      if (urlPolicy.decision !== 'ALLOW' || !urlPolicy.sanitizedPayload) {
        await writeAuditLog({
          userId: req.auth.userId,
          actorService: urlPolicy.actorService || 'express-security-policy',
          action: 'SEARCH_POLICY_DENIED',
          resourceType: 'search_query',
          policyDecision: 'DENY',
          metadata: { reason: urlPolicy.reason, query: effectiveQuery.slice(0, 120) },
          ipAddress: req.ip,
        });
        res.status(400).json({
          error: urlPolicy.reason || 'Search query rejected by security policy.',
        });
        return;
      }
    }

    const dbMatches = await searchUserReports(req.auth.userId, effectiveQuery);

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
      url: urlInput ? effectiveQuery : '',
      claim: urlInput ? '' : effectiveQuery,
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
    const { status, friendlyMessage, errorCode, requiresUpload, errorDetail } = formatSearchError(err);
    if (errorCode === 'VIDEO_ACCESS_UNAVAILABLE' || requiresUpload) {
      console.info(
        `Yaali Detector /api/v1/search (${status} ${errorCode || 'UPLOAD_REQUIRED'}): ${friendlyMessage}`
      );
    } else {
      console.error('Yaali Detector /api/v1/search error:', err);
    }
    res.status(status).json({
      error: friendlyMessage,
      ...(errorCode ? { errorCode } : {}),
      ...(requiresUpload ? { requiresUpload } : {}),
      ...(errorDetail ? { errorDetail } : {}),
    });
  }
}

router.get('/', requireAuth, analysisRateLimiter, handleSearchRequest);
router.post('/', requireAuth, analysisRateLimiter, handleSearchRequest);

export default router;
