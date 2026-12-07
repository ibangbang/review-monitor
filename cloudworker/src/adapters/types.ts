import { ProxyAgent, type Dispatcher } from 'undici';

export type StoreType = 'apple' | 'google' | 'huawei' | 'xiaomi' | 'oppo' | 'vivo' | 'mock';

export type DecryptedCredential = Record<string, unknown>;

export type StoreAppContext = {
  storeAppId: string;
  applicationId: string;
  workspaceId: string;
  storeType: StoreType;
  externalAppId: string;
  countryCode: string;
  displayName: string | null;
};

export type NormalizedReview = {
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
  raw?: Record<string, unknown> | null;
};

export type FetchReviewsInput = {
  storeApp: StoreAppContext;
  credential: DecryptedCredential;
  cursor?: string | null;
  since?: Date | null;
  pageToken?: string | null;
  pageSize: number;
};

export type FetchReviewsResult = {
  reviews: NormalizedReview[];
  nextCursor?: string | null;
  pageToken?: string | null;
  hasMore: boolean;
  sourceSyncedAt: Date;
};

export type ValidationResult = {
  valid: boolean;
  code?: string;
  message?: string;
  metadata?: Record<string, unknown>;
};

/** 商店公开页上的应用评分（与本站采集样本的均值是两回事） */
export type AppMetaResult = {
  rating: number | null;
  ratingCount: number | null;
  source: string;
};

export type AppMetaInput = {
  storeApp: StoreAppContext;
  credential: DecryptedCredential;
  /** 官方评分要按地区抓取；由采集到的评论国家分布自动推断，缺省回退到策略上的国家。 */
  countryCode?: string | null;
};

export interface StoreReviewAdapter {
  readonly storeType: StoreType;
  readonly version: string;
  validateCredentialShape(credentials: DecryptedCredential): string[];
  validateConnection(credentials: DecryptedCredential): Promise<ValidationResult>;
  fetchReviews(input: FetchReviewsInput): Promise<FetchReviewsResult>;
  /** 可选：读取商店展示的官方评分与评分人数 */
  fetchAppMeta?(input: AppMetaInput): Promise<AppMetaResult | null>;
}

export const STORE_LABELS: Record<StoreType, string> = {
  apple: 'App Store',
  google: 'Google Play',
  huawei: '华为应用市场',
  xiaomi: '小米应用商店',
  oppo: 'OPPO 软件商店',
  vivo: 'vivo 应用商店',
  mock: '演示商店',
};

export function requireString(credentials: DecryptedCredential, key: string): string {
  const value = credentials[key];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`凭证缺少字段 ${key}`);
  }
  return value.trim();
}

export function optionalString(credentials: DecryptedCredential, key: string): string | null {
  const value = credentials[key];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

let cachedDispatcher: Dispatcher | null | undefined;

/**
 * 本地开发常需要走系统代理才能访问 App Store / Play 页面；
 * 云函数环境不设 HTTPS_PROXY，行为保持不变。
 */
function proxyDispatcher(): Dispatcher | undefined {
  if (cachedDispatcher === undefined) {
    const proxyUrl =
      process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy;
    cachedDispatcher = proxyUrl ? new ProxyAgent(proxyUrl) : null;
  }
  return cachedDispatcher ?? undefined;
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 15000,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}
