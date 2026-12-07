import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../../config/env';
import { requireSecret } from '../../config/env';
import { readAccessToken } from '../../lib/cookies';
import { DomainError } from '../../lib/errors';
import { verifyToken } from '../../lib/jwt';
import { loadAuthUser } from './auth.service';

/**
 * Replaces the Nest global JWT guard: verifies the access token, then reloads
 * the user so disabled accounts lose access immediately.
 */
export const authMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = readAccessToken(c);
  if (!token) {
    throw DomainError.unauthorized('AUTH_REQUIRED', 'Authentication required');
  }

  const result = await verifyToken(token, requireSecret(c.env, 'JWT_ACCESS_SECRET'), 'access');
  if (!result.ok) {
    const expired = result.reason === 'expired';
    throw DomainError.unauthorized(
      expired ? 'AUTH_TOKEN_EXPIRED' : 'AUTH_INVALID_TOKEN',
      expired ? 'Access token expired' : 'Invalid access token',
    );
  }

  const userId = Number(result.payload.sub);
  if (!Number.isInteger(userId) || userId <= 0) {
    throw DomainError.unauthorized('AUTH_INVALID_TOKEN', 'Invalid access token');
  }

  c.set('user', await loadAuthUser(c, userId));
  await next();
};

export function requestMeta(c: {
  req: { header: (name: string) => string | undefined };
}): { ip?: string; userAgent?: string } {
  const forwarded = c.req.header('x-forwarded-for')?.split(',')[0]?.trim();
  const ip = c.req.header('cf-connecting-ip') ?? forwarded;
  const userAgent = c.req.header('user-agent')?.slice(0, 255);
  return { ip, userAgent };
}
