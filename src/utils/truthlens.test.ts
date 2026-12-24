import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDashboardStats,
  filterInvestigations,
  getUserInitials,
  isValidHttpUrl,
  looksLikeVideoUrl,
  mergeUserProfile,
  normalizeSubmittedUrl,
  normalizeVerdict,
  parseAnalysisJson,
  validateAuthForm,
  validateSearchQuery,
} from './truthlens';
import {
  ALL_LANGUAGE_OPTIONS,
  INDIAN_LANGUAGES,
  WORLD_COUNTRY_LANGUAGES,
  normalizeLanguageValue,
} from '../data/languages';
import { DEFAULT_USER_PROFILE } from '../data/seedData';
import type { Investigation } from '../types';

test('validateAuthForm rejects incomplete signup fields and missing terms', () => {
  const result = validateAuthForm({
    fullName: 'A',
    email: 'not-an-email',
    password: '123',
    agreedToTerms: false,
    mode: 'signup',
  });
  assert.equal(result.valid, false);
  assert.ok(result.errors.fullName);
  assert.ok(result.errors.email);
  assert.ok(result.errors.password);
  assert.ok(result.errors.agreedToTerms);
});

test('validateAuthForm accepts valid signup and signin payloads', () => {
  const signup = validateAuthForm({
    fullName: 'Jordan Davis',
    email: 'jordan@truthlens.ai',
    password: 'strongpassword',
    agreedToTerms: true,
    mode: 'signup',
  });
  assert.equal(signup.valid, true);

  const signin = validateAuthForm({
    fullName: '',
    email: 'jordan@truthlens.ai',
    password: 'strongpassword',
    agreedToTerms: false,
    mode: 'signin',
  });
  assert.equal(signin.valid, true);

  const signinShortPassword = validateAuthForm({
    fullName: '',
    email: 'jordan@truthlens.ai',
    password: 'short',
    agreedToTerms: false,
    mode: 'signin',
  });
  assert.equal(signinShortPassword.valid, true);

  const signinEmptyPassword = validateAuthForm({
    fullName: '',
    email: 'jordan@truthlens.ai',
    password: '',
    agreedToTerms: false,
    mode: 'signin',
  });
  assert.equal(signinEmptyPassword.valid, false);
  assert.equal(signinEmptyPassword.errors.password, 'Please enter your password.');
});

test('getUserInitials handles single and multi-word names', () => {
  assert.equal(getUserInitials('Jordan Davis'), 'JD');
  assert.equal(getUserInitials('Ada'), 'AD');
  assert.equal(getUserInitials('   '), 'TL');
});

test('isValidHttpUrl validates http and https links only', () => {
  assert.equal(isValidHttpUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), true);
  assert.equal(isValidHttpUrl('http://example.com/news'), true);
  assert.equal(isValidHttpUrl('javascript:alert(1)'), false);
  assert.equal(isValidHttpUrl('not a url'), false);
});

test('normalizeSubmittedUrl and looksLikeVideoUrl accept universal video, social, cloud, and stream links safely', () => {
  assert.equal(
    normalizeSubmittedUrl('instagram.com/reel/C8example123/'),
    'https://instagram.com/reel/C8example123/'
  );
  assert.equal(
    normalizeSubmittedUrl('www.instagram.com/share/reel/abc123/'),
    'https://www.instagram.com/share/reel/abc123/'
  );
  assert.equal(
    normalizeSubmittedUrl('youtu.be/aqz-KE-bpKQ'),
    'https://youtu.be/aqz-KE-bpKQ'
  );
  assert.equal(
    normalizeSubmittedUrl('cdn.example.com/live/clip.m3u8'),
    'https://cdn.example.com/live/clip.m3u8'
  );
  assert.equal(
    normalizeSubmittedUrl('example.com/uploads/video.mp4'),
    'https://example.com/uploads/video.mp4'
  );
  assert.equal(
    normalizeSubmittedUrl('reels.instagram.com/reel/Abc123/'),
    'https://reels.instagram.com/reel/Abc123/'
  );
  assert.equal(
    normalizeSubmittedUrl('Watch this reel! https://www.instagram.com/reel/XYZ/?igsh=abc.'),
    'https://www.instagram.com/reel/XYZ/?igsh=abc'
  );
  assert.equal(
    normalizeSubmittedUrl('news.example.org/video/story-1'),
    'https://news.example.org/video/story-1'
  );
  assert.equal(normalizeSubmittedUrl('javascript:alert(1)'), 'javascript:alert(1)');
  assert.equal(normalizeSubmittedUrl('viral earthquake video claim'), 'viral earthquake video claim');

  const accepted = [
    'instagram.com/reel/C8example123/',
    'reels.instagram.com/reel/Abc123/',
    'l.instagram.com/?u=https%3A%2F%2Fexample.com',
    'https://www.instagram.com/share/reel/abc123/',
    'fb.com/reel/123456',
    'ig.me/reel/123456',
    'in.pinterest.com/pin/123456/',
    'app.loom.com/share/abcdef',
    'youtu.be/aqz-KE-bpKQ',
    'https://www.snapchat.com/spotlight/W7_EDlXWTBiXAEEniNoMPwAAY',
    'https://www.linkedin.com/posts/user_video-activity-123456',
    'https://clips.twitch.tv/FunClipExample',
    'streamable.com/abc123',
    'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWx/view',
    'https://www.dropbox.com/s/abcdef123456/demo.mp4?dl=0',
    'https://pin.it/1a2b3c4d',
    'cdn.example.com/clip.m3u8',
    'example.com/video.mp4',
    'Check out this video https://www.tiktok.com/@creator/video/7106594312292453675',
  ];
  for (const sample of accepted) {
    assert.equal(looksLikeVideoUrl(sample), true, `Expected video URL to be accepted: ${sample}`);
  }

  assert.equal(looksLikeVideoUrl('viral earthquake video claim'), false);
  assert.equal(looksLikeVideoUrl('javascript:alert(1)'), false);
  assert.equal(looksLikeVideoUrl('https://www.reuters.com/world/some-text-article/'), false);
});

test('validateSearchQuery rejects blank/oversized queries and trims valid input', () => {
  const empty = validateSearchQuery('   ');
  assert.equal(empty.valid, false);
  assert.ok(empty.error);

  const tooLong = validateSearchQuery('a'.repeat(1005));
  assert.equal(tooLong.valid, false);

  const valid = validateSearchQuery('  NOAA satellite telemetry  ');
  assert.equal(valid.valid, true);
  assert.equal(valid.query, 'NOAA satellite telemetry');
});

test('filterInvestigations filters by search query, verdict, findings, sources, and saved status', () => {
  const items: Investigation[] = [
    {
      id: '1',
      title: 'Explosion in City Center',
      subtitle: 'Viral video claiming attack',
      mediaType: 'Video',
      result: 'Likely False',
      confidence: 94,
      dateLabel: 'Apr 25, 2025',
      timeLabel: '10:24 AM',
      createdAt: 1000,
      saved: true,
      summary: 'Old warehouse footage',
      findings: ['Matched 2021 broadcast'],
      signals: [],
      sources: [{ title: 'Reuters Archive', url: 'https://reuters.com/fact-check' }],
    },
    {
      id: '2',
      title: 'Hurricane Satellite Image',
      subtitle: 'NOAA check',
      mediaType: 'Image',
      result: 'Likely Real',
      confidence: 96,
      dateLabel: 'Apr 24, 2025',
      timeLabel: '11:03 AM',
      createdAt: 900,
      saved: false,
      summary: 'Authentic orbital telemetry',
      findings: [],
      signals: [],
      sources: [],
    },
  ];

  assert.equal(filterInvestigations(items, 'hurricane').length, 1);
  assert.equal(filterInvestigations(items, 'reuters archive').length, 1);
  assert.equal(filterInvestigations(items, 'warehouse 2021').length, 1);
  assert.equal(filterInvestigations(items, '', 'Likely False').length, 1);
  assert.equal(filterInvestigations(items, '', 'All', true).length, 1);
});

test('computeDashboardStats reflects added investigations across timeframes', () => {
  const base4: Investigation[] = Array.from({ length: 4 }, (_, idx) => ({
    id: String(idx),
    title: 'Item',
    subtitle: 'Sub',
    mediaType: 'Video',
    result: 'Likely Real',
    confidence: 90,
    dateLabel: 'Apr 24, 2025',
    timeLabel: '10:00 AM',
    createdAt: idx,
    saved: false,
    summary: 'S',
    findings: [],
    signals: [],
    sources: [],
  }));

  const stats30 = computeDashboardStats(base4, 'Last 30 days');
  assert.equal(stats30.totalInvestigations, 128);
  assert.equal(stats30.deepfakesDetected, 7);

  const withExtra: Investigation[] = [
    { ...base4[0], id: 'new', result: 'Manipulated' },
    ...base4,
  ];
  const statsUpdated = computeDashboardStats(withExtra, 'Last 30 days');
  assert.equal(statsUpdated.totalInvestigations, 129);
  assert.equal(statsUpdated.deepfakesDetected, 8);
});

test('parseAnalysisJson parses fenced JSON responses cleanly', () => {
  const raw = `\`\`\`json
  {
    "title": "Test Claim Verification",
    "subtitle": "Fact check summary",
    "mediaType": "Text",
    "result": "Likely Real",
    "confidence": 88.4,
    "summary": "Corroborated by primary sources.",
    "findings": ["Matched official archive"],
    "signals": [{"label": "Source Integrity", "status": "pass", "detail": "Verified"}],
    "sources": [{"title": "Official Record", "url": "https://example.org"}]
  }
  \`\`\``;
  const parsed = parseAnalysisJson(raw);
  assert.equal(parsed.title, 'Test Claim Verification');
  assert.equal(parsed.result, 'Likely Real');
  assert.equal(parsed.confidence, 88);
  assert.equal(parsed.sources.length, 1);
});

test('normalizeVerdict and computeDashboardStats handle REAL, UNREAL, and UNCERTAIN video verdicts', () => {
  assert.equal(normalizeVerdict('REAL'), 'REAL');
  assert.equal(normalizeVerdict('UNREAL'), 'UNREAL');
  assert.equal(normalizeVerdict('UNCERTAIN'), 'UNCERTAIN');

  const base5: Investigation[] = [
    {
      id: 'vid-unreal',
      title: 'AI Clip',
      subtitle: 'Synthetic',
      mediaType: 'Video',
      result: 'UNREAL',
      confidence: 89,
      dateLabel: 'Dec 13, 2026',
      timeLabel: '1:00 PM',
      createdAt: 5000,
      saved: false,
      summary: 'Synthetic artifacts found.',
      findings: [],
      signals: [],
      sources: [],
    },
    ...Array.from({ length: 4 }, (_, idx) => ({
      id: String(idx),
      title: 'Item',
      subtitle: 'Sub',
      mediaType: 'Video' as const,
      result: 'REAL' as const,
      confidence: 91,
      dateLabel: 'Dec 12, 2026',
      timeLabel: '10:00 AM',
      createdAt: idx,
      saved: false,
      summary: 'S',
      findings: [],
      signals: [],
      sources: [],
    })),
  ];

  const stats = computeDashboardStats(base5, 'Last 30 days');
  assert.equal(stats.totalInvestigations, 129);
  assert.equal(stats.deepfakesDetected, 8);
});

test('mergeUserProfile preserves legacy fields and fills missing nested defaults', () => {
  const legacyStored = {
    fullName: 'Alex Mercer',
    email: 'alex@example.com',
    initials: 'AM',
    notificationSettings: {
      emailAlerts: false,
    } as never,
  };

  const merged = mergeUserProfile(legacyStored, DEFAULT_USER_PROFILE);
  assert.equal(merged.fullName, 'Alex Mercer');
  assert.equal(merged.timezone, DEFAULT_USER_PROFILE.timezone);
  assert.equal(merged.notificationSettings.emailAlerts, false);
  assert.equal(
    merged.notificationSettings.investigationCompletion,
    DEFAULT_USER_PROFILE.notificationSettings.investigationCompletion
  );
  assert.equal(
    merged.securitySettings.twoFactorEnabled,
    DEFAULT_USER_PROFILE.securitySettings.twoFactorEnabled
  );
});

test('language catalog includes all 22 official Indian languages and world country languages within DB field bounds', () => {
  const scheduledIndian = [
    'Assamese', 'Bengali', 'Bodo', 'Dogri', 'Gujarati', 'Hindi',
    'Kannada', 'Kashmiri', 'Konkani', 'Maithili', 'Malayalam',
    'Manipuri', 'Marathi', 'Nepali', 'Odia', 'Punjabi', 'Sanskrit',
    'Santali', 'Sindhi', 'Tamil', 'Telugu', 'Urdu',
  ];
  for (const name of scheduledIndian) {
    assert.ok(
      INDIAN_LANGUAGES.some((opt) => opt.value.includes(name)),
      `Missing Indian language: ${name}`
    );
  }
  assert.ok(WORLD_COUNTRY_LANGUAGES.length >= 90);

  const uniqueValues = new Set(ALL_LANGUAGE_OPTIONS.map((opt) => opt.value));
  assert.equal(uniqueValues.size, ALL_LANGUAGE_OPTIONS.length);

  for (const opt of ALL_LANGUAGE_OPTIONS) {
    assert.ok(
      opt.value.length <= 60,
      `Language exceeds VARCHAR(60): ${opt.value} (${opt.value.length})`
    );
  }
  assert.equal(normalizeLanguageValue('English (US)'), 'English (United States)');
  assert.equal(normalizeLanguageValue('Tamil (தமிழ்)'), 'Tamil (தமிழ்)');
});
