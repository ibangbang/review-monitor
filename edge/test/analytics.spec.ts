import { describe, expect, test } from 'vitest';
import { newPublicId } from '../src/lib/ids';
import { api, registerUser, testEnv, type RegisteredUser } from './helpers';

interface SeededApp {
  id: number;
  publicId: string;
  storeAppId: number;
}

async function workspaceInternalId(workspacePublicId: string): Promise<number> {
  const row = await testEnv.DB.prepare('SELECT id FROM workspaces WHERE public_id = ?')
    .bind(workspacePublicId)
    .first<{ id: number }>();
  if (!row) throw new Error('workspace not seeded');
  return row.id;
}

async function seedApp(
  workspaceId: number,
  options: { name?: string; status?: string; storeAppStatus?: string } = {},
): Promise<SeededApp> {
  const now = new Date().toISOString();
  const applicationPublicId = newPublicId();
  const application = await testEnv.DB.prepare(
    `INSERT INTO applications (public_id, workspace_id, name, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      applicationPublicId,
      workspaceId,
      options.name ?? 'App',
      options.status ?? 'active',
      now,
      now,
    )
    .run();
  const applicationId = Number(application.meta.last_row_id);

  const storeAppPublicId = newPublicId();
  const storeApp = await testEnv.DB.prepare(
    `INSERT INTO store_apps
       (public_id, workspace_id, application_id, store_type, external_app_id, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      storeAppPublicId,
      workspaceId,
      applicationId,
      'mock',
      `ext-${storeAppPublicId.slice(-8)}`,
      options.storeAppStatus ?? 'active',
      now,
      now,
    )
    .run();

  return {
    id: applicationId,
    publicId: applicationPublicId,
    storeAppId: Number(storeApp.meta.last_row_id),
  };
}

async function seedReview(
  workspaceId: number,
  app: SeededApp,
  options: { rating: number; sourceCreatedAt: string; status?: string },
): Promise<void> {
  const now = new Date('2026-05-20T00:00:00.000Z').toISOString();
  const publicId = newPublicId();
  await testEnv.DB.prepare(
    `INSERT INTO reviews
       (public_id, workspace_id, application_id, store_app_id, store_type, external_review_id,
        rating, title, content, author_name, country_code, source_created_at, first_seen_at,
        last_synced_at, internal_status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      publicId,
      workspaceId,
      app.id,
      app.storeAppId,
      'mock',
      `ext-review-${publicId.slice(-10)}`,
      options.rating,
      'Title',
      'Content',
      'Author',
      'US',
      new Date(options.sourceCreatedAt).toISOString(),
      now,
      now,
      options.status ?? 'unprocessed',
      now,
      now,
    )
    .run();
}

async function seedSyncConfig(
  workspaceId: number,
  app: SeededApp,
  options: {
    enabled?: number;
    intervalMinutes?: number;
    lastSyncedAt?: string | null;
    lastErrorAt?: string | null;
  } = {},
): Promise<void> {
  const now = new Date().toISOString();
  await testEnv.DB.prepare(
    `INSERT INTO store_sync_configs
       (workspace_id, store_app_id, enabled, interval_minutes, last_synced_at, last_error_at,
        created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      workspaceId,
      app.storeAppId,
      options.enabled ?? 1,
      options.intervalMinutes ?? 15,
      options.lastSyncedAt ?? null,
      options.lastErrorAt ?? null,
      now,
      now,
    )
    .run();
}

async function seedTask(
  workspaceId: number,
  app: SeededApp,
  status: string,
): Promise<void> {
  const now = new Date().toISOString();
  await testEnv.DB.prepare(
    `INSERT INTO review_tasks
       (public_id, workspace_id, store_app_id, status, scheduled_at, finished_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(newPublicId(), workspaceId, app.storeAppId, status, now, now, now, now)
    .run();
}

function auth(owner: RegisteredUser): { cookie: string; headers: Record<string, string> } {
  const { cookie } = owner;
  return { cookie, headers: { 'x-workspace-id': owner.workspacePublicId } };
}

const FROM = '2026-05-01T00:00:00.000Z';
const TO = '2026-06-01T00:00:00.000Z';
const RANGE = `from=${encodeURIComponent(FROM)}&to=${encodeURIComponent(TO)}`;

describe('analytics', () => {
  test('overview aggregates totals, previous period, and scope', async () => {
    const owner = await registerUser('analytics-overview');
    const workspaceId = await workspaceInternalId(owner.workspacePublicId);
    const alpha = await seedApp(workspaceId, { name: 'Alpha' });
    const beta = await seedApp(workspaceId, { name: 'Beta' });
    await seedApp(workspaceId, {
      name: 'Archived',
      status: 'archived',
      storeAppStatus: 'disabled',
    });

    await seedReview(workspaceId, alpha, { rating: 5, sourceCreatedAt: '2026-05-02T00:00:00.000Z' });
    await seedReview(workspaceId, alpha, {
      rating: 1,
      sourceCreatedAt: '2026-05-03T00:00:00.000Z',
      status: 'processing',
    });
    await seedReview(workspaceId, alpha, {
      rating: 3,
      sourceCreatedAt: '2026-04-15T00:00:00.000Z',
      status: 'resolved',
    });
    await seedReview(workspaceId, beta, { rating: 4, sourceCreatedAt: '2026-05-04T00:00:00.000Z' });
    const archived = await testEnv.DB.prepare(
      `SELECT id, public_id AS publicId FROM applications WHERE workspace_id = ? AND name = 'Archived'`,
    )
      .bind(workspaceId)
      .first<{ id: number; publicId: string }>();
    const archivedStoreApp = await testEnv.DB.prepare(
      'SELECT id FROM store_apps WHERE application_id = ?',
    )
      .bind(archived!.id)
      .first<{ id: number }>();
    await testEnv.DB.prepare(
      `INSERT INTO reviews
         (public_id, workspace_id, application_id, store_app_id, store_type, external_review_id,
          rating, source_created_at, first_seen_at, last_synced_at, internal_status, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'mock', ?, 1, '2026-05-05T00:00:00.000Z', ?, ?, 'unprocessed', ?, ?)`,
    )
      .bind(
        newPublicId(),
        workspaceId,
        archived!.id,
        archivedStoreApp!.id,
        `ext-archived-${newPublicId().slice(-8)}`,
        FROM,
        FROM,
        FROM,
        FROM,
      )
      .run();
    await seedSyncConfig(workspaceId, alpha, { lastSyncedAt: '2026-05-15T00:00:00.000Z' });

    const res = await api(`/analytics/overview?${RANGE}`, auth(owner));
    expect(res.status).toBe(200);
    expect(res.body.data.range).toEqual({ from: FROM, to: TO });
    expect(res.body.data.scope).toEqual({ applicationId: null });
    expect(res.body.data.totals).toMatchObject({
      reviewCount: 3,
      previousReviewCount: 1,
      changePercent: 200,
      lowRatingCount: 1,
      lowRatingRatio: 33.3,
      averageRating: 3.33,
      pendingCount: 3,
      applicationCount: 2,
      storeAppCount: 2,
      lastSyncedAt: '2026-05-15T00:00:00.000Z',
    });

    const scoped = await api(
      `/analytics/overview?${RANGE}&applicationId=${alpha.publicId}`,
      auth(owner),
    );
    expect(scoped.body.data.scope).toEqual({ applicationId: alpha.publicId });
    expect(scoped.body.data.totals).toMatchObject({
      reviewCount: 2,
      previousReviewCount: 1,
      changePercent: 100,
      lowRatingCount: 1,
      lowRatingRatio: 50,
      averageRating: 3,
      pendingCount: 2,
    });

    const wrongWorkspace = await registerUser('analytics-overview-other');
    const empty = await api(`/analytics/overview?${RANGE}`, auth(wrongWorkspace));
    expect(empty.body.data.totals.reviewCount).toBe(0);
    expect(empty.body.data.totals.changePercent).toBeNull();
    expect(empty.body.data.totals.averageRating).toBeNull();
  });

  test('trend buckets by day and week', async () => {
    const owner = await registerUser('analytics-trend');
    const workspaceId = await workspaceInternalId(owner.workspacePublicId);
    const app = await seedApp(workspaceId);

    await seedReview(workspaceId, app, { rating: 5, sourceCreatedAt: '2026-05-02T10:00:00.000Z' });
    await seedReview(workspaceId, app, { rating: 1, sourceCreatedAt: '2026-05-03T10:00:00.000Z' });
    await seedReview(workspaceId, app, { rating: 4, sourceCreatedAt: '2026-05-04T10:00:00.000Z' });
    await seedReview(workspaceId, app, { rating: 3, sourceCreatedAt: '2026-06-02T10:00:00.000Z' });

    const daily = await api(`/analytics/reviews/trend?${RANGE}`, auth(owner));
    expect(daily.status).toBe(200);
    expect(daily.body.data.granularity).toBe('day');
    expect(daily.body.data.points).toEqual([
      { bucket: '2026-05-02', reviewCount: 1, averageRating: 5, lowRatingCount: 0 },
      { bucket: '2026-05-03', reviewCount: 1, averageRating: 1, lowRatingCount: 1 },
      { bucket: '2026-05-04', reviewCount: 1, averageRating: 4, lowRatingCount: 0 },
    ]);

    const weekly = await api(
      `/analytics/reviews/trend?${RANGE}&granularity=week`,
      auth(owner),
    );
    expect(weekly.body.data.granularity).toBe('week');
    // SQLite's %W buckets weeks starting Monday: May 2-3 fall in W17, May 4 starts W18.
    expect(weekly.body.data.points).toHaveLength(2);
    expect(weekly.body.data.points[0].bucket).toMatch(/^2026-W\d{2}$/);
    expect(weekly.body.data.points[0].reviewCount).toBe(2);
    expect(weekly.body.data.points[1].bucket).toMatch(/^2026-W\d{2}$/);
    expect(weekly.body.data.points[1].reviewCount).toBe(1);

    const invalidGranularity = await api(
      `/analytics/reviews/trend?${RANGE}&granularity=hour`,
      auth(owner),
    );
    expect(invalidGranularity.status).toBe(400);
    expect(invalidGranularity.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('distribution and comparison mirror the range', async () => {
    const owner = await registerUser('analytics-distribution');
    const workspaceId = await workspaceInternalId(owner.workspacePublicId);
    const alpha = await seedApp(workspaceId, { name: 'Alpha' });
    const beta = await seedApp(workspaceId, { name: 'Beta' });
    const archived = await seedApp(workspaceId, { name: 'Gamma', status: 'archived' });

    await seedReview(workspaceId, alpha, { rating: 5, sourceCreatedAt: '2026-05-02T00:00:00.000Z' });
    await seedReview(workspaceId, alpha, { rating: 1, sourceCreatedAt: '2026-05-03T00:00:00.000Z' });
    await seedReview(workspaceId, beta, { rating: 4, sourceCreatedAt: '2026-05-04T00:00:00.000Z' });
    await seedReview(workspaceId, archived, {
      rating: 1,
      sourceCreatedAt: '2026-05-05T00:00:00.000Z',
    });

    const distribution = await api(`/analytics/reviews/distribution?${RANGE}`, auth(owner));
    expect(distribution.status).toBe(200);
    expect(distribution.body.data.total).toBe(3);
    expect(distribution.body.data.averageRating).toBe(3.33);
    expect(distribution.body.data.buckets).toEqual([
      { rating: 5, reviewCount: 1, ratio: 33.3 },
      { rating: 4, reviewCount: 1, ratio: 33.3 },
      { rating: 3, reviewCount: 0, ratio: 0 },
      { rating: 2, reviewCount: 0, ratio: 0 },
      { rating: 1, reviewCount: 1, ratio: 33.3 },
    ]);

    const emptyDistribution = await api(
      `/analytics/reviews/distribution?${RANGE}&applicationId=${archived.publicId}`,
      auth(owner),
    );
    expect(emptyDistribution.body.data.total).toBe(0);
    expect(emptyDistribution.body.data.averageRating).toBeNull();
    expect(emptyDistribution.body.data.buckets[0].ratio).toBeNull();

    const comparison = await api(`/analytics/applications/comparison?${RANGE}`, auth(owner));
    expect(comparison.status).toBe(200);
    expect(comparison.body.data.applications).toEqual([
      {
        id: alpha.publicId,
        name: 'Alpha',
        iconUrl: null,
        reviewCount: 2,
        averageRating: 3,
        lowRatingCount: 1,
      },
      {
        id: beta.publicId,
        name: 'Beta',
        iconUrl: null,
        reviewCount: 1,
        averageRating: 4,
        lowRatingCount: 0,
      },
    ]);
  });

  test('sync health classifies each store app', async () => {
    const owner = await registerUser('analytics-sync');
    const workspaceId = await workspaceInternalId(owner.workspacePublicId);
    const healthy = await seedApp(workspaceId, { name: 'Healthy' });
    const delayed = await seedApp(workspaceId, { name: 'Delayed' });
    const stale = await seedApp(workspaceId, { name: 'Stale' });
    const failing = await seedApp(workspaceId, { name: 'Failing' });
    const never = await seedApp(workspaceId, { name: 'Never' });
    const paused = await seedApp(workspaceId, { name: 'Paused', storeAppStatus: 'paused' });
    await seedApp(workspaceId, { name: 'Archived', status: 'archived' });

    const minutesAgo = (minutes: number): string =>
      new Date(Date.now() - minutes * 60_000).toISOString();

    await seedSyncConfig(workspaceId, healthy, { lastSyncedAt: minutesAgo(5) });
    await seedSyncConfig(workspaceId, delayed, { lastSyncedAt: minutesAgo(3 * 60) });
    await seedSyncConfig(workspaceId, stale, { lastSyncedAt: minutesAgo(3 * 24 * 60) });
    await seedSyncConfig(workspaceId, failing, {
      lastSyncedAt: minutesAgo(120),
      lastErrorAt: minutesAgo(30),
    });
    await seedSyncConfig(workspaceId, never, {});
    await seedSyncConfig(workspaceId, paused, { enabled: 0, lastSyncedAt: minutesAgo(5) });
    await seedTask(workspaceId, healthy, 'succeeded');

    const res = await api('/analytics/sync-health', auth(owner));
    expect(res.status).toBe(200);
    const byName = new Map<string, Record<string, any>>(
      res.body.data.items.map((item: any) => [item.application.name, item]),
    );
    expect(byName.size).toBe(6);
    expect(byName.get('Healthy')!.state).toBe('healthy');
    expect(byName.get('Healthy')!.freshnessMinutes).toBeGreaterThanOrEqual(4);
    expect(byName.get('Healthy')!.freshnessMinutes).toBeLessThanOrEqual(6);
    expect(byName.get('Delayed')!.state).toBe('delayed');
    expect(byName.get('Stale')!.state).toBe('stale');
    expect(byName.get('Failing')!.state).toBe('failing');
    expect(byName.get('Never')!.state).toBe('never');
    expect(byName.get('Never')!.freshnessMinutes).toBeNull();
    expect(byName.get('Paused')!.state).toBe('paused');
    expect(byName.get('Paused')!.syncEnabled).toBe(false);
    expect(byName.has('Archived')).toBe(false);

    const scoped = await api(
      `/analytics/sync-health?applicationId=${healthy.publicId}`,
      auth(owner),
    );
    expect(scoped.body.data.items).toHaveLength(1);
    expect(scoped.body.data.items[0].application.id).toBe(healthy.publicId);
  });

  test('rejects invalid ranges and unknown applications', async () => {
    const owner = await registerUser('analytics-errors');

    const inverted = await api(
      `/analytics/overview?from=${encodeURIComponent(TO)}&to=${encodeURIComponent(FROM)}`,
      auth(owner),
    );
    expect(inverted.status).toBe(400);
    expect(inverted.body.error.code).toBe('INVALID_DATE_RANGE');

    const tooLarge = await api(
      `/analytics/overview?from=2025-01-01T00:00:00.000Z&to=2026-06-01T00:00:00.000Z`,
      auth(owner),
    );
    expect(tooLarge.status).toBe(400);
    expect(tooLarge.body.error.code).toBe('DATE_RANGE_TOO_LARGE');

    const unknownApp = await api(
      `/analytics/overview?applicationId=${newPublicId()}`,
      auth(owner),
    );
    expect(unknownApp.status).toBe(404);
    expect(unknownApp.body.error.code).toBe('APPLICATION_NOT_FOUND');

    const badDate = await api('/analytics/overview?from=not-a-date', auth(owner));
    expect(badDate.status).toBe(400);
    expect(badDate.body.error.code).toBe('VALIDATION_ERROR');
  });
});
