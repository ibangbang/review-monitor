/**
 * Store adapters used by the edge API only for credential-shape validation and
 * the "validate connection" call. Actual review collection lives in another
 * service.
 */
import { importPKCS8, SignJWT } from 'jose';
import type { StoreType } from './stores.constants';

export interface ValidationResult {
  valid: boolean;
  code?: string;
  message?: string;
  metadata?: Record<string, unknown>;
}

export interface StoreAdapter {
  storeType: StoreType;
  requiredFields(credentials: Record<string, unknown>): string[];
  validateConnection(credentials: Record<string, unknown>): Promise<ValidationResult>;
}

const REQUEST_TIMEOUT_MS = 10_000;

function requireString(credentials: Record<string, unknown>, field: string): string | null {
  const value = credentials[field];
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 300) : 'Store request failed';
}

function appleMissing(credentials: Record<string, unknown>): string[] {
  const missing: string[] = [];
  if (!requireString(credentials, 'issuerId')) missing.push('issuerId');
  if (!requireString(credentials, 'keyId')) missing.push('keyId');
  if (!requireString(credentials, 'privateKey')) missing.push('privateKey');
  return missing;
}

const appleAdapter: StoreAdapter = {
  storeType: 'apple',
  requiredFields: appleMissing,
  async validateConnection(credentials) {
    const issuerId = requireString(credentials, 'issuerId')!;
    const keyId = requireString(credentials, 'keyId')!;
    const privateKey = requireString(credentials, 'privateKey')!.replace(/\\n/g, '\n');
    let token: string;
    try {
      const key = await importPKCS8(privateKey, 'ES256');
      token = await new SignJWT({})
        .setProtectedHeader({ alg: 'ES256', kid: keyId, typ: 'JWT' })
        .setIssuer(issuerId)
        .setAudience('appstoreconnect-v1')
        .setIssuedAt()
        .setExpirationTime('15m')
        .sign(key);
    } catch (error) {
      return {
        valid: false,
        code: 'CREDENTIAL_INVALID_KEY',
        message: errorMessage(error),
      };
    }

    try {
      const response = await fetchWithTimeout('https://api.appstoreconnect.apple.com/v1/apps?limit=1', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (response.ok) return { valid: true };
      if (response.status === 401 || response.status === 403) {
        return { valid: false, code: 'AUTH_INVALID', message: 'Apple rejected the API key' };
      }
      return {
        valid: false,
        code: 'STORE_REQUEST_FAILED',
        message: `App Store Connect returned HTTP ${response.status}`,
      };
    } catch (error) {
      return { valid: false, code: 'STORE_UNREACHABLE', message: errorMessage(error) };
    }
  },
};

function googleMissing(credentials: Record<string, unknown>): string[] {
  const missing: string[] = [];
  if (!requireString(credentials, 'clientEmail') && !requireString(credentials, 'serviceAccountEmail')) {
    missing.push('clientEmail');
  }
  if (!requireString(credentials, 'privateKey')) missing.push('privateKey');
  return missing;
}

const googleAdapter: StoreAdapter = {
  storeType: 'google',
  requiredFields: googleMissing,
  async validateConnection(credentials) {
    const email =
      requireString(credentials, 'clientEmail') ?? requireString(credentials, 'serviceAccountEmail')!;
    const privateKey = requireString(credentials, 'privateKey')!.replace(/\\n/g, '\n');
    let assertion: string;
    try {
      const key = await importPKCS8(privateKey, 'RS256');
      assertion = await new SignJWT({
        scope: 'https://www.googleapis.com/auth/androidpublisher',
        aud: 'https://oauth2.googleapis.com/token',
      })
        .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
        .setIssuer(email)
        .setIssuedAt()
        .setExpirationTime('1h')
        .sign(key);
    } catch (error) {
      return {
        valid: false,
        code: 'CREDENTIAL_INVALID_KEY',
        message: errorMessage(error),
      };
    }

    try {
      const response = await fetchWithTimeout('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
          assertion,
        }).toString(),
      });
      if (response.ok) {
        return { valid: true, metadata: { scope: 'androidpublisher' } };
      }
      if (response.status === 400 || response.status === 401) {
        return { valid: false, code: 'AUTH_INVALID', message: 'Google rejected the service account' };
      }
      return {
        valid: false,
        code: 'STORE_REQUEST_FAILED',
        message: `Google OAuth returned HTTP ${response.status}`,
      };
    } catch (error) {
      return { valid: false, code: 'STORE_UNREACHABLE', message: errorMessage(error) };
    }
  },
};

function huaweiMissing(credentials: Record<string, unknown>): string[] {
  const missing: string[] = [];
  if (!requireString(credentials, 'clientId')) missing.push('clientId');
  if (!requireString(credentials, 'clientSecret')) missing.push('clientSecret');
  return missing;
}

const huaweiAdapter: StoreAdapter = {
  storeType: 'huawei',
  requiredFields: huaweiMissing,
  async validateConnection(credentials) {
    try {
      const response = await fetchWithTimeout('https://oauth-login.cloud.huawei.com/oauth2/v3/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: requireString(credentials, 'clientId')!,
          client_secret: requireString(credentials, 'clientSecret')!,
        }).toString(),
      });
      if (response.ok) return { valid: true };
      if (response.status === 400 || response.status === 401) {
        return { valid: false, code: 'AUTH_INVALID', message: 'Huawei rejected the client credentials' };
      }
      return {
        valid: false,
        code: 'STORE_REQUEST_FAILED',
        message: `Huawei OAuth returned HTTP ${response.status}`,
      };
    } catch (error) {
      return { valid: false, code: 'STORE_UNREACHABLE', message: errorMessage(error) };
    }
  },
};

const mockAdapter: StoreAdapter = {
  storeType: 'mock',
  requiredFields: () => [],
  async validateConnection() {
    return { valid: true, metadata: { mock: true } };
  },
};

const registry: Partial<Record<StoreType, StoreAdapter>> = {
  apple: appleAdapter,
  google: googleAdapter,
  huawei: huaweiAdapter,
  mock: mockAdapter,
};

export function getStoreAdapter(storeType: string): StoreAdapter | null {
  return (registry as Record<string, StoreAdapter | undefined>)[storeType] ?? null;
}
