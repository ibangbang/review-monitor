import { describe, expect, test } from 'vitest';
import { api, cookieHeader, pickCookie, registerUser, testEnv, uniqueEmail } from './helpers';

const PASSWORD = ['correct','horse','battery','staple'].join('-');

function refreshCookie(setCookies: string[]): string {
  return pickCookie(setCookies, 'rm_refresh');
}

describe('auth', () => {
  test('capabilities report registration state', async () => {
    const res = await api('/auth/capabilities');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ registrationEnabled: true, passwordResetEnabled: false });

    const disabled = await api('/auth/capabilities', {
      env: { ALLOW_PUBLIC_REGISTRATION: 'false' },
    });
    expect(disabled.body.data.registrationEnabled).toBe(false);
  });

  test('register creates a user, workspace, and session cookies', async () => {
    const email = uniqueEmail('register');
    const res = await api('/auth/register', {
      method: 'POST',
      body: { email, password: PASSWORD, displayName: '注册用户' },
    });
    expect(res.status).toBe(201);
    expect(res.body.data.user.email).toBe(email);
    expect(res.body.data.user).not.toHaveProperty('passwordHash');
    expect(res.body.data.workspacePublicId).toBeTruthy();

    const cookies = cookieHeader(res.setCookies);
    expect(pickCookie(res.setCookies, 'rm_access')).toContain('rm_access=');

    const me = await api('/auth/me', { cookie: cookies });
    expect(me.status).toBe(200);
    expect(me.body.data.user.email).toBe(email);
    expect(me.body.data.workspaces).toHaveLength(1);
    expect(me.body.data.workspaces[0].role).toBe('owner');
    expect(me.body.data.workspaces[0].publicId).toBe(res.body.data.workspacePublicId);
  });

  test('rejects duplicate email and disabled registration', async () => {
    const { email } = await registerUser('dupe');
    const dupe = await api('/auth/register', {
      method: 'POST',
      body: { email, password: PASSWORD, displayName: 'repeat' },
    });
    expect(dupe.status).toBe(409);
    expect(dupe.body.error.code).toBe('EMAIL_ALREADY_REGISTERED');

    const closed = await api('/auth/register', {
      method: 'POST',
      body: { email: uniqueEmail('closed'), password: PASSWORD, displayName: 'closed' },
      env: { ALLOW_PUBLIC_REGISTRATION: 'off' },
    });
    expect(closed.status).toBe(403);
    expect(closed.body.error.code).toBe('REGISTRATION_DISABLED');
  });

  test('validates register payload', async () => {
    const res = await api('/auth/register', {
      method: 'POST',
      body: { email: 'not-an-email', password: 'short' },
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.length).toBeGreaterThan(0);
  });

  test('login checks credentials and /auth/me requires a session', async () => {
    const { email, password } = await registerUser('login');
    const wrong = await api('/auth/login', {
      method: 'POST',
      body: { email, password: `${password}-x` },
    });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');

    const ok = await api('/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    expect(ok.status).toBe(200);
    const me = await api('/auth/me', { cookie: cookieHeader(ok.setCookies) });
    expect(me.body.data.user.email).toBe(email);

    const anonymous = await api('/auth/me');
    expect(anonymous.status).toBe(401);
    expect(anonymous.body.error.code).toBe('AUTH_REQUIRED');
  });

  test('refresh rotates tokens and reuse revokes the whole session', async () => {
    const { email, password } = await registerUser('rotate');
    const login = await api('/auth/login', { method: 'POST', body: { email, password } });
    const firstCookie = refreshCookie(login.setCookies);

    const rotated = await api('/auth/refresh', { method: 'POST', cookie: firstCookie });
    expect(rotated.status).toBe(200);
    const secondCookie = refreshCookie(rotated.setCookies);
    expect(secondCookie).not.toBe(firstCookie);

    // 两个标签页同时续期会毫秒级重复提交旧令牌：宽限期内按良性竞态放行。
    const reusedWithinGrace = await api('/auth/refresh', { method: 'POST', cookie: firstCookie });
    expect(reusedWithinGrace.status).toBe(200);

    // 超过宽限期再重用旧令牌，才按攻击处理：吊销该用户全部会话。
    await testEnv.DB.prepare(
      `UPDATE user_sessions SET revoked_at = ? WHERE revoked_at IS NOT NULL`,
    )
      .bind(new Date(Date.now() - 120_000).toISOString())
      .run();

    const reused = await api('/auth/refresh', { method: 'POST', cookie: firstCookie });
    expect(reused.status).toBe(401);
    expect(reused.body.error.code).toBe('REFRESH_TOKEN_REUSED');

    const afterRevoke = await api('/auth/refresh', { method: 'POST', cookie: secondCookie });
    expect(afterRevoke.status).toBe(401);
  });

  test('logout revokes the refresh token', async () => {
    const { email, password } = await registerUser('logout');
    const login = await api('/auth/login', { method: 'POST', body: { email, password } });
    const refresh = refreshCookie(login.setCookies);

    const out = await api('/auth/logout', { method: 'POST', cookie: refresh });
    expect(out.status).toBe(204);

    const refreshAfter = await api('/auth/refresh', { method: 'POST', cookie: refresh });
    expect(refreshAfter.status).toBe(401);
  });

  test('CSRF origin check rejects unknown origins on writes', async () => {
    const blocked = await api('/auth/login', {
      method: 'POST',
      body: { email: uniqueEmail('csrf'), password: PASSWORD },
      headers: { origin: 'https://evil.example' },
    });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('CSRF_ORIGIN_REJECTED');

    const allowed = await api('/auth/capabilities', {
      headers: { origin: 'http://127.0.0.1:5160' },
    });
    expect(allowed.status).toBe(200);
  });

  test('unknown routes and request ids follow the envelope', async () => {
    const res = await api('/nope', { headers: { 'x-request-id': 'req_test_123' } });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(res.body.meta.requestId).toBe('req_test_123');
  });
});
