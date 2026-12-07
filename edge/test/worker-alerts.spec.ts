import { beforeEach, describe, expect, test } from 'vitest';
import { detectAndQueueAlerts } from '../src/worker/alerts';
import {
  resetWorkerTables,
  seedApplication,
  seedChannel,
  seedReview,
  seedRule,
  seedStoreApp,
  seedWorkspace,
  testDb,
} from './seed';

beforeEach(async () => {
  await resetWorkerTables();
});

interface OutboxRow {
  event_type: string;
  dedupe_key: string;
  payload: string;
  channel_id: number;
}

async function outbox(): Promise<OutboxRow[]> {
  const result = await testDb()
    .prepare('SELECT event_type, dedupe_key, payload, channel_id FROM notification_outbox ORDER BY id')
    .all<OutboxRow>();
  return result.results;
}

/** 固定「当前时间」为某个整点，避免测试跨小时抖动。 */
function atUtcHour(hour: number): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hour, 0, 0));
}

describe('review.spike', () => {
  test('queues one alert when low-rating comments exceed the threshold', async () => {
    const workspaceId = await seedWorkspace();
    const applicationId = await seedApplication(workspaceId, { name: 'Demo App' });
    const storeAppId = await seedStoreApp(workspaceId, applicationId);
    const channelId = await seedChannel(workspaceId);
    await seedRule(workspaceId, {
      eventType: 'review.spike',
      channelIds: [channelId],
      windowMinutes: 60,
      thresholdCount: 3,
      maxRating: 2,
    });
    const now = atUtcHour(10);
    for (let i = 0; i < 3; i += 1) {
      await seedReview(workspaceId, applicationId, storeAppId, {
        rating: 1,
        title: `崩溃 ${i}`,
        sourceCreatedAt: new Date(now.getTime() - (i + 1) * 60_000).toISOString(),
      });
    }

    const summary = await detectAndQueueAlerts(testDb(), { digestHourUtc: 1 }, now);
    expect(summary.spikes).toBe(1);

    const rows = await outbox();
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row?.event_type).toBe('review.spike');
    expect(row?.channel_id).toBe(channelId);
    const payload = JSON.parse(row?.payload ?? '{}') as { title: string; message: string };
    expect(payload.title).toContain('差评激增');
    expect(payload.message).toContain('3 条');
  });

  test('stays quiet below the threshold and ignores old comments', async () => {
    const workspaceId = await seedWorkspace();
    const applicationId = await seedApplication(workspaceId);
    const storeAppId = await seedStoreApp(workspaceId, applicationId);
    await seedChannel(workspaceId);
    await seedRule(workspaceId, {
      eventType: 'review.spike',
      windowMinutes: 60,
      thresholdCount: 3,
    });
    const now = atUtcHour(10);
    await seedReview(workspaceId, applicationId, storeAppId, {
      rating: 1,
      sourceCreatedAt: new Date(now.getTime() - 60_000).toISOString(),
    });
    await seedReview(workspaceId, applicationId, storeAppId, {
      rating: 1,
      sourceCreatedAt: new Date(now.getTime() - 3 * 3_600_000).toISOString(),
    });

    const summary = await detectAndQueueAlerts(testDb(), { digestHourUtc: 1 }, now);
    expect(summary.spikes).toBe(0);
    expect(await outbox()).toHaveLength(0);
  });

  test('dedupes within the same window bucket', async () => {
    const workspaceId = await seedWorkspace();
    const applicationId = await seedApplication(workspaceId);
    const storeAppId = await seedStoreApp(workspaceId, applicationId);
    await seedChannel(workspaceId);
    await seedRule(workspaceId, {
      eventType: 'review.spike',
      windowMinutes: 60,
      thresholdCount: 2,
    });
    const now = atUtcHour(10);
    for (let i = 0; i < 3; i += 1) {
      await seedReview(workspaceId, applicationId, storeAppId, {
        rating: 2,
        sourceCreatedAt: new Date(now.getTime() - (i + 1) * 60_000).toISOString(),
      });
    }

    await detectAndQueueAlerts(testDb(), { digestHourUtc: 1 }, now);
    const later = new Date(now.getTime() + 5 * 60_000);
    await detectAndQueueAlerts(testDb(), { digestHourUtc: 1 }, later);
    expect(await outbox()).toHaveLength(1);
  });

  test('respects the rule application filter', async () => {
    const workspaceId = await seedWorkspace();
    const appA = await seedApplication(workspaceId, { name: 'App A' });
    const appB = await seedApplication(workspaceId, { name: 'App B' });
    const storeB = await seedStoreApp(workspaceId, appB);
    await seedChannel(workspaceId);
    await seedRule(workspaceId, {
      eventType: 'review.spike',
      windowMinutes: 60,
      thresholdCount: 2,
      applicationIds: [appA],
    });
    const now = atUtcHour(10);
    for (let i = 0; i < 2; i += 1) {
      await seedReview(workspaceId, appB, storeB, {
        rating: 1,
        sourceCreatedAt: new Date(now.getTime() - 60_000).toISOString(),
      });
    }

    const summary = await detectAndQueueAlerts(testDb(), { digestHourUtc: 1 }, now);
    expect(summary.spikes).toBe(0);
    expect(await outbox()).toHaveLength(0);
  });
});

describe('review.digest', () => {
  test('queues a daily summary once at the configured hour', async () => {
    const workspaceId = await seedWorkspace();
    const applicationId = await seedApplication(workspaceId, { name: 'Demo App' });
    const storeAppId = await seedStoreApp(workspaceId, applicationId);
    const channelId = await seedChannel(workspaceId);
    await seedRule(workspaceId, { eventType: 'review.digest', channelIds: [channelId] });
    const now = atUtcHour(9);
    await seedReview(workspaceId, applicationId, storeAppId, {
      rating: 1,
      topics: ['bugs'],
      sourceCreatedAt: new Date(now.getTime() - 3_600_000).toISOString(),
    });
    await seedReview(workspaceId, applicationId, storeAppId, {
      rating: 5,
      sourceCreatedAt: new Date(now.getTime() - 7_200_000).toISOString(),
    });

    const summary = await detectAndQueueAlerts(testDb(), { digestHourUtc: 9 }, now);
    expect(summary.digests).toBe(1);

    const rows = await outbox();
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row?.event_type).toBe('review.digest');
    const payload = JSON.parse(row?.payload ?? '{}') as { title: string; message: string };
    expect(payload.title).toContain('评论摘要');
    expect(payload.message).toContain('2 条');
    expect(payload.message).toContain('崩溃与报错');

    // 同一 UTC 日期内再跑不重复推送。
    await detectAndQueueAlerts(testDb(), { digestHourUtc: 9 }, new Date(now.getTime() + 60_000));
    expect(await outbox()).toHaveLength(1);
  });

  test('does nothing outside the configured hour', async () => {
    const workspaceId = await seedWorkspace();
    const applicationId = await seedApplication(workspaceId);
    const storeAppId = await seedStoreApp(workspaceId, applicationId);
    await seedChannel(workspaceId);
    await seedRule(workspaceId, { eventType: 'review.digest' });
    const now = atUtcHour(12);
    await seedReview(workspaceId, applicationId, storeAppId, {
      rating: 3,
      sourceCreatedAt: new Date(now.getTime() - 3_600_000).toISOString(),
    });

    const summary = await detectAndQueueAlerts(testDb(), { digestHourUtc: 1 }, now);
    expect(summary.digests).toBe(0);
    expect(await outbox()).toHaveLength(0);
  });
});
