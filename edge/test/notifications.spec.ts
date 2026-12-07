import { describe, expect, test, vi } from 'vitest';
import { newPublicId } from '../src/lib/ids';
import { api, registerUser, testEnv, type RegisteredUser } from './helpers';

async function internalId(table: string, publicId: string): Promise<number> {
  const row = await testEnv.DB.prepare(`SELECT id FROM ${table} WHERE public_id = ?`)
    .bind(publicId)
    .first<{ id: number }>();
  if (!row) throw new Error(`${table} ${publicId} not found`);
  return row.id;
}

function workspaceHeaders(user: RegisteredUser): Record<string, string> {
  return { 'x-workspace-id': user.workspacePublicId };
}

const WEBHOOK_SECRET = 'top-secret-webhook-value';
const TELEGRAM_TOKEN = `123456789:${'A'.repeat(35)}`;

async function createWebhookChannel(user: RegisteredUser) {
  const res = await api('/notification-channels', {
    method: 'POST',
    cookie: user.cookie,
    headers: workspaceHeaders(user),
    body: {
      channelType: 'webhook',
      name: 'Ops hook',
      config: { url: 'https://example.com/hooks/reviewmonitor', secret: WEBHOOK_SECRET },
    },
  });
  expect(res.status).toBe(201);
  return res.body.data as { id: string; configPreview: Record<string, unknown> };
}

describe('notification channels', () => {
  test('creates, lists, updates and deletes channels without leaking credentials', async () => {
    const user = await registerUser('notify-channels');
    const created = await createWebhookChannel(user);

    // Webhook 地址本身就是凭据，预览必须打码。
    expect(created.configPreview).toEqual({
      url: 'https://example.com/…itor',
      secretConfigured: true,
    });
    expect(JSON.stringify(created)).not.toContain('/hooks/reviewmonitor');
    const list = await api('/notification-channels', {
      cookie: user.cookie,
      headers: workspaceHeaders(user),
    });
    expect(list.status).toBe(200);
    const serialized = JSON.stringify(list.body);
    expect(serialized).not.toContain(WEBHOOK_SECRET);
    expect(serialized).not.toContain('v1.');
    expect(serialized).not.toContain('configCiphertext');
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0].configPreview.secretConfigured).toBe(true);

    const updated = await api(`/notification-channels/${created.id}`, {
      method: 'PATCH',
      cookie: user.cookie,
      headers: workspaceHeaders(user),
      body: { name: 'Ops hook v2', enabled: false, config: { url: 'https://example.com/next', secret: 'rotated-secret' } },
    });
    expect(updated.status).toBe(200);
    expect(updated.body.data.name).toBe('Ops hook v2');
    expect(updated.body.data.enabled).toBe(false);
    expect(JSON.stringify(updated.body)).not.toContain('rotated-secret');

    const removed = await api(`/notification-channels/${created.id}`, {
      method: 'DELETE',
      cookie: user.cookie,
      headers: workspaceHeaders(user),
    });
    expect(removed.status).toBe(204);

    const after = await api('/notification-channels', {
      cookie: user.cookie,
      headers: workspaceHeaders(user),
    });
    expect(after.body.meta.total).toBe(0);
  });

  test('merges config edits so blank fields keep the stored credentials', async () => {
    const user = await registerUser('notify-merge');
    const created = await createWebhookChannel(user);

    const renamed = await api(`/notification-channels/${created.id}`, {
      method: 'PATCH',
      cookie: user.cookie,
      headers: workspaceHeaders(user),
      body: { name: 'Renamed only' },
    });
    expect(renamed.status).toBe(200);
    expect(renamed.body.data.configPreview).toEqual({
      url: 'https://example.com/…itor',
      secretConfigured: true,
    });

    // 空串 = 保持不变。
    const blank = await api(`/notification-channels/${created.id}`, {
      method: 'PATCH',
      cookie: user.cookie,
      headers: workspaceHeaders(user),
      body: { config: { url: '', secret: '' } },
    });
    expect(blank.status).toBe(200);
    expect(blank.body.data.configPreview).toEqual({
      url: 'https://example.com/…itor',
      secretConfigured: true,
    });

    // null = 删除该字段（清掉签名密钥）。
    const cleared = await api(`/notification-channels/${created.id}`, {
      method: 'PATCH',
      cookie: user.cookie,
      headers: workspaceHeaders(user),
      body: { config: { secret: null } },
    });
    expect(cleared.status).toBe(200);
    expect(cleared.body.data.configPreview).toEqual({
      url: 'https://example.com/…itor',
      secretConfigured: false,
    });

    const stored = await testEnv.DB.prepare(
      'SELECT config_ciphertext FROM notification_channels WHERE public_id = ?',
    )
      .bind(created.id)
      .first<{ config_ciphertext: string }>();
    expect(stored?.config_ciphertext.startsWith('v1.')).toBe(true);
  });

  test('masks telegram tokens and rejects malformed configs', async () => {
    const user = await registerUser('notify-telegram');
    const created = await api('/notification-channels', {
      method: 'POST',
      cookie: user.cookie,
      headers: workspaceHeaders(user),
      body: { channelType: 'telegram', name: 'Telegram', config: { botToken: TELEGRAM_TOKEN, chatId: '-100123456' } },
    });
    expect(created.status).toBe(201);
    expect(created.body.data.configPreview).toEqual({
      chatId: '-100123456',
      botTokenMasked: `••••${TELEGRAM_TOKEN.slice(-4)}`,
    });
    expect(JSON.stringify(created.body)).not.toContain(TELEGRAM_TOKEN);

    const badToken = await api('/notification-channels', {
      method: 'POST',
      cookie: user.cookie,
      headers: workspaceHeaders(user),
      body: { channelType: 'telegram', name: 'Bad', config: { botToken: 'nope', chatId: '123' } },
    });
    expect(badToken.status).toBe(400);
    expect(badToken.body.error.code).toBe('INVALID_TELEGRAM_TOKEN');

    const badFeishu = await api('/notification-channels', {
      method: 'POST',
      cookie: user.cookie,
      headers: workspaceHeaders(user),
      body: { channelType: 'feishu', name: 'Feishu', config: { url: '' } },
    });
    expect(badFeishu.status).toBe(400);
    expect(badFeishu.body.error.code).toBe('INVALID_FEISHU_URL');

    const missing = await api('/notification-channels/nope', {
      method: 'PATCH',
      cookie: user.cookie,
      headers: workspaceHeaders(user),
      body: { name: 'x' },
    });
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOTIFICATION_CHANNEL_NOT_FOUND');
  });

  test('channel test returns the api test shape and blocks internal hosts', async () => {
    const user = await registerUser('notify-test');
    const blocked = await api('/notification-channels', {
      method: 'POST',
      cookie: user.cookie,
      headers: workspaceHeaders(user),
      body: { channelType: 'webhook', name: 'Local', config: { url: 'http://127.0.0.1:8080/hook' } },
    });
    expect(blocked.status).toBe(400);
    expect(blocked.body.error.code).toBe('INVALID_WEBHOOK_URL');

    const created = await api('/notification-channels', {
      method: 'POST',
      cookie: user.cookie,
      headers: workspaceHeaders(user),
      body: { channelType: 'webhook', name: 'Remote', config: { url: 'https://example.invalid/hook' } },
    });
    expect(created.status).toBe(201);

    // 用桩替代真实外呼，避免测试环境做 DNS 解析（example.invalid 会抛未捕获的解析错误）。
    const fetchStub = vi.fn(async (): Promise<Response> => {
      throw new Error('network down');
    });
    vi.stubGlobal('fetch', fetchStub);
    const tested = await api(`/notification-channels/${created.body.data.id}/test`, {
      method: 'POST',
      cookie: user.cookie,
      headers: workspaceHeaders(user),
    }).finally(() => vi.unstubAllGlobals());
    expect(fetchStub).toHaveBeenCalled();
    expect(tested.status).toBe(200);
    expect(Object.keys(tested.body.data).sort()).toEqual(
      ['errorCode', 'errorMessage', 'statusCode', 'success', 'testedAt'].sort(),
    );
    expect(tested.body.data.success).toBe(false);
    expect(tested.body.data.errorCode).toBe('WEBHOOK_REQUEST_FAILED');
  });

  test('scopes channels to the workspace', async () => {
    const owner = await registerUser('notify-scope-owner');
    const other = await registerUser('notify-scope-other');
    const created = await createWebhookChannel(owner);

    const foreign = await api(`/notification-channels/${created.id}`, {
      method: 'DELETE',
      cookie: other.cookie,
      headers: workspaceHeaders(other),
    });
    expect(foreign.status).toBe(404);
    expect(foreign.body.error.code).toBe('NOTIFICATION_CHANNEL_NOT_FOUND');
  });
});

describe('notification rules', () => {
  test('validates rating range and references', async () => {
    const user = await registerUser('notify-rules');
    const channel = await createWebhookChannel(user);

    const badRange = await api('/notification-rules', {
      method: 'POST',
      cookie: user.cookie,
      headers: workspaceHeaders(user),
      body: { name: 'Bad range', eventType: 'review.created', minRating: 5, maxRating: 1 },
    });
    expect(badRange.status).toBe(400);
    expect(badRange.body.error.code).toBe('INVALID_RATING_RANGE');

    const badChannel = await api('/notification-rules', {
      method: 'POST',
      cookie: user.cookie,
      headers: workspaceHeaders(user),
      body: { name: 'Bad ref', eventType: 'review.created', channelIds: [newPublicId()] },
    });
    expect(badChannel.status).toBe(400);
    expect(badChannel.body.error.code).toBe('INVALID_CHANNEL_REFERENCE');

    const badEvent = await api('/notification-rules', {
      method: 'POST',
      cookie: user.cookie,
      headers: workspaceHeaders(user),
      body: { name: 'Bad event', eventType: 'review.deleted' },
    });
    expect(badEvent.status).toBe(400);
    expect(badEvent.body.error.code).toBe('VALIDATION_ERROR');

    const created = await api('/notification-rules', {
      method: 'POST',
      cookie: user.cookie,
      headers: workspaceHeaders(user),
      body: {
        name: 'Low ratings',
        eventType: 'review.created',
        minRating: 1,
        maxRating: 2,
        channelIds: [channel.id],
      },
    });
    expect(created.status).toBe(201);
    expect(created.body.data.matchesAllApplications).toBe(true);
    expect(created.body.data.channels).toEqual([
      { id: channel.id, name: 'Ops hook', channelType: 'webhook' },
    ]);

    const list = await api('/notification-rules', {
      cookie: user.cookie,
      headers: workspaceHeaders(user),
    });
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0].minRating).toBe(1);

    const removed = await api(`/notification-rules/${created.body.data.id}`, {
      method: 'DELETE',
      cookie: user.cookie,
      headers: workspaceHeaders(user),
    });
    expect(removed.status).toBe(204);

    const missing = await api(`/notification-rules/${created.body.data.id}`, {
      method: 'PATCH',
      cookie: user.cookie,
      headers: workspaceHeaders(user),
      body: { name: 'x' },
    });
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOTIFICATION_RULE_NOT_FOUND');
  });

  test('creates spike and digest rules with window settings', async () => {
    const user = await registerUser('notify-alerts');
    const channel = await createWebhookChannel(user);

    const spike = await api('/notification-rules', {
      method: 'POST',
      cookie: user.cookie,
      headers: workspaceHeaders(user),
      body: {
        name: '差评激增',
        eventType: 'review.spike',
        maxRating: 2,
        windowMinutes: 60,
        thresholdCount: 5,
        channelIds: [channel.id],
      },
    });
    expect(spike.status).toBe(201);
    expect(spike.body.data.eventType).toBe('review.spike');
    expect(spike.body.data.windowMinutes).toBe(60);
    expect(spike.body.data.thresholdCount).toBe(5);

    const digest = await api('/notification-rules', {
      method: 'POST',
      cookie: user.cookie,
      headers: workspaceHeaders(user),
      body: { name: '每日摘要', eventType: 'review.digest', windowMinutes: 1440 },
    });
    expect(digest.status).toBe(201);
    expect(digest.body.data.windowMinutes).toBe(1440);
    expect(digest.body.data.thresholdCount).toBeNull();

    const patched = await api(`/notification-rules/${spike.body.data.id}`, {
      method: 'PATCH',
      cookie: user.cookie,
      headers: workspaceHeaders(user),
      body: { thresholdCount: 8 },
    });
    expect(patched.status).toBe(200);
    expect(patched.body.data.thresholdCount).toBe(8);

    const tooSmallWindow = await api('/notification-rules', {
      method: 'POST',
      cookie: user.cookie,
      headers: workspaceHeaders(user),
      body: { name: 'Bad window', eventType: 'review.spike', windowMinutes: 1 },
    });
    expect(tooSmallWindow.status).toBe(400);
    expect(tooSmallWindow.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('deleting a channel strips it from rules', async () => {
    const user = await registerUser('notify-rule-cleanup');
    const channel = await createWebhookChannel(user);
    const rule = await api('/notification-rules', {
      method: 'POST',
      cookie: user.cookie,
      headers: workspaceHeaders(user),
      body: { name: 'Rule', eventType: 'review.created', channelIds: [channel.id] },
    });
    expect(rule.status).toBe(201);

    const removed = await api(`/notification-channels/${channel.id}`, {
      method: 'DELETE',
      cookie: user.cookie,
      headers: workspaceHeaders(user),
    });
    expect(removed.status).toBe(204);

    const list = await api('/notification-rules', {
      cookie: user.cookie,
      headers: workspaceHeaders(user),
    });
    expect(list.body.data[0].channels).toEqual([]);
    expect(list.body.data[0].matchesAllChannels).toBe(true);
  });
});

describe('notification history', () => {
  test('lists outbox rows and clears only terminal statuses', async () => {
    const user = await registerUser('notify-history');
    const channel = await createWebhookChannel(user);
    const workspaceId = await internalId('workspaces', user.workspacePublicId);
    const channelId = await internalId('notification_channels', channel.id);
    const now = new Date().toISOString();

    const sentId = newPublicId();
    const pendingId = newPublicId();
    await testEnv.DB.batch([
      testEnv.DB.prepare(
        `INSERT INTO notification_outbox
           (public_id, workspace_id, channel_id, event_type, dedupe_key, payload, status, attempts, max_attempts, created_at, updated_at)
         VALUES (?, ?, ?, 'review.created', ?, '{"title":"sent"}', 'sent', 1, 5, ?, ?)`,
      ).bind(sentId, workspaceId, channelId, 'dedupe-sent', now, now),
      testEnv.DB.prepare(
        `INSERT INTO notification_outbox
           (public_id, workspace_id, channel_id, event_type, dedupe_key, payload, status, attempts, max_attempts, created_at, updated_at)
         VALUES (?, ?, ?, 'review.created', ?, '{"title":"pending"}', 'pending', 0, 5, ?, ?)`,
      ).bind(pendingId, workspaceId, channelId, 'dedupe-pending', now, now),
    ]);

    const list = await api('/notification-history', {
      cookie: user.cookie,
      headers: workspaceHeaders(user),
    });
    expect(list.status).toBe(200);
    expect(list.body.meta.total).toBe(2);
    expect(list.body.data[0].channel).toEqual({
      id: channel.id,
      name: 'Ops hook',
      channelType: 'webhook',
      enabled: true,
    });
    expect(list.body.data.map((row: { payload: string }) => JSON.parse(row.payload).title).sort()).toEqual([
      'pending',
      'sent',
    ]);

    const cleared = await api('/notification-history', {
      method: 'DELETE',
      cookie: user.cookie,
      headers: workspaceHeaders(user),
    });
    expect(cleared.status).toBe(200);
    expect(cleared.body.data.deleted).toBe(1);

    const remaining = await api('/notification-history', {
      cookie: user.cookie,
      headers: workspaceHeaders(user),
    });
    expect(remaining.body.data).toHaveLength(1);
    expect(remaining.body.data[0].status).toBe('pending');

    const unknownChannel = await api(`/notification-history?channelId=${newPublicId()}`, {
      cookie: user.cookie,
      headers: workspaceHeaders(user),
    });
    expect(unknownChannel.status).toBe(404);
    expect(unknownChannel.body.error.code).toBe('NOTIFICATION_CHANNEL_NOT_FOUND');
  });
});
