import { Hono } from 'hono';
import type { AppEnv } from '../../config/env';
import { ok, paginated, parseBody, parseQuery } from '../../lib/http';
import { authMiddleware } from '../auth/auth.middleware';
import { requireWorkspaceRole, workspaceMiddleware } from '../workspaces/workspaces.middleware';
import {
  createStoreConnectionSchema,
  storeConnectionQuerySchema,
  updateStoreConnectionSchema,
} from './stores.schema';
import {
  createStoreConnection,
  getStoreConnection,
  listStoreConnections,
  removeStoreConnection,
  updateStoreConnection,
  validateStoreConnection,
} from './store-connections.service';

export const storeConnectionsRoutes = new Hono<AppEnv>();

storeConnectionsRoutes.use('*', authMiddleware, workspaceMiddleware);

storeConnectionsRoutes.get('/', async (c) => {
  const query = await parseQuery(c, storeConnectionQuerySchema);
  return paginated(c, await listStoreConnections(c, query));
});

storeConnectionsRoutes.get('/:id', async (c) => ok(c, await getStoreConnection(c, c.req.param('id'))));

storeConnectionsRoutes.post('/', async (c) => {
  requireWorkspaceRole(c, ['owner', 'admin']);
  const dto = await parseBody(c, createStoreConnectionSchema);
  return ok(c, await createStoreConnection(c, dto), 201);
});

storeConnectionsRoutes.patch('/:id', async (c) => {
  requireWorkspaceRole(c, ['owner', 'admin']);
  const dto = await parseBody(c, updateStoreConnectionSchema);
  return ok(c, await updateStoreConnection(c, c.req.param('id'), dto));
});

storeConnectionsRoutes.delete('/:id', async (c) => {
  requireWorkspaceRole(c, ['owner', 'admin']);
  await removeStoreConnection(c, c.req.param('id'));
  return c.body(null, 204);
});

storeConnectionsRoutes.post('/:id/validate', async (c) => {
  requireWorkspaceRole(c, ['owner', 'admin']);
  return ok(c, await validateStoreConnection(c, c.req.param('id')));
});
