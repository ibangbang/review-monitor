import { beforeEach, describe, expect, test } from 'vitest';
import { env } from 'cloudflare:workers';
import type { Env } from '../src/config/env';
import { SchedulerService } from '../src/worker/scheduler';
import { newPublicId } from '../src/lib/ids';
import {
  iso,
  resetWorkerTables,
  seedApplication,
  seedChannel,
  seedStoreApp,
  seedSyncConfig,
  seedTask,
  seedWorkspace,
  testDb,
} from './seed';

const testEnv = env as unknown as Env;

beforeEach(async () => {
  await resetWorkerTables();
});

async function statusOf(taskId: number): Promise<{ status: string; error_code: string | null }> {
  const row = await testDb()
    .prepare('SELECT status, error_code FROM review_tasks WHERE id = ?')
    .bind(taskId)
    .first<{ status: string; error_code: string | null }>();
  return row!;
}

describe('scheduler due selection', () => {
  test('creates a task only for an enabled, due, active strategy', async () => {
    const workspaceId = await seedWorkspace();

    const activeApp = await seedApplication(workspaceId);
    const activeStoreApp = await seedStoreApp(workspaceId, activeApp);
    const activeConfig = await seedSyncConfig(workspaceId, activeStoreApp);

    const archivedApp = await seedApplication(workspaceId, { status: 'archived' });
    const archivedStoreApp = await seedStoreApp(workspaceId, archivedApp);
    await seedSyncConfig(workspaceId, archivedStoreApp);

    const pausedApp = await seedApplication(workspaceId);
    const pausedStoreApp = await seedStoreApp(workspaceId, pausedApp, { status: 'paused' });
    await seedSyncConfig(workspaceId, pausedStoreApp);

    const disabledApp = await seedApplication(workspaceId);
    const disabledStoreApp = await seedStoreApp(workspaceId, disabledApp);
    await seedSyncConfig(workspaceId, disabledStoreApp, { enabled: 0 });

    const futureApp = await seedApplication(workspaceId);
    const futureStoreApp = await seedStoreApp(workspaceId, futureApp);
    await seedSyncConfig(workspaceId, futureStoreApp, { nextSyncAt: iso(3_600_000) });

    const connectionId = (
      await testDb()
        .prepare(
          `INSERT INTO store_connections
             (public_id, workspace_id, store_type, name, credential_ciphertext,
              credential_key_version, credential_fingerprint, status, created_at, updated_at)
           VALUES (?, ?, 'mock', 'disabled connection', 'v1.x', 1, 'fp', 'disabled', ?, ?)`,
        )
        .bind(newPublicId(), workspaceId, iso(), iso())
        .run()
    ).meta.last_row_id as number;
    const connectionApp = await seedApplication(workspaceId);
    const connectionStoreApp = await seedStoreApp(workspaceId, connectionApp, {
      storeConnectionId: connectionId,
    });
    await seedSyncConfig(workspaceId, connectionStoreApp);

    const scheduler = new SchedulerService(testEnv);
    const before = Date.now();
    const result = await scheduler.createDueTasks();
    expect(result).toEqual({ created: 1, skipped: 0 });

    const tasks = await testDb()
      .prepare('SELECT store_app_id, status FROM review_tasks WHERE workspace_id = ?')
      .bind(workspaceId)
      .all<{ store_app_id: number; status: string }>();
    expect(tasks.results).toEqual([{ store_app_id: activeStoreApp, status: 'pending' }]);

    const refreshed = await testDb()
      .prepare('SELECT next_sync_at FROM store_sync_configs WHERE id = ?')
      .bind(activeConfig)
      .first<{ next_sync_at: string }>();
    expect(Date.parse(refreshed!.next_sync_at)).toBeGreaterThan(before);

    const again = await scheduler.createDueTasks();
    expect(again.created).toBe(0);
  });

  test('advances the schedule but skips when a task is already queued', async () => {
    const workspaceId = await seedWorkspace();
    const appId = await seedApplication(workspaceId);
    const storeAppId = await seedStoreApp(workspaceId, appId);
    const configId = await seedSyncConfig(workspaceId, storeAppId);
    const existing = await seedTask(workspaceId, storeAppId, { status: 'pending' });

    const scheduler = new SchedulerService(testEnv);
    const result = await scheduler.createDueTasks();
    expect(result).toEqual({ created: 0, skipped: 1 });

    const tasks = await testDb()
      .prepare('SELECT id FROM review_tasks WHERE store_app_id = ?')
      .bind(storeAppId)
      .all<{ id: number }>();
    expect(tasks.results.map((row) => row.id)).toEqual([existing.id]);

    const config = await testDb()
      .prepare('SELECT next_sync_at FROM store_sync_configs WHERE id = ?')
      .bind(configId)
      .first<{ next_sync_at: string }>();
    expect(Date.parse(config!.next_sync_at)).toBeGreaterThan(Date.now());
  });
});

describe('expired lease recovery', () => {
  test('returns exhausted tasks to failed and others to pending', async () => {
    const workspaceId = await seedWorkspace();
    const appId = await seedApplication(workspaceId);
    const storeAppId = await seedStoreApp(workspaceId, appId);

    const recoverable = await seedTask(workspaceId, storeAppId, {
      status: 'running',
      attempts: 1,
      maxAttempts: 5,
      lockedUntil: iso(-60_000),
    });
    const exhausted = await seedTask(workspaceId, storeAppId, {
      status: 'running',
      attempts: 5,
      maxAttempts: 5,
      lockedUntil: iso(-60_000),
    });
    const stillLocked = await seedTask(workspaceId, storeAppId, {
      status: 'running',
      attempts: 1,
      maxAttempts: 5,
      lockedUntil: iso(60_000),
    });

    const scheduler = new SchedulerService(testEnv);
    const recovered = await scheduler.recoverExpiredLeases();
    expect(recovered).toEqual({ tasks: 1, notifications: 0 });

    expect(await statusOf(recoverable.id)).toEqual({
      status: 'pending',
      error_code: 'LEASE_EXPIRED',
    });
    expect(await statusOf(exhausted.id)).toEqual({
      status: 'failed',
      error_code: 'LEASE_EXPIRED',
    });
    expect(await statusOf(stillLocked.id)).toEqual({ status: 'running', error_code: null });
  });

  test('recovers expired notification leases the same way', async () => {
    const workspaceId = await seedWorkspace();
    const channelId = await seedChannel(workspaceId);
    const outboxId = (
      await testDb()
        .prepare(
          `INSERT INTO notification_outbox
             (public_id, workspace_id, channel_id, event_type, dedupe_key, payload,
              status, attempts, max_attempts, locked_until, created_at, updated_at)
           VALUES (?, ?, ?, 'review.created', 'dedupe-1', '{}', 'running', 1, 5, ?, ?, ?)`,
        )
        .bind(newPublicId(), workspaceId, channelId, iso(-60_000), iso(), iso())
        .run()
    ).meta.last_row_id as number;

    const scheduler = new SchedulerService(testEnv);
    expect(await scheduler.recoverExpiredLeases()).toEqual({ tasks: 0, notifications: 1 });
    const row = await testDb()
      .prepare('SELECT status, error_code FROM notification_outbox WHERE id = ?')
      .bind(outboxId)
      .first<{ status: string; error_code: string | null }>();
    expect(row).toEqual({ status: 'pending', error_code: 'LEASE_EXPIRED' });
  });
});

describe('due queues', () => {
  test('orders pending tasks by priority then schedule and respects the limit', async () => {
    const workspaceId = await seedWorkspace();
    const appId = await seedApplication(workspaceId);
    const storeAppId = await seedStoreApp(workspaceId, appId);
    const low = await seedTask(workspaceId, storeAppId, { priority: 1, scheduledAt: iso(-1_000) });
    const high = await seedTask(workspaceId, storeAppId, { priority: 9, scheduledAt: iso(-500) });
    const later = await seedTask(workspaceId, storeAppId, {
      priority: 9,
      scheduledAt: iso(60_000),
    });
    await seedTask(workspaceId, storeAppId, {
      priority: 99,
      nextRetryAt: iso(60_000),
    });

    const scheduler = new SchedulerService(testEnv);
    expect(await scheduler.duePendingTaskIds(2)).toEqual([high.id, low.id]);
    expect(await scheduler.duePendingTaskIds(10)).not.toContain(later.id);
  });

  test('returns due outbox rows oldest first', async () => {
    const workspaceId = await seedWorkspace();
    const channelId = await seedChannel(workspaceId);
    const ids: number[] = [];
    for (let index = 0; index < 3; index += 1) {
      const id = (
        await testDb()
          .prepare(
            `INSERT INTO notification_outbox
               (public_id, workspace_id, channel_id, event_type, dedupe_key, payload,
                status, attempts, max_attempts, next_retry_at, created_at, updated_at)
             VALUES (?, ?, ?, 'review.created', ?, '{}', 'pending', 0, 5, ?, ?, ?)`,
          )
          .bind(
            newPublicId(),
            workspaceId,
            channelId,
            `dedupe-${index}`,
            index === 2 ? iso(60_000) : null,
            iso(index * 1_000),
            iso(),
          )
          .run()
      ).meta.last_row_id as number;
      ids.push(id);
    }
    const scheduler = new SchedulerService(testEnv);
    expect(await scheduler.duePendingNotificationIds(10)).toEqual([ids[0], ids[1]]);
  });
});
