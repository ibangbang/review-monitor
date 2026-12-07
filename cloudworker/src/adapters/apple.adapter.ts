import jwt from 'jsonwebtoken';
import { normalizeCountryCode } from '../utils/country';
import {
  AppMetaInput,
  AppMetaResult,
  DecryptedCredential,
  FetchReviewsInput,
  FetchReviewsResult,
  NormalizedReview,
  StoreReviewAdapter,
  StoreType,
  ValidationResult,
  fetchWithTimeout,
  optionalString,
  requireString,
} from './types';
import { WorkerError, classifyHttpStatus } from '../utils/errors';

type AppleReview = {
  id: string;
  type: string;
  attributes?: {
    rating?: number;
    title?: string;
    body?: string;
    reviewerNickname?: string;
    territory?: string;
    createdDate?: string;
    developerResponse?: { body?: string; modifiedDate?: string } | null;
  };
};

type AppleResponse = {
  data?: AppleReview[];
  links?: { next?: string };
  meta?: { paging?: { next?: string; total?: number } };
};

export class AppleStoreAdapter implements StoreReviewAdapter {
  readonly storeType: StoreType = 'apple';
  readonly version = '1.0.0';

  private createToken(credential: DecryptedCredential): string {
    const issuerId = requireString(credential, 'issuerId');
    const keyId = requireString(credential, 'keyId');
    const privateKey = requireString(credential, 'privateKey').replace(/\\n/g, '\n');
    // jsonwebtoken 只要 options 里出现 subject 字段就要求是字符串，null/undefined 都会抛错，必须条件展开
    const vendorNumber = optionalString(credential, 'vendorNumber');
    return jwt.sign({}, privateKey, {
      algorithm: 'ES256',
      issuer: issuerId,
      ...(vendorNumber ? { subject: vendorNumber } : {}),
      audience: 'appstoreconnect-v1',
      keyid: keyId,
      expiresIn: '15m',
    });
  }

  validateCredentialShape(credentials: DecryptedCredential): string[] {
    const errors: string[] = [];
    for (const key of ['issuerId', 'keyId', 'privateKey']) {
      const value = credentials[key];
      if (typeof value !== 'string' || value.trim() === '') errors.push(`缺少字段 ${key}`);
    }
    return errors;
  }

  async validateConnection(credentials: DecryptedCredential): Promise<ValidationResult> {
    try {
      const token = this.createToken(credentials);
      const response = await fetchWithTimeout(
        'https://api.appstoreconnect.apple.com/v1/apps?limit=1',
        { headers: { Authorization: `Bearer ${token}` } },
        10000,
      );
      if (!response.ok) {
        return {
          valid: false,
          code: response.status === 401 || response.status === 403 ? 'STORE_AUTH_FAILED' : 'STORE_API_ERROR',
          message: `App Store Connect 返回 ${response.status}`,
        };
      }
      return { valid: true };
    } catch (error) {
      return { valid: false, code: 'STORE_NETWORK_ERROR', message: (error as Error).message };
    }
  }

  async fetchReviews(input: FetchReviewsInput): Promise<FetchReviewsResult> {
    const { storeApp, credential, pageSize } = input;
    const token = this.createToken(credential);
    const params = new URLSearchParams({
      limit: String(Math.min(Math.max(pageSize, 1), 200)),
      sort: '-createdDate',
    });
    if (input.pageToken) params.set('cursor', input.pageToken);
    const url = `https://api.appstoreconnect.apple.com/v1/apps/${encodeURIComponent(
      storeApp.externalAppId,
    )}/customerReviews?${params.toString()}`;

    const response = await fetchWithTimeout(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    });

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new WorkerError(
        response.status === 404 ? 'STORE_APP_NOT_EXIST' : 'STORE_API_ERROR',
        `App Store Connect 返回 ${response.status}: ${body.slice(0, 200)}`,
        response.status === 404 ? 'permanent' : classifyHttpStatus(response.status),
      );
    }

    const payload = (await response.json()) as AppleResponse;
    const reviews: NormalizedReview[] = (payload.data ?? []).map((item) => {
      const attributes = item.attributes ?? {};
      const reply = attributes.developerResponse;
      return {
        externalReviewId: item.id,
        rating: Number(attributes.rating ?? 0),
        title: attributes.title ?? null,
        content: attributes.body ?? null,
        authorName: attributes.reviewerNickname ?? null,
        countryCode: normalizeCountryCode(attributes.territory ?? storeApp.countryCode),
        languageCode: null,
        appVersion: null,
        device: null,
        osVersion: null,
        sourceCreatedAt: attributes.createdDate ? new Date(attributes.createdDate) : new Date(),
        sourceUpdatedAt: null,
        developerReply: reply?.body ?? null,
        developerReplyAt: reply?.modifiedDate ? new Date(reply.modifiedDate) : null,
        raw: attributes as Record<string, unknown>,
      } satisfies NormalizedReview;
    });

    const nextLink = payload.links?.next ?? payload.meta?.paging?.next ?? null;
    const nextToken = nextLink ? this.extractCursor(nextLink) : null;

    return {
      reviews,
      pageToken: nextToken,
      hasMore: Boolean(nextToken),
      sourceSyncedAt: new Date(),
    };
  }

  /**
   * iTunes Lookup 是 Apple 官方公开接口，返回商店页面展示的平均分与评分人数；
   * App Store Connect API 本身不提供聚合评分。
   */
  async fetchAppMeta(input: AppMetaInput): Promise<AppMetaResult | null> {
    const { storeApp } = input;
    const country = (input.countryCode || storeApp.countryCode || 'US').toLowerCase();
    const query = /^\d+$/.test(storeApp.externalAppId)
      ? `id=${storeApp.externalAppId}`
      : `bundleId=${encodeURIComponent(storeApp.externalAppId)}`;
    try {
      const response = await fetchWithTimeout(
        `https://itunes.apple.com/lookup?${query}&country=${country}`,
        { headers: { Accept: 'application/json' } },
        10000,
      );
      if (!response.ok) return null;
      const payload = (await response.json()) as {
        resultCount?: number;
        results?: Array<{ averageUserRating?: number; userRatingCount?: number }>;
      };
      const item = payload.results?.[0];
      if (!item) return null;
      return {
        rating: typeof item.averageUserRating === 'number' ? Number(item.averageUserRating.toFixed(2)) : null,
        ratingCount: typeof item.userRatingCount === 'number' ? item.userRatingCount : null,
        source: 'itunes-lookup',
      };
    } catch {
      return null;
    }
  }

  private extractCursor(link: string): string | null {    try {
      const url = new URL(link, 'https://api.appstoreconnect.apple.com');
      return url.searchParams.get('cursor');
    } catch {
      return null;
    }
  }
}
