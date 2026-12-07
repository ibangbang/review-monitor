import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

export const users = sqliteTable(
  'users',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    publicId: text('public_id').notNull(),
    email: text('email').notNull(),
    passwordHash: text('password_hash').notNull(),
    displayName: text('display_name').notNull(),
    status: text('status').notNull().default('active'),
    emailVerifiedAt: text('email_verified_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uk_users_public_id').on(table.publicId),
    uniqueIndex('uk_users_email').on(table.email),
  ],
);

export const userSessions = sqliteTable(
  'user_sessions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id').notNull(),
    tokenHash: text('token_hash').notNull(),
    expiresAt: text('expires_at').notNull(),
    revokedAt: text('revoked_at'),
    replacedByTokenHash: text('replaced_by_token_hash'),
    ip: text('ip'),
    userAgent: text('user_agent'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('uk_user_sessions_token_hash').on(table.tokenHash),
    index('idx_user_sessions_user_id').on(table.userId),
  ],
);

export const workspaces = sqliteTable(
  'workspaces',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    publicId: text('public_id').notNull(),
    name: text('name').notNull(),
    ownerUserId: integer('owner_user_id').notNull(),
    status: text('status').notNull().default('active'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uk_workspaces_public_id').on(table.publicId),
    index('idx_workspaces_owner_user_id').on(table.ownerUserId),
  ],
);

export const workspaceMembers = sqliteTable(
  'workspace_members',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    workspaceId: integer('workspace_id').notNull(),
    userId: integer('user_id').notNull(),
    role: text('role').notNull().default('owner'),
    status: text('status').notNull().default('active'),
    joinedAt: text('joined_at').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('uk_workspace_members_workspace_user').on(table.workspaceId, table.userId),
    index('idx_workspace_members_user_id').on(table.userId),
  ],
);

export const adminUsers = sqliteTable(
  'admin_users',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    publicId: text('public_id').notNull(),
    email: text('email').notNull(),
    passwordHash: text('password_hash').notNull(),
    displayName: text('display_name').notNull(),
    status: text('status').notNull().default('active'),
    lastLoginAt: text('last_login_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uk_admin_users_public_id').on(table.publicId),
    uniqueIndex('uk_admin_users_email').on(table.email),
  ],
);

export const adminSessions = sqliteTable(
  'admin_sessions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    adminUserId: integer('admin_user_id').notNull(),
    tokenHash: text('token_hash').notNull(),
    expiresAt: text('expires_at').notNull(),
    revokedAt: text('revoked_at'),
    ip: text('ip'),
    userAgent: text('user_agent'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('uk_admin_sessions_token_hash').on(table.tokenHash),
    index('idx_admin_sessions_admin_user_id').on(table.adminUserId),
  ],
);

export const auditLogs = sqliteTable(
  'audit_logs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    adminUserId: integer('admin_user_id'),
    actorUserId: integer('actor_user_id'),
    actorType: text('actor_type').notNull(),
    action: text('action').notNull(),
    resourceType: text('resource_type'),
    resourceId: text('resource_id'),
    beforeSummary: text('before_summary'),
    afterSummary: text('after_summary'),
    ip: text('ip'),
    userAgent: text('user_agent'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_audit_logs_actor_created').on(table.actorType, table.createdAt),
    index('idx_audit_logs_resource_created').on(
      table.resourceType,
      table.resourceId,
      table.createdAt,
    ),
  ],
);

export const storeConnections = sqliteTable(
  'store_connections',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    publicId: text('public_id').notNull(),
    workspaceId: integer('workspace_id').notNull(),
    storeType: text('store_type').notNull(),
    name: text('name').notNull(),
    credentialCiphertext: text('credential_ciphertext').notNull(),
    credentialKeyVersion: integer('credential_key_version').notNull().default(1),
    credentialFingerprint: text('credential_fingerprint').notNull(),
    status: text('status').notNull().default('active'),
    lastValidatedAt: text('last_validated_at'),
    lastErrorCode: text('last_error_code'),
    lastErrorMessage: text('last_error_message'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uk_store_connections_public_id').on(table.publicId),
    index('idx_store_connections_workspace_store_status').on(
      table.workspaceId,
      table.storeType,
      table.status,
    ),
  ],
);

export const applications = sqliteTable(
  'applications',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    publicId: text('public_id').notNull(),
    workspaceId: integer('workspace_id').notNull(),
    name: text('name').notNull(),
    iconUrl: text('icon_url'),
    bundleId: text('bundle_id'),
    packageName: text('package_name'),
    description: text('description'),
    status: text('status').notNull().default('active'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uk_applications_public_id').on(table.publicId),
    index('idx_applications_workspace_status').on(table.workspaceId, table.status),
  ],
);

export const applicationStores = sqliteTable(
  'application_stores',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    publicId: text('public_id').notNull(),
    workspaceId: integer('workspace_id').notNull(),
    applicationId: integer('application_id').notNull(),
    storeType: text('store_type').notNull(),
    externalAppId: text('external_app_id').notNull().default(''),
    displayName: text('display_name'),
    storeUrl: text('store_url'),
    iconUrl: text('icon_url'),
    status: text('status').notNull().default('active'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uk_application_stores_public_id').on(table.publicId),
    uniqueIndex('uk_application_stores_app_store').on(table.applicationId, table.storeType),
    index('idx_application_stores_workspace_store').on(table.workspaceId, table.storeType),
  ],
);

export const storeApps = sqliteTable(
  'store_apps',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    publicId: text('public_id').notNull(),
    workspaceId: integer('workspace_id').notNull(),
    applicationId: integer('application_id').notNull(),
    storeConnectionId: integer('store_connection_id'),
    storeType: text('store_type').notNull(),
    externalAppId: text('external_app_id').notNull(),
    countryCode: text('country_code').notNull().default('US'),
    storeUrl: text('store_url'),
    displayName: text('display_name'),
    iconUrl: text('icon_url'),
    status: text('status').notNull().default('active'),
    officialRating: real('official_rating'),
    officialRatingCount: integer('official_rating_count'),
    officialRatingUpdatedAt: text('official_rating_updated_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uk_store_apps_public_id').on(table.publicId),
    uniqueIndex('uk_store_apps_connection_ext').on(
      table.storeType,
      table.storeConnectionId,
      table.externalAppId,
      table.countryCode,
    ),
    uniqueIndex('uk_store_apps_app_store').on(table.applicationId, table.storeType),
    index('idx_store_apps_workspace_application').on(table.workspaceId, table.applicationId),
    index('idx_store_apps_workspace_store').on(table.workspaceId, table.storeType),
  ],
);

export const storeSyncConfigs = sqliteTable(
  'store_sync_configs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    workspaceId: integer('workspace_id').notNull(),
    storeAppId: integer('store_app_id').notNull(),
    enabled: integer('enabled').notNull().default(1),
    intervalMinutes: integer('interval_minutes').notNull().default(15),
    nextSyncAt: text('next_sync_at'),
    lastStartedAt: text('last_started_at'),
    lastSyncedAt: text('last_synced_at'),
    lastErrorAt: text('last_error_at'),
    lastErrorCode: text('last_error_code'),
    lastErrorMessage: text('last_error_message'),
    cursor: text('cursor'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uk_store_sync_configs_store_app').on(table.storeAppId),
    index('idx_store_sync_configs_enabled_next').on(table.enabled, table.nextSyncAt),
    index('idx_store_sync_configs_workspace_enabled').on(table.workspaceId, table.enabled),
  ],
);

export const reviews = sqliteTable(
  'reviews',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    publicId: text('public_id').notNull(),
    workspaceId: integer('workspace_id').notNull(),
    applicationId: integer('application_id').notNull(),
    storeAppId: integer('store_app_id').notNull(),
    storeType: text('store_type').notNull(),
    externalReviewId: text('external_review_id').notNull(),
    rating: integer('rating').notNull(),
    title: text('title'),
    content: text('content'),
    authorName: text('author_name'),
    countryCode: text('country_code'),
    languageCode: text('language_code'),
    appVersion: text('app_version'),
    device: text('device'),
    osVersion: text('os_version'),
    sourceCreatedAt: text('source_created_at').notNull(),
    sourceUpdatedAt: text('source_updated_at'),
    developerReply: text('developer_reply'),
    developerReplyAt: text('developer_reply_at'),
    internalStatus: text('internal_status').notNull().default('unprocessed'),
    /** positive|neutral|negative，由 src/analysis 写入；NULL 表示尚未分析。 */
    sentiment: text('sentiment'),
    sentimentScore: real('sentiment_score'),
    /** JSON 数组，元素取自 REVIEW_TOPICS。 */
    topics: text('topics'),
    analysisVersion: text('analysis_version'),
    analyzedAt: text('analyzed_at'),
    rawData: text('raw_data'),
    firstSeenAt: text('first_seen_at').notNull(),
    lastSyncedAt: text('last_synced_at').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uk_reviews_public_id').on(table.publicId),
    uniqueIndex('uk_reviews_app_store_ext').on(
      table.applicationId,
      table.storeType,
      table.externalReviewId,
    ),
    uniqueIndex('uk_reviews_store_app_ext').on(table.storeAppId, table.externalReviewId),
    index('idx_reviews_workspace_created').on(table.workspaceId, table.sourceCreatedAt),
    index('idx_reviews_workspace_status_created').on(
      table.workspaceId,
      table.internalStatus,
      table.sourceCreatedAt,
    ),
    index('idx_reviews_workspace_rating_created').on(
      table.workspaceId,
      table.rating,
      table.sourceCreatedAt,
    ),
    index('idx_reviews_workspace_app_created').on(
      table.workspaceId,
      table.applicationId,
      table.sourceCreatedAt,
    ),
    index('idx_reviews_store_app_created').on(table.storeAppId, table.sourceCreatedAt),
  ],
);

export const reviewEvents = sqliteTable(
  'review_events',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    publicId: text('public_id').notNull(),
    workspaceId: integer('workspace_id').notNull(),
    reviewId: integer('review_id').notNull(),
    eventType: text('event_type').notNull(),
    oldValues: text('old_values'),
    newValues: text('new_values'),
    source: text('source').notNull().default('worker'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('uk_review_events_public_id').on(table.publicId),
    index('idx_review_events_workspace_review_created').on(
      table.workspaceId,
      table.reviewId,
      table.createdAt,
    ),
  ],
);

export const reviewNotes = sqliteTable(
  'review_notes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    publicId: text('public_id').notNull(),
    workspaceId: integer('workspace_id').notNull(),
    reviewId: integer('review_id').notNull(),
    userId: integer('user_id').notNull(),
    content: text('content').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uk_review_notes_public_id').on(table.publicId),
    index('idx_review_notes_workspace_review_created').on(
      table.workspaceId,
      table.reviewId,
      table.createdAt,
    ),
  ],
);

export const reviewTasks = sqliteTable(
  'review_tasks',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    publicId: text('public_id').notNull(),
    workspaceId: integer('workspace_id').notNull(),
    storeAppId: integer('store_app_id').notNull(),
    taskType: text('task_type').notNull().default('sync_reviews'),
    status: text('status').notNull().default('pending'),
    priority: integer('priority').notNull().default(0),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(5),
    scheduledAt: text('scheduled_at').notNull(),
    nextRetryAt: text('next_retry_at'),
    startedAt: text('started_at'),
    finishedAt: text('finished_at'),
    lockedUntil: text('locked_until'),
    workerRequestId: text('worker_request_id'),
    fetchedCount: integer('fetched_count').notNull().default(0),
    insertedCount: integer('inserted_count').notNull().default(0),
    updatedCount: integer('updated_count').notNull().default(0),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uk_review_tasks_public_id').on(table.publicId),
    index('idx_review_tasks_status_scheduled').on(table.status, table.scheduledAt),
    index('idx_review_tasks_status_retry').on(table.status, table.nextRetryAt),
    index('idx_review_tasks_status_locked').on(table.status, table.lockedUntil),
    index('idx_review_tasks_workspace_created').on(table.workspaceId, table.createdAt),
    index('idx_review_tasks_store_app_created').on(table.storeAppId, table.createdAt),
  ],
);

export const reviewTaskAttempts = sqliteTable(
  'review_task_attempts',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    taskId: integer('task_id').notNull(),
    attemptNo: integer('attempt_no').notNull(),
    functionRequestId: text('function_request_id'),
    status: text('status').notNull(),
    startedAt: text('started_at').notNull(),
    finishedAt: text('finished_at'),
    durationMs: integer('duration_ms'),
    fetchedCount: integer('fetched_count').notNull().default(0),
    insertedCount: integer('inserted_count').notNull().default(0),
    updatedCount: integer('updated_count').notNull().default(0),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    /** 上游请求 URL 与原始响应片段（JSON 数组，单次尝试最多 60k 字符）。 */
    debug: text('debug'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('uk_review_task_attempts_task_attempt').on(table.taskId, table.attemptNo),
  ],
);

export const notificationChannels = sqliteTable(
  'notification_channels',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    publicId: text('public_id').notNull(),
    workspaceId: integer('workspace_id').notNull(),
    channelType: text('channel_type').notNull(),
    name: text('name').notNull(),
    configCiphertext: text('config_ciphertext').notNull(),
    configKeyVersion: integer('config_key_version').notNull().default(1),
    enabled: integer('enabled').notNull().default(1),
    lastTestedAt: text('last_tested_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uk_notification_channels_public_id').on(table.publicId),
    index('idx_notification_channels_workspace_type').on(table.workspaceId, table.channelType),
  ],
);

export const notificationRules = sqliteTable(
  'notification_rules',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    publicId: text('public_id').notNull(),
    workspaceId: integer('workspace_id').notNull(),
    name: text('name').notNull(),
    eventType: text('event_type').notNull().default('review.created'),
    minRating: integer('min_rating'),
    maxRating: integer('max_rating'),
    applicationIds: text('application_ids'),
    channelIds: text('channel_ids'),
    /** review.spike 的检测窗口（分钟）；review.digest 的统计窗口。 */
    windowMinutes: integer('window_minutes'),
    /** review.spike 触发所需的最低条数。 */
    thresholdCount: integer('threshold_count'),
    enabled: integer('enabled').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uk_notification_rules_public_id').on(table.publicId),
    index('idx_notification_rules_workspace_enabled').on(table.workspaceId, table.enabled),
  ],
);

export const notificationOutbox = sqliteTable(
  'notification_outbox',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    publicId: text('public_id').notNull(),
    workspaceId: integer('workspace_id').notNull(),
    channelId: integer('channel_id').notNull(),
    eventType: text('event_type').notNull(),
    dedupeKey: text('dedupe_key').notNull(),
    payload: text('payload').notNull(),
    status: text('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(5),
    nextRetryAt: text('next_retry_at'),
    lockedUntil: text('locked_until'),
    sentAt: text('sent_at'),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uk_notification_outbox_public_id').on(table.publicId),
    uniqueIndex('uk_notification_outbox_dedupe').on(
      table.workspaceId,
      table.dedupeKey,
      table.channelId,
    ),
    index('idx_notification_outbox_status_retry').on(table.status, table.nextRetryAt),
    index('idx_notification_outbox_status_locked').on(table.status, table.lockedUntil),
  ],
);

export const notificationAttempts = sqliteTable(
  'notification_attempts',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    outboxId: integer('outbox_id').notNull(),
    attemptNo: integer('attempt_no').notNull(),
    status: text('status').notNull(),
    startedAt: text('started_at').notNull(),
    finishedAt: text('finished_at'),
    durationMs: integer('duration_ms'),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('uk_notification_attempts_outbox_attempt').on(table.outboxId, table.attemptNo),
  ],
);

export type UserRow = typeof users.$inferSelect;
export type NewUserRow = typeof users.$inferInsert;
export type WorkspaceRow = typeof workspaces.$inferSelect;
export type WorkspaceMemberRow = typeof workspaceMembers.$inferSelect;
export type ApplicationRow = typeof applications.$inferSelect;
export type StoreAppRow = typeof storeApps.$inferSelect;
export type ReviewRow = typeof reviews.$inferSelect;
export type ReviewTaskRow = typeof reviewTasks.$inferSelect;
export type NotificationChannelRow = typeof notificationChannels.$inferSelect;
export type NotificationRuleRow = typeof notificationRules.$inferSelect;
export type NotificationOutboxRow = typeof notificationOutbox.$inferSelect;

export const now = sql`CURRENT_TIMESTAMP`;

export const workspaceAiSettings = sqliteTable(
  'workspace_ai_settings',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    workspaceId: integer('workspace_id').notNull(),
    mode: text('mode').notNull().default('disabled'),
    provider: text('provider'),
    model: text('model'),
    apiKeyCiphertext: text('api_key_ciphertext'),
    apiKeyKeyVersion: integer('api_key_key_version').notNull().default(1),
    updatedByUserId: integer('updated_by_user_id'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [uniqueIndex('uk_workspace_ai_settings_workspace').on(table.workspaceId)],
);
