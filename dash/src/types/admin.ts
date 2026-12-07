export type PageMeta = {
  page: number;
  pageSize: number;
  total: number;
  requestId: string;
};

export type Paged<T> = { items: T[]; meta: PageMeta };

export type AdminProfile = {
  id: string;
  email: string;
  displayName: string | null;
  status: string;
  lastLoginAt: string | null;
  createdAt: string;
};

export type OverviewTotals = {
  users: number;
  activeUsers: number;
  workspaces: number;
  applications: number;
  storeApps: number;
  reviews: number;
  reviews24h: number;
  pendingTasks: number;
  runningTasks: number;
  failedTasks24h: number;
  pendingNotifications: number;
  failedNotifications24h: number;
  invalidConnections: number;
  lastSyncedAt: string | null;
};

export type Overview = { asOf: string; totals: OverviewTotals };

export type AdminUser = {
  id: string;
  email: string;
  displayName: string | null;
  status: string;
  workspaceCount: number;
  emailVerifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AdminWorkspace = {
  id: string;
  name: string;
  status: string;
  owner: { id: string | null; email: string | null; displayName: string | null } | null;
  applicationCount: number;
  reviewCount: number;
  memberCount: number;
  createdAt: string;
  updatedAt: string;
};

export type AdminApplication = {
  id: string;
  name: string;
  iconUrl: string | null;
  bundleId: string | null;
  packageName: string | null;
  status: string;
  workspace: { id: string; name: string } | null;
  storeApps: Array<{ id: string; storeType: string; externalAppId: string; status: string }>;
  reviewCount: number;
  averageRating: number | null;
  createdAt: string;
};

export type TaskStatus = 'pending' | 'running' | 'succeeded' | 'failed' | 'cancelled';

export type TaskAttempt = {
  attemptNo: number;
  status: string;
  startedAt: string | null;
  finishedAt: string | null;
  durationMs: number | null;
  fetchedCount: number;
  insertedCount: number;
  updatedCount: number;
  errorCode: string | null;
  errorMessage: string | null;
};

export type AdminTask = {
  id: string;
  taskType: string;
  status: TaskStatus;
  priority: number;
  attempts: number;
  maxAttempts: number;
  scheduledAt: string;
  nextRetryAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  lockedUntil: string | null;
  fetchedCount: number;
  insertedCount: number;
  updatedCount: number;
  errorCode: string | null;
  errorMessage: string | null;
  workspace: { id: string; name: string } | null;
  application: { id: string; name: string } | null;
  storeApp: { id: string; storeType: string; externalAppId: string } | null;
  createdAt: string;
  updatedAt: string;
};

export type AdminTaskDetail = AdminTask & { attempts: TaskAttempt[] };

export type IntegrationSummary = {
  storeType: string;
  label: string;
  connections: number;
  active: number;
  invalid: number;
  storeApps: number;
};

export type RangeDays = 7 | 30 | 90;

export type ContentStats = {
  asOf: string;
  days: number;
  totals: {
    reviews: number;
    lowRating: number;
    lowRatingRatio: number;
    averageRating: number;
    reviewsInRange: number;
    applications: number;
    storeApps: number;
    workspaces: number;
    reviews24h: number;
  };
  ratingDistribution: Array<{ rating: number; count: number; ratio: number }>;
  byStore: Array<{ storeType: string; label: string; reviews: number; lowRating: number; averageRating: number }>;
  byCountry: Array<{ countryCode: string; reviews: number; lowRating: number }>;
  trend: Array<{ bucket: string; reviews: number; lowRating: number }>;
  byStatus: Array<{ status: string; count: number }>;
};

export type SyncHealth = {
  asOf: string;
  connections: {
    total: number;
    active: number;
    invalid: number;
    byStatus: Array<{ status: string; count: number }>;
    byStore: IntegrationSummary[];
  };
  syncConfigs: {
    total: number;
    enabled: number;
    neverSynced: number;
    syncedLast24h: number;
    staleOver7d: number;
    lastSyncedAt: string | null;
  };
  failedTasks24h: number;
  topErrors: Array<{ errorCode: string; count: number; lastAt: string | null }>;
};

export type NotificationStats = {
  asOf: string;
  days: number;
  totals: { total: number; sent: number; failed: number; pending: number };
  byStatus: Array<{ status: string; count: number }>;
  byChannel: Array<{ channelType: string; total: number; sent: number; failed: number; pending: number }>;
  topErrors: Array<{ errorCode: string; count: number; lastAt: string | null }>;
  recentFailures: Array<{
    id: string;
    status: string;
    attempts: number;
    maxAttempts: number;
    errorCode: string;
    nextRetryAt: string | null;
    createdAt: string;
    updatedAt: string;
  }>;
};

export type OutboxStatus = 'pending' | 'running' | 'sent' | 'failed' | 'cancelled';

export type SystemHealth = {
  asOf: string;
  database: { ok: boolean; latencyMs: number };
  queue: { pendingTasks: number; stuckTasks: number; failedTasks24h: number };
  notifications: { pending: number; failed24h: number };
  sync: { lastSyncedAt: string | null; enabledConfigs: number };
  process: { uptimeSeconds: number; memoryRssMb: number; nodeVersion: string };
};

export type AuditLog = {
  id: string;
  actorType: 'admin' | 'user' | 'system';
  actor: { id: string | null; email: string | null; displayName: string | null } | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  beforeSummary: unknown;
  afterSummary: unknown;
  ip: string | null;
  createdAt: string;
};
