import { deleteCookie, setCookie } from 'hono/cookie';
import type { Context } from 'hono';
import type { AppEnv } from '../config/env';
import { isProduction } from '../config/env';
import type { IssuedTokens } from '../modules/auth/auth.service';

export const ACCESS_COOKIE = 'rm_access';
export const REFRESH_COOKIE = 'rm_refresh';
export const ADMIN_COOKIE = 'rm_admin';

const REFRESH_PATH = '/api/v1/auth';
const ADMIN_PATH = '/api/v1/admin';

export function readRefreshToken(c: Context<AppEnv>): string | undefined {
  const header = c.req.header('cookie');
  return parseCookie(header, REFRESH_COOKIE);
}

export function readAccessToken(c: Context<AppEnv>): string | undefined {
  const header = c.req.header('authorization');
  if (header?.startsWith('Bearer ')) return header.slice('Bearer '.length).trim();
  return parseCookie(c.req.header('cookie'), ACCESS_COOKIE);
}

export function readAdminToken(c: Context<AppEnv>): string | undefined {
  return parseCookie(c.req.header('cookie'), ADMIN_COOKIE);
}

export function setAuthCookies(c: Context<AppEnv>, tokens: IssuedTokens): void {
  const secure = isProduction(c.env);
  setCookie(c, ACCESS_COOKIE, tokens.accessToken, {
    httpOnly: true,
    secure,
    sameSite: 'Lax',
    path: '/',
    expires: new Date(tokens.accessExpiresAt),
  });
  setCookie(c, REFRESH_COOKIE, tokens.refreshToken, {
    httpOnly: true,
    secure,
    sameSite: 'Lax',
    path: REFRESH_PATH,
    expires: new Date(tokens.refreshExpiresAt),
  });
}

export function clearAuthCookies(c: Context<AppEnv>): void {
  const secure = isProduction(c.env);
  deleteCookie(c, ACCESS_COOKIE, { httpOnly: true, secure, sameSite: 'Lax', path: '/' });
  deleteCookie(c, REFRESH_COOKIE, {
    httpOnly: true,
    secure,
    sameSite: 'Lax',
    path: REFRESH_PATH,
  });
}

export function setAdminCookie(
  c: Context<AppEnv>,
  token: string,
  expiresAt: string,
): void {
  setCookie(c, ADMIN_COOKIE, token, {
    httpOnly: true,
    secure: isProduction(c.env),
    sameSite: 'Lax',
    path: ADMIN_PATH,
    expires: new Date(expiresAt),
  });
}

export function clearAdminCookie(c: Context<AppEnv>): void {
  deleteCookie(c, ADMIN_COOKIE, {
    httpOnly: true,
    secure: isProduction(c.env),
    sameSite: 'Lax',
    path: ADMIN_PATH,
  });
}

/** Minimal cookie header parser; Workers have no cookie-parser middleware. */
export function parseCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() !== name) continue;
    const value = part.slice(index + 1).trim();
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return undefined;
}
