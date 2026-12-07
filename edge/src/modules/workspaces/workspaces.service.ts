import { and, eq } from 'drizzle-orm';
import { workspaceMembers, workspaces, users } from '../../db/schema';
import { CredentialCrypto } from '../../lib/crypto';
import { DomainError } from '../../lib/errors';
import type { AppContext } from '../../lib/http';
import { newPublicId } from '../../lib/ids';
import type { UpdateAiSettingsInput } from './workspaces.schema';
import { nowIso } from '../../lib/time';
import {
  assertRemovalAllowed,
  assertRoleChangeAllowed,
  canManageMembers,
  type MemberRole,
} from './workspace-member.rules';
import type { CreateWorkspaceInput, InviteMemberInput, UpdateWorkspaceInput } from './workspaces.schema';

export interface WorkspaceContext {
  id: number;
  publicId: string;
  name: string;
  role: MemberRole;
}

type MemberActor = { userId: number; role: string };

export async function listForUser(c: AppContext, userId: number) {
  const rows = await c
    .get('db')
    .select({
      publicId: workspaces.publicId,
      name: workspaces.name,
      status: workspaces.status,
      role: workspaceMembers.role,
      joinedAt: workspaceMembers.joinedAt,
      createdAt: workspaces.createdAt,
    })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
    .where(and(eq(workspaceMembers.userId, userId), eq(workspaceMembers.status, 'active')))
    .orderBy(workspaceMembers.joinedAt);

  return rows
    .filter((row) => row.status === 'active')
    .map((row) => ({
      publicId: row.publicId,
      name: row.name,
      role: row.role,
      joinedAt: row.joinedAt,
      createdAt: row.createdAt,
    }));
}

export async function createWorkspace(c: AppContext, userId: number, dto: CreateWorkspaceInput) {
  const name = dto.name.trim();
  const publicId = newPublicId();
  const now = nowIso();
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO workspaces (public_id, name, owner_user_id, status, created_at, updated_at)
       VALUES (?, ?, ?, 'active', ?, ?)`,
    ).bind(publicId, name, userId, now, now),
    c.env.DB.prepare(
      `INSERT INTO workspace_members (workspace_id, user_id, role, status, joined_at, created_at)
       VALUES ((SELECT id FROM workspaces WHERE public_id = ?), ?, 'owner', 'active', ?, ?)`,
    ).bind(publicId, userId, now, now),
  ]);
  const [workspace] = await c
    .get('db')
    .select()
    .from(workspaces)
    .where(eq(workspaces.publicId, publicId))
    .limit(1);
  if (!workspace) throw new Error('Workspace not found after insert');
  return {
    publicId: workspace.publicId,
    name: workspace.name,
    role: 'owner' as const,
    joinedAt: now,
    createdAt: workspace.createdAt,
  };
}

export async function workspaceDetail(c: AppContext, workspaceId: number, role: string) {
  const db = c.get('db');
  const [workspace] = await db
    .select()
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1);
  if (!workspace) {
    throw DomainError.notFound('WORKSPACE_NOT_FOUND', 'Workspace not found');
  }
  const members = await db
    .select({ id: workspaceMembers.id })
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.status, 'active')));
  return {
    publicId: workspace.publicId,
    name: workspace.name,
    role,
    memberCount: members.length,
    createdAt: workspace.createdAt,
    updatedAt: workspace.updatedAt,
  };
}

export async function updateWorkspace(
  c: AppContext,
  workspaceId: number,
  dto: UpdateWorkspaceInput,
) {
  const db = c.get('db');
  const [workspace] = await db
    .select()
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1);
  if (!workspace) {
    throw DomainError.notFound('WORKSPACE_NOT_FOUND', 'Workspace not found');
  }
  const name = dto.name.trim();
  const updatedAt = nowIso();
  await db.update(workspaces).set({ name, updatedAt }).where(eq(workspaces.id, workspaceId)).run();
  return {
    publicId: workspace.publicId,
    name,
    createdAt: workspace.createdAt,
    updatedAt,
  };
}

export async function listMembers(c: AppContext, workspaceId: number) {
  const rows = await c
    .get('db')
    .select({
      userPublicId: users.publicId,
      email: users.email,
      displayName: users.displayName,
      role: workspaceMembers.role,
      joinedAt: workspaceMembers.joinedAt,
    })
    .from(workspaceMembers)
    .innerJoin(users, eq(users.id, workspaceMembers.userId))
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.status, 'active')))
    .orderBy(workspaceMembers.joinedAt);

  return rows.map((row) => ({
    userPublicId: row.userPublicId,
    email: row.email,
    displayName: row.displayName,
    role: row.role,
    joinedAt: row.joinedAt,
  }));
}

export async function inviteMember(
  c: AppContext,
  workspaceId: number,
  actor: MemberActor,
  dto: InviteMemberInput,
) {
  if (!canManageMembers(actor.role)) {
    throw DomainError.forbidden('WORKSPACE_ROLE_REQUIRED', '只有拥有者或管理员可以邀请成员');
  }
  const db = c.get('db');
  const email = dto.email.trim().toLowerCase();
  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (!user || user.status !== 'active') {
    throw DomainError.notFound('USER_NOT_FOUND', '该邮箱尚未注册 ReviewMonitor');
  }

  const [existing] = await db
    .select()
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, user.id)))
    .limit(1);
  if (existing?.status === 'active') {
    throw DomainError.conflict('MEMBER_ALREADY_EXISTS', '该用户已经是工作区成员');
  }

  const joinedAt = nowIso();
  if (existing) {
    await db
      .update(workspaceMembers)
      .set({ role: dto.role, status: 'active', joinedAt })
      .where(eq(workspaceMembers.id, existing.id))
      .run();
  } else {
    await db
      .insert(workspaceMembers)
      .values({
        workspaceId,
        userId: user.id,
        role: dto.role,
        status: 'active',
        joinedAt,
        createdAt: joinedAt,
      })
      .run();
  }

  return {
    userPublicId: user.publicId,
    email: user.email,
    displayName: user.displayName,
    role: dto.role,
    joinedAt,
  };
}

export async function updateMemberRole(
  c: AppContext,
  workspaceId: number,
  actor: MemberActor,
  userPublicId: string,
  role: MemberRole,
) {
  if (!canManageMembers(actor.role)) {
    throw DomainError.forbidden('WORKSPACE_ROLE_REQUIRED', '只有拥有者或管理员可以修改角色');
  }
  const { user, member } = await requireMember(c, workspaceId, userPublicId);
  if ((role === 'owner' || member.role === 'owner') && actor.role !== 'owner') {
    throw DomainError.forbidden('OWNER_ROLE_REQUIRED', '只有拥有者可以授予或移除拥有者角色');
  }
  const ownerCount = await countOwners(c, workspaceId);
  assertRoleChangeAllowed({
    actorId: actor.userId,
    targetId: user.id,
    targetRole: member.role as MemberRole,
    nextRole: role,
    ownerCount,
  });
  await c
    .get('db')
    .update(workspaceMembers)
    .set({ role })
    .where(eq(workspaceMembers.id, member.id))
    .run();
  return {
    userPublicId: user.publicId,
    email: user.email,
    displayName: user.displayName,
    role,
    joinedAt: member.joinedAt,
  };
}

export async function removeMember(
  c: AppContext,
  workspaceId: number,
  actor: MemberActor,
  userPublicId: string,
) {
  if (!canManageMembers(actor.role)) {
    throw DomainError.forbidden('WORKSPACE_ROLE_REQUIRED', '只有拥有者或管理员可以移除成员');
  }
  const { user, member } = await requireMember(c, workspaceId, userPublicId);
  if (member.role === 'owner' && actor.role !== 'owner') {
    throw DomainError.forbidden('OWNER_ROLE_REQUIRED', '只有拥有者可以移除拥有者');
  }
  const ownerCount = await countOwners(c, workspaceId);
  assertRemovalAllowed({
    actorId: actor.userId,
    targetId: user.id,
    targetRole: member.role as MemberRole,
    ownerCount,
  });
  await c
    .get('db')
    .update(workspaceMembers)
    .set({ status: 'disabled' })
    .where(eq(workspaceMembers.id, member.id))
    .run();
  return { userPublicId: user.publicId, removed: true };
}

async function requireMember(c: AppContext, workspaceId: number, userPublicId: string) {
  const db = c.get('db');
  const [user] = await db.select().from(users).where(eq(users.publicId, userPublicId)).limit(1);
  if (!user) {
    throw DomainError.notFound('USER_NOT_FOUND', '用户不存在');
  }
  const [member] = await db
    .select()
    .from(workspaceMembers)
    .where(
      and(
        eq(workspaceMembers.workspaceId, workspaceId),
        eq(workspaceMembers.userId, user.id),
        eq(workspaceMembers.status, 'active'),
      ),
    )
    .limit(1);
  if (!member) {
    throw DomainError.notFound('MEMBER_NOT_FOUND', '该用户不是工作区成员');
  }
  return { user, member };
}

async function countOwners(c: AppContext, workspaceId: number): Promise<number> {
  const owners = await c
    .get('db')
    .select({ id: workspaceMembers.id })
    .from(workspaceMembers)
    .where(
      and(
        eq(workspaceMembers.workspaceId, workspaceId),
        eq(workspaceMembers.role, 'owner'),
        eq(workspaceMembers.status, 'active'),
      ),
    );
  return owners.length;
}

const AI_MODE_FALLBACK = 'disabled';

export interface PublicAiSettings {
  mode: string;
  provider: string | null;
  model: string | null;
  hasApiKey: boolean;
  updatedAt: string | null;
}

interface AiSettingsRow {
  mode: string;
  provider: string | null;
  model: string | null;
  api_key_ciphertext: string | null;
  updated_at: string;
}

function toPublicAiSettings(row: AiSettingsRow | null): PublicAiSettings {
  if (!row) {
    return { mode: AI_MODE_FALLBACK, provider: null, model: null, hasApiKey: false, updatedAt: null };
  }
  return {
    mode: row.mode,
    provider: row.provider,
    model: row.model,
    hasApiKey: Boolean(row.api_key_ciphertext),
    updatedAt: row.updated_at,
  };
}

/** AI 配置只存设置与加密后的密钥，从不回传明文；实际模型调用尚未接入。 */
export async function getAiSettings(c: AppContext, workspaceId: number): Promise<PublicAiSettings> {
  const row = await c.env.DB.prepare(
    `SELECT mode, provider, model, api_key_ciphertext, updated_at
       FROM workspace_ai_settings WHERE workspace_id = ?`,
  )
    .bind(workspaceId)
    .first<AiSettingsRow>();
  return toPublicAiSettings(row);
}

export async function updateAiSettings(
  c: AppContext,
  workspaceId: number,
  actorUserId: number,
  input: UpdateAiSettingsInput,
): Promise<PublicAiSettings> {
  const existing = await c.env.DB.prepare(
    `SELECT mode, provider, model, api_key_ciphertext, updated_at
       FROM workspace_ai_settings WHERE workspace_id = ?`,
  )
    .bind(workspaceId)
    .first<AiSettingsRow>();

  let ciphertext: string | null | undefined;
  if (input.apiKey === null) ciphertext = null;
  else if (typeof input.apiKey === 'string') {
    const version = Number.isFinite(Number(c.env.CREDENTIAL_KEY_VERSION))
      ? Number(c.env.CREDENTIAL_KEY_VERSION)
      : 1;
    const crypto = await CredentialCrypto.create(c.env.CREDENTIAL_ENCRYPTION_KEY, version);
    ciphertext = await crypto.encrypt(input.apiKey);
  }

  const now = nowIso();
  const mode = input.mode ?? existing?.mode ?? AI_MODE_FALLBACK;
  const provider = input.provider !== undefined ? input.provider : (existing?.provider ?? null);
  const model = input.model !== undefined ? input.model : (existing?.model ?? null);
  const apiKeyCiphertext = ciphertext !== undefined ? ciphertext : (existing?.api_key_ciphertext ?? null);

  if (!existing) {
    await c.env.DB.prepare(
      `INSERT INTO workspace_ai_settings
         (workspace_id, mode, provider, model, api_key_ciphertext, api_key_key_version,
          updated_by_user_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(workspaceId, mode, provider, model, apiKeyCiphertext, 1, actorUserId, now, now)
      .run();
  } else {
    await c.env.DB.prepare(
      `UPDATE workspace_ai_settings
          SET mode = ?, provider = ?, model = ?, api_key_ciphertext = ?,
              updated_by_user_id = ?, updated_at = ?
        WHERE workspace_id = ?`,
    )
      .bind(mode, provider, model, apiKeyCiphertext, actorUserId, now, workspaceId)
      .run();
  }

  return getAiSettings(c, workspaceId);
}
