import { beforeEach, describe, expect, test } from 'vitest';
import {
  buildOutboxForEvent,
  buildOutboxForReview,
  buildOutboxForReviewBatch,
  matchesRule,
  parseIds,
} from '../src/worker/rule-matcher';
import type { NotificationRuleRow } from '../src/worker/types';
import { resetWorkerTables, seedChannel, seedRule, seedWorkspace, testDb } from './seed';

function rule(overrides: Partial<NotificationRuleRow> = {}): NotificationRuleRow {
  return {
    id: 1,
    public_id: 'rule_1',
    workspace_id: 1,
    name: 'rule',
    event_type: 'review.created',
    min_rating: null,
    max_rating: null,
    application_ids: null,
    channel_ids: null,
    window_minutes: null,
    threshold_count: null,
    enabled: 1,
    ...overrides,
  };
}

beforeEach(async () => {
  await resetWorkerTables();
});

describe('parseIds', () => {
  test('accepts JSON arrays, arrays and numeric strings', () => {
    expect(parseIds('[1,2]')).toEqual(['1', '2']);
    expect(parseIds(['3', 4])).toEqual(['3', '4']);
    expect(parseIds([])).toBeNull();
    expect(parseIds('')).toBeNull();
    expect(parseIds('not-json')).toBeNull();
    expect(parseIds('{"a":1}')).toBeNull();
  });
});

describe('matchesRule', () => {
  test('honours the rating window, enabled flag and application scope', () => {
    const narrow = rule({ min_rating: 4, max_rating: 5, application_ids: '[7]' });
    expect(matchesRule(narrow, { applicationId: 7, rating: 4 })).toBe(true);
    expect(matchesRule(narrow, { applicationId: 7, rating: 5 })).toBe(true);
    expect(matchesRule(narrow, { applicationId: 7, rating: 3 })).toBe(false);
    expect(matchesRule(narrow, { applicationId: 8, rating: 5 })).toBe(false);
    expect(matchesRule(rule({ enabled: 0 }), { applicationId: 7, rating: 5 })).toBe(false);
    expect(matchesRule(rule(), { applicationId: 7, rating: 0 })).toBe(false);
    expect(matchesRule(rule(), { applicationId: 7, rating: 6 })).toBe(false);
  });
});

describe('batch notification aggregation', () => {
  test('keeps high-rating rules when the batch also contains a low rating', async () => {
    const workspaceId = await seedWorkspace();
    const channelId = await seedChannel(workspaceId);
    const highRule = await seedRule(workspaceId, { minRating: 4, channelIds: [channelId] });
    const lowRule = await seedRule(workspaceId, { maxRating: 2, channelIds: [channelId] });
    await seedRule(workspaceId, { minRating: 5, channelIds: [channelId], enabled: 0 });

    const dedupeKey = 'task_1:review.created';
    const inserted = await buildOutboxForReviewBatch(testDb(), {
      workspaceId,
      applicationId: 42,
      applicationName: 'Demo App',
      storeType: 'mock',
      storeLabel: '演示商店',
      storeUrl: 'https://example.test/app',
      dedupeKey,
      reviews: [
        { publicId: 'rev_5', rating: 5, title: 'Great', content: '非常好用' },
        { publicId: 'rev_4', rating: 4, title: 'Good', content: '整体不错' },
        { publicId: 'rev_1', rating: 1, title: 'Bad', content: '登录不上' },
      ],
    });
    expect(inserted).toBe(2);

    const rows = await testDb()
      .prepare(
        `SELECT id, dedupe_key, payload FROM notification_outbox
          WHERE workspace_id = ? ORDER BY id`,
      )
      .bind(workspaceId)
      .all<{ id: number; dedupe_key: string; payload: string }>();
    expect(rows.results).toHaveLength(2);

    const highPayload = JSON.parse(rows.results[0]!.payload);
    expect(rows.results[0]!.dedupe_key).toBe(`${dedupeKey}:${highRule}`);
    expect(highPayload.reviewCount).toBe(2);
    expect(highPayload.lowRatingCount).toBe(0);
    expect(highPayload.averageRating).toBe(4.5);
    expect(highPayload.reviewIds).toEqual(['rev_5', 'rev_4']);
    expect(highPayload.title).toBe('Demo App 在演示商店收到 2 条新评论');
    expect(highPayload.message.startsWith('新增评论平均 4.5 星。')).toBe(true);

    const lowPayload = JSON.parse(rows.results[1]!.payload);
    expect(rows.results[1]!.dedupe_key).toBe(`${dedupeKey}:${lowRule}`);
    expect(lowPayload.reviewCount).toBe(1);
    expect(lowPayload.lowRatingCount).toBe(1);
    expect(lowPayload.message.startsWith('其中 1 条为 1–2 星，请及时查看。')).toBe(true);

    const again = await buildOutboxForReviewBatch(testDb(), {
      workspaceId,
      applicationId: 42,
      applicationName: 'Demo App',
      storeType: 'mock',
      storeLabel: '演示商店',
      storeUrl: null,
      dedupeKey,
      reviews: [{ publicId: 'rev_5', rating: 5, title: 'Great', content: '非常好用' }],
    });
    expect(again).toBe(0);
  });

  test('caps review ids at twenty and mentions the remaining count', async () => {
    const workspaceId = await seedWorkspace();
    const channelId = await seedChannel(workspaceId);
    const ruleId = await seedRule(workspaceId, { channelIds: [channelId] });
    const reviews = Array.from({ length: 25 }, (_, index) => ({
      publicId: `rev_${index}`,
      rating: 5,
      title: null,
      content: null,
    }));
    await buildOutboxForReviewBatch(testDb(), {
      workspaceId,
      applicationId: 1,
      applicationName: 'App',
      storeType: 'mock',
      storeLabel: '演示商店',
      storeUrl: null,
      dedupeKey: 'task_2:review.created',
      reviews,
    });
    const row = await testDb()
      .prepare('SELECT payload FROM notification_outbox WHERE dedupe_key = ?')
      .bind(`task_2:review.created:${ruleId}`)
      .first<{ payload: string }>();
    const payload = JSON.parse(row!.payload);
    expect(payload.reviewIds).toHaveLength(20);
    expect(payload.reviewCount).toBe(25);
    expect(payload.message).toContain('… 另有 22 条');
    expect(payload.message).toContain('（5 星，无正文）');
  });
});

describe('single-event notifications', () => {
  test('builds sync.failed outbox rows with a stable dedupe key', async () => {
    const workspaceId = await seedWorkspace();
    const channelId = await seedChannel(workspaceId);
    const ruleId = await seedRule(workspaceId, { eventType: 'sync.failed' });
    const inserted = await buildOutboxForEvent(testDb(), {
      workspaceId,
      eventType: 'sync.failed',
      dedupeKey: 'task_3:sync.failed',
      applicationId: 9,
      payload: { title: '同步失败', message: 'boom' },
    });
    expect(inserted).toBe(1);
    const row = await testDb()
      .prepare('SELECT channel_id, dedupe_key, payload FROM notification_outbox WHERE workspace_id = ?')
      .bind(workspaceId)
      .first<{ channel_id: number; dedupe_key: string; payload: string }>();
    expect(row!.channel_id).toBe(channelId);
    expect(row!.dedupe_key).toBe(`task_3:sync.failed:${ruleId}`);
    expect(JSON.parse(row!.payload).eventType).toBe('sync.failed');
  });

  test('review.updated uses reviewPublicId in the dedupe key', async () => {
    const workspaceId = await seedWorkspace();
    await seedChannel(workspaceId);
    const ruleId = await seedRule(workspaceId, { eventType: 'review.updated' });
    const inserted = await buildOutboxForReview(testDb(), {
      workspaceId,
      eventType: 'review.updated',
      reviewPublicId: 'rev_abc',
      applicationId: 1,
      applicationName: 'App',
      storeType: 'mock',
      storeLabel: '演示商店',
      rating: 3,
      content: 'updated body',
      title: 'title',
      authorName: 'Alex',
      countryCode: 'US',
      url: null,
    });
    expect(inserted).toBe(1);
    const row = await testDb()
      .prepare('SELECT dedupe_key, payload FROM notification_outbox WHERE workspace_id = ?')
      .bind(workspaceId)
      .first<{ dedupe_key: string; payload: string }>();
    expect(row!.dedupe_key).toBe(`rev_abc:review.updated:${ruleId}`);
    expect(JSON.parse(row!.payload).ratingStars).toBe('★★★');
  });
});
