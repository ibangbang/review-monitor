import { Hono } from 'hono';
import type { AppEnv } from '../../config/env';
import { ok, parseBody } from '../../lib/http';
import { authMiddleware } from '../auth/auth.middleware';
import {
  createWorkspaceSchema,
  inviteMemberSchema,
  updateAiSettingsSchema,
  updateMemberRoleSchema,
  updateWorkspaceSchema,
} from './workspaces.schema';
import {
  createWorkspace,
  getAiSettings,
  inviteMember,
  listForUser,
  listMembers,
  removeMember,
  updateAiSettings,
  updateMemberRole,
  updateWorkspace,
  workspaceDetail,
} from './workspaces.service';
import { requireWorkspaceRole, workspaceMiddleware } from './workspaces.middleware';

export const workspacesRoutes = new Hono<AppEnv>();

workspacesRoutes.use('*', authMiddleware);

workspacesRoutes.get('/', async (c) => ok(c, await listForUser(c, c.get('user')!.id)));

workspacesRoutes.post('/', async (c) => {
  const dto = await parseBody(c, createWorkspaceSchema);
  return ok(c, await createWorkspace(c, c.get('user')!.id, dto), 201);
});

/** Mounted at `/workspaces/:workspaceId`; inherits the param from the parent route. */
export const workspaceDetailRoutes = new Hono<AppEnv>();

workspaceDetailRoutes.use('*', authMiddleware, workspaceMiddleware);

workspaceDetailRoutes.get('/', async (c) => {
  const workspace = c.get('workspace')!;
  return ok(c, await workspaceDetail(c, workspace.id, workspace.role));
});

workspaceDetailRoutes.patch('/', async (c) => {
  requireWorkspaceRole(c, ['owner', 'admin']);
  const dto = await parseBody(c, updateWorkspaceSchema);
  return ok(c, await updateWorkspace(c, c.get('workspace')!.id, dto));
});

workspaceDetailRoutes.get('/members', async (c) =>
  ok(c, await listMembers(c, c.get('workspace')!.id)),
);

workspaceDetailRoutes.get('/ai-settings', async (c) =>
  ok(c, await getAiSettings(c, c.get('workspace')!.id)),
);

workspaceDetailRoutes.patch('/ai-settings', async (c) => {
  requireWorkspaceRole(c, ['owner', 'admin']);
  const dto = await parseBody(c, updateAiSettingsSchema);
  const user = c.get('user')!;
  return ok(c, await updateAiSettings(c, c.get('workspace')!.id, user.id, dto));
});

workspaceDetailRoutes.post('/members', async (c) => {
  requireWorkspaceRole(c, ['owner', 'admin']);
  const dto = await parseBody(c, inviteMemberSchema);
  const user = c.get('user')!;
  const workspace = c.get('workspace')!;
  return ok(
    c,
    await inviteMember(c, workspace.id, { userId: user.id, role: workspace.role }, dto),
    201,
  );
});

workspaceDetailRoutes.patch('/members/:userPublicId', async (c) => {
  requireWorkspaceRole(c, ['owner', 'admin']);
  const dto = await parseBody(c, updateMemberRoleSchema);
  const user = c.get('user')!;
  const workspace = c.get('workspace')!;
  return ok(
    c,
    await updateMemberRole(
      c,
      workspace.id,
      { userId: user.id, role: workspace.role },
      c.req.param('userPublicId') as string,
      dto.role,
    ),
  );
});

workspaceDetailRoutes.delete('/members/:userPublicId', async (c) => {
  requireWorkspaceRole(c, ['owner', 'admin']);
  const user = c.get('user')!;
  const workspace = c.get('workspace')!;
  return ok(
    c,
    await removeMember(
      c,
      workspace.id,
      { userId: user.id, role: workspace.role },
      c.req.param('userPublicId') as string,
    ),
  );
});
