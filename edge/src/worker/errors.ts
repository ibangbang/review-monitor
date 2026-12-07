/**
 * Error classification shared by the sync and notification workers. The stable
 * `code` is what the dashboard shows, so it must survive retries unchanged.
 */
export type ErrorClass = 'retryable' | 'permanent' | 'auth';

import type { FetchDebugInfo } from '../adapters/types';

export class WorkerError extends Error {
  /** 上游响应的原文片段，便于在「同步记录」里看到商店真实返回。 */
  debug?: FetchDebugInfo;

  constructor(
    readonly code: string,
    message: string,
    readonly errorClass: ErrorClass = 'retryable',
  ) {
    super(message);
    this.name = 'WorkerError';
  }

  get retryable(): boolean {
    return this.errorClass !== 'permanent';
  }

  static permanent(code: string, message: string): WorkerError {
    return new WorkerError(code, message, 'permanent');
  }

  static retryable(code: string, message: string): WorkerError {
    return new WorkerError(code, message, 'retryable');
  }

  static auth(code: string, message: string): WorkerError {
    return new WorkerError(code, message, 'auth');
  }
}

const PERMANENT_CODES = new Set([
  'STORE_AUTH_INVALID',
  'STORE_APP_NOT_EXIST',
  'STORE_TYPE_UNSUPPORTED',
  'STORE_NOT_SUPPORTED',
  'STORE_CREDENTIAL_INVALID',
  'STORE_CREDENTIAL_UNREADABLE',
  'REVIEW_PARSE_FAILED',
  'NOTIFICATION_CHANNEL_UNSUPPORTED',
  'NOTIFICATION_CHANNEL_MISSING',
  'NOTIFICATION_CHANNEL_DISABLED',
  'NOTIFICATION_CHANNEL_INVALID',
  'NOTIFICATION_REDIRECT_REJECTED',
  'WEBHOOK_URL_INVALID',
  'WEBHOOK_URL_BLOCKED',
]);

const AUTH_CODES = new Set([
  'STORE_AUTH_INVALID',
  'STORE_AUTH_FAILED',
  'STORE_CREDENTIAL_INVALID',
  'AUTH_INVALID',
]);

export function isAuthErrorCode(code: string | null | undefined): boolean {
  return code ? AUTH_CODES.has(code) : false;
}

/** HTTP statuses that mean "try again later" rather than "fix the request". */
export function classifyHttpStatus(status: number): ErrorClass {
  if (status === 401 || status === 403) return 'auth';
  if (status === 408 || status === 425 || status === 429 || status >= 500) return 'retryable';
  return 'permanent';
}

export function httpWorkerError(status: number, context: string): WorkerError {
  const kind = classifyHttpStatus(status);
  const code =
    kind === 'auth'
      ? 'STORE_AUTH_INVALID'
      : kind === 'retryable'
        ? 'STORE_UPSTREAM_UNAVAILABLE'
        : 'STORE_REQUEST_REJECTED';
  return new WorkerError(code, `${context} 返回 HTTP ${status}`, kind);
}

export function toWorkerError(error: unknown, fallbackCode = 'WORKER_UNEXPECTED_ERROR'): WorkerError {
  if (error instanceof WorkerError) return error;
  const message = error instanceof Error ? error.message : String(error);
  if (PERMANENT_CODES.has(fallbackCode)) {
    return WorkerError.permanent(fallbackCode, message);
  }
  if (AUTH_CODES.has(fallbackCode)) {
    return WorkerError.auth(fallbackCode, message);
  }
  return WorkerError.retryable(fallbackCode, message);
}

export function clampErrorMessage(message: string, max = 2000): string {
  return message.length > max ? `${message.slice(0, max)}…` : message;
}
