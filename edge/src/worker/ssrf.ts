import type { Env } from '../config/env';
import { WorkerError } from './errors';

const BLOCKED_HOST_SUFFIXES = ['.localhost', '.internal'];
const BLOCKED_HOSTS = new Set(['localhost', 'metadata.google.internal']);

function ipv4ToInt(address: string): number | null {
  const parts = address.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const byte = Number(part);
    if (byte > 255) return null;
    value = value * 256 + byte;
  }
  return value;
}

function inCidr(value: number, base: string, bits: number): boolean {
  const baseValue = ipv4ToInt(base);
  if (baseValue === null) return false;
  const size = 2 ** (32 - bits);
  return Math.floor(value / size) === Math.floor(baseValue / size);
}

export function isPrivateIpv4(address: string): boolean {
  const value = ipv4ToInt(address);
  if (value === null) return false;
  return (
    inCidr(value, '0.0.0.0', 8) ||
    inCidr(value, '10.0.0.0', 8) ||
    inCidr(value, '127.0.0.0', 8) ||
    inCidr(value, '169.254.0.0', 16) ||
    inCidr(value, '172.16.0.0', 12) ||
    inCidr(value, '192.168.0.0', 16) ||
    inCidr(value, '100.64.0.0', 10) ||
    value === 0xffffffff
  );
}

export function isPrivateIpv6(address: string): boolean {
  const normalized = address.toLowerCase().replace(/^\[|\]$/g, '');
  if (normalized === '::1' || normalized === '::') return true;
  if (normalized.startsWith('::ffff:')) {
    const v4 = normalized.slice('::ffff:'.length);
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(v4)) return isPrivateIpv4(v4);
  }
  if (/^f[cd][0-9a-f]{2}:/.test(normalized)) return true;
  if (/^fe[89ab][0-9a-f]:/.test(normalized)) return true;
  return false;
}

function isIpLiteral(host: string): boolean {
  return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.includes(':');
}

function isPrivateAddress(host: string): boolean {
  if (host.includes(':')) return isPrivateIpv6(host);
  return isPrivateIpv4(host);
}

interface DohAnswer {
  type?: number;
  data?: string;
}

interface DohResponse {
  Status?: number;
  Answer?: DohAnswer[];
}

async function resolveHost(host: string, type: 'A' | 'AAAA'): Promise<string[]> {
  let response: Response;
  try {
    response = await fetch(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`,
      { headers: { accept: 'application/dns-json' } },
    );
  } catch {
    throw WorkerError.retryable('WEBHOOK_DNS_FAILED', `无法解析 Webhook 域名: ${host}`);
  }
  if (!response.ok) {
    throw WorkerError.retryable('WEBHOOK_DNS_FAILED', `DNS 解析失败 (HTTP ${response.status})`);
  }
  const body = (await response.json()) as DohResponse;
  if (body.Status !== 0) return [];
  return (body.Answer ?? [])
    .filter((answer) => (type === 'A' ? answer.type === 1 : answer.type === 28))
    .map((answer) => answer.data ?? '')
    .filter(Boolean);
}

/**
 * Workers has no `node:dns`, so hostnames are resolved with DNS-over-HTTPS.
 * Literal IPs are checked synchronously. The dev bypass mirrors the Node
 * worker: ALLOW_PRIVATE_WEBHOOKS only applies outside production.
 */
export async function assertSafeUrl(env: Env, rawUrl: string): Promise<string> {
  if (env.ALLOW_PRIVATE_WEBHOOKS === 'true' && env.ENVIRONMENT !== 'production') {
    return rawUrl;
  }

  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw WorkerError.permanent('WEBHOOK_URL_INVALID', 'Webhook URL 格式不正确');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw WorkerError.permanent('WEBHOOK_URL_INVALID', 'Webhook 只支持 http/https');
  }
  if (url.username || url.password) {
    throw WorkerError.permanent('WEBHOOK_URL_INVALID', 'Webhook URL 不允许包含用户名或密码');
  }

  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    BLOCKED_HOSTS.has(hostname) ||
    BLOCKED_HOST_SUFFIXES.some((suffix) => hostname.endsWith(suffix)) ||
    hostname === '0.0.0.0'
  ) {
    throw WorkerError.permanent('WEBHOOK_URL_BLOCKED', `Webhook 域名被禁止: ${hostname}`);
  }

  if (isIpLiteral(hostname)) {
    if (isPrivateAddress(hostname)) {
      throw WorkerError.permanent('WEBHOOK_URL_BLOCKED', 'Webhook 不允许指向内网地址');
    }
    return url.toString();
  }

  const addresses = [...(await resolveHost(hostname, 'A')), ...(await resolveHost(hostname, 'AAAA'))];
  if (addresses.length === 0) {
    throw WorkerError.retryable('WEBHOOK_DNS_FAILED', `无法解析 Webhook 域名: ${hostname}`);
  }
  if (addresses.some((address) => isPrivateAddress(address))) {
    throw WorkerError.permanent('WEBHOOK_URL_BLOCKED', 'Webhook 域名解析到内网地址');
  }
  return url.toString();
}
