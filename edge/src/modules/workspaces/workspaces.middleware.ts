import type { MiddlewareHandler } from 'hono';
import { and, eq } from 'drizzle-orm';
import type { AppEnv } from '../../config/env';
import { workspaceMembers, workspaces } from '../../db/schema';
import { DomainError } from '../../lib/errors';

/** Resolves the X-Workspace-Id header (or `:workspaceId` param) to a membership. */
export const workspaceMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = c.get('user');
  if (!user) {
    throw DomainError.unauthorized();
  }
  const publicId =
    c.req.header('x-workspace-id')?.trim() || c.req.param('workspaceId')?.trim();
  if (!publicId) {
    throw DomainError.badRequest('WORKSPACE_REQUIRED', 'X-Workspace-Id header is required');
  }

  const db = c.get('db');
  const [workspace] = await db
    .select()
    .from(workspaces)
    .where(eq(workspaces.publicId, publicId))
    .limit(1);
  if (!workspace || workspace.status !== 'active') {
    throw DomainError.notFound('WORKSPACE_NOT_FOUND', 'Workspace not found');
  }

  const [member] = await db
    .select()
    .from(workspaceMembers)
    .where(
      and(
        eq(workspaceMembers.workspaceId, workspace.id),
        eq(workspaceMembers.userId, user.id),
      ),
    )
    .limit(1);
  if (!member || member.status !== 'active') {
    throw DomainError.forbidden(
      'WORKSPACE_ACCESS_DENIED',
      'You do not have access to this workspace',
    );
  }

  c.set('workspace', {
    id: workspace.id,
    publicId: workspace.publicId,
    name: workspace.name,
    role: member.role as 'owner' | 'admin' | 'member',
  });
  await next();
};

/** Role gate replacing @WorkspaceRoles(). */
export function requireWorkspaceRole(
  c: { get: (key: 'workspace') => { role: string } | undefined },
  roles: Array<'owner' | 'admin' | 'member'>,
): void {
  const workspace = c.get('workspace');
  if (!workspace) {
    throw DomainError.forbidden(
      'WORKSPACE_ACCESS_DENIED',
      'You do not have access to this workspace',
    );
  }
  if (!roles.includes(workspace.role as 'owner' | 'admin' | 'member')) {
    throw DomainError.forbidden(
      'WORKSPACE_ROLE_REQUIRED',
      'Your workspace role does not allow this action',
    );
  }
}
