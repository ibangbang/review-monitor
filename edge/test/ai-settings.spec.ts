import { describe, expect, test } from 'vitest';
import { api, registerUser, testEnv } from './helpers';

const API_KEY = ['fake', 'workspace', 'key'].join('-');

function auth(user: { cookie: string; workspacePublicId: string }) {
  return {
    cookie: user.cookie,
    headers: { 'x-workspace-id': user.workspacePublicId },
  };
}

describe('workspace ai settings', () => {
  test('defaults to disabled and reports no key', async () => {
    const owner = await registerUser('ai-default');
    const response = await api(`/workspaces/${owner.workspacePublicId}/ai-settings`, auth(owner));
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      mode: 'disabled',
      provider: null,
      model: null,
      hasApiKey: false,
    });
  });

  test('owner stores a BYOK key without ever returning it', async () => {
    const owner = await registerUser('ai-byok');
    const workspaceId = owner.workspacePublicId;

    const saved = await api(`/workspaces/${workspaceId}/ai-settings`, {
      method: 'PATCH',
      ...auth(owner),
      body: {
        mode: 'byok',
        provider: 'openai',
        model: 'gpt-4o-mini',
        apiKey: API_KEY,
      },
    });
    expect(saved.status).toBe(200);
    expect(saved.body.data.mode).toBe('byok');
    expect(saved.body.data.provider).toBe('openai');
    expect(saved.body.data.model).toBe('gpt-4o-mini');
    expect(saved.body.data.hasApiKey).toBe(true);
    expect(JSON.stringify(saved.body)).not.toContain(API_KEY);

    const fetched = await api(`/workspaces/${workspaceId}/ai-settings`, auth(owner));
    expect(fetched.body.data.hasApiKey).toBe(true);
    expect(JSON.stringify(fetched.body)).not.toContain(API_KEY);

    // 密钥落库必须是密文，不能是明文。
    const row = await testEnv.DB.prepare(
      'SELECT api_key_ciphertext FROM workspace_ai_settings LIMIT 1',
    ).first<{ api_key_ciphertext: string | null }>();
    expect(row?.api_key_ciphertext).toMatch(/^v1\./);

    // 传 null 清空已保存的密钥。
    const cleared = await api(`/workspaces/${workspaceId}/ai-settings`, {
      method: 'PATCH',
      ...auth(owner),
      body: { apiKey: null },
    });
    expect(cleared.body.data.hasApiKey).toBe(false);
  });

  test('rejects invalid mode and non-manager edits', async () => {
    const owner = await registerUser('ai-guard');
    const workspaceId = owner.workspacePublicId;

    const badMode = await api(`/workspaces/${workspaceId}/ai-settings`, {
      method: 'PATCH',
      ...auth(owner),
      body: { mode: 'magic' },
    });
    expect(badMode.status).toBe(400);
    expect(badMode.body.error.code).toBe('VALIDATION_ERROR');

    const member = await registerUser('ai-guard-member');
    await api(`/workspaces/${workspaceId}/members`, {
      method: 'POST',
      ...auth(owner),
      body: { email: member.email, role: 'member' },
    });
    const denied = await api(`/workspaces/${workspaceId}/ai-settings`, {
      method: 'PATCH',
      cookie: member.cookie,
      headers: { 'x-workspace-id': workspaceId },
      body: { mode: 'byok' },
    });
    expect(denied.status).toBe(403);
  });
});
