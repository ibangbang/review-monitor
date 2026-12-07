import { Injectable } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export interface DeliveryResult {
  success: boolean;
  statusCode?: number;
  errorCode?: string;
  errorMessage?: string;
}

export type ChannelConfig = Record<string, unknown>;

const FEISHU_HOSTS = ['open.feishu.cn', 'open.larksuite.com'];

function isFeishuWebhook(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return FEISHU_HOSTS.includes(host);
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

function isPrivateAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) {
    return PRIVATE_IPV4.some((pattern) => pattern.test(address)) || address === '255.255.255.255';
  }
  if (version === 6) {
    const normalized = address.toLowerCase();
    if (normalized === '::1' || normalized === '::') return true;
    if (/^f[cd][0-9a-f]{2}:/.test(normalized)) return true;
    if (/^fe[89ab][0-9a-f]:/.test(normalized)) return true;
    const mapped = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return PRIVATE_IPV4.some((pattern) => pattern.test(mapped[1]));
    return false;
  }
  return true;
}

/**
 * Delivers notification payloads. Webhook targets are resolved and checked
 * against private address ranges to prevent SSRF from user-supplied URLs.
 */
@Injectable()
export class NotificationSenderService {
  async send(channelType: string, config: ChannelConfig, payload: Record<string, unknown>): Promise<DeliveryResult> {
    if (channelType === 'feishu') {
      if (typeof config.url !== 'string') {
        return { success: false, errorCode: 'INVALID_CHANNEL_CONFIG', errorMessage: 'Feishu channel requires a webhook url' };
      }
      return this.sendFeishu(config.url, typeof config.secret === 'string' ? config.secret : undefined, payload);
    }
    if (channelType === 'telegram' || (typeof config.botToken === 'string' && typeof config.chatId === 'string')) {
      if (typeof config.botToken !== 'string' || typeof config.chatId !== 'string') {
        return { success: false, errorCode: 'INVALID_CHANNEL_CONFIG', errorMessage: 'Telegram channel requires botToken and chatId' };
      }
      return this.sendTelegram(config.botToken, config.chatId, this.formatTelegramText(payload));
    }
    if (typeof config.url === 'string') {
      // 老数据把飞书机器人地址存成 webhook 渠道，这里按域名自动走飞书卡片
      if (isFeishuWebhook(config.url)) {
        return this.sendFeishu(config.url, typeof config.secret === 'string' ? config.secret : undefined, payload);
      }
      return this.sendWebhook(config.url, payload, typeof config.secret === 'string' ? config.secret : undefined);
    }
    return { success: false, errorCode: 'INVALID_CHANNEL_CONFIG', errorMessage: 'Unsupported channel config' };
  }

  async assertSafeUrl(rawUrl: string): Promise<URL> {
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
    if (isIP(hostname)) {
      if (isPrivateAddress(hostname)) {
        throw new Error('Webhook URL must not target private addresses');
      }
      return url;
    }
    const records = await lookup(hostname, { all: true, verbatim: true });
    if (!records.length || records.some((record) => isPrivateAddress(record.address))) {
      throw new Error('Webhook URL must not resolve to private addresses');
    }
    return url;
  }

  private async sendTelegram(botToken: string, chatId: string, text: string): Promise<DeliveryResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
        signal: controller.signal,
      });
      if (response.ok) return { success: true, statusCode: response.status };
      const body = await response.text().catch(() => '');
      return {
        success: false,
        statusCode: response.status,
        errorCode: 'TELEGRAM_SEND_FAILED',
        errorMessage: body.slice(0, 300) || response.statusText,
      };
    } catch (error) {
      return {
        success: false,
        errorCode: 'TELEGRAM_REQUEST_FAILED',
        errorMessage: error instanceof Error ? error.message : 'Unknown error',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  private async sendFeishu(rawUrl: string, secret: string | undefined, payload: Record<string, unknown>): Promise<DeliveryResult> {
    let url: URL;
    try {
      url = await this.assertSafeUrl(rawUrl);
    } catch (error) {
      return {
        success: false,
        errorCode: 'FEISHU_URL_REJECTED',
        errorMessage: error instanceof Error ? error.message : 'Invalid webhook URL',
      };
    }
    const body: Record<string, unknown> = { msg_type: 'interactive', card: this.buildFeishuCard(payload) };
    if (secret) {
      const timestamp = Math.floor(Date.now() / 1000).toString();
      body.timestamp = timestamp;
      body.sign = createHmac('sha256', `${timestamp}\n${secret}`).update('').digest('base64');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        redirect: 'manual',
        signal: controller.signal,
      });
      const text = await response.text().catch(() => '');
      return this.parseFeishuResponse(response.status, text);
    } catch (error) {
      return {
        success: false,
        errorCode: 'FEISHU_REQUEST_FAILED',
        errorMessage: error instanceof Error ? error.message : 'Unknown error',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /** 飞书自定义机器人总是返回 200，业务错误在 body 的 code / StatusCode 里。 */
  private parseFeishuResponse(status: number, text: string): DeliveryResult {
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

  private buildFeishuCard(payload: Record<string, unknown>): Record<string, unknown> {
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
        actions: [
          { tag: 'button', text: { tag: 'plain_text', content: '查看评价' }, url, type: 'primary' },
        ],
      });
    }
    return {
      config: { wide_screen_mode: true },
      header: { template, title: { tag: 'plain_text', content: title } },
      elements,
    };
  }

  private async sendWebhook(
    rawUrl: string,
    payload: Record<string, unknown>,
    secret?: string,
  ): Promise<DeliveryResult> {
    let url: URL;
    try {
      url = await this.assertSafeUrl(rawUrl);
    } catch (error) {
      return {
        success: false,
        errorCode: 'WEBHOOK_URL_REJECTED',
        errorMessage: error instanceof Error ? error.message : 'Invalid webhook URL',
      };
    }
    const body = JSON.stringify(payload);
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (secret) {
      headers['x-reviewmonitor-signature'] = `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers,
        body,
        redirect: 'manual',
        signal: controller.signal,
      });
      if (response.status >= 200 && response.status < 300) {
        return { success: true, statusCode: response.status };
      }
      const text = await response.text().catch(() => '');
      return {
        success: false,
        statusCode: response.status,
        errorCode: 'WEBHOOK_SEND_FAILED',
        errorMessage: text.slice(0, 300) || response.statusText,
      };
    } catch (error) {
      return {
        success: false,
        errorCode: 'WEBHOOK_REQUEST_FAILED',
        errorMessage: error instanceof Error ? error.message : 'Unknown error',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  private formatTelegramText(payload: Record<string, unknown>): string {
    const lines: string[] = [];
    const title = typeof payload.title === 'string' ? payload.title : 'ReviewMonitor';
    lines.push(`【${title}】`);
    if (typeof payload.message === 'string') lines.push(payload.message);
    if (typeof payload.rating === 'number') lines.push(`评分：${'★'.repeat(payload.rating)}${'☆'.repeat(5 - payload.rating)}`);
    if (typeof payload.applicationName === 'string') lines.push(`应用：${payload.applicationName}`);
    if (typeof payload.storeType === 'string') lines.push(`市场：${payload.storeType}`);
    if (typeof payload.url === 'string') lines.push(payload.url);
    return lines.join('\n');
  }
}
