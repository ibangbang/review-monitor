import { beforeEach, describe, expect, it } from 'vitest';
import { analyzePendingReviews } from '../src/analysis/pipeline';
import { newPublicId } from '../src/lib/ids';
import { api, registerUser, testEnv } from './helpers';
import { seedWorkspace } from './seed';
import { iso, resetWorkerTables, seedApplication, seedStoreApp } from './seed';

beforeEach(async () => {
  await resetWorkerTables();
});

async function insertReview(options: {
  workspaceId: number;
  applicationId: number;
  storeAppId: number;
  rating: number;
  title?: string | null;
  content?: string | null;
  sentiment?: string | null;
}): Promise<number> {
  const now = iso();
  const result = await testEnv.DB.prepare(
    `INSERT INTO reviews
       (public_id, workspace_id, application_id, store_app_id, store_type, external_review_id,
        rating, title, content, source_created_at, first_seen_at, last_synced_at,
        internal_status, sentiment, analyzed_at, analysis_version, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'mock', ?, ?, ?, ?, ?, ?, ?, 'unprocessed', ?, ?, ?, ?, ?)`,
  )
    .bind(
      newPublicId(),
      options.workspaceId,
      options.applicationId,
      options.storeAppId,
      `ext-${newPublicId()}`,
      options.rating,
      options.title ?? null,
      options.content ?? null,
      now,
      now,
      now,
      options.sentiment ?? null,
      options.sentiment ? now : null,
      options.sentiment ? 'heuristic-v1' : null,
      now,
      now,
    )
    .run();
  return Number(result.meta.last_row_id);
}

describe('review analysis pipeline', () => {
  it('analyses pending reviews and skips the ones already analysed', async () => {
    const workspaceId = await seedWorkspace();
    const applicationId = await seedApplication(workspaceId);
    const storeAppId = await seedStoreApp(workspaceId, applicationId);

    const pending = await insertReview({
      workspaceId,
      applicationId,
      storeAppId,
      rating: 1,
      title: '一直闪退',
      content: '打开就崩溃，客服也不回复。',
    });
    const already = await insertReview({
      workspaceId,
      applicationId,
      storeAppId,
      rating: 5,
      title: '好用',
      content: '界面漂亮',
      sentiment: 'positive',
    });

    const result = await analyzePendingReviews(testEnv.DB, { limit: 10 });
    expect(result.analyzed).toBe(1);

    const row = await testEnv.DB.prepare(
      'SELECT sentiment, topics, analysis_version, analyzed_at FROM reviews WHERE id = ?',
    )
      .bind(pending)
      .first<{ sentiment: string; topics: string; analysis_version: string; analyzed_at: string }>();
    expect(row?.sentiment).toBe('negative');
    expect(JSON.parse(row!.topics)).toContain('bugs');
    expect(row?.analysis_version).toBe('heuristic-v1');
    expect(row?.analyzed_at).toBeTruthy();

    const untouched = await testEnv.DB.prepare(
      'SELECT analysis_version FROM reviews WHERE id = ?',
    )
      .bind(already)
      .first<{ analysis_version: string }>();
    expect(untouched?.analysis_version).toBe('heuristic-v1');
  });

  it('respects the per-run limit', async () => {
    const workspaceId = await seedWorkspace();
    const applicationId = await seedApplication(workspaceId);
    const storeAppId = await seedStoreApp(workspaceId, applicationId);
    for (let i = 0; i < 4; i += 1) {
      await insertReview({ workspaceId, applicationId, storeAppId, rating: 5, content: '很好用' });
    }

    const first = await analyzePendingReviews(testEnv.DB, { limit: 3 });
    expect(first.analyzed).toBe(3);
    expect(first.remaining).toBe(1);

    const second = await analyzePendingReviews(testEnv.DB, { limit: 3 });
    expect(second.analyzed).toBe(1);
  });
});

describe('review analysis API', () => {
  it('filters by sentiment and exposes topics on list items', async () => {
    const user = await registerUser('analysis-filter');
    const headers = { 'x-workspace-id': user.workspacePublicId };
    const auth = { cookie: user.cookie, headers };
    const workspace = await testEnv.DB.prepare('SELECT id FROM workspaces WHERE public_id = ?')
      .bind(user.workspacePublicId)
      .first<{ id: number }>();
    const applicationId = await seedApplication(workspace!.id, { name: 'Analyzed' });
    const storeAppId = await seedStoreApp(workspace!.id, applicationId);

    await insertReview({
      workspaceId: workspace!.id,
      applicationId,
      storeAppId,
      rating: 1,
      title: '闪退',
      content: '一打开就崩溃',
      sentiment: 'negative',
    });
    await testEnv.DB.prepare(
      `UPDATE reviews SET topics = '["bugs"]' WHERE application_id = ?`,
    )
      .bind(applicationId)
      .run();
    await insertReview({
      workspaceId: workspace!.id,
      applicationId,
      storeAppId,
      rating: 5,
      title: '好用',
      content: '界面漂亮',
      sentiment: 'positive',
    });

    const negative = await api('/reviews?sentiment=negative', auth);
    expect(negative.status).toBe(200);
    expect(negative.body.data).toHaveLength(1);
    expect(negative.body.data[0]).toMatchObject({ sentiment: 'negative', topics: ['bugs'] });

    const positive = await api('/reviews?sentiment=positive', auth);
    expect(positive.body.data).toHaveLength(1);
    expect(positive.body.data[0].sentiment).toBe('positive');
  });

  it('reports the sentiment distribution and top topics', async () => {
    const user = await registerUser('analysis-analytics');
    const headers = { 'x-workspace-id': user.workspacePublicId };
    const auth = { cookie: user.cookie, headers };
    const workspace = await testEnv.DB.prepare('SELECT id FROM workspaces WHERE public_id = ?')
      .bind(user.workspacePublicId)
      .first<{ id: number }>();
    const applicationId = await seedApplication(workspace!.id);
    const storeAppId = await seedStoreApp(workspace!.id, applicationId);

    await insertReview({
      workspaceId: workspace!.id,
      applicationId,
      storeAppId,
      rating: 1,
      content: '崩溃',
      sentiment: 'negative',
    });
    await insertReview({
      workspaceId: workspace!.id,
      applicationId,
      storeAppId,
      rating: 2,
      content: '卡顿',
      sentiment: 'negative',
    });
    await insertReview({
      workspaceId: workspace!.id,
      applicationId,
      storeAppId,
      rating: 5,
      content: '好用',
      sentiment: 'positive',
    });
    await testEnv.DB.prepare(
      `UPDATE reviews SET topics = CASE WHEN sentiment = 'negative' THEN '["bugs","performance"]' ELSE '["ui"]' END
        WHERE application_id = ?`,
    )
      .bind(applicationId)
      .run();

    const res = await api('/analytics/sentiment', auth);
    expect(res.status).toBe(200);
    expect(res.body.data.totals).toMatchObject({ negative: 2, positive: 1, neutral: 0 });
    expect(res.body.data.topics[0]).toMatchObject({ topic: 'bugs', count: 2 });
  });
});
