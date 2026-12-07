import { describe, expect, test } from 'vitest';
import { newPublicId } from '../src/lib/ids';
import { api, apiRaw, registerUser, testEnv, type RegisteredUser } from './helpers';

interface SeededApp {
  id: number;
  publicId: string;
  storeAppId: number;
  storeAppPublicId: string;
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
  options: { name?: string; status?: string; storeType?: string } = {},
): Promise<SeededApp> {
  const now = new Date().toISOString();
  const applicationPublicId = newPublicId();
  const storeAppPublicId = newPublicId();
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

  const storeApp = await testEnv.DB.prepare(
    `INSERT INTO store_apps
       (public_id, workspace_id, application_id, store_type, external_app_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      storeAppPublicId,
      workspaceId,
      applicationId,
      options.storeType ?? 'mock',
      `ext-${storeAppPublicId.slice(-8)}`,
      now,
      now,
    )
    .run();

  return {
    id: applicationId,
    publicId: applicationPublicId,
    storeAppId: Number(storeApp.meta.last_row_id),
    storeAppPublicId,
  };
}

async function seedReview(
  workspaceId: number,
  app: SeededApp,
  options: {
    rating: number;
    title?: string;
    content?: string;
    author?: string;
    country?: string;
    status?: string;
    sourceCreatedAt?: string;
    storeType?: string;
  },
): Promise<string> {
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
      options.storeType ?? 'mock',
      `ext-review-${publicId.slice(-10)}`,
      options.rating,
      options.title ?? 'Title',
      options.content ?? 'Content',
      options.author ?? 'Author',
      options.country ?? 'US',
      options.sourceCreatedAt ?? now,
      now,
      now,
      options.status ?? 'unprocessed',
      now,
      now,
    )
    .run();
  return publicId;
}

function auth(owner: RegisteredUser): { cookie: string; headers: Record<string, string> } {
  const { cookie } = owner;
  return {
    cookie,
    headers: { 'x-workspace-id': owner.workspacePublicId },
  };
}

function sessionFor(user: RegisteredUser): { cookie: string } {
  const { cookie } = user;
  return { cookie };
}

describe('reviews', () => {
  test('lists, paginates, and filters reviews excluding archived applications', async () => {
    const owner = await registerUser('reviews-list');
    const workspaceId = await workspaceInternalId(owner.workspacePublicId);
    const app = await seedApp(workspaceId, { name: 'Alpha' });
    const archived = await seedApp(workspaceId, { name: 'Archived', status: 'archived' });

    await seedReview(workspaceId, app, {
      rating: 5,
      title: 'Great',
      content: 'Loved it',
      author: 'Alice',
      country: 'US',
      sourceCreatedAt: '2026-05-10T12:00:00.000Z',
    });
    await seedReview(workspaceId, app, {
      rating: 2,
      title: 'Buggy',
      content: 'Crashes on launch',
      author: 'Bob',
      country: 'CN',
      status: 'processing',
      sourceCreatedAt: '2026-05-11T00:00:00.000Z',
    });
    await seedReview(workspaceId, app, {
      rating: 4,
      title: 'Good',
      content: 'Nice UI',
      author: 'Alice',
      country: 'CN',
      status: 'resolved',
      sourceCreatedAt: '2026-05-12T00:00:00.000Z',
    });
    await seedReview(workspaceId, archived, {
      rating: 1,
      title: 'Old',
      content: 'Archived app review',
      country: 'US',
      sourceCreatedAt: '2026-05-13T00:00:00.000Z',
    });

    const listed = await api('/reviews?pageSize=50', auth(owner));
    expect(listed.status).toBe(200);
    expect(listed.body.meta.total).toBe(3);
    expect(listed.body.data).toHaveLength(3);
    const first = listed.body.data[0];
    expect(first.application).toEqual({
      id: app.publicId,
      name: 'Alpha',
      iconUrl: null,
    });
    expect(first.storeApp.id).toBe(app.storeAppPublicId);
    expect(first).not.toHaveProperty('content');
    expect(first.contentExcerpt).toBeTypeOf('string');
    // newest first by default (source_created_at DESC)
    expect(first.title).toBe('Good');

    const byApplication = await api(`/reviews?applicationId=${app.publicId}`, auth(owner));
    expect(byApplication.body.meta.total).toBe(3);

    const byStatus = await api('/reviews?status=resolved', auth(owner));
    expect(byStatus.body.meta.total).toBe(1);
    expect(byStatus.body.data[0].title).toBe('Good');

    const byRating = await api('/reviews?rating=2', auth(owner));
    expect(byRating.body.meta.total).toBe(1);
    expect(byRating.body.data[0].title).toBe('Buggy');

    const byCountry = await api('/reviews?country=cn', auth(owner));
    expect(byCountry.body.meta.total).toBe(2);

    const byStore = await api('/reviews?storeType=mock', auth(owner));
    expect(byStore.body.meta.total).toBe(3);

    const byKeywordAuthor = await api('/reviews?keyword=alice', auth(owner));
    expect(byKeywordAuthor.body.meta.total).toBe(2);

    const byKeywordContent = await api('/reviews?keyword=crashes', auth(owner));
    expect(byKeywordContent.body.meta.total).toBe(1);

    const byDate = await api(
      '/reviews?from=2026-05-11T00:00:00.000Z&to=2026-05-12T00:00:00.000Z',
      auth(owner),
    );
    expect(byDate.body.meta.total).toBe(2);

    const page2 = await api('/reviews?pageSize=2&page=2', auth(owner));
    expect(page2.body.data).toHaveLength(1);
    expect(page2.body.meta).toMatchObject({ page: 2, pageSize: 2, total: 3 });

    const invalidSort = await api('/reviews?sort=nope', auth(owner));
    expect(invalidSort.status).toBe(400);
    expect(invalidSort.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('returns country facets scoped to the workspace', async () => {
    const owner = await registerUser('reviews-countries');
    const workspaceId = await workspaceInternalId(owner.workspacePublicId);
    const app = await seedApp(workspaceId);
    const archived = await seedApp(workspaceId, { status: 'archived' });

    await seedReview(workspaceId, app, { rating: 5, country: 'US' });
    await seedReview(workspaceId, app, { rating: 4, country: 'CN' });
    await seedReview(workspaceId, app, { rating: 3, country: 'CN' });
    await seedReview(workspaceId, archived, { rating: 1, country: 'US' });

    const res = await api('/reviews/countries', auth(owner));
    expect(res.status).toBe(200);
    expect(res.body.data.countries).toEqual([
      { countryCode: 'CN', count: 2 },
      { countryCode: 'US', count: 1 },
    ]);

    const other = await registerUser('reviews-countries-other');
    const empty = await api('/reviews/countries', auth(other));
    expect(empty.body.data.countries).toEqual([]);
  });

  test('returns detail, records status changes, and manages notes', async () => {
    const owner = await registerUser('reviews-detail');
    const workspaceId = await workspaceInternalId(owner.workspacePublicId);
    const app = await seedApp(workspaceId);
    const reviewId = await seedReview(workspaceId, app, {
      rating: 3,
      title: 'Okay',
      content: 'It is fine',
    });

    const detail = await api(`/reviews/${reviewId}`, auth(owner));
    expect(detail.status).toBe(200);
    expect(detail.body.data).toMatchObject({
      id: reviewId,
      content: 'It is fine',
      internalStatus: 'unprocessed',
      events: [],
      notes: [],
    });

    const updated = await api(`/reviews/${reviewId}/status`, {
      method: 'PATCH',
      body: { status: 'resolved' },
      ...auth(owner),
    });
    expect(updated.status).toBe(200);
    expect(updated.body.data.internalStatus).toBe('resolved');
    expect(updated.body.data.content).toBe('It is fine');

    const events = await api(`/reviews/${reviewId}/events`, auth(owner));
    expect(events.body.data).toHaveLength(1);
    expect(events.body.data[0]).toMatchObject({
      eventType: 'status_changed',
      oldValues: { internalStatus: 'unprocessed' },
      newValues: { internalStatus: 'resolved' },
      source: 'user',
    });

    const note = await api(`/reviews/${reviewId}/notes`, {
      method: 'POST',
      body: { content: '  跟进中  ' },
      ...auth(owner),
    });
    expect(note.status).toBe(201);
    expect(note.body.data.content).toBe('跟进中');
    expect(note.body.data.author).toEqual({
      id: owner.userPublicId,
      displayName: 'reviews-detail',
    });

    const notes = await api(`/reviews/${reviewId}/notes`, auth(owner));
    expect(notes.body.data.total).toBe(1);
    expect(notes.body.data.items[0].id).toBe(note.body.data.id);

    const missing = await api(`/reviews/${newPublicId()}`, auth(owner));
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('REVIEW_NOT_FOUND');

    const invalid = await api(`/reviews/${reviewId}/status`, {
      method: 'PATCH',
      body: { status: 'done' },
      ...auth(owner),
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('publishes mock replies once and rejects unsupported stores', async () => {
    const owner = await registerUser('reviews-reply');
    const workspaceId = await workspaceInternalId(owner.workspacePublicId);
    const mockApp = await seedApp(workspaceId, { name: 'Mock' });
    const reviewId = await seedReview(workspaceId, mockApp, { rating: 5 });

    const replied = await api(`/reviews/${reviewId}/reply`, {
      method: 'POST',
      body: { body: ' 感谢反馈 ' },
      ...auth(owner),
    });
    expect(replied.status).toBe(200);
    expect(replied.body.data.developerReply).toBe('感谢反馈');
    expect(replied.body.data.developerReplyAt).toBeTruthy();

    const events = await api(`/reviews/${reviewId}/events`, auth(owner));
    expect(events.body.data[0].eventType).toBe('replied');
    expect(events.body.data[0].newValues.body).toBe('感谢反馈');
    expect(events.body.data[0].source).toBe('user');

    const again = await api(`/reviews/${reviewId}/reply`, {
      method: 'POST',
      body: { body: 'again' },
      ...auth(owner),
    });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('REVIEW_ALREADY_REPLIED');

    const huaweiApp = await seedApp(workspaceId, { name: 'Huawei', storeType: 'huawei' });
    const huaweiReview = await seedReview(workspaceId, huaweiApp, {
      rating: 4,
      storeType: 'huawei',
    });
    const unsupported = await api(`/reviews/${huaweiReview}/reply`, {
      method: 'POST',
      body: { body: 'hello' },
      ...auth(owner),
    });
    expect(unsupported.status).toBe(422);
    expect(unsupported.body.error.code).toBe('REPLY_NOT_SUPPORTED');

    const xiaomiApp = await seedApp(workspaceId, { name: 'Xiaomi', storeType: 'xiaomi' });
    const xiaomiReview = await seedReview(workspaceId, xiaomiApp, {
      rating: 4,
      storeType: 'xiaomi',
    });
    const unknownStore = await api(`/reviews/${xiaomiReview}/reply`, {
      method: 'POST',
      body: { body: 'hello' },
      ...auth(owner),
    });
    expect(unknownStore.status).toBe(422);
    expect(unknownStore.body.error.code).toBe('STORE_NOT_SUPPORTED');
  });

  test('bulk updates internal status and reports unknown ids', async () => {
    const owner = await registerUser('reviews-bulk');
    const workspaceId = await workspaceInternalId(owner.workspacePublicId);
    const app = await seedApp(workspaceId, { name: 'Bulk App' });
    const first = await seedReview(workspaceId, app, { rating: 1 });
    const second = await seedReview(workspaceId, app, { rating: 2 });
    const missing = newPublicId();

    const response = await api('/reviews/bulk-status', {
      method: 'PATCH',
      ...auth(owner),
      body: { ids: [first, second, missing], status: 'resolved' },
    });
    expect(response.status).toBe(200);
    expect(response.body.data.updated).toBe(2);
    expect(response.body.data.missing).toEqual([missing]);

    for (const id of [first, second]) {
      const detail = await api(`/reviews/${id}`, auth(owner));
      expect(detail.body.data.internalStatus).toBe('resolved');
      const statusEvent = detail.body.data.events.find(
        (event: { eventType: string }) => event.eventType === 'status_changed',
      );
      expect(statusEvent).toBeTruthy();
    }
  });

  test('exports filtered reviews as CSV', async () => {
    const owner = await registerUser('reviews-export');
    const workspaceId = await workspaceInternalId(owner.workspacePublicId);
    const app = await seedApp(workspaceId, { name: 'Export App' });
    await seedReview(workspaceId, app, {
      rating: 1,
      title: '崩溃, 很严重',
      content: '打开就闪退',
      country: 'CN',
    });
    await seedReview(workspaceId, app, { rating: 5, title: 'Nice', content: 'Great app' });

    const response = await apiRaw('/reviews/export?rating=1', auth(owner));
    expect(response.status).toBe(200);
    expect(String(response.headers.get('content-type'))).toContain('text/csv');
    expect(String(response.headers.get('content-disposition'))).toContain('attachment');
    const csv = await response.text();
    const lines = csv.trim().split('\n');
    expect(lines[0]).toContain('应用');
    expect(lines[0]).toContain('评分');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('"崩溃, 很严重"');
    expect(lines[1]).toContain('Export App');
  });

  test('denies access without workspace context or membership', async () => {
    const owner = await registerUser('reviews-scope');
    const outsider = await registerUser('reviews-scope-outsider');
    const workspaceId = await workspaceInternalId(owner.workspacePublicId);
    const app = await seedApp(workspaceId);
    const reviewId = await seedReview(workspaceId, app, { rating: 3 });

    const { cookie } = owner;
    const noWorkspace = await api('/reviews', { cookie });
    expect(noWorkspace.status).toBe(400);
    expect(noWorkspace.body.error.code).toBe('WORKSPACE_REQUIRED');

    const denied = await api(`/reviews/${reviewId}`, {
      ...sessionFor(outsider),
      headers: { 'x-workspace-id': owner.workspacePublicId },
    });
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('WORKSPACE_ACCESS_DENIED');
  });
});
