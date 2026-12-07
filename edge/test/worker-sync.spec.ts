import { beforeEach, describe, expect, test } from 'vitest';
import { env } from 'cloudflare:workers';
import type { Env } from '../src/config/env';
import { loadWorkerConfig } from '../src/worker/config';
import { ReviewSyncService } from '../src/worker/review-sync';
import {
  resetWorkerTables,
  seedApplication,
  seedChannel,
  seedRule,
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

describe('mock adapter sync (end to end)', () => {
  test('claims a task, persists pages, events, outbox and cursor', async () => {
    const workspaceId = await seedWorkspace();
    const applicationId = await seedApplication(workspaceId, { name: 'Demo App' });
    const storeAppId = await seedStoreApp(workspaceId, applicationId, {
      storeType: 'mock',
      externalAppId: 'com.example.e2e',
    });
    await seedSyncConfig(workspaceId, storeAppId);
    const channelId = await seedChannel(workspaceId);
    const ruleId = await seedRule(workspaceId, { minRating: 4, channelIds: [channelId] });
    const task = await seedTask(workspaceId, storeAppId);

    const config = {
      ...loadWorkerConfig(testEnv),
      syncPageSize: 10,
      notifyMaxReviewAgeDays: 365,
    };
    const service = new ReviewSyncService(testEnv, config);
    const result = await service.runTask(task.id, 'req_e2e');

    expect(result).toMatchObject({
      taskId: task.id,
      status: 'succeeded',
      fetched: 24,
      inserted: 24,
      updated: 0,
      pages: 3,
    });

    const storedTask = await testDb()
      .prepare('SELECT status, fetched_count, inserted_count, updated_count FROM review_tasks WHERE id = ?')
      .bind(task.id)
      .first<{
        status: string;
        fetched_count: number;
        inserted_count: number;
        updated_count: number;
      }>();
    expect(storedTask).toEqual({
      status: 'succeeded',
      fetched_count: 24,
      inserted_count: 24,
      updated_count: 0,
    });

    const reviews = await testDb()
      .prepare('SELECT COUNT(*) AS total FROM reviews WHERE store_app_id = ?')
      .bind(storeAppId)
      .first<{ total: number }>();
    expect(reviews!.total).toBe(24);

    const events = await testDb()
      .prepare(
        "SELECT COUNT(*) AS total FROM review_events WHERE workspace_id = ? AND event_type = 'created'",
      )
      .bind(workspaceId)
      .first<{ total: number }>();
    expect(events!.total).toBe(24);

    const attempt = await testDb()
      .prepare('SELECT status, inserted_count FROM review_task_attempts WHERE task_id = ?')
      .bind(task.id)
      .first<{ status: string; inserted_count: number }>();
    expect(attempt).toEqual({ status: 'succeeded', inserted_count: 24 });

    const outbox = await testDb()
      .prepare('SELECT dedupe_key, payload FROM notification_outbox WHERE workspace_id = ?')
      .bind(workspaceId)
      .all<{ dedupe_key: string; payload: string }>();
    expect(outbox.results).toHaveLength(1);
    expect(outbox.results[0]!.dedupe_key).toBe(`${task.publicId}:review.created:${ruleId}`);
    expect(JSON.parse(outbox.results[0]!.payload).reviewCount).toBe(12);

    const configRow = await testDb()
      .prepare('SELECT last_synced_at, "cursor" AS cursor FROM store_sync_configs WHERE store_app_id = ?')
      .bind(storeAppId)
      .first<{ last_synced_at: string | null; cursor: string | null }>();
    expect(configRow!.last_synced_at).not.toBeNull();
    expect(configRow!.cursor).toBeNull();

    const meta = await testDb()
      .prepare('SELECT official_rating, official_rating_count FROM store_apps WHERE id = ?')
      .bind(storeAppId)
      .first<{ official_rating: number | null; official_rating_count: number | null }>();
    expect(meta!.official_rating).toBeGreaterThan(0);
    expect(meta!.official_rating_count).toBeGreaterThan(0);

    const second = await service.runTask(task.id, 'req_e2e');
    expect(second.status).toBe('not_claimed');
  });
});
