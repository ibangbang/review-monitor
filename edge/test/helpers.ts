import { env as rawEnv } from 'cloudflare:workers';
import { app } from '../src/app';
import type { Env } from '../src/config/env';

export const testEnv = rawEnv as unknown as Env;

export interface ApiResult<T = any> {
  status: number;
  body: T;
  setCookies: string[];
}

export function cookieHeader(setCookies: string[]): string {
  return setCookies.map((c) => c.split(';')[0]).join('; ');
}

export function pickCookie(setCookies: string[], name: string): string {
  const value = setCookies.find((c) => c.startsWith(`${name}=`));
  if (!value) throw new Error(`cookie ${name} not found in ${setCookies.join(' | ')}`);
  return value.split(';')[0] as string;
}

export async function api<T = any>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    cookie?: string;
    headers?: Record<string, string>;
    env?: Partial<Env>;
  } = {},
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = { ...options.headers };
  if (options.cookie) headers.cookie = options.cookie;
  let body: string | undefined;
  if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(options.body);
  }
  const response = await app.request(
    `/api/v1${path}`,
    { method: options.method ?? 'GET', headers, body },
    { ...testEnv, ...options.env },
  );
  const text = await response.text();
  return {
    status: response.status,
    body: text ? JSON.parse(text) : null,
    setCookies: response.headers.getSetCookie(),
  };
}

let counter = 0;

export function uniqueEmail(prefix = 'user'): string {
  counter += 1;
  return `${prefix}-${Date.now()}-${counter}@example.com`;
}

export interface RegisteredUser {
  email: string;
  password: string;
  cookie: string;
  userPublicId: string;
  workspacePublicId: string;
}

export async function registerUser(prefix = 'user'): Promise<RegisteredUser> {
  const email = uniqueEmail(prefix);
  const password = 'correct-horse-battery';
  const res = await api('/auth/register', {
    method: 'POST',
    body: { email, password, displayName: prefix },
  });
  if (res.status !== 201) throw new Error(`register failed: ${JSON.stringify(res.body)}`);
  return {
    email,
    password,
    cookie: pickCookie(res.setCookies, 'rm_access'),
    userPublicId: res.body.data.user.id,
    workspacePublicId: res.body.data.workspacePublicId,
  };
}

/** 需要读取原始响应（CSV / 头部 / 非 JSON 体）时用这个。 */
export async function apiRaw(
  path: string,
  options: { method?: string; cookie?: string; headers?: Record<string, string> } = {},
): Promise<Response> {
  const headers: Record<string, string> = { ...options.headers };
  if (options.cookie) headers.cookie = options.cookie;
  return app.request(`/api/v1${path}`, { method: options.method ?? 'GET', headers }, testEnv);
}
