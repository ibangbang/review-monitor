/**
 * Store adapter contract for the edge worker. Adapters do not touch the
 * business database, send notifications, or check workspace permissions: they
 * receive an already-decrypted credential and return normalized reviews.
 */
export type StoreType = 'apple' | 'google' | 'huawei' | 'xiaomi' | 'oppo' | 'vivo' | 'mock';

export type DecryptedCredential = Record<string, unknown>;

export interface StoreAppContext {
  storeAppId: number;
  applicationId: number;
  workspaceId: number;
  storeType: string;
  externalAppId: string;
  countryCode: string;
  displayName: string | null;
}

export interface NormalizedReview {
  externalReviewId: string;
  rating: number;
  title: string | null;
  content: string | null;
  authorName: string | null;
  countryCode: string | null;
  languageCode: string | null;
  appVersion: string | null;
  device: string | null;
  osVersion: string | null;
  sourceCreatedAt: Date;
  sourceUpdatedAt: Date | null;
  developerReply: string | null;
  developerReplyAt: Date | null;
  raw?: unknown;
}

export interface FetchReviewsInput {
  storeApp: StoreAppContext;
  credential: DecryptedCredential;
  cursor?: string | null;
  /** Re-fetch slightly overlapping reviews to catch edits / replies. */
  since?: Date | null;
  pageToken?: string | null;
  pageSize?: number;
}

export interface FetchReviewsResult {
  reviews: NormalizedReview[];
  nextCursor?: string | null;
  pageToken?: string | null;
  hasMore: boolean;
  /** 原始请求与响应片段，写入 review_task_attempts.debug 供「同步记录」排查。 */
  debug?: FetchDebugInfo;
  /** Timestamp of the most recent review seen, for cursors/monitoring. */
  sourceSyncedAt?: Date | null;
}

export interface FetchDebugInfo {
  requestUrl?: string;
  status?: number;
  body?: string;
}

export interface ValidationResult {
  ok: boolean;
  code?: string;
  message?: string;
}

export interface AppMetaResult {
  rating: number | null;
  ratingCount: number | null;
  source: string;
}

export interface AppMetaInput {
  storeApp: StoreAppContext;
  credential: DecryptedCredential;
  /** Hint from dominant review country; adapters may ignore it. */
  countryCode?: string | null;
}

export interface StoreReviewAdapter {
  readonly storeType: StoreType;
  readonly version: string;
  validateCredentialShape(credential: DecryptedCredential): ValidationResult;
  validateConnection(credential: DecryptedCredential): Promise<ValidationResult>;
  fetchReviews(input: FetchReviewsInput): Promise<FetchReviewsResult>;
  /** Official aggregate score (App Store / Play page). Optional. */
  fetchAppMeta?(input: AppMetaInput): Promise<AppMetaResult | null>;
}

export const STORE_LABELS: Record<string, string> = {
  apple: 'App Store',
  google: 'Google Play',
  huawei: '华为应用市场',
  xiaomi: '小米应用商店',
  oppo: 'OPPO 软件商店',
  vivo: 'vivo 应用商店',
  mock: '演示商店',
};

export function storeLabel(storeType: string): string {
  return STORE_LABELS[storeType] ?? storeType;
}

export function requireString(
  credential: DecryptedCredential,
  key: string,
  label: string,
): string {
  const value = credential[key];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${label} 缺失`);
  }
  return value.trim();
}

export function optionalString(credential: DecryptedCredential, key: string): string | null {
  const value = credential[key];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/** fetch with an AbortController deadline (Workers has no request timeout API). */
export async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 15_000,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}
