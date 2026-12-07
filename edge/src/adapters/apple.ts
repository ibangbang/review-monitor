import { SignJWT, importPKCS8 } from 'jose';
import {
  fetchWithTimeout,
  optionalString,
  requireString,
  type AppMetaInput,
  type AppMetaResult,
  type DecryptedCredential,
  type FetchReviewsInput,
  type FetchReviewsResult,
  type NormalizedReview,
  type StoreReviewAdapter,
  type ValidationResult,
} from './types';
import { normalizeCountryCode } from './country';
import { httpWorkerError, WorkerError } from '../worker/errors';

const API_BASE = 'https://api.appstoreconnect.apple.com';
const TOKEN_TTL_SECONDS = 15 * 60;

interface AppleReviewAttributes {
  rating?: number;
  title?: string;
  body?: string;
  reviewerNickname?: string;
  territory?: string;
  createdDate?: string;
  developerResponse?: { body?: string; modifiedDate?: string } | null;
}

interface AppleReview {
  id: string;
  attributes?: AppleReviewAttributes;
}

interface AppleReviewsResponse {
  data?: AppleReview[];
  links?: { next?: string };
  meta?: { paging?: { next?: string } };
}

interface ItunesLookupResponse {
  results?: Array<{ averageUserRating?: number; userRatingCount?: number }>;
}

function parseDate(value: string | undefined | null): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export class AppleAdapter implements StoreReviewAdapter {
  readonly storeType = 'apple' as const;
  readonly version = '1.0.0';

  validateCredentialShape(credential: DecryptedCredential): ValidationResult {
    try {
      requireString(credential, 'issuerId', 'Issuer ID');
      requireString(credential, 'keyId', 'Key ID');
      requireString(credential, 'privateKey', '私钥');
      return { ok: true };
    } catch (error) {
      return { ok: false, code: 'STORE_CREDENTIAL_INVALID', message: (error as Error).message };
    }
  }

  async validateConnection(credential: DecryptedCredential): Promise<ValidationResult> {
    const shape = this.validateCredentialShape(credential);
    if (!shape.ok) return shape;
    try {
      const token = await this.createToken(credential);
      const response = await fetchWithTimeout(`${API_BASE}/v1/apps?limit=1`, {
        headers: { authorization: `Bearer ${token}` },
      });
      if (!response.ok) {
        return {
          ok: false,
          code: response.status === 401 ? 'STORE_AUTH_INVALID' : 'STORE_REQUEST_REJECTED',
          message: `App Store Connect 返回 HTTP ${response.status}`,
        };
      }
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        code: 'STORE_AUTH_FAILED',
        message: error instanceof Error ? error.message : String(error),
      };
    }
  }

  private async createToken(credential: DecryptedCredential): Promise<string> {
    const issuerId = requireString(credential, 'issuerId', 'Issuer ID');
    const keyId = requireString(credential, 'keyId', 'Key ID');
    const privateKey = requireString(credential, 'privateKey', '私钥');
    const vendorNumber = optionalString(credential, 'vendorNumber');
    const key = await importPKCS8(privateKey, 'ES256');
    let jwt = new SignJWT({})
      .setProtectedHeader({ alg: 'ES256', kid: keyId })
      .setIssuer(issuerId)
      .setAudience('appstoreconnect-v1')
      .setIssuedAt()
      .setExpirationTime(`${TOKEN_TTL_SECONDS}s`);
    if (vendorNumber) jwt = jwt.setSubject(vendorNumber);
    return jwt.sign(key);
  }

  async fetchReviews(input: FetchReviewsInput): Promise<FetchReviewsResult> {
    const token = await this.createToken(input.credential);
    const pageSize = Math.min(200, Math.max(1, input.pageSize ?? 100));
    const url = new URL(`${API_BASE}/v1/apps/${encodeURIComponent(input.storeApp.externalAppId)}/customerReviews`);
    url.searchParams.set('limit', String(pageSize));
    url.searchParams.set('sort', '-createdDate');
    const cursor = input.pageToken ?? input.cursor ?? null;
    if (cursor) url.searchParams.set('cursor', cursor);

    const response = await fetchWithTimeout(url.toString(), {
      headers: { authorization: `Bearer ${token}` },
    });
    const rawText = await response.clone().text();
    if (response.status === 404) {
      throw WorkerError.permanent('STORE_APP_NOT_EXIST', 'App Store 上找不到该应用');
    }
    if (!response.ok) {
      const error = httpWorkerError(response.status, 'App Store 评论接口');
      error.debug = { requestUrl: url.toString(), status: response.status, body: rawText.slice(0, 20_000) };
      throw error;
    }
    const body = JSON.parse(rawText) as AppleReviewsResponse;
    const rows = body.data ?? [];
    const reviews: NormalizedReview[] = rows.map((row) => {
      const attrs = row.attributes ?? {};
      const created = parseDate(attrs.createdDate);
      const responseBody = attrs.developerResponse?.body ?? null;
      return {
        externalReviewId: String(row.id),
        rating: typeof attrs.rating === 'number' ? attrs.rating : 0,
        title: attrs.title ?? null,
        content: attrs.body ?? null,
        authorName: attrs.reviewerNickname ?? null,
        countryCode: normalizeCountryCode(attrs.territory),
        languageCode: null,
        appVersion: null,
        device: null,
        osVersion: null,
        sourceCreatedAt: created ?? new Date(),
        sourceUpdatedAt: null,
        developerReply: responseBody,
        developerReplyAt: parseDate(attrs.developerResponse?.modifiedDate),
        raw: attrs,
      };
    });
    const next = body.links?.next ?? body.meta?.paging?.next ?? null;
    const nextToken = next ? new URL(next).searchParams.get('cursor') : null;
    return {
      reviews,
      pageToken: nextToken,
      nextCursor: nextToken,
      hasMore: Boolean(nextToken),
      sourceSyncedAt: reviews[0]?.sourceCreatedAt ?? null,
      debug: { requestUrl: url.toString(), status: response.status, body: rawText.slice(0, 20_000) },
    };
  }

  async fetchAppMeta(input: AppMetaInput): Promise<AppMetaResult | null> {
    const country = (input.countryCode ?? input.storeApp.countryCode ?? 'US').toLowerCase();
    const id = input.storeApp.externalAppId.trim();
    const query = /^\d+$/.test(id) ? `id=${id}` : `bundleId=${encodeURIComponent(id)}`;
    try {
      const response = await fetchWithTimeout(
        `https://itunes.apple.com/lookup?${query}&country=${encodeURIComponent(country)}`,
        { headers: { accept: 'application/json' } },
      );
      if (!response.ok) return null;
      const body = (await response.json()) as ItunesLookupResponse;
      const first = body.results?.[0];
      if (!first) return null;
      const rating =
        typeof first.averageUserRating === 'number' ? Number(first.averageUserRating.toFixed(2)) : null;
      const ratingCount = typeof first.userRatingCount === 'number' ? first.userRatingCount : null;
      return { rating, ratingCount, source: 'itunes-lookup' };
    } catch {
      return null;
    }
  }
}
