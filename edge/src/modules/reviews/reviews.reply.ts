import { SignJWT, importPKCS8 } from 'jose';

/**
 * Store-side developer reply publishing, ported from
 * `api/src/modules/stores/adapters/{apple,google,mock}.adapter.ts`.
 *
 * Kept in its own file so the network call can be swapped (e.g. a queue) later.
 * Only the reply capability is ported here; review fetching stays in the worker.
 */

export interface ReplyInput {
  externalAppId: string;
  reviewExternalId: string;
  body: string;
}

export interface ReplyResult {
  repliedAt: string;
}

/** Thrown for store-side failures; the service maps the stable `code` to HTTP. */
export class StoreReplyError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'StoreReplyError';
  }
}

export const STORE_LABELS: Record<string, string> = {
  apple: 'App Store',
  google: 'Google Play',
  huawei: 'AppGallery',
  xiaomi: 'Xiaomi GetApps',
  oppo: 'OPPO App Market',
  vivo: 'vivo App Store',
  mock: 'Demo Store (mock)',
};

/** Adapters registered in the Node API (xiaomi/oppo/vivo are not supported yet). */
const KNOWN_STORES = new Set(['apple', 'google', 'huawei', 'mock']);

export function isKnownStore(storeType: string): boolean {
  return KNOWN_STORES.has(storeType);
}

/** Only Apple, Google and the mock store implement `reviews.reply.write`. */
export function supportsReply(storeType: string): boolean {
  return storeType === 'apple' || storeType === 'google' || storeType === 'mock';
}

const APP_STORE_CONNECT_HOST = 'https://api.appstoreconnect.apple.com';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const ANDROID_PUBLISHER_SCOPE = 'https://www.googleapis.com/auth/androidpublisher';
const FETCH_TIMEOUT_MS = 10_000;

function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
}

function requireString(credentials: Record<string, unknown>, key: string): string | undefined {
  const value = credentials[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function privateKeyOf(credentials: Record<string, unknown>): string | undefined {
  const value = requireString(credentials, 'privateKey');
  return value?.replace(/\\n/g, '\n');
}

export async function publishReply(
  storeType: string,
  credentials: Record<string, unknown>,
  input: ReplyInput,
): Promise<ReplyResult> {
  switch (storeType) {
    case 'mock':
      return { repliedAt: new Date().toISOString() };
    case 'apple':
      return replyApple(credentials, input);
    case 'google':
      return replyGoogle(credentials, input);
    default:
      throw new StoreReplyError('REPLY_NOT_SUPPORTED', '该商店暂不支持在线回复');
  }
}

async function replyApple(
  credentials: Record<string, unknown>,
  input: ReplyInput,
): Promise<ReplyResult> {
  const issuerId = requireString(credentials, 'issuerId');
  const keyId = requireString(credentials, 'keyId');
  const privateKey = privateKeyOf(credentials);
  if (!issuerId || !keyId || !privateKey) {
    throw new StoreReplyError('CREDENTIAL_FIELDS_MISSING', '缺少 App Store Connect 凭据字段');
  }

  const key = await importPKCS8(privateKey, 'ES256');
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: 'ES256', kid: keyId })
    .setIssuer(issuerId)
    .setAudience('appstoreconnect-v1')
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(key);

  const response = await fetchWithTimeout(`${APP_STORE_CONNECT_HOST}/v1/customerReviewResponses`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      data: {
        type: 'customerReviewResponses',
        attributes: { responseBody: input.body },
        relationships: {
          review: { data: { type: 'customerReviews', id: input.reviewExternalId } },
        },
      },
    }),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    const code =
      response.status === 409
        ? 'REVIEW_ALREADY_REPLIED'
        : response.status === 401 || response.status === 403
          ? 'STORE_AUTH_FAILED'
          : 'STORE_REQUEST_FAILED';
    throw new StoreReplyError(code, `App Store Connect 返回 ${response.status}: ${text.slice(0, 300)}`);
  }
  return { repliedAt: new Date().toISOString() };
}

async function googleAccessToken(credentials: Record<string, unknown>): Promise<string> {
  const email =
    requireString(credentials, 'clientEmail') ?? requireString(credentials, 'serviceAccountEmail');
  const privateKey = privateKeyOf(credentials);
  if (!email || !privateKey) {
    throw new StoreReplyError('CREDENTIAL_FIELDS_MISSING', '缺少 Google Play 凭据字段');
  }

  const key = await importPKCS8(privateKey, 'RS256');
  const assertion = await new SignJWT({ scope: ANDROID_PUBLISHER_SCOPE })
    .setProtectedHeader({ alg: 'RS256' })
    .setIssuer(email)
    .setAudience(GOOGLE_TOKEN_URL)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(key);

  const response = await fetchWithTimeout(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }).toString(),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new StoreReplyError(
      'STORE_AUTH_FAILED',
      `Google OAuth 返回 ${response.status}: ${text.slice(0, 200)}`,
    );
  }
  const payload = (await response.json()) as { access_token?: string };
  if (!payload.access_token) {
    throw new StoreReplyError('STORE_AUTH_FAILED', 'Google OAuth 未返回 access_token');
  }
  return payload.access_token;
}

async function replyGoogle(
  credentials: Record<string, unknown>,
  input: ReplyInput,
): Promise<ReplyResult> {
  const token = await googleAccessToken(credentials);
  const url = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(
    input.externalAppId,
  )}/reviews/${encodeURIComponent(input.reviewExternalId)}:reply`;

  const response = await fetchWithTimeout(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ replyText: input.body }),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    const code =
      response.status === 400
        ? 'REVIEW_ALREADY_REPLIED'
        : response.status === 401 || response.status === 403
          ? 'STORE_AUTH_FAILED'
          : 'STORE_REQUEST_FAILED';
    throw new StoreReplyError(code, `Google Play 返回 ${response.status}: ${text.slice(0, 300)}`);
  }
  return { repliedAt: new Date().toISOString() };
}
