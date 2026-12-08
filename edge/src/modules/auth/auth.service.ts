import { and, eq, isNull } from 'drizzle-orm';
import type { Env } from '../../config/env';
import { requireSecret } from '../../config/env';
import { userSessions, users, workspaceMembers, workspaces } from '../../db/schema';
import { hashPassword, hashToken, randomToken, verifyPassword } from '../../lib/crypto';
import { DomainError } from '../../lib/errors';
import type { AppContext } from '../../lib/http';
import { newPublicId } from '../../lib/ids';
import { isoPlusSeconds, nowIso, toIso } from '../../lib/time';
import { signAccessToken } from '../../lib/jwt';
import { isRegistrationEnabled } from './auth-capabilities';
import type { LoginInput, RegisterInput, UpdateProfileInput } from './auth.schema';

export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
}

export interface AuthUser {
  id: number;
  publicId: string;
  email: string;
  displayName: string;
}

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  refreshTokenHash: string;
  accessExpiresAt: string;
  refreshExpiresAt: string;
}

export interface TokenMeta {
  ip?: string;
  userAgent?: string;
}

export interface SessionResult {
  user: PublicUser;
  tokens: IssuedTokens;
}

export function accessTtl(env: Env): number {
  return positiveNumber(env.ACCESS_TOKEN_TTL, 3_600);
}

export function refreshTtl(env: Env): number {
  // 180 天滑动会话：每次续期都会重新计时，正常使用不会掉线。
  return positiveNumber(env.REFRESH_TOKEN_TTL, 15_552_000);
}

/** 两个标签页同时续期时，旧令牌会在毫秒级被重复提交；宽限期内视为良性竞态。 */
const ROTATION_GRACE_MS = 60_000;

function positiveNumber(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

export async function issueTokens(env: Env, userId: number, email: string): Promise<IssuedTokens> {
  const access = await signAccessToken(
    String(userId),
    email,
    requireSecret(env, 'JWT_ACCESS_SECRET'),
    accessTtl(env),
  );
  const refreshToken = randomToken(32);
  return {
    accessToken: access.token,
    refreshToken,
    refreshTokenHash: await hashToken(refreshToken),
    accessExpiresAt: access.expiresAt,
    refreshExpiresAt: isoPlusSeconds(refreshTtl(env)),
  };
}

async function persistSession(
  c: AppContext,
  userId: number,
  tokens: IssuedTokens,
  meta: TokenMeta,
): Promise<void> {
  await c
    .get('db')
    .insert(userSessions)
    .values({
      userId,
      tokenHash: tokens.refreshTokenHash,
      expiresAt: tokens.refreshExpiresAt,
      ip: meta.ip ?? null,
      userAgent: meta.userAgent ?? null,
      createdAt: nowIso(),
    })
    .run();
}

export async function register(
  c: AppContext,
  dto: RegisterInput,
  meta: TokenMeta,
): Promise<SessionResult & { workspacePublicId: string }> {
  if (!isRegistrationEnabled(c.env.ALLOW_PUBLIC_REGISTRATION)) {
    throw DomainError.forbidden('REGISTRATION_DISABLED', '当前实例未开放公开注册');
  }
  const db = c.get('db');
  const email = dto.email.trim().toLowerCase();
  const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (existing.length > 0) {
    throw DomainError.conflict('EMAIL_ALREADY_REGISTERED', 'This email is already registered');
  }

  const passwordHash = await hashPassword(dto.password);
  const userPublicId = newPublicId();
  const workspacePublicId = newPublicId();
  const displayName = dto.displayName.trim();
  const workspaceName = dto.workspaceName?.trim() || `${displayName} 的空间`;
  const now = nowIso();

  try {
    // Single D1 batch == one transaction; subselects link the generated rows.
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO users (public_id, email, password_hash, display_name, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'active', ?, ?)`,
      ).bind(userPublicId, email, passwordHash, displayName, now, now),
      c.env.DB.prepare(
        `INSERT INTO workspaces (public_id, name, owner_user_id, status, created_at, updated_at)
         VALUES (?, ?, (SELECT id FROM users WHERE public_id = ?), 'active', ?, ?)`,
      ).bind(workspacePublicId, workspaceName, userPublicId, now, now),
      c.env.DB.prepare(
        `INSERT INTO workspace_members (workspace_id, user_id, role, status, joined_at, created_at)
         VALUES ((SELECT id FROM workspaces WHERE public_id = ?), (SELECT id FROM users WHERE public_id = ?), 'owner', 'active', ?, ?)`,
      ).bind(workspacePublicId, userPublicId, now, now),
    ]);
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) {
      throw DomainError.conflict('EMAIL_ALREADY_REGISTERED', 'This email is already registered');
    }
    throw error;
  }

  const [user] = await db.select().from(users).where(eq(users.publicId, userPublicId)).limit(1);
  if (!user) throw new Error('Registered user not found after insert');

  const tokens = await issueTokens(c.env, user.id, user.email);
  await persistSession(c, user.id, tokens, meta);
  return { user: toPublicUser(user), tokens, workspacePublicId };
}

export async function login(
  c: AppContext,
  dto: LoginInput,
  meta: TokenMeta,
): Promise<SessionResult> {
  const db = c.get('db');
  const email = dto.email.trim().toLowerCase();
  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (!user || user.status !== 'active') {
    throw DomainError.unauthorized('INVALID_CREDENTIALS', 'Email or password is incorrect');
  }
  const valid = await verifyPassword(dto.password, user.passwordHash);
  if (!valid) {
    throw DomainError.unauthorized('INVALID_CREDENTIALS', 'Email or password is incorrect');
  }
  const tokens = await issueTokens(c.env, user.id, user.email);
  await persistSession(c, user.id, tokens, meta);
  return { user: toPublicUser(user), tokens };
}

export async function refresh(
  c: AppContext,
  refreshToken: string | undefined,
  meta: TokenMeta,
): Promise<SessionResult> {
  if (!refreshToken) {
    throw DomainError.unauthorized('REFRESH_TOKEN_MISSING', 'Refresh token is missing');
  }
  const db = c.get('db');
  const tokenHash = await hashToken(refreshToken);
  const [session] = await db
    .select()
    .from(userSessions)
    .where(eq(userSessions.tokenHash, tokenHash))
    .limit(1);

  if (!session) {
    throw DomainError.unauthorized('REFRESH_TOKEN_INVALID', 'Refresh token is invalid');
  }
  if (session.revokedAt) {
    const revokedAge = Date.now() - Date.parse(session.revokedAt);
    const benignRace =
      Boolean(session.replacedByTokenHash) &&
      Number.isFinite(revokedAge) &&
      revokedAge <= ROTATION_GRACE_MS;
    if (!benignRace) {
      // Token reuse after rotation: revoke every live session for this user.
      await db
        .update(userSessions)
        .set({ revokedAt: nowIso() })
        .where(and(eq(userSessions.userId, session.userId), isNull(userSessions.revokedAt)))
        .run();
      throw DomainError.unauthorized('REFRESH_TOKEN_REUSED', 'Session has been revoked');
    }
    // 良性竞态：继续为用户签发一组新令牌，不吊销其他会话。
  }
  if (Date.parse(session.expiresAt) <= Date.now()) {
    throw DomainError.unauthorized('REFRESH_TOKEN_EXPIRED', 'Refresh token expired');
  }

  const [user] = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
  if (!user || user.status !== 'active') {
    throw DomainError.unauthorized('AUTH_USER_DISABLED', 'User is not available');
  }

  const tokens = await issueTokens(c.env, user.id, user.email);
  const now = nowIso();
  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE user_sessions SET revoked_at = ?, replaced_by_token_hash = ? WHERE id = ?`,
    ).bind(now, tokens.refreshTokenHash, session.id),
    c.env.DB.prepare(
      `INSERT INTO user_sessions (user_id, token_hash, expires_at, ip, user_agent, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).bind(
      user.id,
      tokens.refreshTokenHash,
      tokens.refreshExpiresAt,
      meta.ip ?? null,
      meta.userAgent ?? null,
      now,
    ),
  ]);
  return { user: toPublicUser(user), tokens };
}

export async function logout(c: AppContext, refreshToken: string | undefined): Promise<void> {
  if (!refreshToken) return;
  const tokenHash = await hashToken(refreshToken);
  await c
    .get('db')
    .update(userSessions)
    .set({ revokedAt: nowIso() })
    .where(and(eq(userSessions.tokenHash, tokenHash), isNull(userSessions.revokedAt)))
    .run();
}

export async function me(
  c: AppContext,
  userId: number,
): Promise<{
  user: PublicUser;
  workspaces: Array<{ publicId: string; name: string; role: string; joinedAt: string }>;
}> {
  const db = c.get('db');
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user || user.status !== 'active') {
    throw DomainError.unauthorized('AUTH_USER_DISABLED', 'User is not available');
  }
  const rows = await db
    .select({
      publicId: workspaces.publicId,
      name: workspaces.name,
      status: workspaces.status,
      role: workspaceMembers.role,
      joinedAt: workspaceMembers.joinedAt,
    })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
    .where(and(eq(workspaceMembers.userId, userId), eq(workspaceMembers.status, 'active')))
    .orderBy(workspaceMembers.joinedAt);

  return {
    user: toPublicUser(user),
    workspaces: rows
      .filter((row) => row.status === 'active')
      .map((row) => ({
        publicId: row.publicId,
        name: row.name,
        role: row.role,
        joinedAt: row.joinedAt,
      })),
  };
}

export async function updateProfile(
  c: AppContext,
  userId: number,
  dto: UpdateProfileInput,
): Promise<PublicUser> {
  const db = c.get('db');
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user || user.status !== 'active') {
    throw DomainError.unauthorized('AUTH_USER_DISABLED', 'User is not available');
  }
  const displayName = dto.displayName.trim();
  await db
    .update(users)
    .set({ displayName, updatedAt: nowIso() })
    .where(eq(users.id, userId))
    .run();
  return toPublicUser({ ...user, displayName });
}

export async function loadAuthUser(c: AppContext, userId: number): Promise<AuthUser> {
  const [user] = await c.get('db').select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user || user.status !== 'active') {
    throw DomainError.unauthorized('AUTH_USER_DISABLED', 'User is not available');
  }
  return {
    id: user.id,
    publicId: user.publicId,
    email: user.email,
    displayName: user.displayName,
  };
}

export function toPublicUser(user: {
  publicId: string;
  email: string;
  displayName: string;
  createdAt: string;
}): PublicUser {
  return {
    id: user.publicId,
    email: user.email,
    displayName: user.displayName,
    createdAt: toIso(user.createdAt),
  };
}
