import {
  fetchWithTimeout,
  optionalString,
  requireString,
  type DecryptedCredential,
  type FetchReviewsInput,
  type FetchReviewsResult,
  type NormalizedReview,
  type StoreReviewAdapter,
  type ValidationResult,
} from './types';
import { normalizeCountryCode } from './country';
import { httpWorkerError, WorkerError } from '../worker/errors';

const DEFAULT_TOKEN_URL = 'https://oauth-login.cloud.huawei.com/oauth2/v3/token';
const DEFAULT_API_BASE = 'https://connect-api.cloud.huawei.com';

interface HuaweiReview {
  reviewId?: string;
  id?: string;
  rating?: number;
  title?: string;
  content?: string;
  userNickName?: string;
  userName?: string;
  countryCode?: string;
  language?: string;
  appVersion?: string;
  deviceModel?: string;
  osVersion?: string;
  createTime?: string | number;
  updateTime?: string | number;
  developerReply?: string;
  developerReplyTime?: string | number;
}

interface HuaweiResponse {
  code?: string | number;
  message?: string;
  reviews?: HuaweiReview[];
  items?: HuaweiReview[];
  total?: number;
  hasMore?: boolean;
}

interface HuaweiTokenResponse {
  access_token?: string;
  error?: number | string;
  error_description?: string;
}

function parseDate(value: string | number | undefined | null): Date | null {
  if (value === undefined || value === null || value === '') return null;
  const numeric = typeof value === 'number' ? value : Number(value);
  const date = Number.isFinite(numeric) && String(value).length <= 13 ? new Date(numeric) : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export class HuaweiAdapter implements StoreReviewAdapter {
  readonly storeType = 'huawei' as const;
  readonly version = '1.0.0';

  validateCredentialShape(credential: DecryptedCredential): ValidationResult {
    try {
      requireString(credential, 'clientId', 'Client ID');
      requireString(credential, 'clientSecret', 'Client Secret');
      return { ok: true };
    } catch (error) {
      return { ok: false, code: 'STORE_CREDENTIAL_INVALID', message: (error as Error).message };
    }
  }

  async validateConnection(credential: DecryptedCredential): Promise<ValidationResult> {
    const shape = this.validateCredentialShape(credential);
    if (!shape.ok) return shape;
    try {
      await this.accessToken(credential);
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        code: 'STORE_AUTH_FAILED',
        message: error instanceof Error ? error.message : String(error),
      };
    }
  }

  private async accessToken(credential: DecryptedCredential): Promise<string> {
    const tokenUrl = optionalString(credential, 'tokenUrl') ?? DEFAULT_TOKEN_URL;
    const response = await fetchWithTimeout(tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'client_credentials',
        client_id: requireString(credential, 'clientId', 'Client ID'),
        client_secret: requireString(credential, 'clientSecret', 'Client Secret'),
      }),
    });
    if (!response.ok) {
      throw WorkerError.permanent('STORE_AUTH_FAILED', `华为 OAuth 返回 HTTP ${response.status}`);
    }
    const body = (await response.json()) as HuaweiTokenResponse;
    if (!body.access_token) {
      throw WorkerError.permanent(
        'STORE_AUTH_FAILED',
        `华为 OAuth 未返回 access_token${body.error_description ? `: ${body.error_description}` : ''}`,
      );
    }
    return body.access_token;
  }

  async fetchReviews(input: FetchReviewsInput): Promise<FetchReviewsResult> {
    const token = await this.accessToken(input.credential);
    const apiBase = (optionalString(input.credential, 'apiBase') ?? DEFAULT_API_BASE).replace(/\/+$/, '');
    const pageSize = Math.min(100, Math.max(1, input.pageSize ?? 100));
    const offset = Math.max(0, Number(input.pageToken ?? input.cursor ?? 0) || 0);
    const url = new URL(`${apiBase}/api/app/v1/reviews`);
    url.searchParams.set('appId', input.storeApp.externalAppId);
    url.searchParams.set('countryCode', input.storeApp.countryCode || 'CN');
    url.searchParams.set('limit', String(pageSize));
    url.searchParams.set('offset', String(offset));

    const response = await fetchWithTimeout(url.toString(), {
      headers: {
        authorization: `Bearer ${token}`,
        client_id: requireString(input.credential, 'clientId', 'Client ID'),
      },
    });
    if (response.status === 404) {
      throw WorkerError.permanent('HUAWEI_REVIEWS_UNAVAILABLE', '华为应用市场评论接口不可用');
    }
    if (!response.ok) {
      throw httpWorkerError(response.status, '华为评论接口');
    }
    const body = (await response.json()) as HuaweiResponse;
    if (body.code !== undefined && String(body.code) !== '0') {
      throw WorkerError.permanent(
        'HUAWEI_REQUEST_FAILED',
        `华为接口返回 ${body.code}: ${body.message ?? ''}`.trim(),
      );
    }
    const rows = body.reviews ?? body.items ?? [];
    const reviews: NormalizedReview[] = rows.map((row, index) => {
      const created = parseDate(row.createTime);
      return {
        externalReviewId: String(row.reviewId ?? row.id ?? `${offset + index}`),
        rating: typeof row.rating === 'number' ? row.rating : 0,
        title: row.title ?? null,
        content: row.content ?? null,
        authorName: row.userNickName ?? row.userName ?? null,
        countryCode: normalizeCountryCode(row.countryCode),
        languageCode: row.language ?? null,
        appVersion: row.appVersion ?? null,
        device: row.deviceModel ?? null,
        osVersion: row.osVersion ?? null,
        sourceCreatedAt: created ?? new Date(),
        sourceUpdatedAt: parseDate(row.updateTime),
        developerReply: row.developerReply ?? null,
        developerReplyAt: parseDate(row.developerReplyTime),
        raw: row,
      };
    });
    const nextOffset = offset + rows.length;
    const hasMore =
      body.hasMore ?? (body.total !== undefined ? nextOffset < body.total : rows.length >= pageSize);
    return {
      reviews,
      pageToken: hasMore ? String(nextOffset) : null,
      nextCursor: hasMore ? String(nextOffset) : null,
      hasMore,
      sourceSyncedAt: reviews[0]?.sourceCreatedAt ?? null,
    };
  }
}
