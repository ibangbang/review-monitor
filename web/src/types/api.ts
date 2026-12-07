export type ApiMeta = { requestId?: string; page?: number; pageSize?: number; total?: number };

export type Paginated<T> = { items: T[]; meta: ApiMeta };

export type PublicUser = {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
};

export type WorkspaceSummary = {
  publicId: string;
  name: string;
  role: 'owner' | 'admin' | 'member';
  joinedAt: string;
  createdAt?: string;
};

export type MeResponse = {
  user: PublicUser;
  workspaces: WorkspaceSummary[];
};

export type StoreType = 'apple' | 'google' | 'huawei' | 'xiaomi' | 'oppo' | 'vivo' | 'mock';

export type StoreConnection = {
  id: string;
  storeType: StoreType;
  name: string;
  status: 'active' | 'invalid' | 'disabled';
  lastValidatedAt: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  storeAppCount: number;
  createdAt: string;
  updatedAt?: string;
};

export type SyncConfig = {
  enabled: boolean;
  intervalMinutes: number;
  nextSyncAt: string | null;
  lastStartedAt: string | null;
  lastSyncedAt: string | null;
  lastErrorAt: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
};

export type PublicStoreApp = {
  id: string;
  applicationId: string;
  application?: { id: string; name: string; iconUrl: string | null } | null;
  storeType: StoreType;
  externalAppId: string;
  countryCode: string;
  storeUrl: string | null;
  displayName: string | null;
  iconUrl: string | null;
  status: 'active' | 'paused' | 'disabled';
  /** 商店公开页展示的评分与评分人数（由 cloudworker 采集 App Store / Play 页面得到） */
  officialRating: number | null;
  officialRatingCount: number | null;
  officialRatingUpdatedAt: string | null;
  connection: { id: string; name: string; status: string } | null;
  sync: SyncConfig | null;
  reviewCount?: number;
  lastReviewAt?: string | null;
};

/** 应用在一个商店的上架配置：一个应用可以有多个商店，各自配置 ID / 商店页 / 商店里的应用名。 */
export type ApplicationStore = {
  id: string;
  storeType: StoreType;
  externalAppId: string;
  displayName: string | null;
  storeUrl: string | null;
  status: 'active' | 'disabled';
  createdAt: string;
  updatedAt: string;
};

export type PublicApplication = {
  id: string;
  name: string;
  iconUrl: string | null;
  bundleId: string | null;
  packageName: string | null;
  /** 该应用已配置的商店（一个应用可以有多个）。 */
  stores: ApplicationStore[];
  description: string | null;
  status: 'active' | 'archived';
  createdAt: string;
  storeAppCount: number;
  enabledStoreAppCount: number;
  lastSyncedAt: string | null;
  reviewCount: number;
  newReviews7d: number;
  /** 本地已采集评论的平均分 */
  averageRating: number | null;
  /** 商店官方评分（多商店按评分人数加权） */
  officialRating: number | null;
  officialRatingCount: number | null;
  storeApps?: PublicStoreApp[];
};

export type ReviewStatus = 'unprocessed' | 'processing' | 'resolved' | 'ignored';

export type Review = {
  id: string;
  rating: number;
  title: string | null;
  contentExcerpt?: string;
  content?: string;
  authorName: string | null;
  countryCode: string | null;
  languageCode: string | null;
  appVersion: string | null;
  device: string | null;
  osVersion: string | null;
  sourceCreatedAt: string;
  sourceUpdatedAt: string | null;
  firstSeenAt: string;
  lastSyncedAt: string;
  developerReply: string | null;
  developerReplyAt: string | null;
  internalStatus: ReviewStatus;
  storeType: StoreType;
  externalReviewId: string;
  application: { id: string; name: string; iconUrl: string | null };
  storeApp: { id: string; externalAppId: string; storeUrl: string | null; displayName: string | null };
  /** 分析结果：未分析时为 null / 空数组。 */
  sentiment: ReviewSentiment | null;
  sentimentScore: number | null;
  topics: ReviewTopic[];
};

export type ReviewSentiment = 'positive' | 'neutral' | 'negative';

export type ReviewTopic =
  | 'bugs'
  | 'performance'
  | 'ui'
  | 'features'
  | 'pricing'
  | 'ads'
  | 'support'
  | 'account'
  | 'content'
  | 'other';

export type SentimentAnalytics = {
  asOf: string;
  range: { from: string; to: string };
  scope: { applicationId: string | null };
  totals: {
    total: number;
    analyzed: number;
    unanalyzed: number;
    positive: number;
    neutral: number;
    negative: number;
    positiveRatio: number | null;
    neutralRatio: number | null;
    negativeRatio: number | null;
  };
  buckets: { sentiment: ReviewSentiment; reviewCount: number; ratio: number | null }[];
  topics: { topic: ReviewTopic; count: number; negativeCount: number }[];
};

export type ReviewEvent = {
  id: string;
  eventType: string;
  oldValues: Record<string, unknown> | null;
  newValues: Record<string, unknown> | null;
  source: string;
  createdAt: string;
};

export type ReviewNote = {
  id: string;
  content: string;
  author: { id: string | null; displayName: string | null };
  createdAt: string;
};

export type ReviewDetail = Review & {
  content: string;
  events: ReviewEvent[];
  notes: ReviewNote[];
};

export type ChannelType = 'telegram' | 'webhook' | 'feishu';

export type NotificationChannel = {
  id: string;
  channelType: ChannelType;
  name: string;
  enabled: boolean;
  configPreview: Record<string, unknown>;
  lastTestedAt: string | null;
  createdAt: string;
};

export type NotificationRule = {
  id: string;
  name: string;
  eventType: string;
  minRating: number | null;
  maxRating: number | null;
  applicationIds: string[] | null;
  channelIds: string[] | null;
  windowMinutes: number | null;
  thresholdCount: number | null;
  enabled: boolean;
  createdAt: string;
};

export type NotificationHistoryItem = {
  id: string;
  eventType: string;
  status: 'pending' | 'running' | 'sent' | 'failed' | 'cancelled';
  attempts: number;
  maxAttempts: number;
  nextRetryAt: string | null;
  sentAt: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  payload: Record<string, unknown>;
  channel: { id: string; name: string; channelType: string } | null;
  createdAt: string;
};

export type AnalyticsOverview = {
  asOf: string;
  range: { from: string; to: string };
  scope: { applicationId: string | null };
  totals: {
    reviewCount: number;
    previousReviewCount: number;
    changePercent: number | null;
    lowRatingCount: number;
    /** 评论数为 0 时为 null（后端不算比例） */
    lowRatingRatio: number | null;
    averageRating: number | null;
    pendingCount: number;
    applicationCount: number;
    storeAppCount: number;
    lastSyncedAt: string | null;
  };
};

export type TrendPoint = {
  bucket: string;
  reviewCount: number;
  averageRating: number | null;
  lowRatingCount: number;
};

export type DistributionBucket = {
  rating: number;
  reviewCount: number;
  /** 分布总数为 0 时为 null */
  ratio: number | null;
};

export type ApplicationComparison = {
  id: string;
  name: string;
  iconUrl: string | null;
  reviewCount: number;
  averageRating: number | null;
  lowRatingCount: number;
};

export type SyncHealthItem = {
  id: string;
  storeType: StoreType;
  externalAppId: string;
  status: string;
  application: { id: string; name: string };
  syncEnabled: boolean;
  intervalMinutes: number;
  lastSyncedAt: string | null;
  lastStartedAt: string | null;
  lastErrorAt: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  lastTaskStatus: string | null;
  lastTaskFinishedAt: string | null;
  freshnessMinutes: number | null;
  state: 'healthy' | 'delayed' | 'stale' | 'failing' | 'paused' | 'never';
};
