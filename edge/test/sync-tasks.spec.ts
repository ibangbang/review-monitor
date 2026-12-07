import { describe, expect, it } from 'vitest';
import { api, registerUser, testEnv, type RegisteredUser } from './helpers';

function auth(user: RegisteredUser) {
  return { cookie: user.cookie, headers: { 'x-workspace-id': user.workspacePublicId } };
}

async function setup(user: RegisteredUser) {
  const app = await api('/applications', {
    method: 'POST',
    body: { name: 'Sync App', bundleId: 'com.example.sync' },
    ...auth(user),
  });
  expect(app.status).toBe(201);
  const appId = app.body.data.id as string;

  const policy = await api(`/applications/${appId}/store-apps`, {
    method: 'POST',
    body: { storeType: 'mock' },
    ...auth(user),
  });
  expect(policy.status).toBe(201);
  const storeAppId = policy.body.data.id as string;

  const sync = await api(`/store-apps/${storeAppId}/sync`, { method: 'POST', ...auth(user) });
  expect(sync.status).toBe(201);
  return { appId, storeAppId, taskId: sync.body.data.taskId as string };
}

async function internalTaskId(publicId: string): Promise<number> {
  const row = await testEnv.DB.prepare('SELECT id FROM review_tasks WHERE public_id = ?')
    .bind(publicId)
    .first<{ id: number }>();
  if (!row) throw new Error(`task ${publicId} not found`);
  return row.id;
}

describe('sync task history', () => {
  it('lists queued sync tasks with application and store context', async () => {
    const user = await registerUser('sync-history');
    const { appId, taskId } = await setup(user);

    const list = await api('/sync-tasks', auth(user));
    expect(list.status).toBe(200);
    expect(list.body.meta.total).toBe(1);
    const [task] = list.body.data;
    expect(task).toMatchObject({
      id: taskId,
      taskType: 'sync_reviews',
      status: 'pending',
      fetchedCount: 0,
      insertedCount: 0,
      updatedCount: 0,
      errorCode: null,
    });
    expect(task.application).toEqual({ id: appId, name: 'Sync App' });
    expect(task.store.storeType).toBe('mock');
    expect(task.store.externalAppId).toBe('com.example.sync');

    expect((await api(`/sync-tasks?status=failed`, auth(user))).body.meta.total).toBe(0);
    expect((await api(`/sync-tasks?storeType=apple`, auth(user))).body.meta.total).toBe(0);
    expect((await api(`/sync-tasks?storeType=mock`, auth(user))).body.meta.total).toBe(1);
    expect((await api(`/sync-tasks?applicationId=${appId}`, auth(user))).body.meta.total).toBe(1);
    expect((await api(`/sync-tasks?applicationId=does-not-exist`, auth(user))).body.meta.total).toBe(0);
  });

  it('supports the days window and derives the duration from timestamps', async () => {
    const user = await registerUser('sync-window');
    const { taskId } = await setup(user);
    const internalId = await internalTaskId(taskId);

    const old = new Date(Date.now() - 10 * 86_400_000).toISOString();
    await testEnv.DB.prepare('UPDATE review_tasks SET created_at = ? WHERE id = ?')
      .bind(old, internalId)
      .run();

    expect((await api('/sync-tasks?days=3', auth(user))).body.meta.total).toBe(0);
    expect((await api('/sync-tasks?days=30', auth(user))).body.meta.total).toBe(1);

    await testEnv.DB.prepare(
      `UPDATE review_tasks SET status = 'succeeded', started_at = ?, finished_at = ?,
        fetched_count = 12, inserted_count = 3, updated_count = 2 WHERE id = ?`,
    )
      .bind('2026-12-07T10:00:00.000Z', '2026-12-07T10:00:02.500Z', internalId)
      .run();

    const list = await api('/sync-tasks?status=succeeded', auth(user));
    expect(list.body.meta.total).toBe(1);
    expect(list.body.data[0]).toMatchObject({
      durationMs: 2500,
      fetchedCount: 12,
      insertedCount: 3,
      updatedCount: 2,
    });
  });

  it('returns task detail with its attempt history and hides other workspaces', async () => {
    const user = await registerUser('sync-detail');
    const other = await registerUser('sync-detail-other');
    const { taskId } = await setup(user);
    const internalId = await internalTaskId(taskId);

    await testEnv.DB.prepare(
      `INSERT INTO review_task_attempts (task_id, attempt_no, status, started_at, finished_at,
        duration_ms, fetched_count, inserted_count, updated_count, error_code, error_message, debug, created_at)
       VALUES (?, 1, 'failed', ?, ?, 1800, 4, 0, 0, 'STORE_UPSTREAM_ERROR', 'boom', ?, ?)`,
    )
      .bind(
        internalId,
        '2026-12-07T09:00:00.000Z',
        '2026-12-07T09:00:01.800Z',
        '[{"page":1,"status":500,"body":"oops"}]',
        '2026-12-07T09:00:00.000Z',
      )
      .run();

    const detail = await api(`/sync-tasks/${taskId}`, auth(user));
    expect(detail.status).toBe(200);
    expect(detail.body.data.id).toBe(taskId);
    expect(detail.body.data.attemptHistory).toHaveLength(1);
    expect(detail.body.data.attemptHistory[0]).toMatchObject({
      attemptNo: 1,
      status: 'failed',
      durationMs: 1800,
      errorCode: 'STORE_UPSTREAM_ERROR',
      errorMessage: 'boom',
      debug: [{ page: 1, status: 500, body: 'oops' }],
    });

    expect((await api(`/sync-tasks/${taskId}`, auth(other))).status).toBe(404);
    expect((await api('/sync-tasks', auth(other))).body.meta.total).toBe(0);
    expect((await api('/sync-tasks/unknown-id', auth(user))).status).toBe(404);
  });
});
