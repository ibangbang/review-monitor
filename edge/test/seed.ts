import { env } from 'cloudflare:workers';
import type { Env } from '../src/config/env';
import { newPublicId } from '../src/lib/ids';

export function testDb(): D1Database {
  return (env as unknown as Env).DB;
}

export function iso(offsetMs = 0): string {
  return new Date(Date.now() + offsetMs).toISOString();
}

/** Worker specs share one D1 database, so each test starts from empty tables. */
export async function resetWorkerTables(): Promise<void> {
  const db = testDb();
  for (const table of [
    'review_task_attempts',
    'review_tasks',
    'review_events',
    'reviews',
    'store_sync_configs',
    'store_apps',
    'applications',
    'store_connections',
    'notification_attempts',
    'notification_outbox',
    'notification_rules',
    'notification_channels',
    'workspaces',
  ]) {
    await db.prepare(`DELETE FROM ${table}`).run();
  }
}

async function insertId(sql: string, params: Array<string | number | null>): Promise<number> {
  const result = await testDb()
    .prepare(sql)
    .bind(...params)
    .run();
  const id = result.meta.last_row_id;
  if (typeof id !== 'number') throw new Error(`insert did not return a row id: ${sql}`);
  return id;
}

export async function seedWorkspace(name = 'Worker Test'): Promise<number> {
  return insertId(
    `INSERT INTO workspaces (public_id, name, owner_user_id, status, created_at, updated_at)
     VALUES (?, ?, 1, 'active', ?, ?)`,
    [newPublicId(), name, iso(), iso()],
  );
}

export async function seedApplication(
  workspaceId: number,
  options: { name?: string; status?: string } = {},
): Promise<number> {
  return insertId(
    `INSERT INTO applications
       (public_id, workspace_id, name, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      newPublicId(),
      workspaceId,
      options.name ?? 'Demo App',
      options.status ?? 'active',
      iso(),
      iso(),
    ],
  );
}

export async function seedStoreApp(
  workspaceId: number,
  applicationId: number,
  options: {
    storeType?: string;
    externalAppId?: string;
    status?: string;
    storeConnectionId?: number | null;
    countryCode?: string;
  } = {},
): Promise<number> {
  return insertId(
    `INSERT INTO store_apps
       (public_id, workspace_id, application_id, store_connection_id, store_type,
        external_app_id, country_code, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      newPublicId(),
      workspaceId,
      applicationId,
      options.storeConnectionId ?? null,
      options.storeType ?? 'mock',
      options.externalAppId ?? 'com.example.demo',
      options.countryCode ?? 'US',
      options.status ?? 'active',
      iso(),
      iso(),
    ],
  );
}

export async function seedSyncConfig(
  workspaceId: number,
  storeAppId: number,
  options: { enabled?: number; nextSyncAt?: string | null; cursor?: string | null } = {},
): Promise<number> {
  return insertId(
    `INSERT INTO store_sync_configs
       (workspace_id, store_app_id, enabled, interval_minutes, next_sync_at,
        last_synced_at, "cursor", created_at, updated_at)
     VALUES (?, ?, ?, 15, ?, NULL, ?, ?, ?)`,
    [
      workspaceId,
      storeAppId,
      options.enabled ?? 1,
      options.nextSyncAt === undefined ? iso(-60_000) : options.nextSyncAt,
      options.cursor ?? null,
      iso(),
      iso(),
    ],
  );
}

export async function seedTask(
  workspaceId: number,
  storeAppId: number,
  options: {
    status?: string;
    attempts?: number;
    maxAttempts?: number;
    priority?: number;
    scheduledAt?: string;
    nextRetryAt?: string | null;
    lockedUntil?: string | null;
  } = {},
): Promise<{ id: number; publicId: string }> {
  const publicId = newPublicId();
  const id = await insertId(
    `INSERT INTO review_tasks
       (public_id, workspace_id, store_app_id, task_type, status, priority, attempts,
        max_attempts, scheduled_at, next_retry_at, locked_until, created_at, updated_at)
     VALUES (?, ?, ?, 'sync_reviews', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      publicId,
      workspaceId,
      storeAppId,
      options.status ?? 'pending',
      options.priority ?? 0,
      options.attempts ?? 0,
      options.maxAttempts ?? 5,
      options.scheduledAt ?? iso(-60_000),
      options.nextRetryAt ?? null,
      options.lockedUntil ?? null,
      iso(),
      iso(),
    ],
  );
  return { id, publicId };
}

export async function seedChannel(
  workspaceId: number,
  options: { channelType?: string; enabled?: number } = {},
): Promise<number> {
  return insertId(
    `INSERT INTO notification_channels
       (public_id, workspace_id, channel_type, name, config_ciphertext,
        config_key_version, enabled, created_at, updated_at)
     VALUES (?, ?, ?, 'test channel', 'v1.placeholder', 1, ?, ?, ?)`,
    [
      newPublicId(),
      workspaceId,
      options.channelType ?? 'webhook',
      options.enabled ?? 1,
      iso(),
      iso(),
    ],
  );
}

export async function seedRule(
  workspaceId: number,
  options: {
    eventType?: string;
    minRating?: number | null;
    maxRating?: number | null;
    applicationIds?: number[] | null;
    channelIds?: number[] | null;
    windowMinutes?: number | null;
    thresholdCount?: number | null;
    enabled?: number;
  } = {},
): Promise<number> {
  return insertId(
    `INSERT INTO notification_rules
       (public_id, workspace_id, name, event_type, min_rating, max_rating,
        application_ids, channel_ids, window_minutes, threshold_count,
        enabled, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      newPublicId(),
      workspaceId,
      'test rule',
      options.eventType ?? 'review.created',
      options.minRating ?? null,
      options.maxRating ?? null,
      options.applicationIds ? JSON.stringify(options.applicationIds) : null,
      options.channelIds ? JSON.stringify(options.channelIds) : null,
      options.windowMinutes ?? null,
      options.thresholdCount ?? null,
      options.enabled ?? 1,
      iso(),
      iso(),
    ],
  );
}

export async function seedReview(
  workspaceId: number,
  applicationId: number,
  storeAppId: number,
  options: {
    rating?: number;
    title?: string | null;
    content?: string | null;
    sourceCreatedAt?: string;
    topics?: string[] | null;
    sentiment?: string | null;
  } = {},
): Promise<number> {
  return insertId(
    `INSERT INTO reviews
       (public_id, workspace_id, application_id, store_app_id, store_type,
        external_review_id, rating, title, content, source_created_at,
        topics, sentiment, analyzed_at, first_seen_at, last_synced_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'mock', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      newPublicId(),
      workspaceId,
      applicationId,
      storeAppId,
      newPublicId(),
      options.rating ?? 1,
      options.title ?? null,
      options.content ?? null,
      options.sourceCreatedAt ?? iso(),
      options.topics ? JSON.stringify(options.topics) : null,
      options.sentiment ?? null,
      options.topics ? iso() : null,
      iso(),
      iso(),
      iso(),
      iso(),
    ],
  );
}
