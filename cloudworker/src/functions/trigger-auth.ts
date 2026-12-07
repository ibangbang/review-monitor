import { createHmac, timingSafeEqual } from 'node:crypto';

const MAX_SKEW_MS = 5 * 60 * 1000;

type HttpLikeEvent = {
  headers?: Record<string, unknown>;
  body?: unknown;
  isBase64Encoded?: boolean;
  httpMethod?: unknown;
};

function isHttpEvent(event: unknown): event is HttpLikeEvent {
  if (!event || typeof event !== 'object') return false;
  return 'headers' in event || 'httpMethod' in event || 'isBase64Encoded' in event;
}

function header(headers: Record<string, unknown>, name: string): string {
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === name) return String(value ?? '');
  }
  return '';
}

/**
 * FC HTTP 触发器的事件体（{headers, body}）必须先通过内部 HMAC 校验；
 * 定时触发器与本地直调事件没有 HTTP 头，原样返回。
 */
export function resolveInternalEvent(event: unknown, secret: string, now = Date.now()): unknown {
  if (typeof event === 'string') return JSON.parse(event) as unknown;
  if (!isHttpEvent(event)) return event;

  const timestamp = header(event.headers ?? {}, 'x-internal-timestamp');
  const signature = header(event.headers ?? {}, 'x-internal-signature');
  if (!secret || !timestamp || !signature) {
    throw new Error('INTERNAL_SIGNATURE_INVALID');
  }

  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(now - ts) > MAX_SKEW_MS) {
    throw new Error('INTERNAL_SIGNATURE_INVALID');
  }

  let rawBody: string;
  if (typeof event.body === 'string') {
    rawBody = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
  } else if (event.body === undefined || event.body === null) {
    rawBody = '';
  } else {
    rawBody = JSON.stringify(event.body);
  }

  const expected = createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signature, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new Error('INTERNAL_SIGNATURE_INVALID');
  }

  return JSON.parse(rawBody) as unknown;
}
