import type { Env } from '../../config/env';

export type ChannelConfig = Record<string, unknown>;

export interface DeliveryResult {
  success: boolean;
  statusCode?: number;
  errorCode?: string;
  errorMessage?: string;
}

const FEISHU_HOSTS = ['open.feishu.cn', 'open.larksuite.com'];
const REQUEST_TIMEOUT_MS = 10_000;

function isFeishuWebhook(rawUrl: string): boolean {
  try {
    return FEISHU_HOSTS.includes(new URL(rawUrl).hostname.toLowerCase());
  } catch {
    return false;
  }
}

const PRIVATE_IPV4 = [
  /^0\./,
  /^10\./,
  /^127\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^192\.168\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
];

function isPrivateIpv4(address: string): boolean {
  return PRIVATE_IPV4.some((pattern) => pattern.test(address)) || address === '255.255.255.255';
}

/**
 * Workers 没有同步 DNS 解析能力，无法像 api 那样解析域名后校验 IP。
 * 这里对字面量 IP、localhost/.internal 与 IPv6 私有段做拦截，域名交由 fetch 解析；
 * 其余 SSRF 语义与 api 保持一致。
 */
function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal')) return true;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return isPrivateIpv4(host);
  if (host === '::1' || host === '::') return true;
  if (/^f[cd][0-9a-f]{2}:/.test(host)) return true;
  if (/^fe[89ab][0-9a-f]:/.test(host)) return true;
  const mapped = host.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped?.[1]) return isPrivateIpv4(mapped[1]);
  return false;
}

export async function assertSafeUrl(rawUrl: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error('Invalid webhook URL');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('Webhook URL must use http or https');
  }
  if (url.username || url.password) {
    throw new Error('Webhook URL must not embed credentials');
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.internal')) {
    throw new Error('Webhook URL must not target internal hosts');
  }
  if (isPrivateHost(hostname)) {
    throw new Error('Webhook URL must not target private addresses');
  }
  return url;
}

function toHex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function toBase64(bytes: ArrayBuffer): string {
  let binary = '';
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function hmacSha256(secret: string, data: string): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
}

async function postJson(
  url: URL,
  body: string,
  headers: Record<string, string>,
): Promise<{ status: number; statusText: string; text: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url.toString(), {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body,
      redirect: 'manual',
      signal: controller.signal,
    });
    return { status: response.status, statusText: response.statusText, text: await response.text().catch(() => '') };
  } finally {
    clearTimeout(timer);
  }
}

async function sendTelegram(env: Env, botToken: string, chatId: string, text: string): Promise<DeliveryResult> {
  const base = (env.TELEGRAM_API_BASE ?? 'https://api.telegram.org').replace(/\/+$/, '');
  try {
    const response = await postJson(
      new URL(`${base}/bot${botToken}/sendMessage`),
      JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
      {},
    );
    if (response.status >= 200 && response.status < 300) {
      return { success: true, statusCode: response.status };
    }
    return {
      success: false,
      statusCode: response.status,
      errorCode: 'TELEGRAM_SEND_FAILED',
      errorMessage: response.text.slice(0, 300) || response.statusText,
    };
  } catch (error) {
    return {
      success: false,
      errorCode: 'TELEGRAM_REQUEST_FAILED',
      errorMessage: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

function buildFeishuCard(payload: Record<string, unknown>): Record<string, unknown> {
  const rating = typeof payload.rating === 'number' ? payload.rating : 0;
  const template = rating && rating <= 2 ? 'red' : rating === 3 ? 'orange' : rating ? 'turquoise' : 'blue';
  const title = typeof payload.title === 'string' ? payload.title : 'ReviewMonitor';
  const elements: Record<string, unknown>[] = [];
  if (typeof payload.message === 'string' && payload.message) {
    elements.push({ tag: 'div', text: { tag: 'lark_md', content: payload.message } });
  }
  const fields: string[] = [];
  if (typeof payload.rating === 'number') {
    fields.push(`**评分**：${'★'.repeat(payload.rating)}${'☆'.repeat(Math.max(0, 5 - payload.rating))}`);
  }
  if (typeof payload.applicationName === 'string') fields.push(`**应用**：${payload.applicationName}`);
  if (typeof payload.storeLabel === 'string') fields.push(`**市场**：${payload.storeLabel}`);
  if (fields.length) {
    elements.push({ tag: 'div', text: { tag: 'lark_md', content: fields.join('\n') } });
  }
  const url = typeof payload.url === 'string' ? payload.url : null;
  if (url) {
    elements.push({
      tag: 'action',
      actions: [{ tag: 'button', text: { tag: 'plain_text', content: '查看评价' }, url, type: 'primary' }],
    });
  }
  return {
    config: { wide_screen_mode: true },
    header: { template, title: { tag: 'plain_text', content: title } },
    elements,
  };
}

/** 飞书自定义机器人总是返回 200，业务错误在 body 的 code / StatusCode 里。 */
function parseFeishuResponse(status: number, text: string): DeliveryResult {
  let code = 0;
  let message = '';
  try {
    const parsed = JSON.parse(text) as { code?: number; msg?: string; StatusCode?: number; StatusMessage?: string };
    code = Number(parsed.code ?? parsed.StatusCode ?? 0);
    message = parsed.msg ?? parsed.StatusMessage ?? '';
  } catch {
    if (status >= 200 && status < 300) return { success: true, statusCode: status };
    return { success: false, statusCode: status, errorCode: 'FEISHU_SEND_FAILED', errorMessage: text.slice(0, 300) };
  }
  if (status >= 200 && status < 300 && code === 0) return { success: true, statusCode: status };
  return {
    success: false,
    statusCode: status,
    errorCode: 'FEISHU_SEND_FAILED',
    errorMessage: `飞书返回 ${code}: ${message || text.slice(0, 200)}`,
  };
}

async function sendFeishu(rawUrl: string, secret: string | undefined, payload: Record<string, unknown>): Promise<DeliveryResult> {
  let url: URL;
  try {
    url = await assertSafeUrl(rawUrl);
  } catch (error) {
    return {
      success: false,
      errorCode: 'FEISHU_URL_REJECTED',
      errorMessage: error instanceof Error ? error.message : 'Invalid webhook URL',
    };
  }
  const body: Record<string, unknown> = { msg_type: 'interactive', card: buildFeishuCard(payload) };
  if (secret) {
    const timestamp = Math.floor(Date.now() / 1000).toString();
    body.timestamp = timestamp;
    body.sign = toBase64(await hmacSha256(`${timestamp}\n${secret}`, ''));
  }
  try {
    const response = await postJson(url, JSON.stringify(body), {});
    return parseFeishuResponse(response.status, response.text);
  } catch (error) {
    return {
      success: false,
      errorCode: 'FEISHU_REQUEST_FAILED',
      errorMessage: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

async function sendWebhook(rawUrl: string, payload: Record<string, unknown>, secret?: string): Promise<DeliveryResult> {
  let url: URL;
  try {
    url = await assertSafeUrl(rawUrl);
  } catch (error) {
    return {
      success: false,
      errorCode: 'WEBHOOK_URL_REJECTED',
      errorMessage: error instanceof Error ? error.message : 'Invalid webhook URL',
    };
  }
  const body = JSON.stringify(payload);
  const headers: Record<string, string> = {};
  if (secret) {
    headers['x-reviewmonitor-signature'] = `sha256=${toHex(await hmacSha256(secret, body))}`;
  }
  try {
    const response = await postJson(url, body, headers);
    if (response.status >= 200 && response.status < 300) {
      return { success: true, statusCode: response.status };
    }
    return {
      success: false,
      statusCode: response.status,
      errorCode: 'WEBHOOK_SEND_FAILED',
      errorMessage: response.text.slice(0, 300) || response.statusText,
    };
  } catch (error) {
    return {
      success: false,
      errorCode: 'WEBHOOK_REQUEST_FAILED',
      errorMessage: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

function formatTelegramText(payload: Record<string, unknown>): string {
  const lines: string[] = [];
  const title = typeof payload.title === 'string' ? payload.title : 'ReviewMonitor';
  lines.push(`【${title}】`);
  if (typeof payload.message === 'string') lines.push(payload.message);
  if (typeof payload.rating === 'number') {
    lines.push(`评分：${'★'.repeat(payload.rating)}${'☆'.repeat(Math.max(0, 5 - payload.rating))}`);
  }
  if (typeof payload.applicationName === 'string') lines.push(`应用：${payload.applicationName}`);
  if (typeof payload.storeType === 'string') lines.push(`市场：${payload.storeType}`);
  if (typeof payload.url === 'string') lines.push(payload.url);
  return lines.join('\n');
}

export async function sendNotification(
  env: Env,
  channelType: string,
  config: ChannelConfig,
  payload: Record<string, unknown>,
): Promise<DeliveryResult> {
  if (channelType === 'feishu') {
    if (typeof config.url !== 'string') {
      return { success: false, errorCode: 'INVALID_CHANNEL_CONFIG', errorMessage: 'Feishu channel requires a webhook url' };
    }
    return sendFeishu(config.url, typeof config.secret === 'string' ? config.secret : undefined, payload);
  }
  if (channelType === 'telegram' || (typeof config.botToken === 'string' && typeof config.chatId === 'string')) {
    if (typeof config.botToken !== 'string' || typeof config.chatId !== 'string') {
      return { success: false, errorCode: 'INVALID_CHANNEL_CONFIG', errorMessage: 'Telegram channel requires botToken and chatId' };
    }
    return sendTelegram(env, config.botToken, config.chatId, formatTelegramText(payload));
  }
  if (typeof config.url === 'string') {
    // 老数据把飞书机器人地址存成 webhook 渠道，这里按域名自动走飞书卡片
    if (isFeishuWebhook(config.url)) {
      return sendFeishu(config.url, typeof config.secret === 'string' ? config.secret : undefined, payload);
    }
    return sendWebhook(config.url, payload, typeof config.secret === 'string' ? config.secret : undefined);
  }
  return { success: false, errorCode: 'INVALID_CHANNEL_CONFIG', errorMessage: 'Unsupported channel config' };
}
