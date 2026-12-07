import { Hono } from 'hono';
import type { AppEnv } from '../../config/env';
import { ok, paginated, parseBody, parseQuery } from '../../lib/http';
import { hasAdminToken, loginAdmin, logoutAdmin, meAdmin } from './admin-auth.service';
import { adminAuthMiddleware, currentAdmin } from './admin.middleware';
import {
  adminLoginSchema,
  applicationQuerySchema,
  auditLogQuerySchema,
  rangeQuerySchema,
  resetPasswordSchema,
  taskQuerySchema,
  userQuerySchema,
  workspaceQuerySchema,
} from './admin.schema';
import {
  contentStats,
  listApplications,
  listAuditLogs,
  listTasks,
  listUsers,
  listWorkspaces,
  notificationStats,
  overview,
  resetUserPassword,
  retryNotification,
  retryTask,
  syncHealth,
  systemHealth,
  taskDetail,
} from './admin.service';

export const adminRoutes = new Hono<AppEnv>();

adminRoutes.post('/auth/login', async (c) => {
  const dto = await parseBody(c, adminLoginSchema);
  return ok(c, await loginAdmin(c, dto));
});

adminRoutes.post('/auth/logout', async (c) => {
  await logoutAdmin(c);
  return c.body(null, 204);
});

adminRoutes.use('/auth/me', adminAuthMiddleware);
adminRoutes.use('/auth/session', adminAuthMiddleware);
adminRoutes.use('/overview', adminAuthMiddleware);
adminRoutes.use('/users', adminAuthMiddleware);
adminRoutes.use('/users/*', adminAuthMiddleware);
adminRoutes.use('/workspaces', adminAuthMiddleware);
adminRoutes.use('/applications', adminAuthMiddleware);
adminRoutes.use('/review-tasks', adminAuthMiddleware);
adminRoutes.use('/review-tasks/*', adminAuthMiddleware);
adminRoutes.use('/content-stats', adminAuthMiddleware);
adminRoutes.use('/sync-health', adminAuthMiddleware);
adminRoutes.use('/notification-stats', adminAuthMiddleware);
adminRoutes.use('/notifications/*', adminAuthMiddleware);
adminRoutes.use('/system-health', adminAuthMiddleware);
adminRoutes.use('/audit-logs', adminAuthMiddleware);

adminRoutes.get('/auth/me', async (c) => ok(c, await meAdmin(c, currentAdmin(c).id)));

adminRoutes.get('/auth/session', async (c) => ok(c, { hasToken: hasAdminToken(c) }));

adminRoutes.get('/overview', async (c) => ok(c, await overview(c)));

adminRoutes.get('/users', async (c) => {
  const query = parseQuery(c, userQuerySchema);
  return paginated(c, await listUsers(c, query));
});

adminRoutes.post('/users/:id/reset-password', async (c) => {
  const dto = await parseBody(c, resetPasswordSchema);
  return ok(c, await resetUserPassword(c, c.req.param('id'), dto.password));
});

adminRoutes.get('/workspaces', async (c) => {
  const query = parseQuery(c, workspaceQuerySchema);
  return paginated(c, await listWorkspaces(c, query));
});

adminRoutes.get('/applications', async (c) => {
  const query = parseQuery(c, applicationQuerySchema);
  return paginated(c, await listApplications(c, query));
});

adminRoutes.get('/review-tasks', async (c) => {
  const query = parseQuery(c, taskQuerySchema);
  return paginated(c, await listTasks(c, query));
});

adminRoutes.get('/review-tasks/:id', async (c) => ok(c, await taskDetail(c, c.req.param('id'))));

adminRoutes.post('/review-tasks/:id/retry', async (c) => {
  return ok(c, await retryTask(c, c.req.param('id')));
});

adminRoutes.get('/content-stats', async (c) => {
  const query = parseQuery(c, rangeQuerySchema);
  return ok(c, await contentStats(c, query));
});

adminRoutes.get('/sync-health', async (c) => ok(c, await syncHealth(c)));

adminRoutes.get('/notification-stats', async (c) => {
  const query = parseQuery(c, rangeQuerySchema);
  return ok(c, await notificationStats(c, query));
});

adminRoutes.post('/notifications/:id/retry', async (c) => {
  return ok(c, await retryNotification(c, c.req.param('id')));
});

adminRoutes.get('/system-health', async (c) => ok(c, await systemHealth(c)));

adminRoutes.get('/audit-logs', async (c) => {
  const query = parseQuery(c, auditLogQuerySchema);
  return paginated(c, await listAuditLogs(c, query));
});
