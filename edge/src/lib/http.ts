import type { Context, MiddlewareHandler } from 'hono';
import { ZodError, type ZodType } from 'zod';
import type { AppEnv } from '../config/env';
import { allowedOrigins } from '../config/env';
import { createDb } from '../db/client';
import { DomainError, defaultCode } from './errors';
import { requestIdFrom } from './ids';

export type AppContext = Context<AppEnv>;

/** Echo or mint a request id, mirroring the Node API's `X-Request-Id`. */
export const requestIdMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  const requestId = requestIdFrom(c.req.header('x-request-id'));
  c.set('requestId', requestId);
  c.header('X-Request-Id', requestId);
  await next();
};

/** Cookie-based auth needs CSRF hardening: reject foreign Origin on writes. */
export const originCheckMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  const method = c.req.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    const origin = c.req.header('origin');
    if (origin && !allowedOrigins(c.env).includes(origin)) {
      throw DomainError.forbidden('CSRF_ORIGIN_REJECTED', 'Request origin is not allowed');
    }
  }
  await next();
};

/** One Drizzle client per request, backed by the D1 binding. */
export const dbMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set('db', createDb(c.env.DB));
  await next();
};

export function ok<T>(c: AppContext, data: T, status: 200 | 201 = 200): Response {
  return c.json({ data: data ?? null, meta: { requestId: c.get('requestId') } }, status);
}

export function raw(c: AppContext, body: BodyInit | null, status = 200): Response {
  return new Response(body, { status, headers: { 'X-Request-Id': c.get('requestId') } });
}

export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export function paginated<T>(c: AppContext, result: Page<T>): Response {
  return c.json({
    data: result.items,
    meta: {
      page: result.page,
      pageSize: result.pageSize,
      total: result.total,
      requestId: c.get('requestId'),
    },
  });
}

/** Parse and validate a JSON body; failures become `VALIDATION_ERROR` details. */
export async function parseBody<S extends ZodType>(c: AppContext, schema: S): Promise<S['_output']> {
  let payload: unknown;
  try {
    payload = await c.req.json();
  } catch {
    throw DomainError.badRequest('VALIDATION_ERROR', 'Request validation failed', [
      { field: 'body', message: 'Body must be valid JSON' },
    ]);
  }
  const result = schema.safeParse(payload);
  if (!result.success) throw validationError(result.error);
  return result.data;
}

export function parseQuery<S extends ZodType>(c: AppContext, schema: S): S['_output'] {
  const result = schema.safeParse(c.req.query());
  if (!result.success) throw validationError(result.error);
  return result.data;
}

export function validationError(error: ZodError): DomainError {
  const details = error.issues.map((issue) => ({
    field: issue.path.length ? issue.path.join('.') : 'body',
    message: issue.message,
  }));
  return DomainError.badRequest('VALIDATION_ERROR', 'Request validation failed', details);
}

/** Normalizes every thrown error into `{ error: { code, message, details? }, meta }`. */
export function errorResponse(c: AppContext, error: unknown): Response {
  const requestId = c.get('requestId') ?? null;
  const normalized = normalizeError(error);
  if (normalized.status >= 500) {
    console.error(`${c.req.method} ${c.req.path} -> ${normalized.status} ${normalized.code}`, error);
  }
  return c.json(
    {
      error: {
        code: normalized.code,
        message: normalized.message,
        ...(normalized.details !== undefined ? { details: normalized.details } : {}),
      },
      meta: { requestId },
    },
    normalized.status as 400,
  );
}

interface NormalizedError {
  status: number;
  code: string;
  message: string;
  details?: unknown;
}

function normalizeError(error: unknown): NormalizedError {
  if (error instanceof DomainError) {
    return {
      status: error.status,
      code: error.code,
      message: error.message,
      details: error.details,
    };
  }
  if (error instanceof ZodError) {
    const mapped = validationError(error);
    return { status: mapped.status, code: mapped.code, message: mapped.message, details: mapped.details };
  }
  if (error instanceof Error && error.name === 'HTTPException') {
    const status = Number((error as { status?: number }).status ?? 500);
    return { status, code: defaultCode(status), message: error.message };
  }
  if (isD1UniqueViolation(error)) {
    return { status: 409, code: 'RESOURCE_CONFLICT', message: 'Resource already exists' };
  }
  return { status: 500, code: 'INTERNAL_ERROR', message: 'Internal server error' };
}

function isD1UniqueViolation(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /UNIQUE constraint failed/i.test(message);
}
