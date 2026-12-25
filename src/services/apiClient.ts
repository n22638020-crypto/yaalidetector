import type { Investigation, UserProfile } from '../types';
import { DEFAULT_USER_PROFILE } from '../data/seedData';
import { mergeUserProfile } from '../utils/truthlens';

let inMemoryAccessToken: string | null = null;

export function setAccessToken(token: string | null): void {
  inMemoryAccessToken = token;
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function clearAccessToken(): void {
  inMemoryAccessToken = null;
}

async function apiFetch<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryAccessToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryAccessToken}`);
  }

  const response = await fetch(url, {
    ...options,
    headers,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      (data && (data.error || data.detail)) ||
      `Request failed (${response.status})`;
    const err = new Error(message) as Error & {
      statusCode?: number;
      errorCode?: string;
      requiresUpload?: boolean;
      errorDetail?: string;
    };
    err.statusCode = response.status;
    if (data && typeof data.errorCode === 'string') {
      err.errorCode = data.errorCode;
    }
    if (data && typeof data.requiresUpload === 'boolean') {
      err.requiresUpload = data.requiresUpload;
    }
    if (data && typeof data.errorDetail === 'string') {
      err.errorDetail = data.errorDetail;
    }
    throw err;
  }

  return data as T;
}

export interface ApiUserResponse {
  id: string;
  email: string;
  role: 'USER' | 'ANALYST' | 'ADMIN';
  fullName: string;
  plan: UserProfile['plan'];
  initials: string;
  photoUrl?: string;
  timezone: string;
  language: string;
  deepScanDefault: boolean;
  notificationsEnabled: boolean;
  notificationSettings: Partial<UserProfile['notificationSettings']>;
  securitySettings: Partial<UserProfile['securitySettings']>;
}

export function mapApiUserToProfile(apiUser: ApiUserResponse): UserProfile {
  return mergeUserProfile(
    {
      id: apiUser.id,
      role: apiUser.role,
      fullName: apiUser.fullName,
      email: apiUser.email,
      plan: apiUser.plan || 'Free Plan',
      initials: apiUser.initials,
      photoUrl: apiUser.photoUrl,
      timezone: apiUser.timezone,
      language: apiUser.language,
      deepScanDefault: apiUser.deepScanDefault,
      notificationsEnabled: apiUser.notificationsEnabled,
      notificationSettings: {
        ...DEFAULT_USER_PROFILE.notificationSettings,
        ...(apiUser.notificationSettings || {}),
      },
      securitySettings: {
        ...DEFAULT_USER_PROFILE.securitySettings,
        ...(apiUser.securitySettings || {}),
      },
    },
    DEFAULT_USER_PROFILE
  );
}

export async function registerUser(payload: {
  fullName: string;
  email: string;
  password: string;
  acceptedTerms: boolean;
}): Promise<{ accessToken: string; user: UserProfile }> {
  const res = await apiFetch<{ accessToken: string; user: ApiUserResponse }>(
    '/api/v1/auth/register',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  setAccessToken(res.accessToken);
  return {
    accessToken: res.accessToken,
    user: mapApiUserToProfile(res.user),
  };
}

export async function loginUser(payload: {
  email: string;
  password: string;
}): Promise<{ accessToken: string; user: UserProfile }> {
  const res = await apiFetch<{ accessToken: string; user: ApiUserResponse }>(
    '/api/v1/auth/login',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  setAccessToken(res.accessToken);
  return {
    accessToken: res.accessToken,
    user: mapApiUserToProfile(res.user),
  };
}

export async function loginWithFirebaseIdToken(
  idToken: string
): Promise<{ accessToken: string; user: UserProfile; isNewUser: boolean }> {
  const res = await apiFetch<{
    accessToken: string;
    isNewUser?: boolean;
    user: ApiUserResponse;
  }>('/api/v1/auth/firebase', {
    method: 'POST',
    body: JSON.stringify({ idToken }),
  });
  setAccessToken(res.accessToken);
  return {
    accessToken: res.accessToken,
    isNewUser: Boolean(res.isNewUser),
    user: mapApiUserToProfile(res.user),
  };
}

export async function logoutUser(): Promise<void> {
  try {
    if (inMemoryAccessToken) {
      await apiFetch('/api/v1/auth/logout', { method: 'POST' });
    }
  } finally {
    clearAccessToken();
  }
}

export async function updateUserProfileApi(
  profile: UserProfile
): Promise<UserProfile> {
  await apiFetch('/api/v1/users/profile', {
    method: 'PATCH',
    body: JSON.stringify({
      fullName: profile.fullName,
      timezone: profile.timezone,
      language: profile.language,
      deepScanDefault: profile.deepScanDefault,
      notificationsEnabled: profile.notificationsEnabled,
      notificationSettings: profile.notificationSettings,
      securitySettings: profile.securitySettings,
    }),
  });
  return profile;
}

export async function fetchHistoryInvestigations(): Promise<Investigation[]> {
  const res = await apiFetch<{ investigations: Investigation[] }>(
    '/api/v1/history'
  );
  return res.investigations || [];
}

export interface SearchInvestigationsResponse {
  query: string;
  results: Investigation[];
  aiGenerated: boolean;
  aiInvestigation?: Investigation;
  source: 'database' | 'ai-orchestrator';
}

export async function searchInvestigationsApi(
  query: string,
  options: { signal?: AbortSignal; timeoutMs?: number; skipAi?: boolean } = {}
): Promise<SearchInvestigationsResponse> {
  const timeoutMs = options.timeoutMs ?? 95_000;
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) {
      controller.abort();
    } else {
      options.signal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    return await apiFetch<SearchInvestigationsResponse>('/api/v1/search', {
      method: 'POST',
      signal: controller.signal,
      body: JSON.stringify({
        query,
        ...(options.skipAi ? { skipAi: true } : {}),
      }),
    });
  } catch (err: unknown) {
    if (timedOut) {
      throw new Error('Search request timed out. Please try again.');
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    if (err instanceof TypeError) {
      throw new Error(
        'Unable to reach search service. Please check your connection and try again.'
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onExternalAbort);
  }
}

export interface AgentProgressEvent {
  type: 'agent_started' | 'agent_completed' | 'agent_failed';
  pipelineType?: 'video' | 'claim';
  stageNumber?: number;
  stageTotal?: number;
  agentName: string;
  executionOrder: number;
  label?: string;
  detail?: string;
  status?: string;
  latencyMs?: number;
  summary?: string;
  thumbnailUrl?: string;
  videoTitle?: string;
  error?: string;
  errorDetail?: string;
  errorCode?: string;
  requiresUpload?: boolean;
}

export async function runForensicAnalysis(payload: {
  mode: 'url' | 'file' | 'claim';
  url?: string;
  claim?: string;
  fileName?: string;
  mimeType?: string;
  fileDataBase64?: string;
  toolFocus?: string;
}): Promise<Investigation> {
  return apiFetch<Investigation>('/api/v1/analysis', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function runForensicAnalysisStream(
  payload: {
    mode: 'url' | 'file' | 'claim';
    url?: string;
    claim?: string;
    fileName?: string;
    mimeType?: string;
    fileDataBase64?: string;
    toolFocus?: string;
  },
  onProgress: (event: AgentProgressEvent) => void
): Promise<Investigation> {
  const headers = new Headers({
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
  });
  if (inMemoryAccessToken) {
    headers.set('Authorization', `Bearer ${inMemoryAccessToken}`);
  }

  const response = await fetch('/api/v1/analysis/stream', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  const contentType = response.headers.get('content-type') || '';
  if (!response.ok || !contentType.includes('text/event-stream') || !response.body) {
    const errJson = await response.json().catch(() => ({}));
    const err = new Error(
      (errJson && (errJson.error || errJson.detail)) ||
        `Request failed (${response.status})`
    ) as Error & {
      statusCode?: number;
      errorCode?: string;
      requiresUpload?: boolean;
      errorDetail?: string;
    };
    err.statusCode = response.status;
    if (errJson && typeof errJson.errorCode === 'string') {
      err.errorCode = errJson.errorCode;
    }
    if (errJson && typeof errJson.requiresUpload === 'boolean') {
      err.requiresUpload = errJson.requiresUpload;
    }
    if (errJson && typeof errJson.errorDetail === 'string') {
      err.errorDetail = errJson.errorDetail;
    }
    throw err;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finalInvestigation: Investigation | null = null;

  const handleSseBlock = (block: string) => {
    const lines = block.split('\n');
    let eventName = 'message';
    const dataLines: string[] = [];

    for (const rawLine of lines) {
      const line = rawLine.trimEnd();
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }

    if (dataLines.length === 0) return;
    const rawData = dataLines.join('\n');
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawData);
    } catch {
      return;
    }

    if (eventName === 'agent') {
      onProgress(parsed as AgentProgressEvent);
    } else if (eventName === 'complete') {
      finalInvestigation = parsed as Investigation;
    } else if (eventName === 'error') {
      const errObj = parsed as {
        error?: string;
        errorDetail?: string;
        errorCode?: string;
        requiresUpload?: boolean;
      };
      const err = new Error(errObj.error || 'Verification failed.') as Error & {
        errorCode?: string;
        requiresUpload?: boolean;
        errorDetail?: string;
      };
      if (typeof errObj.errorCode === 'string') {
        err.errorCode = errObj.errorCode;
      }
      if (typeof errObj.requiresUpload === 'boolean') {
        err.requiresUpload = errObj.requiresUpload;
      }
      if (typeof errObj.errorDetail === 'string') {
        err.errorDetail = errObj.errorDetail;
      }
      throw err;
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let sepIndex = buffer.indexOf('\n\n');
    while (sepIndex !== -1) {
      const block = buffer.slice(0, sepIndex);
      buffer = buffer.slice(sepIndex + 2);
      if (block.trim()) {
        handleSseBlock(block);
      }
      sepIndex = buffer.indexOf('\n\n');
    }
  }

  if (buffer.trim()) {
    handleSseBlock(buffer);
  }

  if (!finalInvestigation) {
    throw new Error('Analysis stream ended before producing a final report.');
  }
  return finalInvestigation;
}

export async function toggleSavedReportApi(
  reportId: string
): Promise<{ reportId: string; saved: boolean }> {
  return apiFetch<{ reportId: string; saved: boolean }>(
    `/api/v1/reports/${encodeURIComponent(reportId)}/save`,
    { method: 'PATCH' }
  );
}

export async function deleteReportApi(reportId: string): Promise<void> {
  await apiFetch(`/api/v1/reports/${encodeURIComponent(reportId)}`, {
    method: 'DELETE',
  });
}
