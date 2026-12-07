import { Hono } from 'hono';
import type { AppEnv } from '../../config/env';
import { ok, parseQuery } from '../../lib/http';
import { authMiddleware } from '../auth/auth.middleware';
import { workspaceMiddleware } from '../workspaces/workspaces.middleware';
import {
  analyticsRangeQuerySchema,
  syncHealthQuerySchema,
  trendQuerySchema,
} from './analytics.schema';
import {
  comparison,
  distribution,
  overview,
  sentiment,
  syncHealth,
  trend,
} from './analytics.service';

export const analyticsRoutes = new Hono<AppEnv>();

analyticsRoutes.use('*', authMiddleware, workspaceMiddleware);

analyticsRoutes.get('/overview', async (c) =>
  ok(c, await overview(c, parseQuery(c, analyticsRangeQuerySchema))),
);

analyticsRoutes.get('/reviews/trend', async (c) =>
  ok(c, await trend(c, parseQuery(c, trendQuerySchema))),
);

analyticsRoutes.get('/reviews/distribution', async (c) =>
  ok(c, await distribution(c, parseQuery(c, analyticsRangeQuerySchema))),
);

analyticsRoutes.get('/sentiment', async (c) =>
  ok(c, await sentiment(c, parseQuery(c, analyticsRangeQuerySchema))),
);

analyticsRoutes.get('/applications/comparison', async (c) =>
  ok(c, await comparison(c, parseQuery(c, analyticsRangeQuerySchema))),
);

analyticsRoutes.get('/sync-health', async (c) =>
  ok(c, await syncHealth(c, parseQuery(c, syncHealthQuerySchema))),
);
