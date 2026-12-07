import { Hono } from 'hono';
import type { AppEnv } from '../../config/env';
import { ok, paginated, parseBody, parseQuery } from '../../lib/http';
import { authMiddleware } from '../auth/auth.middleware';
import { requireWorkspaceRole, workspaceMiddleware } from '../workspaces/workspaces.middleware';
import {
  channelQuerySchema,
  createChannelSchema,
  createRuleSchema,
  historyQuerySchema,
  ruleQuerySchema,
  updateChannelSchema,
  updateRuleSchema,
} from './notifications.schema';
import {
  clearHistory,
  createChannel,
  createRule,
  history,
  listChannels,
  listRules,
  removeChannel,
  removeRule,
  testChannel,
  updateChannel,
  updateRule,
} from './notifications.service';

export const notificationsRoutes = new Hono<AppEnv>();

// 只作用于本模块的路径，避免挂到 '/' 时用通配 '*' 抢先拦截 /admin/* 等其它路由
for (const path of [
  '/notification-channels',
  '/notification-channels/*',
  '/notification-rules',
  '/notification-rules/*',
  '/notification-history',
]) {
  notificationsRoutes.use(path, authMiddleware, workspaceMiddleware);
}

notificationsRoutes.get('/notification-channels', async (c) => {
  const query = parseQuery(c, channelQuerySchema);
  return paginated(c, await listChannels(c, c.get('workspace')!.id, query));
});

notificationsRoutes.post('/notification-channels', async (c) => {
  requireWorkspaceRole(c, ['owner', 'admin']);
  const dto = await parseBody(c, createChannelSchema);
  return ok(c, await createChannel(c, c.get('workspace')!.id, dto), 201);
});

notificationsRoutes.patch('/notification-channels/:id', async (c) => {
  requireWorkspaceRole(c, ['owner', 'admin']);
  const dto = await parseBody(c, updateChannelSchema);
  return ok(c, await updateChannel(c, c.get('workspace')!.id, c.req.param('id'), dto));
});

notificationsRoutes.delete('/notification-channels/:id', async (c) => {
  requireWorkspaceRole(c, ['owner', 'admin']);
  await removeChannel(c, c.get('workspace')!.id, c.req.param('id'));
  return c.body(null, 204);
});

notificationsRoutes.post('/notification-channels/:id/test', async (c) => {
  requireWorkspaceRole(c, ['owner', 'admin']);
  return ok(c, await testChannel(c, c.get('workspace')!.id, c.req.param('id')));
});

notificationsRoutes.get('/notification-rules', async (c) => {
  const query = parseQuery(c, ruleQuerySchema);
  return paginated(c, await listRules(c, c.get('workspace')!.id, query));
});

notificationsRoutes.post('/notification-rules', async (c) => {
  requireWorkspaceRole(c, ['owner', 'admin']);
  const dto = await parseBody(c, createRuleSchema);
  return ok(c, await createRule(c, c.get('workspace')!.id, dto), 201);
});

notificationsRoutes.patch('/notification-rules/:id', async (c) => {
  requireWorkspaceRole(c, ['owner', 'admin']);
  const dto = await parseBody(c, updateRuleSchema);
  return ok(c, await updateRule(c, c.get('workspace')!.id, c.req.param('id'), dto));
});

notificationsRoutes.delete('/notification-rules/:id', async (c) => {
  requireWorkspaceRole(c, ['owner', 'admin']);
  await removeRule(c, c.get('workspace')!.id, c.req.param('id'));
  return c.body(null, 204);
});

notificationsRoutes.delete('/notification-history', async (c) => {
  requireWorkspaceRole(c, ['owner', 'admin']);
  return ok(c, await clearHistory(c, c.get('workspace')!.id));
});

notificationsRoutes.get('/notification-history', async (c) => {
  const query = parseQuery(c, historyQuerySchema);
  return paginated(c, await history(c, c.get('workspace')!.id, query));
});
