import { and, eq, isNull } from 'drizzle-orm';
import { requireSecret, type Env } from '../../config/env';
import { adminSessions, adminUsers } from '../../db/schema';

type AdminUserRow = typeof adminUsers.$inferSelect;
import { clearAdminCookie, setAdminCookie } from '../../lib/cookies';
import { hashToken, verifyPassword } from '../../lib/crypto';
import { DomainError } from '../../lib/errors';
import type { AppContext } from '../../lib/http';
import { signAdminToken } from '../../lib/jwt';
import { nowIso } from '../../lib/time';
import type { AdminLoginInput } from './admin.schema';
import { extractAdminToken, requestMeta } from './admin.middleware';

export interface PublicAdmin {
  id: string;
  email: string;
  displayName: string;
  status: string;
  lastLoginAt: string | null;
  createdAt: string;
}

export function toPublicAdmin(admin: AdminUserRow): PublicAdmin {
  return {
    id: admin.publicId,
    email: admin.email,
    displayName: admin.displayName,
    status: admin.status,
    lastLoginAt: admin.lastLoginAt,
    createdAt: admin.createdAt,
  };
}

export async function loginAdmin(c: AppContext, dto: AdminLoginInput) {
  const db = c.get('db');
  const email = dto.email.toLowerCase().trim();
  const [admin] = await db.select().from(adminUsers).where(eq(adminUsers.email, email)).limit(1);
  const valid = admin ? await verifyPassword(dto.password, admin.passwordHash) : false;
  if (!admin || !valid) {
    throw DomainError.unauthorized('ADMIN_INVALID_CREDENTIALS', 'Invalid email or password');
  }
  if (admin.status !== 'active') {
    throw DomainError.forbidden('ADMIN_DISABLED', 'Administrator is not available');
  }

  // 管理端没有 refresh 流程：签发 7 天有效的会话令牌（可用 ADMIN_SESSION_TTL 覆盖），
  // 退出登录会吊销 admin_sessions 行，因此不必像用户端那样 15 分钟就掉线。
  const issued = await signAdminToken(
    String(admin.id),
    admin.email,
    requireSecret(c.env, 'JWT_ADMIN_SECRET'),
    adminSessionTtl(c.env),
  );
  const meta = requestMeta(c);
  const now = nowIso();
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO admin_sessions (admin_user_id, token_hash, expires_at, ip, user_agent, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).bind(admin.id, await hashToken(issued.token), issued.expiresAt, meta.ip, meta.userAgent, now),
    c.env.DB.prepare(`UPDATE admin_users SET last_login_at = ?, updated_at = ? WHERE id = ?`).bind(
      now,
      now,
      admin.id,
    ),
    c.env.DB.prepare(
      `INSERT INTO audit_logs (admin_user_id, actor_type, action, resource_type, resource_id, ip, user_agent, created_at)
       VALUES (?, 'admin', 'admin.login', 'admin_user', ?, ?, ?, ?)`,
    ).bind(admin.id, admin.publicId, meta.ip, meta.userAgent, now),
  ]);

  setAdminCookie(c, issued.token, issued.expiresAt);
  return {
    admin: toPublicAdmin({ ...admin, lastLoginAt: now, updatedAt: now }),
    accessExpiresAt: issued.expiresAt,
  };
}

export function adminSessionTtl(env: Env): number {
  const raw = Number(env.ADMIN_SESSION_TTL);
  return Number.isFinite(raw) && raw > 0 ? raw : 604_800;
}

export async function logoutAdmin(c: AppContext): Promise<void> {
  const token = extractAdminToken(c);
  if (token) {
    await c
      .get('db')
      .update(adminSessions)
      .set({ revokedAt: nowIso() })
      .where(and(eq(adminSessions.tokenHash, await hashToken(token)), isNull(adminSessions.revokedAt)));
  }
  clearAdminCookie(c);
}

export async function meAdmin(c: AppContext, adminId: number): Promise<PublicAdmin> {
  const [admin] = await c.get('db').select().from(adminUsers).where(eq(adminUsers.id, adminId)).limit(1);
  if (!admin) {
    throw DomainError.unauthorized('ADMIN_TOKEN_INVALID', 'Administrator not found');
  }
  return toPublicAdmin(admin);
}

/** Session probe used by `GET /admin/auth/session`. */
export function hasAdminToken(c: AppContext): boolean {
  return Boolean(extractAdminToken(c));
}
