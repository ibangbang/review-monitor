import { eq } from 'drizzle-orm';
import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../../config/env';
import { adminSessions, adminUsers, auditLogs } from '../../db/schema';
import { ADMIN_COOKIE, parseCookie } from '../../lib/cookies';
import { hashToken } from '../../lib/crypto';
import { DomainError } from '../../lib/errors';
import type { AppContext } from '../../lib/http';
import { verifyToken } from '../../lib/jwt';
import { isExpired, nowIso } from '../../lib/time';

export interface AdminContext {
  id: number;
  publicId: string;
  email: string;
  displayName: string;
}

export interface AdminAuditMeta {
  adminUserId: number | null;
  ip: string | null;
  userAgent: string | null;
}

const contextByRequest = new WeakMap<object, AdminContext>();

export function currentAdmin(c: AppContext): AdminContext {
  const admin = contextByRequest.get(c);
  if (!admin) {
    throw DomainError.unauthorized('ADMIN_AUTH_REQUIRED', 'Administrator authentication required');
  }
  return admin;
}

export function extractAdminToken(c: AppContext): string | undefined {
  const header = c.req.header('authorization');
  if (header?.startsWith('Bearer ')) return header.slice('Bearer '.length).trim();
  return parseCookie(c.req.header('cookie'), ADMIN_COOKIE);
}

export function requestMeta(c: AppContext): AdminAuditMeta {
  const forwarded = c.req.header('x-forwarded-for');
  return {
    adminUserId: null,
    ip: c.req.header('cf-connecting-ip') ?? forwarded?.split(',')[0]?.trim() ?? null,
    userAgent: c.req.header('user-agent') ?? null,
  };
}

export function adminAuditMeta(c: AppContext): AdminAuditMeta {
  return { ...requestMeta(c), adminUserId: currentAdmin(c).id };
}

export const adminAuthMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = extractAdminToken(c);
  if (!token) {
    throw DomainError.unauthorized('ADMIN_AUTH_REQUIRED', 'Administrator authentication required');
  }

  const verified = await verifyToken(token, c.env.JWT_ADMIN_SECRET, 'admin');
  if (!verified.ok) {
    throw verified.reason === 'expired'
      ? DomainError.unauthorized('ADMIN_TOKEN_EXPIRED', 'Administrator token expired')
      : DomainError.unauthorized('ADMIN_TOKEN_INVALID', 'Invalid administrator token');
  }

  const adminId = Number(verified.payload.sub);
  if (!Number.isInteger(adminId) || adminId <= 0) {
    throw DomainError.unauthorized('ADMIN_TOKEN_INVALID', 'Invalid administrator token');
  }

  const db = c.get('db');
  const [session] = await db
    .select()
    .from(adminSessions)
    .where(eq(adminSessions.tokenHash, await hashToken(token)))
    .limit(1);
  if (!session || session.revokedAt || isExpired(session.expiresAt)) {
    throw DomainError.unauthorized('ADMIN_SESSION_INVALID', 'Administrator session is not valid');
  }
  if (session.adminUserId !== adminId) {
    throw DomainError.unauthorized('ADMIN_TOKEN_INVALID', 'Invalid administrator token');
  }

  const [admin] = await db.select().from(adminUsers).where(eq(adminUsers.id, adminId)).limit(1);
  if (!admin || admin.status !== 'active') {
    throw DomainError.unauthorized('ADMIN_DISABLED', 'Administrator is not available');
  }

  contextByRequest.set(c, {
    id: admin.id,
    publicId: admin.publicId,
    email: admin.email,
    displayName: admin.displayName,
  });
  await next();
};

export async function recordAdminAudit(
  c: AppContext,
  action: string,
  resourceType: string | null,
  resourceId: string | null,
  beforeSummary: Record<string, unknown> | null,
  afterSummary: Record<string, unknown> | null,
): Promise<void> {
  const meta = adminAuditMeta(c);
  await c.get('db').insert(auditLogs).values({
    adminUserId: meta.adminUserId,
    actorType: 'admin',
    action,
    resourceType,
    resourceId,
    beforeSummary: beforeSummary ? JSON.stringify(beforeSummary) : null,
    afterSummary: afterSummary ? JSON.stringify(afterSummary) : null,
    ip: meta.ip,
    userAgent: meta.userAgent,
    createdAt: nowIso(),
  });
}
