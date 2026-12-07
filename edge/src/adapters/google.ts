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
import { httpWorkerError, WorkerError } from '../worker/errors';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const ANDROID_PUBLISHER = 'https://androidpublisher.googleapis.com/androidpublisher/v3';
const SCOPE = 'https://www.googleapis.com/auth/androidpublisher';

interface GoogleTimestamp {
  seconds?: string | number;
  nanos?: number;
}

interface GoogleComment {
  userComment?: {
    text?: string;
    lastModified?: GoogleTimestamp;
    starRating?: number;
    reviewLanguage?: string;
    appVersionName?: string;
    device?: string;
    androidOsVersion?: number;
    developerComment?: { text?: string; lastModified?: GoogleTimestamp } | null;
  } | null;
}

interface GoogleReview {
  reviewId: string;
  authorName?: string;
  comments?: GoogleComment[];
}

interface GoogleReviewsResponse {
  reviews?: GoogleReview[];
  tokenPagination?: { nextPageToken?: string };
}

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
}

export function timestampToDate(value: GoogleTimestamp | undefined | null): Date | null {
  if (!value?.seconds) return null;
  const seconds = Number(value.seconds);
  if (!Number.isFinite(seconds)) return null;
  return new Date(seconds * 1000);
}

function parseCompactCount(raw: string): number | null {
  const match = raw.trim().replace(/,/g, '').match(/^([0-9]+(?:\.[0-9]+)?)\s*([KMB])?$/i);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return null;
  const suffix = (match[2] ?? '').toUpperCase();
  const factor = suffix === 'K' ? 1_000 : suffix === 'M' ? 1_000_000 : suffix === 'B' ? 1_000_000_000 : 1;
  return Math.round(value * factor);
}

export class GoogleAdapter implements StoreReviewAdapter {
  readonly storeType = 'google' as const;
  readonly version = '1.0.0';

  validateCredentialShape(credential: DecryptedCredential): ValidationResult {
    try {
      const email = optionalString(credential, 'clientEmail') ?? optionalString(credential, 'serviceAccountEmail');
      if (!email) throw new Error('服务账号邮箱缺失');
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
    const email =
      optionalString(credential, 'clientEmail') ?? requireString(credential, 'serviceAccountEmail', '服务账号邮箱');
    const privateKey = requireString(credential, 'privateKey', '私钥');
    const key = await importPKCS8(privateKey, 'RS256');
    const assertion = await new SignJWT({ scope: SCOPE })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
      .setIssuer(email)
      .setAudience(TOKEN_URL)
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(key);
    const response = await fetchWithTimeout(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }).toString(),
    });
    if (!response.ok) {
      throw WorkerError.permanent(
        'STORE_AUTH_FAILED',
        `Google OAuth 返回 HTTP ${response.status}`,
      );
    }
    const body = (await response.json()) as TokenResponse;
    if (!body.access_token) {
      throw WorkerError.permanent('STORE_AUTH_FAILED', 'Google OAuth 未返回 access_token');
    }
    return body.access_token;
  }

  async fetchReviews(input: FetchReviewsInput): Promise<FetchReviewsResult> {
    const token = await this.accessToken(input.credential);
    const pageSize = Math.min(100, Math.max(1, input.pageSize ?? 100));
    const url = new URL(
      `${ANDROID_PUBLISHER}/applications/${encodeURIComponent(input.storeApp.externalAppId)}/reviews`,
    );
    url.searchParams.set('maxResults', String(pageSize));
    const pageToken = input.pageToken ?? input.cursor ?? null;
    if (pageToken) url.searchParams.set('token', pageToken);
    const language = optionalString(input.credential, 'translationLanguage');
    if (language) url.searchParams.set('translationLanguage', language);

    const response = await fetchWithTimeout(url.toString(), {
      headers: { authorization: `Bearer ${token}` },
    });
    const rawText = await response.clone().text();
    if (response.status === 404) {
      throw WorkerError.permanent('STORE_APP_NOT_EXIST', 'Google Play 上找不到该应用');
    }
    if (!response.ok) {
      const error = httpWorkerError(response.status, 'Google Play 评论接口');
      error.debug = { requestUrl: url.toString(), status: response.status, body: rawText.slice(0, 20_000) };
      throw error;
    }
    const body = JSON.parse(rawText) as GoogleReviewsResponse;
    const reviews: NormalizedReview[] = (body.reviews ?? []).map((row) => {
      const comment = row.comments?.[0]?.userComment ?? null;
      const modified = timestampToDate(comment?.lastModified);
      const developer = comment?.developerComment ?? null;
      return {
        externalReviewId: String(row.reviewId),
        rating: typeof comment?.starRating === 'number' ? comment.starRating : 0,
        title: null,
        content: comment?.text ?? null,
        authorName: row.authorName ?? null,
        countryCode: input.storeApp.countryCode || null,
        languageCode: comment?.reviewLanguage ?? null,
        appVersion: comment?.appVersionName ?? null,
        device: comment?.device ?? null,
        osVersion:
          comment?.androidOsVersion !== undefined && comment.androidOsVersion !== null
            ? String(comment.androidOsVersion)
            : null,
        sourceCreatedAt: modified ?? new Date(),
        sourceUpdatedAt: modified,
        developerReply: developer?.text ?? null,
        developerReplyAt: timestampToDate(developer?.lastModified),
        raw: row,
      };
    });
    const next = body.tokenPagination?.nextPageToken ?? null;
    return {
      reviews,
      pageToken: next,
      nextCursor: next,
      hasMore: Boolean(next),
      sourceSyncedAt: reviews[0]?.sourceCreatedAt ?? null,
      debug: { requestUrl: url.toString(), status: response.status, body: rawText.slice(0, 20_000) },
    };
  }

  async fetchAppMeta(input: AppMetaInput): Promise<AppMetaResult | null> {
    const country = (input.countryCode ?? input.storeApp.countryCode ?? 'US').toUpperCase();
    try {
      const response = await fetchWithTimeout(
        `https://play.google.com/store/apps/details?id=${encodeURIComponent(input.storeApp.externalAppId)}&hl=en&gl=${country}`,
        {
          headers: {
            'user-agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
          },
        },
      );
      if (!response.ok) return null;
      const html = await response.text();
      const ratingMatch =
        html.match(/"ratingValue"\s*:\s*"?([0-9.]+)"?/) ??
        html.match(/aria-label="Rated\s+([0-9.]+)\s+stars/i);
      const countMatch =
        html.match(/"ratingCount"\s*:\s*"?([0-9]+)"?/) ??
        html.match(/>\s*([0-9][0-9.,]*\s*[KMB]?)\s+(?:reviews|ratings)\s*</i);
      const rating = ratingMatch?.[1] ? Number(Number(ratingMatch[1]).toFixed(2)) : null;
      const ratingCount = countMatch?.[1] ? parseCompactCount(countMatch[1]) : null;
      if (rating === null && ratingCount === null) return null;
      return { rating, ratingCount, source: 'play-store-page' };
    } catch {
      return null;
    }
  }
}
