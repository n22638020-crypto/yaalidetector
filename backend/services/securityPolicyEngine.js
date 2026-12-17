import net from 'node:net';
import { env } from '../config/env.js';
import { signServiceHeaders } from '../utils/crypto.js';

const ALLOWED_MEDIA_MIME_PREFIXES = ['image/', 'video/', 'audio/'];

export function sanitizeText(value, maxLength = 4000) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .trim()
    .slice(0, maxLength);
}

export function isPrivateOrReservedHost(hostname) {
  const lower = hostname.toLowerCase().trim();
  if (
    lower === 'localhost' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower === '[::1]' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === 'metadata.google.internal'
  ) {
    return true;
  }

  const ipType = net.isIP(lower.replace(/^\[|\]$/g, ''));
  if (ipType === 4) {
    const parts = lower.split('.').map(Number);
    if (parts[0] === 127) return true;
    if (parts[0] === 10) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
  }

  if (ipType === 6) {
    const stripped = lower.replace(/^\[|\]$/g, '');
    if (
      stripped === '::1' ||
      stripped.startsWith('fc') ||
      stripped.startsWith('fd') ||
      stripped.startsWith('fe80')
    ) {
      return true;
    }
  }

  return false;
}

export function validateExternalUrl(rawUrl) {
  const cleaned = sanitizeText(rawUrl, 2048);
  if (!cleaned) return { ok: false, reason: 'URL is empty.' };
  let parsed;
  try {
    parsed = new URL(cleaned);
  } catch {
    return { ok: false, reason: 'Invalid URL format.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, reason: 'Only http:// and https:// URLs are permitted.' };
  }
  if (!parsed.hostname || isPrivateOrReservedHost(parsed.hostname)) {
    return {
      ok: false,
      reason: 'Private, loopback, and metadata addresses are blocked by security policy.',
    };
  }
  return { ok: true, sanitizedUrl: parsed.toString() };
}

export function evaluateLocalSecurityPolicy({
  userId,
  role,
  mode,
  url,
  claim,
  fileName,
  mimeType,
  fileDataBase64,
  toolFocus,
}) {
  const allowedRoles = new Set(['USER', 'ANALYST', 'ADMIN']);
  if (!userId || !allowedRoles.has(role)) {
    return {
      decision: 'DENY',
      reason: 'Caller role is unauthorized by security policy.',
      sanitizedPayload: null,
    };
  }

  const cleanClaim = sanitizeText(claim || '', 4000);
  const cleanFileName = sanitizeText(fileName || '', 255).replace(/[/\\]/g, '_');
  const cleanToolFocus = sanitizeText(
    toolFocus || 'Media Verification & Deepfake Detection',
    120
  );

  let cleanUrl = '';
  if (url && String(url).trim()) {
    const urlCheck = validateExternalUrl(url);
    if (!urlCheck.ok) {
      return {
        decision: 'DENY',
        reason: urlCheck.reason,
        sanitizedPayload: null,
      };
    }
    cleanUrl = urlCheck.sanitizedUrl;
  }

  if (fileDataBase64) {
    const cleanMime = sanitizeText(mimeType || '', 120).toLowerCase();
    const mimeAllowed = ALLOWED_MEDIA_MIME_PREFIXES.some((p) =>
      cleanMime.startsWith(p)
    );
    if (!mimeAllowed) {
      return {
        decision: 'DENY',
        reason: 'Unsupported media MIME type. Allowed: image, video, or audio.',
        sanitizedPayload: null,
      };
    }
    if (String(fileDataBase64).length > 26 * 1024 * 1024) {
      return {
        decision: 'DENY',
        reason: 'Encoded file payload exceeds maximum policy size limit.',
        sanitizedPayload: null,
      };
    }
  }

  if (!cleanUrl && !cleanClaim && !fileDataBase64 && !cleanFileName) {
    return {
      decision: 'DENY',
      reason: 'Provide a valid media URL, claim, or uploaded media file.',
      sanitizedPayload: null,
    };
  }

  return {
    decision: 'ALLOW',
    reason: 'Policy check passed.',
    sanitizedPayload: {
      mode: mode || 'url',
      url: cleanUrl,
      claim: cleanClaim,
      fileName: cleanFileName,
      mimeType: sanitizeText(mimeType || '', 120),
      fileDataBase64: typeof fileDataBase64 === 'string' ? fileDataBase64.trim() : '',
      toolFocus: cleanToolFocus,
    },
  };
}

/**
 * Enforces security policy via the Spring Boot Security Service when configured,
 * or falls back cleanly to the identical local Node policy engine inside preview sandboxes.
 */
export async function validateWithSecurityService(requestPayload) {
  if (env.javaSecurityServiceUrl) {
    const bodyForJava = {
      userId: requestPayload.userId,
      role: requestPayload.role,
      mode: requestPayload.mode || 'url',
      url: requestPayload.url || '',
      claim: requestPayload.claim || '',
      fileName: requestPayload.fileName || '',
      mimeType: requestPayload.mimeType || '',
      payloadBytes: requestPayload.fileDataBase64
        ? requestPayload.fileDataBase64.length
        : 0,
      toolFocus: requestPayload.toolFocus || '',
    };

    const headers = {
      'Content-Type': 'application/json',
      ...signServiceHeaders('express-gateway', bodyForJava),
    };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const resp = await fetch(
        `${env.javaSecurityServiceUrl.replace(/\/$/, '')}/internal/security/validate-request`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify(bodyForJava),
          signal: controller.signal,
        }
      );
      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        return {
          decision: 'DENY',
          reason: errData.reason || 'Denied by Java Security Service.',
          sanitizedPayload: null,
          actorService: 'java-security-service',
        };
      }
      const data = await resp.json();
      const localSanitized = evaluateLocalSecurityPolicy(requestPayload);
      if (data.decision !== 'ALLOW' || localSanitized.decision !== 'ALLOW') {
        return {
          decision: 'DENY',
          reason: data.reason || localSanitized.reason,
          sanitizedPayload: null,
          actorService: 'java-security-service',
        };
      }
      return {
        decision: 'ALLOW',
        reason: data.reason || 'Approved by Java Security Service',
        sanitizedPayload: localSanitized.sanitizedPayload,
        ticket: data.serviceTicket,
        actorService: 'java-security-service',
      };
    } catch (err) {
      console.error('Java Security Service unreachable:', err);
      return {
        decision: 'DENY',
        reason: 'Security policy verification service unavailable.',
        sanitizedPayload: null,
        actorService: 'java-security-service',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  const localResult = evaluateLocalSecurityPolicy(requestPayload);
  return {
    ...localResult,
    actorService: 'express-security-policy',
  };
}
