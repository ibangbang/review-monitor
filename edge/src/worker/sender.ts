import type { Env } from '../config/env';
import type { WorkerConfig } from './config';
import { WorkerError, classifyHttpStatus } from './errors';
import { assertSafeUrl } from './ssrf';

export interface NotificationField {
  label: string;
  value: string;
}

export interface NotificationPayload {
  eventType: string;
  title: string;
  message: string;
  url?: string | null;
  fields?: NotificationField[];
}

export interface ChannelConfig {
  botToken?: string;
  chatId?: string;
  url?: string;
  secret?: string;
}

interface FeishuResponse {
  code?: number;
  msg?: string;
  StatusCode?: number;
  StatusMessage?: string;
}

const encoder = new TextEncoder();

function requireConfig(config: ChannelConfig, key: 'botToken' | 'chatId' | 'url', label: string): string {
  const value = config[key];
  if (typeof value !== 'string' || value.trim() === '') {
    throw WorkerError.permanent('NOTIFICATION_CHANNEL_INVALID', `${label} 缺失`);
  }
  return value.trim();
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function toHex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function hmacSha256(key: string, data: string): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(data)));
}

/** `sign = base64(HMAC-SHA256(key = timestamp + "\n" + secret, data = ""))`. */
export async function feishuSignature(timestamp: string, secret: string): Promise<string> {
  return toBase64(await hmacSha256(`${timestamp}\n${secret}`, ''));
}

export async function webhookSignature(secret: string, body: string): Promise<string> {
  return `sha256=${toHex(await hmacSha256(secret, body))}`;
}

function isFeishuUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === 'open.feishu.cn' || host === 'open.larksuite.com';
  } catch {
    return false;
  }
}

async function sendTelegram(
  config: WorkerConfig,
  channel: ChannelConfig,
  payload: NotificationPayload,
): Promise<void> {
  const botToken = requireConfig(channel, 'botToken', 'Bot Token');
  const chatId = requireConfig(channel, 'chatId', 'Chat ID');
  const lines = [`<b>${escapeHtml(payload.title)}</b>`, '', escapeHtml(payload.message)];
  for (const field of payload.fields ?? []) {
    lines.push(`${escapeHtml(field.label)}: ${escapeHtml(field.value)}`);
  }
  if (payload.url) lines.push('', escapeHtml(payload.url));

  const response = await fetch(`${config.telegramApiBase}/bot${botToken}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: lines.join('\n'),
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    }),
  });
  if (response.status === 429) {
    throw WorkerError.retryable('NOTIFICATION_RATE_LIMITED', 'Telegram 触发限流');
  }
  if (!response.ok) {
    const kind = classifyHttpStatus(response.status);
    const message = `Telegram 返回 HTTP ${response.status}`;
    throw kind === 'permanent'
      ? WorkerError.permanent('NOTIFICATION_SEND_FAILED', message)
      : WorkerError.retryable('NOTIFICATION_SEND_FAILED', message);
  }
  let body: { ok?: boolean; description?: string } | null = null;
  try {
    body = (await response.json()) as { ok?: boolean; description?: string };
  } catch {
    body = null;
  }
  if (body && body.ok === false) {
    throw WorkerError.permanent(
      'NOTIFICATION_SEND_FAILED',
      `Telegram 返回失败: ${body.description ?? 'unknown'}`,
    );
  }
}

function buildFeishuCard(payload: NotificationPayload): Record<string, unknown> {
  const template =
    payload.eventType === 'sync.failed' || payload.eventType === 'auth.invalid' ? 'red' : 'blue';
  const elements: Array<Record<string, unknown>> = [
    { tag: 'div', text: { tag: 'lark_md', content: payload.message } },
  ];
  if (payload.fields && payload.fields.length > 0) {
    elements.push({
      tag: 'div',
      text: {
        tag: 'lark_md',
        content: payload.fields.map((field) => `**${field.label}**：${field.value}`).join('\n'),
      },
    });
  }
  if (payload.url) {
    elements.push({
      tag: 'action',
      actions: [
        {
          tag: 'button',
          text: { tag: 'plain_text', content: '查看详情' },
          type: 'primary',
          url: payload.url,
        },
      ],
    });
  }
  return {
    config: { wide_screen_mode: true },
    header: {
      template,
      title: { tag: 'plain_text', content: payload.title },
    },
    elements,
  };
}

async function sendFeishu(channel: ChannelConfig, payload: NotificationPayload): Promise<void> {
  const url = requireConfig(channel, 'url', 'Webhook URL');
  const body: Record<string, unknown> = { msg_type: 'interactive', card: buildFeishuCard(payload) };
  if (channel.secret) {
    const timestamp = String(Math.floor(Date.now() / 1000));
    body.timestamp = timestamp;
    body.sign = await feishuSignature(timestamp, channel.secret);
  }
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    redirect: 'manual',
  });
  if (response.status >= 300 && response.status < 400) {
    throw WorkerError.permanent('NOTIFICATION_REDIRECT_REJECTED', '通知地址发生了重定向，已拒绝');
  }
  if (!response.ok) {
    const kind = classifyHttpStatus(response.status);
    const message = `飞书返回 HTTP ${response.status}`;
    throw kind === 'permanent'
      ? WorkerError.permanent('NOTIFICATION_SEND_FAILED', message)
      : WorkerError.retryable('NOTIFICATION_SEND_FAILED', message);
  }
  let parsed: FeishuResponse | null = null;
  try {
    parsed = (await response.json()) as FeishuResponse;
  } catch {
    parsed = null;
  }
  if (parsed) {
    const code = parsed.code ?? parsed.StatusCode ?? 0;
    if (code !== 0) {
      throw WorkerError.permanent(
        'NOTIFICATION_SEND_FAILED',
        `飞书返回 ${code}: ${parsed.msg ?? parsed.StatusMessage ?? 'unknown'}`,
      );
    }
  }
}

async function sendWebhook(
  env: Env,
  channel: ChannelConfig,
  payload: NotificationPayload,
): Promise<void> {
  const rawUrl = requireConfig(channel, 'url', 'Webhook URL');
  if (isFeishuUrl(rawUrl)) {
    await sendFeishu(channel, payload);
    return;
  }
  const url = await assertSafeUrl(env, rawUrl);
  const body = JSON.stringify({
    type: payload.eventType,
    title: payload.title,
    message: payload.message,
    url: payload.url ?? null,
    fields: payload.fields ?? [],
    sentAt: new Date().toISOString(),
  });
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'user-agent': 'ReviewMonitor/1.0 (+notification-worker)',
  };
  if (channel.secret) {
    headers['x-reviewmonitor-signature'] = await webhookSignature(channel.secret, body);
  }
  const response = await fetch(url, { method: 'POST', headers, body, redirect: 'manual' });
  if (response.status >= 300 && response.status < 400) {
    throw WorkerError.permanent('NOTIFICATION_REDIRECT_REJECTED', '通知地址发生了重定向，已拒绝');
  }
  if (!response.ok) {
    const kind = classifyHttpStatus(response.status);
    const message = `Webhook 返回 HTTP ${response.status}`;
    throw kind === 'permanent'
      ? WorkerError.permanent('NOTIFICATION_SEND_FAILED', message)
      : WorkerError.retryable('NOTIFICATION_SEND_FAILED', message);
  }
}

export async function sendNotification(
  env: Env,
  config: WorkerConfig,
  channelType: string,
  channelConfig: ChannelConfig,
  payload: NotificationPayload,
): Promise<void> {
  switch (channelType) {
    case 'telegram':
      await sendTelegram(config, channelConfig, payload);
      return;
    case 'webhook':
      await sendWebhook(env, channelConfig, payload);
      return;
    case 'feishu':
      await sendFeishu(channelConfig, payload);
      return;
    default:
      throw WorkerError.permanent(
        'NOTIFICATION_CHANNEL_UNSUPPORTED',
        `不支持的通知渠道: ${channelType}`,
      );
  }
}
