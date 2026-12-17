import type { ActivityItem, Investigation, UserProfile } from '../types';

export const DEFAULT_USER_PROFILE: UserProfile = {
  fullName: 'Jordan Davis',
  email: 'jordan.davis@example.com',
  plan: 'Free Plan',
  initials: 'JD',
  timezone: '(GMT-5:00) Eastern Time (US & Canada)',
  language: 'English (United States)',
  notificationsEnabled: true,
  deepScanDefault: true,
  notificationSettings: {
    emailAlerts: true,
    investigationCompletion: true,
    investigationUpdates: true,
    misinformationAlerts: true,
    weeklyInsights: true,
    productUpdates: true,
    accountSecurityAlerts: true,
    tipsEducational: false,
    specialOffers: false,
    deliveryEmail: true,
    deliveryPush: true,
    deliverySms: false,
    frequency: 'Real-time (recommended)',
    quietHoursEnabled: true,
    quietStart: '10:00 PM',
    quietEnd: '7:00 AM',
    quietDays: ['Mon', 'Fri'],
  },
  securitySettings: {
    twoFactorEnabled: true,
    twoFactorMethod: 'authenticator',
    lastPasswordUpdateLabel: 'Jan 3, 2025 (42 days ago)',
  },
};

export const SEED_INVESTIGATIONS: Investigation[] = [
  {
    id: 'inv-1',
    title: 'Explosion in City Center',
    subtitle: 'Viral video claiming a recent attack.',
    mediaType: 'Video',
    result: 'Likely False',
    confidence: 95,
    dateLabel: 'Apr 25, 2025',
    timeLabel: '10:24 AM',
    createdAt: Date.now() - 5 * 60 * 60 * 1000,
    thumbnailUrl: '/src/assets/images/thumb_explosion_city_1796970618743.jpg',
    sourceUrl: 'https://social-example.org/watch/city-center-clip',
    saved: false,
    summary:
      'Reverse frame indexing traced this footage to an industrial warehouse fire in 2021, recut with synthesized siren audio and misattributed to a current event.',
    findings: [
      'Keyframes match archived news broadcast footage from November 2021.',
      'Audio spectrum analysis shows spliced emergency sirens added post-upload.',
      'No corroborating municipal alerts or wire reports exist for the claimed location and date.',
    ],
    signals: [
      {
        label: 'Temporal Provenance',
        status: 'alert',
        detail: 'Footage predates the claimed incident by over 3 years.',
      },
      {
        label: 'Audio Track Integrity',
        status: 'warning',
        detail: 'Abrupt noise-floor shift detected at 00:04s.',
      },
      {
        label: 'Official Corroboration',
        status: 'alert',
        detail: 'Zero matching incident logs from local authorities.',
      },
    ],
    sources: [
      {
        title: 'Reuters Fact Check — Misattributed Urban Fire Clip',
        url: 'https://www.reuters.com/fact-check/',
        reliability: 'High',
      },
      {
        title: 'Associated Press Visual Verification Archive',
        url: 'https://apnews.com/hub/ap-fact-check',
        reliability: 'High',
      },
    ],
  },
  {
    id: 'inv-2',
    title: 'Politician Speech Clip',
    subtitle: 'Analyzing for potential deepfake.',
    mediaType: 'Video',
    result: 'Manipulated',
    confidence: 91,
    dateLabel: 'Apr 24, 2025',
    timeLabel: '4:18 PM',
    createdAt: Date.now() - 26 * 60 * 60 * 1000,
    thumbnailUrl: '/src/assets/images/thumb_politician_speech_1796970618760.jpg',
    sourceUrl: 'https://video-example.org/press-briefing-excerpt',
    saved: true,
    summary:
      'Facial landmark tracking and phoneme-viseme alignment reveal neural lip-sync reenactment over an authentic press podium broadcast.',
    findings: [
      'Lower-jaw edge blending shows temporal flickering across frames 142–298.',
      'Voiceprint cadence exhibits synthetic prosody spikes inconsistent with the original C-SPAN recording.',
      'Original unedited speech transcript omits the controversial statement.',
    ],
    signals: [
      {
        label: 'Facial Landmark Sync',
        status: 'alert',
        detail: 'Lip-to-phoneme drift detected on plosive consonants.',
      },
      {
        label: 'Voice Synthesis Check',
        status: 'alert',
        detail: 'High-frequency vocoder artifacts above 7.4 kHz.',
      },
      {
        label: 'Broadcast Origin',
        status: 'pass',
        detail: 'Base podium frame traced to verified public press event.',
      },
    ],
    sources: [
      {
        title: 'C-SPAN Official Press Briefing Transcript',
        url: 'https://www.c-span.org/',
        reliability: 'High',
      },
      {
        title: 'Media Forensics Consortium — Lip-Sync Detection Benchmark',
        url: 'https://www.nist.gov/itl/iad/mig',
        reliability: 'High',
      },
    ],
  },
  {
    id: 'inv-3',
    title: 'Hurricane Satellite Image',
    subtitle: 'Verifying authenticity of satellite photo.',
    mediaType: 'Image',
    result: 'Likely Real',
    confidence: 97,
    dateLabel: 'Apr 24, 2025',
    timeLabel: '11:03 AM',
    createdAt: Date.now() - 31 * 60 * 60 * 1000,
    thumbnailUrl: '/src/assets/images/thumb_hurricane_satellite_1796970619130.jpg',
    sourceUrl: 'https://www.nhc.noaa.gov/',
    saved: false,
    summary:
      'Orbital cloud bands, eye-wall geometry, and sensor noise patterns align directly with NOAA GOES-East infrared telemetry.',
    findings: [
      'Cloud spiral structure matches GOES-East geostationary capture timestamps.',
      'Error Level Analysis (ELA) shows uniform compression with zero localized splicing.',
      'Cross-referenced with National Hurricane Center advisory bulletins.',
    ],
    signals: [
      {
        label: 'Sensor Noise Fingerprint',
        status: 'pass',
        detail: 'Uniform meteorological sensor grain across full frame.',
      },
      {
        label: 'EXIF & Telemetry Match',
        status: 'pass',
        detail: 'Timestamp and coordinates verified against NOAA feed.',
      },
      {
        label: 'Clone / Splice Artifacts',
        status: 'pass',
        detail: 'No generative fill or clone-stamp signatures found.',
      },
    ],
    sources: [
      {
        title: 'NOAA National Hurricane Center Satellite Imagery',
        url: 'https://www.nhc.noaa.gov/',
        reliability: 'High',
      },
    ],
  },
  {
    id: 'inv-4',
    title: 'Viral Social Media Claim',
    subtitle: 'Fact-checking circulating statement.',
    mediaType: 'Text',
    result: 'Uncertain',
    confidence: 64,
    dateLabel: 'Apr 23, 2025',
    timeLabel: '2:17 PM',
    createdAt: Date.now() - 52 * 60 * 60 * 1000,
    thumbnailUrl: '/src/assets/images/thumb_social_claim_1796970618841.jpg',
    sourceUrl: 'https://news-example.org/viral-statement-thread',
    saved: true,
    summary:
      'The circulating quote mixes an accurate regulatory announcement with unverified numerical projections that have not yet been published in official filings.',
    findings: [
      'Core policy announcement confirmed via agency press release.',
      'Secondary percentage figures lack primary documentation or cited datasets.',
      'Multiple outlets are awaiting official clarification.',
    ],
    signals: [
      {
        label: 'Primary Citation Check',
        status: 'warning',
        detail: 'Partial confirmation; statistical figure unverified.',
      },
      {
        label: 'Bot Amplification Risk',
        status: 'warning',
        detail: 'Moderate repost velocity across unverified accounts.',
      },
      {
        label: 'Context Alignment',
        status: 'pass',
        detail: 'Quote attribution matches speaker identity.',
      },
    ],
    sources: [
      {
        title: 'PolitiFact Verification Index',
        url: 'https://www.politifact.com/',
        reliability: 'High',
      },
    ],
  },
];

export const SEED_ACTIVITIES: ActivityItem[] = [
  {
    id: 'act-1',
    kind: 'completed',
    title: 'Investigation completed',
    subtitle: 'Hurricane Satellite Image',
    timeAgo: '12 minutes ago',
    timestamp: Date.now() - 12 * 60 * 1000,
    investigationId: 'inv-3',
  },
  {
    id: 'act-2',
    kind: 'deepfake',
    title: 'Potential deepfake detected',
    subtitle: 'Politician Speech Clip',
    timeAgo: '2 hours ago',
    timestamp: Date.now() - 2 * 60 * 60 * 1000,
    investigationId: 'inv-2',
  },
  {
    id: 'act-3',
    kind: 'uploaded',
    title: 'Media uploaded',
    subtitle: 'Explosion in City Center',
    timeAgo: '5 hours ago',
    timestamp: Date.now() - 5 * 60 * 60 * 1000,
    investigationId: 'inv-1',
  },
  {
    id: 'act-4',
    kind: 'saved',
    title: 'Report saved',
    subtitle: 'Social Media Claim Analysis',
    timeAgo: '1 day ago',
    timestamp: Date.now() - 24 * 60 * 60 * 1000,
    investigationId: 'inv-4',
  },
  {
    id: 'act-5',
    kind: 'settings',
    title: 'Settings updated',
    subtitle: 'Notification preferences',
    timeAgo: '2 days ago',
    timestamp: Date.now() - 48 * 60 * 60 * 1000,
  },
];
