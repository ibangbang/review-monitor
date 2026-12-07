import { describe, expect, it } from 'vitest';
import { api, registerUser, testEnv, type RegisteredUser } from './helpers';

const PRIVATE_KEY = 'test-private-key';

function auth(user: RegisteredUser, workspaceId = user.workspacePublicId) {
  return { cookie: user.cookie, headers: { 'x-workspace-id': workspaceId } };
}

async function createApplication(user: RegisteredUser, body: Record<string, unknown> = {}) {
  const res = await api('/applications', {
    method: 'POST',
    body: { name: 'Demo App', ...body },
    ...auth(user),
  });
  expect(res.status).toBe(201);
  return res.body.data as { id: string; name: string; status: string };
}

async function createAppleConnection(user: RegisteredUser) {
  const res = await api('/store-connections', {
    method: 'POST',
    body: {
      storeType: 'apple',
      name: 'Apple',
      credentials: { issuerId: 'issuer-1', keyId: 'key-1', privateKey: PRIVATE_KEY },
    },
    ...auth(user),
  });
  expect(res.status).toBe(201);
  return res.body.data as { id: string; storeType: string };
}

async function addPolicy(
  user: RegisteredUser,
  applicationId: string,
  body: Record<string, unknown>,
) {
  return api(`/applications/${applicationId}/store-apps`, {
    method: 'POST',
    body,
    ...auth(user),
  });
}

describe('applications', () => {
  it('creates, lists and returns an application with stats', async () => {
    const user = await registerUser('apps');
    const created = await createApplication(user, {
      bundleId: 'com.example.demo',
      description: 'hello',
    });

    const list = await api('/applications', auth(user));
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0]).toMatchObject({
      id: created.id,
      name: 'Demo App',
      bundleId: 'com.example.demo',
      storeAppCount: 0,
      enabledStoreAppCount: 0,
      officialRating: null,
      averageRating: null,
      stores: [],
    });
    expect(list.body.meta.total).toBe(1);

    const detail = await api(`/applications/${created.id}`, auth(user));
    expect(detail.status).toBe(200);
    expect(detail.body.data.storeApps).toEqual([]);

    const missing = await api('/applications/does-not-exist', auth(user));
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('APPLICATION_NOT_FOUND');
  });

  it('manages application stores: duplicate and mock rejection, in-use guard, sync of identifiers', async () => {
    const user = await registerUser('appstores');
    const app = await createApplication(user);
    const connection = await createAppleConnection(user);

    const created = await api(`/applications/${app.id}/stores`, {
      method: 'POST',
      body: { storeType: 'apple', externalAppId: ' 123456 ', displayName: 'App' },
      ...auth(user),
    });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ storeType: 'apple', externalAppId: '123456' });

    const duplicate = await api(`/applications/${app.id}/stores`, {
      method: 'POST',
      body: { storeType: 'apple', externalAppId: '999' },
      ...auth(user),
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('APPLICATION_STORE_EXISTS');

    const mock = await api(`/applications/${app.id}/stores`, {
      method: 'POST',
      body: { storeType: 'mock' },
      ...auth(user),
    });
    expect(mock.status).toBe(400);
    expect(mock.body.error.code).toBe('STORE_TYPE_NOT_CONFIGURABLE');

    const stores = await api(`/applications/${app.id}/stores`, auth(user));
    expect(stores.body.data).toHaveLength(1);

    // Policy bound to the store, so the store config cannot be removed.
    const policy = await addPolicy(user, app.id, {
      storeType: 'apple',
      storeConnectionId: connection.id,
    });
    expect(policy.status).toBe(201);
    expect(policy.body.data.externalAppId).toBe('123456');
    expect(policy.body.data.connection).toMatchObject({ id: connection.id, status: 'active' });

    const inUse = await api(`/application-stores/${created.body.data.id}`, {
      method: 'DELETE',
      ...auth(user),
    });
    expect(inUse.status).toBe(409);
    expect(inUse.body.error.code).toBe('APPLICATION_STORE_IN_USE');

    const updated = await api(`/application-stores/${created.body.data.id}`, {
      method: 'PATCH',
      body: { externalAppId: '654321' },
      ...auth(user),
    });
    expect(updated.status).toBe(200);
    expect(updated.body.data.externalAppId).toBe('654321');

    const policies = await api(`/applications/${app.id}/store-apps`, auth(user));
    expect(policies.body.data[0].externalAppId).toBe('654321');

    await api(`/store-apps/${policy.body.data.id}`, { method: 'DELETE', ...auth(user) });
    const removed = await api(`/application-stores/${created.body.data.id}`, {
      method: 'DELETE',
      ...auth(user),
    });
    expect(removed.status).toBe(204);
  });

  it('requires an app id, keeps one policy per market and revives disabled rows', async () => {
    const user = await registerUser('policies');
    const app = await createApplication(user, { bundleId: 'com.example.mock' });
    const connection = await createAppleConnection(user);

    const noId = await addPolicy(user, app.id, {
      storeType: 'apple',
      storeConnectionId: connection.id,
    });
    expect(noId.status).toBe(422);
    expect(noId.body.error.code).toBe('STORE_APP_ID_REQUIRED');

    const noConnection = await addPolicy(user, app.id, { storeType: 'google' });
    expect(noConnection.status).toBe(400);
    expect(noConnection.body.error.code).toBe('STORE_CONNECTION_REQUIRED');

    const wrongType = await addPolicy(user, app.id, {
      storeType: 'google',
      storeConnectionId: connection.id,
    });
    expect(wrongType.status).toBe(400);
    expect(wrongType.body.error.code).toBe('STORE_TYPE_MISMATCH');

    await api(`/applications/${app.id}/stores`, {
      method: 'POST',
      body: { storeType: 'apple', externalAppId: '123456' },
      ...auth(user),
    });

    const policy = await addPolicy(user, app.id, {
      storeType: 'apple',
      storeConnectionId: connection.id,
      intervalMinutes: 30,
    });
    expect(policy.status).toBe(201);
    expect(policy.body.data.sync).toMatchObject({ enabled: true, intervalMinutes: 30 });
    expect(policy.body.data.countryCode).toBe('US');

    const duplicate = await addPolicy(user, app.id, {
      storeType: 'apple',
      storeConnectionId: connection.id,
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('STORE_APP_ALREADY_BOUND');

    // Pausing still occupies the market.
    await api(`/store-apps/${policy.body.data.id}`, {
      method: 'PATCH',
      body: { status: 'paused' },
      ...auth(user),
    });
    const pausedDuplicate = await addPolicy(user, app.id, {
      storeType: 'apple',
      storeConnectionId: connection.id,
    });
    expect(pausedDuplicate.status).toBe(409);

    // Soft delete hides the policy, and re-creating revives the same row.
    await api(`/store-apps/${policy.body.data.id}`, { method: 'DELETE', ...auth(user) });
    const hidden = await api(`/applications/${app.id}/store-apps`, auth(user));
    expect(hidden.body.data).toHaveLength(0);

    const revived = await addPolicy(user, app.id, {
      storeType: 'apple',
      storeConnectionId: connection.id,
    });
    expect(revived.status).toBe(201);
    expect(revived.body.data.id).toBe(policy.body.data.id);
    expect(revived.body.data.status).toBe('active');
    expect(revived.body.data.externalAppId).toBe('123456');

    const mockPolicy = await addPolicy(user, app.id, { storeType: 'mock' });
    expect(mockPolicy.status).toBe(201);
    expect(mockPolicy.body.data.externalAppId).toBe('com.example.mock');

    const mockDuplicate = await addPolicy(user, app.id, { storeType: 'mock' });
    expect(mockDuplicate.status).toBe(409);
  });

  it('archives applications (hiding them everywhere) and purges them permanently', async () => {
    const user = await registerUser('archive');
    const app = await createApplication(user);
    const policy = await addPolicy(user, app.id, { storeType: 'mock' });
    expect(policy.status).toBe(201);

    const archived = await api(`/applications/${app.id}`, { method: 'DELETE', ...auth(user) });
    expect(archived.status).toBe(204);

    const activeList = await api('/applications', auth(user));
    expect(activeList.body.data).toHaveLength(0);

    const archivedList = await api('/applications?status=archived', auth(user));
    expect(archivedList.body.data).toHaveLength(1);

    const policies = await api('/store-apps', auth(user));
    expect(policies.body.data).toHaveLength(0);

    const detail = await api(`/applications/${app.id}`, auth(user));
    expect(detail.body.data.status).toBe('archived');
    expect(detail.body.data.storeApps).toHaveLength(0);

    const purged = await api(`/applications/${app.id}/permanent`, {
      method: 'DELETE',
      ...auth(user),
    });
    expect(purged.status).toBe(204);

    const gone = await api(`/applications/${app.id}`, auth(user));
    expect(gone.status).toBe(404);
    const configs = await testEnv.DB.prepare(
      'SELECT COUNT(*) AS count FROM store_sync_configs WHERE workspace_id = (SELECT id FROM workspaces WHERE public_id = ?)',
    )
      .bind(user.workspacePublicId)
      .first<{ count: number }>();
    expect(Number(configs?.count)).toBe(0);
  });

  it('enqueues sync tasks, rejects duplicates and replaces stale queued tasks', async () => {
    const user = await registerUser('sync');
    const app = await createApplication(user);
    const policy = (await addPolicy(user, app.id, { storeType: 'mock' })).body.data as {
      id: string;
      sync: { nextSyncAt: string | null };
    };

    const first = await api(`/store-apps/${policy.id}/sync`, { method: 'POST', ...auth(user) });
    expect(first.status).toBe(201);
    expect(first.body.data.taskId).toBeTruthy();
    expect(first.body.data.queuedAt).toBeTruthy();

    const tasks = await testEnv.DB.prepare(
      `SELECT public_id, status, scheduled_at FROM review_tasks
        WHERE store_app_id = (SELECT id FROM store_apps WHERE public_id = ?)`,
    )
      .bind(policy.id)
      .all<{ public_id: string; status: string; scheduled_at: string }>();
    expect(tasks.results).toHaveLength(1);
    expect(tasks.results[0]!.status).toBe('pending');

    const again = await api(`/store-apps/${policy.id}/sync`, { method: 'POST', ...auth(user) });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('SYNC_ALREADY_RUNNING');

    const staleAt = new Date(Date.now() - 20 * 60 * 1000).toISOString();
    await testEnv.DB.prepare('UPDATE review_tasks SET scheduled_at = ? WHERE public_id = ?')
      .bind(staleAt, first.body.data.taskId)
      .run();

    const replacement = await api(`/store-apps/${policy.id}/sync`, {
      method: 'POST',
      ...auth(user),
    });
    expect(replacement.status).toBe(201);

    const after = await testEnv.DB.prepare(
      `SELECT public_id, status, error_code FROM review_tasks
        WHERE store_app_id = (SELECT id FROM store_apps WHERE public_id = ?)
        ORDER BY id ASC`,
    )
      .bind(policy.id)
      .all<{ public_id: string; status: string; error_code: string | null }>();
    expect(after.results).toHaveLength(2);
    expect(after.results[0]).toMatchObject({ status: 'cancelled', error_code: 'STALE_QUEUED' });
    expect(after.results[1]).toMatchObject({ status: 'pending' });

    await api(`/store-apps/${policy.id}`, {
      method: 'PATCH',
      body: { status: 'paused' },
      ...auth(user),
    });
    const paused = await api(`/store-apps/${policy.id}/sync`, { method: 'POST', ...auth(user) });
    expect(paused.status).toBe(422);
    expect(paused.body.error.code).toBe('STORE_APP_NOT_ACTIVE');
  });

  it('isolates applications between workspaces', async () => {
    const owner = await registerUser('owner');
    const stranger = await registerUser('stranger');
    const app = await createApplication(owner);

    const list = await api('/applications', auth(stranger));
    expect(list.body.data).toHaveLength(0);

    const detail = await api(`/applications/${app.id}`, auth(stranger));
    expect(detail.status).toBe(404);
  });
});
