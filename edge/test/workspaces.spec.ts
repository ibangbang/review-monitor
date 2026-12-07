import { describe, expect, test } from 'vitest';
import { api, registerUser } from './helpers';

describe('workspaces', () => {
  test('creates workspaces and lists them for the owner', async () => {
    const owner = await registerUser('owner');
    const created = await api('/workspaces', {
      method: 'POST',
      body: { name: '产品团队' },
      cookie: owner.cookie,
    });
    expect(created.status).toBe(201);
    expect(created.body.data.role).toBe('owner');

    const list = await api('/workspaces', { cookie: owner.cookie });
    expect(list.status).toBe(200);
    expect(list.body.data.map((w: { name: string }) => w.name)).toContain('产品团队');
  });

  test('guards workspace access by membership', async () => {
    const owner = await registerUser('guard-owner');
    const outsider = await registerUser('guard-outsider');

    const ownMembers = await api(`/workspaces/${owner.workspacePublicId}/members`, {
      cookie: owner.cookie,
    });
    expect(ownMembers.status).toBe(200);

    const denied = await api(`/workspaces/${owner.workspacePublicId}/members`, {
      cookie: outsider.cookie,
    });
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('WORKSPACE_ACCESS_DENIED');

    const notFound = await api('/workspaces/does-not-exist/members', { cookie: owner.cookie });
    expect(notFound.status).toBe(404);
    expect(notFound.body.error.code).toBe('WORKSPACE_NOT_FOUND');
  });

  test('invites members, changes roles, and enforces owner rules', async () => {
    const owner = await registerUser('team-owner');
    const invitee = await registerUser('team-invitee');

    const invited = await api(`/workspaces/${owner.workspacePublicId}/members`, {
      method: 'POST',
      body: { email: invitee.email, role: 'member' },
      cookie: owner.cookie,
    });
    expect(invited.status).toBe(201);
    expect(invited.body.data.role).toBe('member');

    const duplicate = await api(`/workspaces/${owner.workspacePublicId}/members`, {
      method: 'POST',
      body: { email: invitee.email, role: 'member' },
      cookie: owner.cookie,
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('MEMBER_ALREADY_EXISTS');

    const unknown = await api(`/workspaces/${owner.workspacePublicId}/members`, {
      method: 'POST',
      body: { email: 'nobody-registered@example.com', role: 'member' },
      cookie: owner.cookie,
    });
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe('USER_NOT_FOUND');

    const inviteeView = await api(`/workspaces/${owner.workspacePublicId}/members`, {
      cookie: invitee.cookie,
    });
    expect(inviteeView.status).toBe(200);
    expect(inviteeView.body.data).toHaveLength(2);

    const forbiddenInvite = await api(`/workspaces/${owner.workspacePublicId}/members`, {
      method: 'POST',
      body: { email: 'another@example.com', role: 'member' },
      cookie: invitee.cookie,
    });
    expect(forbiddenInvite.status).toBe(403);
    expect(forbiddenInvite.body.error.code).toBe('WORKSPACE_ROLE_REQUIRED');

    const promoted = await api(
      `/workspaces/${owner.workspacePublicId}/members/${invitee.userPublicId}`,
      { method: 'PATCH', body: { role: 'admin' }, cookie: owner.cookie },
    );
    expect(promoted.status).toBe(200);
    expect(promoted.body.data.role).toBe('admin');

    const adminCannotDemoteOwner = await api(
      `/workspaces/${owner.workspacePublicId}/members/${owner.userPublicId}`,
      { method: 'PATCH', body: { role: 'member' }, cookie: invitee.cookie },
    );
    expect(adminCannotDemoteOwner.status).toBe(403);
    expect(adminCannotDemoteOwner.body.error.code).toBe('OWNER_ROLE_REQUIRED');

    const lastOwner = await api(
      `/workspaces/${owner.workspacePublicId}/members/${owner.userPublicId}`,
      { method: 'PATCH', body: { role: 'member' }, cookie: owner.cookie },
    );
    expect(lastOwner.status).toBe(422);
    expect(lastOwner.body.error.code).toBe('CANNOT_CHANGE_OWN_ROLE');
  });

  test('removes members and re-invites them', async () => {
    const owner = await registerUser('remove-owner');
    const member = await registerUser('remove-member');

    await api(`/workspaces/${owner.workspacePublicId}/members`, {
      method: 'POST',
      body: { email: member.email, role: 'member' },
      cookie: owner.cookie,
    });

    const removed = await api(
      `/workspaces/${owner.workspacePublicId}/members/${member.userPublicId}`,
      { method: 'DELETE', cookie: owner.cookie },
    );
    expect(removed.status).toBe(200);

    const afterRemoval = await api(`/workspaces/${owner.workspacePublicId}/members`, {
      cookie: member.cookie,
    });
    expect(afterRemoval.status).toBe(403);

    const reinvited = await api(`/workspaces/${owner.workspacePublicId}/members`, {
      method: 'POST',
      body: { email: member.email, role: 'admin' },
      cookie: owner.cookie,
    });
    expect(reinvited.status).toBe(201);
    expect(reinvited.body.data.role).toBe('admin');
  });

  test('updates workspace name and profile', async () => {
    const owner = await registerUser('rename');
    const renamed = await api(`/workspaces/${owner.workspacePublicId}`, {
      method: 'PATCH',
      body: { name: '新名字' },
      cookie: owner.cookie,
    });
    expect(renamed.status).toBe(200);
    expect(renamed.body.data.name).toBe('新名字');

    const profile = await api('/users/me', {
      method: 'PATCH',
      body: { displayName: '新昵称' },
      cookie: owner.cookie,
    });
    expect(profile.status).toBe(200);
    expect(profile.body.data.displayName).toBe('新昵称');
  });
});
