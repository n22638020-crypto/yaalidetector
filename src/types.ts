export type ScreenView = 'auth' | 'account-ready' | 'workspace';

export type WorkspaceTab =
  | 'home'
  | 'investigations'
  | 'history'
  | 'reports'
  | 'settings';

export type SettingsTab = 'account' | 'notifications' | 'security' | 'subscription';

export type VerdictType =
  | 'REAL'
  | 'UNREAL'
  | 'UNCERTAIN'
  | 'Likely False'
  | 'Manipulated'
  | 'Likely Real'
  | 'Uncertain';

export type MediaType = 'Video' | 'Image' | 'Text' | 'Audio';

export type StatsTimeframe = 'Last 7 days' | 'Last 30 days' | 'All time';

export interface NotificationSettings {
  emailAlerts: boolean;
  investigationCompletion: boolean;
  investigationUpdates: boolean;
  misinformationAlerts: boolean;
  weeklyInsights: boolean;
  productUpdates: boolean;
  accountSecurityAlerts: boolean;
  tipsEducational: boolean;
  specialOffers: boolean;
  deliveryEmail: boolean;
  deliveryPush: boolean;
  deliverySms: boolean;
  frequency: 'Real-time (recommended)' | 'Hourly digest' | 'Daily summary';
  quietHoursEnabled: boolean;
  quietStart: string;
  quietEnd: string;
  quietDays: string[];
}

export interface SecuritySettings {
  twoFactorEnabled: boolean;
  twoFactorMethod: 'authenticator' | 'sms';
  lastPasswordUpdateLabel: string;
}

export interface UserProfile {
  id?: string;
  role?: 'USER' | 'ANALYST' | 'ADMIN';
  fullName: string;
  email: string;
  plan: 'Free Plan' | 'Pro Analyst' | 'Enterprise Team';
  initials: string;
  photoUrl?: string;
  timezone: string;
  language: string;
  notificationsEnabled: boolean;
  deepScanDefault: boolean;
  notificationSettings: NotificationSettings;
  securitySettings: SecuritySettings;
}

export interface SourceReference {
  title: string;
  url: string;
  reliability?: string;
}

export interface ForensicSignal {
  label: string;
  status: 'pass' | 'warning' | 'alert';
  detail: string;
}

export interface AgentTraceEntry {
  agentName: string;
  executionOrder: number;
  status: string;
  latencyMs: number;
}

export interface AgentSummaryEntry {
  agentName: string;
  label: string;
  summary: string;
}

export interface VideoMetadata {
  isVideoSubmission?: boolean;
  isYouTube?: boolean;
  urlValid?: boolean;
  videoId?: string;
  canonicalUrl?: string;
  accessible?: boolean;
  accessStatus?: string;
  accessReason?: string;
  title?: string;
  channelName?: string;
  channelUrl?: string;
  durationSeconds?: number | null;
  durationLabel?: string;
  publishedAt?: string;
  thumbnailUrl?: string;
  providerName?: string;
  metadataSources?: string[];
  framesExtractedCount?: number;
  audioAccessible?: boolean;
  ingestionMethod?: string;
  accessLimitations?: string[];
}

export interface VideoMetricScores {
  visualAuthenticity?: number;
  audioAuthenticity?: number;
  avConsistency?: number;
  aiLikelihood?: number;
}

export interface ExtractedFrameForensic {
  frameIndex: number;
  label: string;
  timestampSeconds?: number | null;
  timestampLabel?: string;
  imageUrl: string;
  source?: string;
  status: 'authentic' | 'suspicious' | 'synthetic' | 'inspected';
  region?: string;
  observation?: string;
}

export interface VideoForensicDetails {
  visual?: {
    inspected: boolean;
    mediaStyle: string;
    score?: number | null;
    facialAndMotionNotes?: string;
    renderingAndLightingNotes?: string;
    inconsistenciesDetected?: string[];
  };
  aiDetection?: {
    inspected: boolean;
    classificationCategory: string;
    manipulationClassification: string;
    aiLikelihoodScore?: number | null;
    nonAiIndicators?: string[];
    distinctionExplanation?: string;
  };
  audio?: {
    inspected: boolean;
    speechPresent: boolean;
    voiceClassification: string;
    score?: number | null;
    syntheticVoiceIndicators?: string[];
  };
  avConsistency?: {
    inspected: boolean;
    syncAssessment: string;
    score?: number | null;
    lipSyncNotes?: string;
    temporalConsistencyNotes?: string;
    mismatchesDetected?: string[];
  };
}

export interface Investigation {
  id: string;
  requestId?: string;
  title: string;
  subtitle: string;
  mediaType: MediaType;
  result: VerdictType;
  confidence: number;
  dateLabel: string;
  timeLabel: string;
  createdAt: number;
  thumbnailUrl?: string;
  videoPreviewUrl?: string;
  sourceUrl?: string;
  fileName?: string;
  saved: boolean;
  summary: string;
  findings: string[];
  signals: ForensicSignal[];
  sources: SourceReference[];
  uncertaintyNotes?: string;
  confidenceExplanation?: string;
  visualFindings?: string[];
  audioFindings?: string[];
  aiIndicators?: string[];
  supportingEvidence?: string[];
  contradictingEvidence?: string[];
  agentSummaries?: AgentSummaryEntry[];
  limitations?: string[];
  finalExplanation?: string;
  videoMetadata?: VideoMetadata;
  metricScores?: VideoMetricScores;
  extractedFrames?: ExtractedFrameForensic[];
  forensicDetails?: VideoForensicDetails;
  agentTrace?: AgentTraceEntry[];
}

export interface ActivityItem {
  id: string;
  kind: 'completed' | 'deepfake' | 'uploaded' | 'saved' | 'settings';
  title: string;
  subtitle: string;
  timeAgo: string;
  timestamp: number;
  investigationId?: string;
}

export interface AnalysisResponsePayload {
  title: string;
  subtitle: string;
  mediaType: MediaType;
  result: VerdictType;
  confidence: number;
  summary: string;
  findings: string[];
  signals: ForensicSignal[];
  sources: SourceReference[];
  uncertaintyNotes?: string;
  confidenceExplanation?: string;
  visualFindings?: string[];
  audioFindings?: string[];
  aiIndicators?: string[];
  supportingEvidence?: string[];
  contradictingEvidence?: string[];
  agentSummaries?: AgentSummaryEntry[];
  limitations?: string[];
  finalExplanation?: string;
  videoMetadata?: VideoMetadata;
  metricScores?: VideoMetricScores;
  extractedFrames?: ExtractedFrameForensic[];
  forensicDetails?: VideoForensicDetails;
  agentTrace?: AgentTraceEntry[];
}
