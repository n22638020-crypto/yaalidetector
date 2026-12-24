import type {
  AnalysisResponsePayload,
  Investigation,
  StatsTimeframe,
  UserProfile,
  VerdictType,
} from '../types';

export interface SignupFormValues {
  fullName: string;
  email: string;
  password: string;
  agreedToTerms: boolean;
  mode: 'signup' | 'signin';
}

export interface FormValidationResult {
  valid: boolean;
  errors: Partial<Record<'fullName' | 'email' | 'password' | 'agreedToTerms', string>>;
}

export function validateAuthForm(values: SignupFormValues): FormValidationResult {
  const errors: FormValidationResult['errors'] = {};

  if (values.mode === 'signup' && values.fullName.trim().length < 2) {
    errors.fullName = 'Please enter your full name.';
  }

  const email = values.email.trim();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = 'Please enter a valid email address.';
  }

  if (values.mode === 'signup') {
    if (!values.password || values.password.length < 8) {
      errors.password = 'Password must be at least 8 characters.';
    }
  } else if (!values.password) {
    errors.password = 'Please enter your password.';
  }

  if (values.mode === 'signup' && !values.agreedToTerms) {
    errors.agreedToTerms = 'Please accept the Terms of Service and Privacy Policy.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function getUserInitials(fullName: string): string {
  const parts = fullName
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'TL';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function isValidHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const KNOWN_URL_HOST_PREFIXES = [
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
];

const DIRECT_VIDEO_EXT_RE = /\.(mp4|mov|webm|mkv|m4v|avi|ogv|3gp|flv|ts|m3u8|mpd)(\?|#|$)/i;
const BARE_DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(?::\d{1,5})?(?:[/?#].*)?$/i;
const EMBEDDED_HTTP_URL_RE = /https?:\/\/[^\s<>"']+/i;

function matchesKnownVideoHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/\.$/, '');
  return KNOWN_URL_HOST_PREFIXES.some(
    (known) => lower === known || lower.endsWith(`.${known}`)
  );
}

export function normalizeSubmittedUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  // Never coerce non-http schemes like javascript:, data:, or mailto:
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
    return trimmed;
  }
  // Extract an embedded http(s) URL from mobile share text (e.g. "Check this reel https://...")
  if (trimmed.includes(' ')) {
    const embeddedMatch = trimmed.match(EMBEDDED_HTTP_URL_RE);
    if (embeddedMatch) {
      const cleaned = embeddedMatch[0].replace(/[),.;!?]+$/, '');
      if (isValidHttpUrl(cleaned)) return cleaned;
    }
    return trimmed;
  }
  const hostCandidate = trimmed.split(/[/?#]/)[0].toLowerCase().replace(/:\d+$/, '');
  const looksLikeDomain =
    matchesKnownVideoHost(hostCandidate) ||
    BARE_DOMAIN_RE.test(trimmed) ||
    DIRECT_VIDEO_EXT_RE.test(trimmed);

  if (looksLikeDomain) {
    const candidate = `https://${trimmed}`;
    return isValidHttpUrl(candidate) ? candidate : trimmed;
  }
  return trimmed;
}

export function looksLikeVideoUrl(raw: string): boolean {
  const normalized = normalizeSubmittedUrl(raw);
  if (!isValidHttpUrl(normalized)) return false;
  try {
    const parsed = new URL(normalized);
    if (matchesKnownVideoHost(parsed.hostname)) return true;
  } catch {
    return false;
  }
  return DIRECT_VIDEO_EXT_RE.test(normalized);
}

export function formatInvestigationDateParts(timestamp: number): {
  dateLabel: string;
  timeLabel: string;
} {
  const date = new Date(timestamp);
  const dateLabel = date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const timeLabel = date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
  return { dateLabel, timeLabel };
}

export interface SearchValidationResult {
  valid: boolean;
  query: string;
  error?: string;
}

export function validateSearchQuery(rawQuery: string): SearchValidationResult {
  const trimmed = typeof rawQuery === 'string' ? rawQuery.trim() : '';
  if (!trimmed) {
    return {
      valid: false,
      query: '',
      error: 'Please enter a topic, claim, or URL to search.',
    };
  }
  if (trimmed.length > 1000) {
    return {
      valid: false,
      query: trimmed.slice(0, 1000),
      error: 'Search query must be 1000 characters or fewer.',
    };
  }
  return { valid: true, query: trimmed };
}

export function filterInvestigations(
  items: Investigation[],
  query: string,
  verdictFilter: VerdictType | 'All' = 'All',
  onlySaved = false
): Investigation[] {
  const normalized = query.trim().toLowerCase();
  const tokens = normalized ? normalized.split(/\s+/).filter(Boolean) : [];

  return items.filter((item) => {
    if (onlySaved && !item.saved) return false;
    if (verdictFilter !== 'All' && item.result !== verdictFilter) return false;
    if (!normalized) return true;

    const haystack = [
      item.title,
      item.subtitle,
      item.summary,
      item.mediaType,
      item.result,
      item.sourceUrl,
      item.fileName,
      ...(Array.isArray(item.findings) ? item.findings : []),
      ...(Array.isArray(item.sources)
        ? item.sources.flatMap((s) => [s.title, s.url])
        : []),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    if (haystack.includes(normalized)) return true;
    return tokens.length > 1 && tokens.every((token) => haystack.includes(token));
  });
}

export interface DashboardStats {
  totalInvestigations: number;
  investigationsDelta: string;
  accuracyRate: string;
  accuracyDelta: string;
  deepfakesDetected: number;
  deepfakesDelta: string;
  avgAnalysisTime: string;
  avgTimeDelta: string;
}

export function computeDashboardStats(
  investigations: Investigation[],
  timeframe: StatsTimeframe
): DashboardStats {
  const extraCount = Math.max(0, investigations.length - 4);
  const extraDeepfakes = investigations
    .slice(0, extraCount)
    .filter(
      (i) =>
        i.result === 'UNREAL' ||
        i.result === 'Likely False' ||
        i.result === 'Manipulated'
    ).length;

  if (timeframe === 'Last 7 days') {
    return {
      totalInvestigations: 34 + extraCount,
      investigationsDelta: '18%',
      accuracyRate: '94%',
      accuracyDelta: '4%',
      deepfakesDetected: 3 + extraDeepfakes,
      deepfakesDelta: '50%',
      avgAnalysisTime: '1.9 min',
      avgTimeDelta: '31%',
    };
  }

  if (timeframe === 'All time') {
    return {
      totalInvestigations: 642 + extraCount,
      investigationsDelta: '42%',
      accuracyRate: '95%',
      accuracyDelta: '9%',
      deepfakesDetected: 41 + extraDeepfakes,
      deepfakesDelta: '112%',
      avgAnalysisTime: '2.5 min',
      avgTimeDelta: '22%',
    };
  }

  return {
    totalInvestigations: 128 + extraCount,
    investigationsDelta: '24%',
    accuracyRate: '92%',
    accuracyDelta: '6%',
    deepfakesDetected: 7 + extraDeepfakes,
    deepfakesDelta: '133%',
    avgAnalysisTime: '2.3 min',
    avgTimeDelta: '28%',
  };
}

const VALID_VERDICTS: VerdictType[] = [
  'REAL',
  'UNREAL',
  'UNCERTAIN',
  'Likely False',
  'Manipulated',
  'Likely Real',
  'Uncertain',
];

export function normalizeVerdict(raw: unknown): VerdictType {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed === 'REAL' || trimmed === 'UNREAL' || trimmed === 'UNCERTAIN') {
      return trimmed;
    }
    const match = VALID_VERDICTS.find(
      (v) => v.toLowerCase() === trimmed.toLowerCase()
    );
    if (match) return match;
    const lower = trimmed.toLowerCase();
    if (lower.includes('unreal')) return 'UNREAL';
    if (lower.includes('false')) return 'Likely False';
    if (lower.includes('manipul') || lower.includes('fake')) {
      return 'Manipulated';
    }
    if (lower.includes('real') || lower.includes('true')) {
      return 'Likely Real';
    }
  }
  return 'Uncertain';
}

export function parseAnalysisJson(rawText: string): AnalysisResponsePayload {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const jsonStart = cleaned.indexOf('{');
  const jsonEnd = cleaned.lastIndexOf('}');
  const jsonSlice =
    jsonStart !== -1 && jsonEnd > jsonStart
      ? cleaned.slice(jsonStart, jsonEnd + 1)
      : cleaned;

  const parsed = JSON.parse(jsonSlice) as Partial<AnalysisResponsePayload>;

  const confidenceNum = Number(parsed.confidence);
  const confidence = Number.isFinite(confidenceNum)
    ? Math.max(1, Math.min(99, Math.round(confidenceNum)))
    : 75;

  const mediaType =
    parsed.mediaType === 'Video' ||
    parsed.mediaType === 'Image' ||
    parsed.mediaType === 'Audio' ||
    parsed.mediaType === 'Text'
      ? parsed.mediaType
      : 'Video';

  return {
    title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : 'Media Verification Report',
    subtitle:
      typeof parsed.subtitle === 'string' && parsed.subtitle.trim()
        ? parsed.subtitle.trim()
        : 'AI authenticity and source verification analysis.',
    mediaType,
    result: normalizeVerdict(parsed.result),
    confidence,
    summary:
      typeof parsed.summary === 'string' && parsed.summary.trim()
        ? parsed.summary.trim()
        : 'Analysis completed.',
    findings: Array.isArray(parsed.findings)
      ? parsed.findings.filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
      : [],
    signals: Array.isArray(parsed.signals)
      ? parsed.signals.map((s) => ({
          label: typeof s?.label === 'string' ? s.label : 'Forensic Check',
          status:
            s?.status === 'pass' || s?.status === 'warning' || s?.status === 'alert'
              ? s.status
              : 'warning',
          detail: typeof s?.detail === 'string' ? s.detail : '',
        }))
      : [],
    sources: Array.isArray(parsed.sources)
      ? parsed.sources
          .filter((s) => typeof s?.url === 'string' && s.url.trim().length > 0)
          .map((s) => ({
            title: typeof s.title === 'string' && s.title.trim() ? s.title : s.url,
            url: s.url,
            reliability: typeof s.reliability === 'string' ? s.reliability : undefined,
          }))
      : [],
  };
}

export function mergeUserProfile(
  stored: Partial<UserProfile> | null | undefined,
  defaults: UserProfile
): UserProfile {
  if (!stored || typeof stored !== 'object') {
    return defaults;
  }

  return {
    ...defaults,
    ...stored,
    notificationSettings: {
      ...defaults.notificationSettings,
      ...(stored.notificationSettings ?? {}),
      quietDays: Array.isArray(stored.notificationSettings?.quietDays)
        ? stored.notificationSettings.quietDays
        : defaults.notificationSettings.quietDays,
    },
    securitySettings: {
      ...defaults.securitySettings,
      ...(stored.securitySettings ?? {}),
    },
  };
}
