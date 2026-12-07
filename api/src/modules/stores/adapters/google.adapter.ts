import { Injectable } from '@nestjs/common';
import { sign } from 'jsonwebtoken';
import {
  fetchWithTimeout,
  ReplyError,
  ReplyInput,
  ReplyResult,
  requireString,
  StoreAdapter,
  ValidationResult,
} from './store-adapter.types';

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const ANDROID_PUBLISHER_SCOPE = 'https://www.googleapis.com/auth/androidpublisher';

@Injectable()
export class GoogleStoreAdapter implements StoreAdapter {
  readonly storeType = 'google' as const;
  readonly version = 'androidpublisher-v3';
  readonly capabilities = ['reviews.fetch', 'reviews.reply.read', 'reviews.reply.write'];

  validateCredentialShape(credentials: Record<string, unknown>): string[] {
    const missing: string[] = [];
    // 凭证字段在 web 表单里叫 clientEmail，服务号 JSON 原文叫 client_email
    if (!requireString(credentials, 'clientEmail') && !requireString(credentials, 'serviceAccountEmail')) {
      missing.push('clientEmail');
    }
    if (!requireString(credentials, 'privateKey')) missing.push('privateKey');
    return missing;
  }

  async validateConnection(credentials: Record<string, unknown>): Promise<ValidationResult> {
    const missing = this.validateCredentialShape(credentials);
    if (missing.length) {
      return { valid: false, code: 'CREDENTIAL_FIELDS_MISSING', message: `Missing fields: ${missing.join(', ')}` };
    }

    const email = (requireString(credentials, 'clientEmail') ??
      requireString(credentials, 'serviceAccountEmail')) as string;
    const privateKey = (credentials.privateKey as string).replace(/\\n/g, '\n');

    let assertion: string;
    try {
      assertion = sign(
        { scope: ANDROID_PUBLISHER_SCOPE, aud: GOOGLE_TOKEN_URL },
        privateKey,
        { algorithm: 'RS256', issuer: email, expiresIn: '1h' },
      );
    } catch (error) {
      return {
        valid: false,
        code: 'CREDENTIAL_INVALID_KEY',
        message: error instanceof Error ? error.message.slice(0, 300) : 'Invalid private key',
      };
    }

    try {
      const response = await fetchWithTimeout(GOOGLE_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
          assertion,
        }),
      });
      if (response.ok) {
        return { valid: true, metadata: { scope: ANDROID_PUBLISHER_SCOPE } };
      }
      const text = await response.text();
      return {
        valid: false,
        code: response.status === 400 || response.status === 401 ? 'AUTH_INVALID' : 'STORE_REQUEST_FAILED',
        message: `Google OAuth returned HTTP ${response.status}: ${text.slice(0, 200)}`,
      };
    } catch (error) {
      return {
        valid: false,
        code: 'STORE_UNREACHABLE',
        message: error instanceof Error ? error.message.slice(0, 300) : 'Network error',
      };
    }
  }

  private async accessToken(credentials: Record<string, unknown>): Promise<string> {
    const email = (requireString(credentials, 'clientEmail') ??
      requireString(credentials, 'serviceAccountEmail')) as string;
    const privateKey = (credentials.privateKey as string).replace(/\\n/g, '\n');
    const assertion = sign({ scope: ANDROID_PUBLISHER_SCOPE, aud: GOOGLE_TOKEN_URL }, privateKey, {
      algorithm: 'RS256',
      issuer: email,
      expiresIn: '1h',
    });
    const response = await fetchWithTimeout(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
    });
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new ReplyError('STORE_AUTH_FAILED', `Google OAuth 返回 ${response.status}: ${text.slice(0, 200)}`);
    }
    const payload = (await response.json()) as { access_token?: string };
    if (!payload.access_token) throw new ReplyError('STORE_AUTH_FAILED', 'Google OAuth 未返回 access_token');
    return payload.access_token;
  }

  /** 通过 Play Developer API 回复评价（reviews.reply）。 */
  async replyToReview(credentials: Record<string, unknown>, input: ReplyInput): Promise<ReplyResult> {
    const token = await this.accessToken(credentials);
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
      throw new ReplyError(code, `Google Play 返回 ${response.status}: ${text.slice(0, 300)}`);
    }
    return { repliedAt: new Date() };
  }
}
