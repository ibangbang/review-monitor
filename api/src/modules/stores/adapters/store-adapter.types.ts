import type { StoreType } from '../../../database/entities/store.entities';

export interface ValidationResult {
  valid: boolean;
  code?: string;
  message?: string;
  metadata?: Record<string, unknown>;
}

export type ReplyInput = {
  externalAppId: string;
  reviewExternalId: string;
  body: string;
};

export type ReplyResult = { repliedAt: Date };

/** 发布回复失败时抛出，code 会直接透出给前端（如 REVIEW_ALREADY_REPLIED） */
export class ReplyError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ReplyError';
  }
}

export interface StoreAdapter {
  readonly storeType: StoreType;
  readonly version: string;
  readonly capabilities: string[];
  validateCredentialShape(credentials: Record<string, unknown>): string[];
  validateConnection(credentials: Record<string, unknown>): Promise<ValidationResult>;
  /** 可选：把开发者回复发布到商店 */
  replyToReview?(credentials: Record<string, unknown>, input: ReplyInput): Promise<ReplyResult>;
}

export const STORE_LABELS: Record<StoreType, string> = {
  apple: 'App Store',
  google: 'Google Play',
  huawei: 'AppGallery',
  xiaomi: 'Xiaomi GetApps',
  oppo: 'OPPO App Market',
  vivo: 'vivo App Store',
  mock: 'Demo Store (mock)',
};

export function requireString(credentials: Record<string, unknown>, field: string): string | null {
  const value = credentials[field];
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

export async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 10_000): Promise<Response> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
}
