import { describe, expect, test } from 'vitest';
import { hashPassword } from '../src/lib/crypto';
import { newPublicId } from '../src/lib/ids';
import { api, pickCookie, registerUser, testEnv, uniqueEmail } from './helpers';

const ADMIN_PASSWORD = '{{SECRET_9uxapnyh}}';

async function createAdmin(prefix = 'admin') {
  const email = uniqueEmail(prefix);
  const now = new Date().toISOString();
  await testEnv.DB.prepare(
    `INSERT INTO admin_users (public_id, email, password_hash, display_name, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'active', ?, ?)`,
  )
    .bind(newPublicId(), email, await hashPassword(ADMIN_PASSWORD), 'Platform Admin', now, now)
    .run();
  const login = await api('/admin/auth/login', {
    method: 'POST',
    body: { email, password: ADMIN_PASSWORD },
  });
  if (login.status !== 200) throw new Error(`admin login failed: ${JSON.stringify(login.body)}`);
  return { email, cookie: pickCookie(login.setCookies, 'rm_admin'), login };
}

function adminHeaders(cookie: string): Record<string, string> {
  return { cookie };
}

describe('admin auth', () => {
  test('rejects bad credentials and disabled administrators', async () => {
    const { email } = await createAdmin('admin-bad');

    const wrong = await api('/admin/auth/login', {
      method: 'POST',
      body: { email, password: 'wrong-password' },
    });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe('ADMIN_INVALID_CREDENTIALS');

    await testEnv.DB.prepare(`UPDATE admin_users SET status = 'disabled' WHERE email = ?`).bind(email).run();
    const disabled = await api('/admin/auth/login', {
      method: 'POST',
      body: { email, password: ADMIN_PASSWORD },
    });
    expect(disabled.status).toBe(403);
    expect(disabled.body.error.code).toBe('ADMIN_DISABLED');
  });

  test('issues a session cookie and guards admin routes', async () => {
    const { login, cookie } = await createAdmin('admin-session');
    expect(login.body.data.accessExpiresAt).toBeTruthy();
    expect(login.body.data.admin.id).toMatch(/^[0-9A-Z]{26}$/);
    expect(JSON.stringify(login.body)).not.toContain('password_hash');
    expect(JSON.stringify(login.body)).not.toContain(ADMIN_PASSWORD);

    const anonymous = await api('/admin/overview');
    expect(anonymous.status).toBe(401);
    expect(anonymous.body.error.code).toBe('ADMIN_AUTH_REQUIRED');

    const bogus = await api('/admin/overview', { headers: adminHeaders('rm_admin=not-a-jwt') });
    expect(bogus.status).toBe(401);
    expect(bogus.body.error.code).toBe('ADMIN_TOKEN_INVALID');

    const me = await api('/admin/auth/me', { headers: adminHeaders(cookie) });
    expect(me.status).toBe(200);
    expect(me.body.data.email).toBe(login.body.data.admin.email);

    const session = await api('/admin/auth/session', { headers: adminHeaders(cookie) });
    expect(session.status).toBe(200);
    expect(session.body.data.hasToken).toBe(true);

    const logout = await api('/admin/auth/logout', { method: 'POST', headers: adminHeaders(cookie) });
    expect(logout.status).toBe(204);

    const afterLogout = await api('/admin/auth/me', { headers: adminHeaders(cookie) });
    expect(afterLogout.status).toBe(401);
    expect(afterLogout.body.error.code).toBe('ADMIN_SESSION_INVALID');
  });

  test('resets user passwords, revokes sessions and audits the action', async () => {
    const { cookie } = await createAdmin('admin-reset');
    const user = await registerUser('reset-target');
    const userLogin = await api('/auth/login', {
      method: 'POST',
      body: { email: user.email, password: user.password },
    });
    expect(userLogin.status).toBe(200);
    const refreshCookie = pickCookie(userLogin.setCookies, 'rm_refresh');

    const before = await api('/auth/me', { cookie: user.cookie });
    expect(before.status).toBe(200);

    const reset = await api(`/admin/users/${user.userPublicId}/reset-password`, {
      method: 'POST',
      headers: adminHeaders(cookie),
      body: { password: 'new-password-1234' },
    });
    expect(reset.status).toBe(200);
    expect(reset.body.data.userPublicId).toBe(user.userPublicId);
    expect(reset.body.data.resetAt).toBeTruthy();

    // 访问令牌无状态（与 api 一致），但刷新会话必须被吊销
    const refresh = await api('/auth/refresh', { method: 'POST', cookie: refreshCookie });
    expect(refresh.status).toBe(401);

    const oldLogin = await api('/auth/login', {
      method: 'POST',
      body: { email: user.email, password: user.password },
    });
    expect(oldLogin.status).toBe(401);

    const newLogin = await api('/auth/login', {
      method: 'POST',
      body: { email: user.email, password: 'new-password-1234' },
    });
    expect(newLogin.status).toBe(200);

    const audit = await api('/admin/audit-logs?action=user.reset_password', {
      headers: adminHeaders(cookie),
    });
    expect(audit.status).toBe(200);
    const entry = audit.body.data.find(
      (row: { action: string; resourceId: string }) =>
        row.action === 'user.reset_password' && row.resourceId === user.userPublicId,
    );
    expect(entry).toBeTruthy();
    expect(entry.afterSummary.sessionsRevoked).toBeGreaterThanOrEqual(1);

    const missing = await api('/admin/users/does-not-exist/reset-password', {
      method: 'POST',
      headers: adminHeaders(cookie),
      body: { password: 'new-password-1234' },
    });
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('USER_NOT_FOUND');
  });
});

describe('admin aggregates', () => {
  test('overview exposes aggregates only', async () => {
    const { cookie } = await createAdmin('admin-overview');
    const res = await api('/admin/overview', { headers: adminHeaders(cookie) });
    expect(res.status).toBe(200);
    expect(res.body.data.asOf).toBeTruthy();
    expect(Object.keys(res.body.data.totals).sort()).toEqual(
      [
        'activeUsers',
        'applications',
        'failedNotifications24h',
        'failedTasks24h',
        'invalidConnections',
        'lastSyncedAt',
        'pendingNotifications',
        'pendingTasks',
        'reviews',
        'reviews24h',
        'runningTasks',
        'storeApps',
        'users',
        'workspaces',
      ].sort(),
    );
  });

  test('content stats stay aggregate-only and validate days', async () => {
    const { cookie } = await createAdmin('admin-content');
    const res = await api('/admin/content-stats?days=7', { headers: adminHeaders(cookie) });
    expect(res.status).toBe(200);
    expect(res.body.data.days).toBe(7);
    expect(res.body.data.ratingDistribution.map((row: { rating: number }) => row.rating)).toEqual([
      5, 4, 3, 2, 1,
    ]);
    expect(Array.isArray(res.body.data.byStore)).toBe(true);
    expect(Array.isArray(res.body.data.byCountry)).toBe(true);
    expect(Array.isArray(res.body.data.trend)).toBe(true);
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain('content');
    expect(serialized).not.toContain('authorName');
    expect(serialized).not.toContain('payload');

    const invalid = await api('/admin/content-stats?days=5', { headers: adminHeaders(cookie) });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('sync health reports every store without credentials', async () => {
    const { cookie } = await createAdmin('admin-sync');
    const res = await api('/admin/sync-health', { headers: adminHeaders(cookie) });
    expect(res.status).toBe(200);
    expect(res.body.data.connections.byStore.map((row: { storeType: string }) => row.storeType)).toEqual([
      'apple',
      'google',
      'huawei',
      'xiaomi',
      'oppo',
      'vivo',
      'mock',
    ]);
    expect(Object.keys(res.body.data.syncConfigs).sort()).toEqual(
      ['enabled', 'lastSyncedAt', 'neverSynced', 'staleOver7d', 'syncedLast24h', 'total'].sort(),
    );
    const serialized = JSON.stringify(res.body).toLowerCase();
    expect(serialized).not.toContain('credential');
    expect(serialized).not.toContain('http');
  });

  test('notification stats and retry only touch status fields', async () => {
    const { cookie } = await createAdmin('admin-notify');
    const user = await registerUser('admin-notify-ws');
    const channel = await api('/notification-channels', {
      method: 'POST',
      cookie: user.cookie,
      headers: { 'x-workspace-id': user.workspacePublicId },
      body: { channelType: 'webhook', name: 'Ops', config: { url: 'https://example.com/hook' } },
    });
    expect(channel.status).toBe(201);

    const workspaceRow = await testEnv.DB.prepare(`SELECT id FROM workspaces WHERE public_id = ?`)
      .bind(user.workspacePublicId)
      .first<{ id: number }>();
    const channelRow = await testEnv.DB.prepare(`SELECT id FROM notification_channels WHERE public_id = ?`)
      .bind(channel.body.data.id)
      .first<{ id: number }>();
    const outboxId = newPublicId();
    const now = new Date().toISOString();
    await testEnv.DB.prepare(
      `INSERT INTO notification_outbox
         (public_id, workspace_id, channel_id, event_type, dedupe_key, payload, status, attempts, max_attempts, error_code, created_at, updated_at)
       VALUES (?, ?, ?, 'review.created', ?, '{"title":"hidden"}', 'failed', 3, 5, 'WEBHOOK_SEND_FAILED', ?, ?)`,
    )
      .bind(outboxId, workspaceRow!.id, channelRow!.id, 'dedupe-admin-retry', now, now)
      .run();

    const stats = await api('/admin/notification-stats?days=7', { headers: adminHeaders(cookie) });
    expect(stats.status).toBe(200);
    expect(stats.body.data.days).toBe(7);
    expect(Object.keys(stats.body.data.totals).sort()).toEqual(['failed', 'pending', 'sent', 'total']);
    expect(Array.isArray(stats.body.data.byChannel)).toBe(true);
    const failure = stats.body.data.recentFailures.find((row: { id: string }) => row.id === outboxId);
    expect(failure.errorCode).toBe('WEBHOOK_SEND_FAILED');
    const serialized = JSON.stringify(stats.body);
    expect(serialized).not.toContain('hidden');
    expect(serialized).not.toContain('https://example.com');
    expect(serialized).not.toContain('dedupe-admin-retry');

    const retried = await api(`/admin/notifications/${outboxId}/retry`, {
      method: 'POST',
      headers: adminHeaders(cookie),
    });
    expect(retried.status).toBe(200);
    expect(retried.body.data.status).toBe('pending');
    expect(retried.body.data.nextRetryAt).toBeTruthy();

    const again = await api(`/admin/notifications/${outboxId}/retry`, {
      method: 'POST',
      headers: adminHeaders(cookie),
    });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('NOTIFICATION_NOT_RETRYABLE');

    const audit = await api('/admin/audit-logs?action=notification.retry', {
      headers: adminHeaders(cookie),
    });
    expect(audit.body.data.some((row: { resourceId: string }) => row.resourceId === outboxId)).toBe(true);
  });

  test('review task retry rejects unknown tasks', async () => {
    const { cookie } = await createAdmin('admin-task');
    const list = await api('/admin/review-tasks', { headers: adminHeaders(cookie) });
    expect(list.status).toBe(200);
    expect(Array.isArray(list.body.data)).toBe(true);

    const missing = await api('/admin/review-tasks/does-not-exist/retry', {
      method: 'POST',
      headers: adminHeaders(cookie),
    });
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('REVIEW_TASK_NOT_FOUND');
  });

  test('system health and audit logs are reachable', async () => {
    const { cookie, email } = await createAdmin('admin-health');
    const health = await api('/admin/system-health', { headers: adminHeaders(cookie) });
    expect(health.status).toBe(200);
    expect(health.body.data.database.ok).toBe(true);
    expect(health.body.data.process.nodeVersion).toBe('workerd');

    const logs = await api('/admin/audit-logs?actorType=admin', { headers: adminHeaders(cookie) });
    expect(logs.status).toBe(200);
    const login = logs.body.data.find((row: { action: string }) => row.action === 'admin.login');
    expect(login.actor.email).toBe(email);
  });
});
