import { describe, expect, it } from 'vitest';
import { api, registerUser, type RegisteredUser } from './helpers';

const PRIVATE_KEY = 'test-private-key';

const appleCredentials = { issuerId: 'issuer-1', keyId: 'key-1', privateKey: PRIVATE_KEY };

function auth(user: RegisteredUser, workspaceId = user.workspacePublicId) {
  return { cookie: user.cookie, headers: { 'x-workspace-id': workspaceId } };
}

describe('store connections', () => {
  it('creates connections, validates the credential shape and defaults the name', async () => {
    const user = await registerUser('connections');

    const created = await api('/store-connections', {
      method: 'POST',
      body: { storeType: 'apple', credentials: appleCredentials },
      ...auth(user),
    });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({
      storeType: 'apple',
      name: 'App Store',
      status: 'active',
      credentialConfigured: true,
      boundAppCount: 0,
      storeAppCount: 0,
    });
    expect(created.body.data.credentialFingerprint).toHaveLength(12);

    const missing = await api('/store-connections', {
      method: 'POST',
      body: { storeType: 'google', credentials: { clientEmail: 'a@b.c' } },
      ...auth(user),
    });
    expect(missing.status).toBe(400);
    expect(missing.body.error.code).toBe('CREDENTIAL_FIELDS_MISSING');
    expect(missing.body.error.message).toContain('privateKey');

    const unsupported = await api('/store-connections', {
      method: 'POST',
      body: { storeType: 'xiaomi', credentials: {} },
      ...auth(user),
    });
    expect(unsupported.status).toBe(400);
    expect(unsupported.body.error.code).toBe('STORE_NOT_SUPPORTED');

    const list = await api('/store-connections', auth(user));
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.meta.total).toBe(1);

    const detail = await api(`/store-connections/${created.body.data.id}`, auth(user));
    expect(detail.status).toBe(200);
    expect(detail.body.data.id).toBe(created.body.data.id);
  });

  it('validates mock credentials and toggles enabled state', async () => {
    const user = await registerUser('validate');
    const created = await api('/store-connections', {
      method: 'POST',
      body: { storeType: 'mock', name: 'Demo', credentials: {} },
      ...auth(user),
    });
    expect(created.status).toBe(201);

    const validated = await api(`/store-connections/${created.body.data.id}/validate`, {
      method: 'POST',
      ...auth(user),
    });
    expect(validated.status).toBe(200);
    expect(validated.body.data.valid).toBe(true);
    expect(validated.body.data.connection.status).toBe('active');
    expect(validated.body.data.connection.lastValidatedAt).toBeTruthy();

    const disabled = await api(`/store-connections/${created.body.data.id}`, {
      method: 'PATCH',
      body: { enabled: false },
      ...auth(user),
    });
    expect(disabled.status).toBe(200);
    expect(disabled.body.data.status).toBe('disabled');

    const afterValidation = await api(`/store-connections/${created.body.data.id}/validate`, {
      method: 'POST',
      ...auth(user),
    });
    expect(afterValidation.body.data.valid).toBe(true);
    expect(afterValidation.body.data.connection.status).toBe('active');
  });

  it('merges new credentials and updates the fingerprint', async () => {
    const user = await registerUser('creds');
    const created = await api('/store-connections', {
      method: 'POST',
      body: { storeType: 'apple', credentials: appleCredentials },
      ...auth(user),
    });
    const fingerprint = created.body.data.credentialFingerprint;

    const updated = await api(`/store-connections/${created.body.data.id}`, {
      method: 'PATCH',
      body: { credentials: { keyId: 'key-2' }, name: 'Prod' },
      ...auth(user),
    });
    expect(updated.status).toBe(200);
    expect(updated.body.data.name).toBe('Prod');
    expect(updated.body.data.status).toBe('active');
    expect(updated.body.data.credentialFingerprint).not.toBe(fingerprint);
  });

  it('counts bound apps and detaches policies when a connection is deleted', async () => {
    const user = await registerUser('detach');
    const connection = (
      await api('/store-connections', {
        method: 'POST',
        body: { storeType: 'apple', credentials: appleCredentials },
        ...auth(user),
      })
    ).body.data as { id: string };

    const app = (
      await api('/applications', {
        method: 'POST',
        body: { name: 'Bound App' },
        ...auth(user),
      })
    ).body.data as { id: string };
    await api(`/applications/${app.id}/stores`, {
      method: 'POST',
      body: { storeType: 'apple', externalAppId: '123456' },
      ...auth(user),
    });
    const policy = (
      await api(`/applications/${app.id}/store-apps`, {
        method: 'POST',
        body: { storeType: 'apple', storeConnectionId: connection.id },
        ...auth(user),
      })
    ).body.data as { id: string };

    const list = await api('/store-connections', auth(user));
    expect(list.body.data[0]).toMatchObject({ storeAppCount: 1, boundAppCount: 1 });

    const removed = await api(`/store-connections/${connection.id}`, {
      method: 'DELETE',
      ...auth(user),
    });
    expect(removed.status).toBe(204);

    const policies = await api('/store-apps', auth(user));
    expect(policies.body.data).toHaveLength(1);
    expect(policies.body.data[0]).toMatchObject({
      id: policy.id,
      status: 'paused',
      connection: null,
    });
    expect(policies.body.data[0].sync.enabled).toBe(false);

    const gone = await api(`/store-connections/${connection.id}`, auth(user));
    expect(gone.status).toBe(404);
    expect(gone.body.error.code).toBe('STORE_CONNECTION_NOT_FOUND');
  });

  it('isolates connections between workspaces', async () => {
    const owner = await registerUser('conn-owner');
    const stranger = await registerUser('conn-stranger');
    const created = await api('/store-connections', {
      method: 'POST',
      body: { storeType: 'mock', credentials: {} },
      ...auth(owner),
    });
    expect(created.status).toBe(201);

    const list = await api('/store-connections', auth(stranger));
    expect(list.body.data).toHaveLength(0);

    const detail = await api(`/store-connections/${created.body.data.id}`, auth(stranger));
    expect(detail.status).toBe(404);
  });
});
