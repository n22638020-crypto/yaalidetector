import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../config/env.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '../.data');
const DB_FILE = path.join(DATA_DIR, 'yali-db.json');

const EMPTY_STORE = {
  users: [],
  userProfiles: [],
  authRecords: [],
  analysisRequests: [],
  agentExecutions: [],
  evidenceSources: [],
  verificationResults: [],
  finalReports: [],
  analysisHistory: [],
  auditLogs: [],
};

let prismaInstance = null;
let prismaInitAttempted = false;

async function getPrisma() {
  if (!env.databaseUrl) return null;
  if (prismaInstance) return prismaInstance;
  if (prismaInitAttempted) return null;
  prismaInitAttempted = true;
  try {
    const mod = await import('@prisma/client');
    const PrismaClient = mod.PrismaClient || mod.default?.PrismaClient;
    if (!PrismaClient) return null;
    prismaInstance = new PrismaClient();
    return prismaInstance;
  } catch (err) {
    console.warn('Prisma client fallback to structured local store:', err?.message || err);
    return null;
  }
}

function readStore() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(DB_FILE)) {
      fs.writeFileSync(DB_FILE, JSON.stringify(EMPTY_STORE, null, 2), 'utf8');
      return structuredClone(EMPTY_STORE);
    }
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return { ...structuredClone(EMPTY_STORE), ...parsed };
  } catch {
    return structuredClone(EMPTY_STORE);
  }
}

function writeStore(store) {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}

export function defaultProfileSettings(fullName) {
  return {
    fullName,
    planTier: 'Free Plan',
    timezone: 'America/Los_Angeles (PST)',
    language: 'English (US)',
    deepScanDefault: true,
    notificationsEnabled: true,
    notificationPrefs: {
      emailAlerts: true,
      investigationCompletion: true,
      investigationUpdates: true,
      misinformationAlerts: true,
      weeklyInsights: true,
      productUpdates: true,
      accountSecurityAlerts: true,
      tipsEducational: true,
      specialOffers: false,
      deliveryEmail: true,
      deliveryPush: true,
      deliverySms: false,
      frequency: 'Real-time (recommended)',
      quietHoursEnabled: true,
      quietStart: '22:00',
      quietEnd: '08:00',
      quietDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
    },
    securityPrefs: {
      twoFactorEnabled: false,
      twoFactorMethod: 'authenticator',
      lastPasswordUpdateLabel: 'Just now',
    },
  };
}

export async function createUserWithProfile({
  email,
  passwordHash,
  fullName,
  role = 'USER',
}) {
  const prisma = await getPrisma();
  const profileDefaults = defaultProfileSettings(fullName);

  if (prisma) {
    return prisma.user.create({
      data: {
        email: email.toLowerCase(),
        passwordHash,
        role,
        profile: {
          create: profileDefaults,
        },
      },
      include: { profile: true },
    });
  }

  const store = readStore();
  const normalizedEmail = email.toLowerCase();
  if (store.users.some((u) => u.email === normalizedEmail)) {
    const dupErr = new Error('An account with this email already exists.');
    dupErr.code = 'DUPLICATE_EMAIL';
    throw dupErr;
  }
  const now = new Date().toISOString();
  const user = {
    id: crypto.randomUUID(),
    email: normalizedEmail,
    passwordHash,
    role,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };
  const profile = {
    id: crypto.randomUUID(),
    userId: user.id,
    ...profileDefaults,
    updatedAt: now,
  };
  store.users.push(user);
  store.userProfiles.push(profile);
  writeStore(store);
  return { ...user, profile };
}

export async function findUserByEmail(email) {
  const normalized = email.toLowerCase();
  const prisma = await getPrisma();
  if (prisma) {
    return prisma.user.findUnique({
      where: { email: normalized },
      include: { profile: true },
    });
  }
  const store = readStore();
  const user = store.users.find((u) => u.email === normalized);
  if (!user) return null;
  const profile = store.userProfiles.find((p) => p.userId === user.id) || null;
  return { ...user, profile };
}

export async function findUserById(userId) {
  const prisma = await getPrisma();
  if (prisma) {
    return prisma.user.findUnique({
      where: { id: userId },
      include: { profile: true },
    });
  }
  const store = readStore();
  const user = store.users.find((u) => u.id === userId);
  if (!user) return null;
  const profile = store.userProfiles.find((p) => p.userId === user.id) || null;
  return { ...user, profile };
}

export async function updateUserProfile(userId, patch) {
  const prisma = await getPrisma();
  if (prisma) {
    return prisma.userProfile.update({
      where: { userId },
      data: patch,
    });
  }
  const store = readStore();
  const idx = store.userProfiles.findIndex((p) => p.userId === userId);
  if (idx === -1) return null;
  store.userProfiles[idx] = {
    ...store.userProfiles[idx],
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  writeStore(store);
  return store.userProfiles[idx];
}

export async function createAuthRecord({ userId, tokenJti, ipAddress, userAgent, expiresAt }) {
  const prisma = await getPrisma();
  if (prisma) {
    return prisma.authRecord.create({
      data: { userId, tokenJti, ipAddress, userAgent, expiresAt },
    });
  }
  const store = readStore();
  const record = {
    id: crypto.randomUUID(),
    userId,
    tokenJti,
    ipAddress: ipAddress || null,
    userAgent: userAgent || null,
    expiresAt: expiresAt instanceof Date ? expiresAt.toISOString() : expiresAt,
    revokedAt: null,
    createdAt: new Date().toISOString(),
  };
  store.authRecords.push(record);
  writeStore(store);
  return record;
}

export async function findActiveAuthRecord(tokenJti) {
  const prisma = await getPrisma();
  if (prisma) {
    const rec = await prisma.authRecord.findUnique({ where: { tokenJti } });
    if (!rec || rec.revokedAt || rec.expiresAt < new Date()) return null;
    return rec;
  }
  const store = readStore();
  const rec = store.authRecords.find((r) => r.tokenJti === tokenJti);
  if (!rec || rec.revokedAt) return null;
  if (new Date(rec.expiresAt).getTime() < Date.now()) return null;
  return rec;
}

export async function revokeAuthRecord(tokenJti) {
  const prisma = await getPrisma();
  if (prisma) {
    return prisma.authRecord.updateMany({
      where: { tokenJti, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  const store = readStore();
  const rec = store.authRecords.find((r) => r.tokenJti === tokenJti);
  if (rec && !rec.revokedAt) {
    rec.revokedAt = new Date().toISOString();
    writeStore(store);
  }
  return rec;
}

export async function writeAuditLog({
  userId = null,
  actorService,
  action,
  resourceType,
  resourceId = null,
  policyDecision = 'ALLOW',
  metadata = {},
  ipAddress = null,
}) {
  try {
    const prisma = await getPrisma();
    if (prisma) {
      return await prisma.auditLog.create({
        data: {
          userId,
          actorService,
          action,
          resourceType,
          resourceId,
          policyDecision,
          metadata,
          ipAddress,
        },
      });
    }
    const store = readStore();
    const entry = {
      id: crypto.randomUUID(),
      userId,
      actorService,
      action,
      resourceType,
      resourceId,
      policyDecision,
      metadata,
      ipAddress,
      createdAt: new Date().toISOString(),
    };
    store.auditLogs.unshift(entry);
    if (store.auditLogs.length > 500) {
      store.auditLogs = store.auditLogs.slice(0, 500);
    }
    writeStore(store);
    return entry;
  } catch (err) {
    console.error('Audit log write error:', err);
    return null;
  }
}

export async function persistAnalysisPipeline({
  userId,
  requestInput,
  orchestrationResult,
}) {
  const prisma = await getPrisma();
  const now = new Date();

  const richVideoExtras = {
    thumbnailUrl: orchestrationResult.thumbnailUrl || '',
    confidenceExplanation: orchestrationResult.confidenceExplanation || '',
    visualFindings: Array.isArray(orchestrationResult.visualFindings)
      ? orchestrationResult.visualFindings
      : [],
    audioFindings: Array.isArray(orchestrationResult.audioFindings)
      ? orchestrationResult.audioFindings
      : [],
    aiIndicators: Array.isArray(orchestrationResult.aiIndicators)
      ? orchestrationResult.aiIndicators
      : [],
    supportingEvidence: Array.isArray(orchestrationResult.supportingEvidence)
      ? orchestrationResult.supportingEvidence
      : [],
    contradictingEvidence: Array.isArray(orchestrationResult.contradictingEvidence)
      ? orchestrationResult.contradictingEvidence
      : [],
    agentSummaries: Array.isArray(orchestrationResult.agentSummaries)
      ? orchestrationResult.agentSummaries
      : [],
    limitations: Array.isArray(orchestrationResult.limitations)
      ? orchestrationResult.limitations
      : [],
    finalExplanation: orchestrationResult.finalExplanation || '',
    videoMetadata: orchestrationResult.videoMetadata || null,
    metricScores: orchestrationResult.metricScores || null,
    extractedFrames: Array.isArray(orchestrationResult.extractedFrames)
      ? orchestrationResult.extractedFrames
      : [],
    forensicDetails: orchestrationResult.forensicDetails || null,
  };

  if (prisma) {
    return prisma.$transaction(async (tx) => {
      const request = await tx.analysisRequest.create({
        data: {
          userId,
          inputMode: requestInput.mode,
          sourceUrl: requestInput.url || null,
          submittedClaim: requestInput.claim || null,
          fileName: requestInput.fileName || null,
          mimeType: requestInput.mimeType || null,
          toolFocus: requestInput.toolFocus,
          status: 'COMPLETED',
        },
      });

      for (const exec of orchestrationResult.agentExecutions || []) {
        await tx.agentExecution.create({
          data: {
            requestId: request.id,
            agentName: exec.agentName,
            executionOrder: exec.executionOrder,
            status: exec.status || 'OK',
            inputPayload: exec.inputPayload || {},
            outputPayload: exec.outputPayload || {},
            latencyMs: exec.latencyMs || 0,
            retryCount: exec.retryCount || 0,
            errorMessage: exec.errorMessage || null,
          },
        });
      }

      for (const src of orchestrationResult.sources || []) {
        let domain = 'verified-source';
        try {
          domain = new URL(src.url).hostname;
        } catch {
          // ignore
        }
        await tx.evidenceSource.create({
          data: {
            requestId: request.id,
            title: String(src.title || src.url).slice(0, 320),
            url: String(src.url),
            domain,
            reliabilityTier: String(src.reliability || 'Reference'),
            credibilityScore: src.reliability === 'Verified Search Source' ? 0.9 : 0.78,
            verifiedByAgent: true,
            snippet: src.snippet || null,
          },
        });
      }

      const verificationResult = await tx.verificationResult.create({
        data: {
          requestId: request.id,
          mediaType: orchestrationResult.mediaType,
          verdict: orchestrationResult.result,
          confidenceScore: orchestrationResult.confidence,
          uncertaintyScore: Math.max(1, 100 - orchestrationResult.confidence),
          signals: orchestrationResult.signals || [],
          biasAssessment: {
            ...(orchestrationResult.biasAssessment || {}),
            ...richVideoExtras,
          },
          reasoningChain: orchestrationResult.reasoningChain || [],
        },
      });

      const report = await tx.finalReport.create({
        data: {
          requestId: request.id,
          resultId: verificationResult.id,
          title: String(orchestrationResult.title || 'Verification Report').slice(0, 255),
          subtitle: orchestrationResult.subtitle,
          executiveSummary: orchestrationResult.summary,
          findings: orchestrationResult.findings || [],
          uncertaintyNotes:
            orchestrationResult.uncertaintyNotes ||
            'Automated verification should be reviewed alongside primary evidence.',
          citations: orchestrationResult.sources || [],
        },
      });

      await tx.analysisHistory.create({
        data: {
          userId,
          reportId: report.id,
          actionType: 'CREATED',
          isSaved: false,
        },
      });

      return { request, verificationResult, report };
    });
  }

  const store = readStore();
  const requestId = crypto.randomUUID();
  const resultId = crypto.randomUUID();
  const reportId = crypto.randomUUID();
  const ts = now.toISOString();

  const request = {
    id: requestId,
    userId,
    inputMode: requestInput.mode,
    sourceUrl: requestInput.url || null,
    submittedClaim: requestInput.claim || null,
    fileName: requestInput.fileName || null,
    mimeType: requestInput.mimeType || null,
    toolFocus: requestInput.toolFocus,
    status: 'COMPLETED',
    createdAt: ts,
    updatedAt: ts,
  };
  store.analysisRequests.unshift(request);

  for (const exec of orchestrationResult.agentExecutions || []) {
    store.agentExecutions.push({
      id: crypto.randomUUID(),
      requestId,
      agentName: exec.agentName,
      executionOrder: exec.executionOrder,
      status: exec.status || 'OK',
      inputPayload: exec.inputPayload || {},
      outputPayload: exec.outputPayload || {},
      latencyMs: exec.latencyMs || 0,
      retryCount: exec.retryCount || 0,
      errorMessage: exec.errorMessage || null,
      createdAt: ts,
    });
  }

  for (const src of orchestrationResult.sources || []) {
    let domain = 'verified-source';
    try {
      domain = new URL(src.url).hostname;
    } catch {
      // ignore
    }
    store.evidenceSources.push({
      id: crypto.randomUUID(),
      requestId,
      title: String(src.title || src.url).slice(0, 320),
      url: String(src.url),
      domain,
      reliabilityTier: String(src.reliability || 'Reference'),
      credibilityScore: src.reliability === 'Verified Search Source' ? 0.9 : 0.78,
      verifiedByAgent: true,
      snippet: src.snippet || null,
      retrievedAt: ts,
    });
  }

  const verificationResult = {
    id: resultId,
    requestId,
    mediaType: orchestrationResult.mediaType,
    verdict: orchestrationResult.result,
    confidenceScore: orchestrationResult.confidence,
    uncertaintyScore: Math.max(1, 100 - orchestrationResult.confidence),
    signals: orchestrationResult.signals || [],
    biasAssessment: {
      ...(orchestrationResult.biasAssessment || {}),
      ...richVideoExtras,
    },
    reasoningChain: orchestrationResult.reasoningChain || [],
    createdAt: ts,
  };
  store.verificationResults.unshift(verificationResult);

  const report = {
    id: reportId,
    requestId,
    resultId,
    title: orchestrationResult.title,
    subtitle: orchestrationResult.subtitle,
    executiveSummary: orchestrationResult.summary,
    findings: orchestrationResult.findings || [],
    uncertaintyNotes:
      orchestrationResult.uncertaintyNotes ||
      'Automated verification should be reviewed alongside primary evidence.',
    citations: orchestrationResult.sources || [],
    ...richVideoExtras,
    createdAt: ts,
  };
  store.finalReports.unshift(report);

  store.analysisHistory.unshift({
    id: crypto.randomUUID(),
    userId,
    reportId,
    actionType: 'CREATED',
    isSaved: false,
    createdAt: ts,
  });

  writeStore(store);
  return { request, verificationResult, report };
}

export async function listUserReports(userId) {
  const prisma = await getPrisma();
  if (prisma) {
    const requests = await prisma.analysisRequest.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: {
        verificationResult: true,
        finalReport: {
          include: {
            history: {
              orderBy: { createdAt: 'desc' },
              take: 1,
            },
          },
        },
        evidenceSources: true,
        agentExecutions: { orderBy: { executionOrder: 'asc' } },
      },
    });
    return requests
      .filter((r) => r.finalReport && r.verificationResult)
      .map((r) => mapDbRecordToInvestigation(r, r.verificationResult, r.finalReport, r.finalReport.history?.[0]?.isSaved || false, r.agentExecutions));
  }

  const store = readStore();
  const requests = store.analysisRequests.filter((r) => r.userId === userId);
  return requests
    .map((reqItem) => {
      const vr = store.verificationResults.find((v) => v.requestId === reqItem.id);
      const rep = store.finalReports.find((f) => f.requestId === reqItem.id);
      if (!vr || !rep) return null;
      const latestHist = store.analysisHistory.find(
        (h) => h.userId === userId && h.reportId === rep.id
      );
      const execs = store.agentExecutions
        .filter((e) => e.requestId === reqItem.id)
        .sort((a, b) => a.executionOrder - b.executionOrder);
      return mapDbRecordToInvestigation(
        reqItem,
        vr,
        rep,
        Boolean(latestHist?.isSaved),
        execs
      );
    })
    .filter(Boolean);
}

export function matchesSearchRecord(item, rawQuery) {
  const normalized = String(rawQuery || '').trim().toLowerCase();
  if (!normalized) return false;

  const tokens = normalized.split(/\s+/).filter(Boolean);
  const haystackParts = [
    item.title,
    item.subtitle,
    item.summary,
    item.mediaType,
    item.result,
    item.sourceUrl,
    item.fileName,
    ...(Array.isArray(item.findings) ? item.findings : []),
    ...(Array.isArray(item.sources)
      ? item.sources.flatMap((s) => [s?.title, s?.url])
      : []),
  ]
    .filter(Boolean)
    .map((val) => String(val).toLowerCase());

  const haystack = haystackParts.join(' ');
  if (haystack.includes(normalized)) {
    return true;
  }
  return tokens.length > 1 && tokens.every((token) => haystack.includes(token));
}

export async function searchUserReports(userId, query) {
  const items = await listUserReports(userId);
  return items.filter((item) => matchesSearchRecord(item, query));
}

export async function toggleSavedReport(userId, reportId) {
  const prisma = await getPrisma();
  if (prisma) {
    const report = await prisma.finalReport.findUnique({
      where: { id: reportId },
      include: { request: true, history: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });
    if (!report || report.request.userId !== userId) return null;
    const nextSaved = !(report.history?.[0]?.isSaved || false);
    await prisma.analysisHistory.create({
      data: {
        userId,
        reportId,
        actionType: nextSaved ? 'SAVED' : 'UNSAVED',
        isSaved: nextSaved,
      },
    });
    return { reportId, saved: nextSaved };
  }

  const store = readStore();
  const rep = store.finalReports.find((f) => f.id === reportId);
  if (!rep) return null;
  const reqItem = store.analysisRequests.find((r) => r.id === rep.requestId);
  if (!reqItem || reqItem.userId !== userId) return null;
  const latest = store.analysisHistory.find(
    (h) => h.userId === userId && h.reportId === reportId
  );
  const nextSaved = !Boolean(latest?.isSaved);
  store.analysisHistory.unshift({
    id: crypto.randomUUID(),
    userId,
    reportId,
    actionType: nextSaved ? 'SAVED' : 'UNSAVED',
    isSaved: nextSaved,
    createdAt: new Date().toISOString(),
  });
  writeStore(store);
  return { reportId, saved: nextSaved };
}

export async function deleteUserReport(userId, role, reportId) {
  const prisma = await getPrisma();
  if (prisma) {
    const rep = await prisma.finalReport.findUnique({
      where: { id: reportId },
      include: { request: true },
    });
    if (!rep) return { deleted: false, status: 404 };
    if (rep.request.userId !== userId && role !== 'ADMIN') {
      return { deleted: false, status: 403 };
    }
    await prisma.analysisRequest.delete({ where: { id: rep.requestId } });
    return { deleted: true, requestId: rep.requestId };
  }

  const store = readStore();
  const rep = store.finalReports.find((f) => f.id === reportId);
  if (!rep) return { deleted: false, status: 404 };
  const reqItem = store.analysisRequests.find((r) => r.id === rep.requestId);
  if (!reqItem) return { deleted: false, status: 404 };
  if (reqItem.userId !== userId && role !== 'ADMIN') {
    return { deleted: false, status: 403 };
  }
  store.analysisRequests = store.analysisRequests.filter((r) => r.id !== reqItem.id);
  store.agentExecutions = store.agentExecutions.filter((e) => e.requestId !== reqItem.id);
  store.evidenceSources = store.evidenceSources.filter((s) => s.requestId !== reqItem.id);
  store.verificationResults = store.verificationResults.filter((v) => v.requestId !== reqItem.id);
  store.finalReports = store.finalReports.filter((f) => f.id !== reportId);
  store.analysisHistory = store.analysisHistory.filter((h) => h.reportId !== reportId);
  writeStore(store);
  return { deleted: true, requestId: reqItem.id };
}

export async function listAuditLogs(limit = 50) {
  const prisma = await getPrisma();
  if (prisma) {
    return prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }
  const store = readStore();
  return store.auditLogs.slice(0, limit);
}

export function mapDbRecordToInvestigation(reqItem, vr, rep, saved, execs = []) {
  const createdMs = new Date(rep.createdAt || reqItem.createdAt).getTime();
  const d = new Date(createdMs);
  const dateLabel = d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const timeLabel = d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });

  const extra = (vr && typeof vr.biasAssessment === 'object' && vr.biasAssessment) || {};
  const pickArray = (repVal, extraVal) =>
    Array.isArray(repVal) && repVal.length > 0
      ? repVal
      : Array.isArray(extraVal)
        ? extraVal
        : undefined;

  return {
    id: rep.id,
    requestId: reqItem.id,
    title: rep.title,
    subtitle: rep.subtitle,
    mediaType: vr.mediaType,
    result: vr.verdict,
    confidence: vr.confidenceScore,
    uncertaintyNotes: rep.uncertaintyNotes,
    dateLabel,
    timeLabel,
    createdAt: createdMs,
    thumbnailUrl: rep.thumbnailUrl || extra.thumbnailUrl || undefined,
    sourceUrl: reqItem.sourceUrl || undefined,
    fileName: reqItem.fileName || undefined,
    saved: Boolean(saved),
    summary: rep.executiveSummary,
    findings: Array.isArray(rep.findings) ? rep.findings : [],
    signals: Array.isArray(vr.signals) ? vr.signals : [],
    sources: Array.isArray(rep.citations) ? rep.citations : [],
    confidenceExplanation: rep.confidenceExplanation || extra.confidenceExplanation || undefined,
    visualFindings: pickArray(rep.visualFindings, extra.visualFindings),
    audioFindings: pickArray(rep.audioFindings, extra.audioFindings),
    aiIndicators: pickArray(rep.aiIndicators, extra.aiIndicators),
    supportingEvidence: pickArray(rep.supportingEvidence, extra.supportingEvidence),
    contradictingEvidence: pickArray(rep.contradictingEvidence, extra.contradictingEvidence),
    agentSummaries: pickArray(rep.agentSummaries, extra.agentSummaries),
    limitations: pickArray(rep.limitations, extra.limitations),
    finalExplanation: rep.finalExplanation || extra.finalExplanation || undefined,
    videoMetadata: rep.videoMetadata || extra.videoMetadata || undefined,
    metricScores: rep.metricScores || extra.metricScores || undefined,
    extractedFrames: pickArray(rep.extractedFrames, extra.extractedFrames),
    forensicDetails: rep.forensicDetails || extra.forensicDetails || undefined,
    agentTrace: execs.map((e) => ({
      agentName: e.agentName,
      executionOrder: e.executionOrder,
      status: e.status,
      latencyMs: e.latencyMs,
    })),
  };
}
