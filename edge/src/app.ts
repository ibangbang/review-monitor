import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { AppEnv } from './config/env';
import { allowedOrigins } from './config/env';
import {
  dbMiddleware,
  errorResponse,
  ok,
  originCheckMiddleware,
  requestIdMiddleware,
} from './lib/http';
import { adminRoutes } from './modules/admin/admin.routes';
import { analyticsRoutes } from './modules/analytics/analytics.routes';
import { applicationsRoutes } from './modules/applications/applications.routes';
import { authRoutes } from './modules/auth/auth.routes';
import { notificationsRoutes } from './modules/notifications/notifications.routes';
import { reviewsRoutes } from './modules/reviews/reviews.routes';
import { storeConnectionsRoutes } from './modules/stores/store-connections.routes';
import { usersRoutes } from './modules/users/users.routes';
import { workspaceDetailRoutes, workspacesRoutes } from './modules/workspaces/workspaces.routes';

export function createApp() {
  const app = new Hono<AppEnv>().basePath('/api/v1');

  app.use('*', requestIdMiddleware, originCheckMiddleware, dbMiddleware);
  app.use(
    '*',
    cors({
      origin: (origin, c) => (allowedOrigins(c.env).includes(origin) ? origin : ''),
      credentials: true,
      allowHeaders: ['Content-Type', 'Authorization', 'X-Workspace-Id', 'X-Request-Id'],
      exposeHeaders: ['X-Request-Id'],
      allowMethods: ['GET', 'HEAD', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      maxAge: 600,
    }),
  );

  app.get('/health', (c) => ok(c, { status: 'ok' }));

  app.route('/auth', authRoutes);
  app.route('/users', usersRoutes);
  app.route('/workspaces', workspacesRoutes);
  app.route('/workspaces/:workspaceId', workspaceDetailRoutes);
  app.route('/', applicationsRoutes);
  app.route('/', notificationsRoutes);
  app.route('/admin', adminRoutes);
  app.route('/reviews', reviewsRoutes);
  app.route('/analytics', analyticsRoutes);
  app.route('/store-connections', storeConnectionsRoutes);

  app.notFound((c) =>
    c.json(
      {
        error: { code: 'NOT_FOUND', message: 'Route not found' },
        meta: { requestId: c.get('requestId') ?? null },
      },
      404,
    ),
  );

  app.onError((error, c) => errorResponse(c, error));

  return app;
}

export const app = createApp();
