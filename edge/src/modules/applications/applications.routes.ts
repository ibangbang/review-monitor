import { Hono } from 'hono';
import type { AppEnv } from '../../config/env';
import { ok, paginated, parseBody, parseQuery } from '../../lib/http';
import { authMiddleware } from '../auth/auth.middleware';
import { requireWorkspaceRole, workspaceMiddleware } from '../workspaces/workspaces.middleware';
import {
  applicationQuerySchema,
  createApplicationSchema,
  createApplicationStoreSchema,
  createStoreAppSchema,
  storeAppListQuerySchema,
  storeAppQuerySchema,
  syncTaskQuerySchema,
  updateApplicationSchema,
  updateApplicationStoreSchema,
  updateStoreAppSchema,
} from './applications.schema';
import {
  addApplicationStore,
  addStoreApp,
  archiveApplication,
  createApplication,
  getApplication,
  listAllStoreApps,
  listApplicationStores,
  listApplications,
  listStoreAppsForApplication,
  purgeApplication,
  removeApplicationStore,
  removeStoreApp,
  triggerStoreAppSync,
  updateApplication,
  updateApplicationStore,
  updateStoreApp,
} from './applications.service';
import { getSyncTask, listSyncTasks } from './sync-tasks.service';

export const applicationsRoutes = new Hono<AppEnv>();

for (const path of [
  '/applications',
  '/applications/*',
  '/application-stores/*',
  '/store-apps',
  '/store-apps/*',
  '/sync-tasks',
  '/sync-tasks/*',
]) {
  applicationsRoutes.use(path, authMiddleware, workspaceMiddleware);
}

/* applications */

applicationsRoutes.get('/applications', async (c) => {
  const query = await parseQuery(c, applicationQuerySchema);
  return paginated(c, await listApplications(c, query));
});

applicationsRoutes.post('/applications', async (c) => {
  requireWorkspaceRole(c, ['owner', 'admin']);
  const dto = await parseBody(c, createApplicationSchema);
  return ok(c, await createApplication(c, dto), 201);
});

applicationsRoutes.get('/applications/:id', async (c) =>
  ok(c, await getApplication(c, c.req.param('id'))),
);

applicationsRoutes.patch('/applications/:id', async (c) => {
  requireWorkspaceRole(c, ['owner', 'admin']);
  const dto = await parseBody(c, updateApplicationSchema);
  return ok(c, await updateApplication(c, c.req.param('id'), dto));
});

applicationsRoutes.delete('/applications/:id/permanent', async (c) => {
  requireWorkspaceRole(c, ['owner', 'admin']);
  await purgeApplication(c, c.req.param('id'));
  return c.body(null, 204);
});

applicationsRoutes.delete('/applications/:id', async (c) => {
  requireWorkspaceRole(c, ['owner', 'admin']);
  await archiveApplication(c, c.req.param('id'));
  return c.body(null, 204);
});

/* application stores (商店配置) */

applicationsRoutes.get('/applications/:id/stores', async (c) =>
  ok(c, await listApplicationStores(c, c.req.param('id'))),
);

applicationsRoutes.post('/applications/:id/stores', async (c) => {
  requireWorkspaceRole(c, ['owner', 'admin']);
  const dto = await parseBody(c, createApplicationStoreSchema);
  return ok(c, await addApplicationStore(c, c.req.param('id'), dto), 201);
});

applicationsRoutes.patch('/application-stores/:id', async (c) => {
  requireWorkspaceRole(c, ['owner', 'admin']);
  const dto = await parseBody(c, updateApplicationStoreSchema);
  return ok(c, await updateApplicationStore(c, c.req.param('id'), dto));
});

applicationsRoutes.delete('/application-stores/:id', async (c) => {
  requireWorkspaceRole(c, ['owner', 'admin']);
  await removeApplicationStore(c, c.req.param('id'));
  return c.body(null, 204);
});

/* store apps (同步策略) */

applicationsRoutes.get('/applications/:id/store-apps', async (c) => {
  const query = await parseQuery(c, storeAppQuerySchema);
  return paginated(c, await listStoreAppsForApplication(c, c.req.param('id'), query));
});

applicationsRoutes.post('/applications/:id/store-apps', async (c) => {
  requireWorkspaceRole(c, ['owner', 'admin']);
  const dto = await parseBody(c, createStoreAppSchema);
  return ok(c, await addStoreApp(c, c.req.param('id'), dto), 201);
});

applicationsRoutes.get('/store-apps', async (c) => {
  const query = await parseQuery(c, storeAppListQuerySchema);
  return paginated(c, await listAllStoreApps(c, query));
});

applicationsRoutes.get('/sync-tasks', async (c) => {
  const query = await parseQuery(c, syncTaskQuerySchema);
  return paginated(c, await listSyncTasks(c, query));
});

applicationsRoutes.get('/sync-tasks/:id', async (c) => ok(c, await getSyncTask(c, c.req.param('id'))));

applicationsRoutes.post('/store-apps/:id/sync', async (c) => {
  requireWorkspaceRole(c, ['owner', 'admin']);
  return ok(c, await triggerStoreAppSync(c, c.req.param('id')), 201);
});

applicationsRoutes.patch('/store-apps/:id', async (c) => {
  requireWorkspaceRole(c, ['owner', 'admin']);
  const dto = await parseBody(c, updateStoreAppSchema);
  return ok(c, await updateStoreApp(c, c.req.param('id'), dto));
});

applicationsRoutes.delete('/store-apps/:id', async (c) => {
  requireWorkspaceRole(c, ['owner', 'admin']);
  await removeStoreApp(c, c.req.param('id'));
  return c.body(null, 204);
});
