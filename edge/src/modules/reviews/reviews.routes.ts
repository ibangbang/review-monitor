import { Hono } from 'hono';
import type { AppEnv } from '../../config/env';
import { ok, paginated, parseBody, parseQuery } from '../../lib/http';
import { authMiddleware } from '../auth/auth.middleware';
import { workspaceMiddleware } from '../workspaces/workspaces.middleware';
import {
  bulkUpdateStatusSchema,
  createReviewNoteSchema,
  replyReviewSchema,
  reviewListQuerySchema,
  updateReviewStatusSchema,
} from './reviews.schema';
import {
  addReviewNote,
  bulkUpdateReviewStatus,
  exportReviewsCsv,
  getReviewDetail,
  listCountries,
  listReviewEvents,
  listReviewNotes,
  listReviews,
  replyToReview,
  updateReviewStatus,
} from './reviews.service';

export const reviewsRoutes = new Hono<AppEnv>();

reviewsRoutes.use('*', authMiddleware, workspaceMiddleware);

reviewsRoutes.get('/', async (c) => {
  const query = parseQuery(c, reviewListQuerySchema);
  return paginated(c, await listReviews(c, query));
});

/** Must be registered before `/:id` so "countries" / "export" are not treated as ids. */
reviewsRoutes.get('/countries', async (c) => ok(c, await listCountries(c)));

reviewsRoutes.get('/export', async (c) => {
  const query = parseQuery(c, reviewListQuerySchema);
  const { csv, filename } = await exportReviewsCsv(c, query);
  return c.body(csv, 200, {
    'content-type': 'text/csv; charset=utf-8',
    'content-disposition': `attachment; filename="${filename}"`,
  });
});

reviewsRoutes.patch('/bulk-status', async (c) => {
  const dto = await parseBody(c, bulkUpdateStatusSchema);
  const actorUserId = String(c.get('user')!.id);
  return ok(c, await bulkUpdateReviewStatus(c, dto, actorUserId));
});

reviewsRoutes.get('/:id', async (c) => ok(c, await getReviewDetail(c, c.req.param('id'))));

reviewsRoutes.patch('/:id/status', async (c) => {
  const dto = await parseBody(c, updateReviewStatusSchema);
  const actorUserId = String(c.get('user')!.id);
  return ok(c, await updateReviewStatus(c, c.req.param('id'), dto, actorUserId));
});

reviewsRoutes.post('/:id/reply', async (c) => {
  const dto = await parseBody(c, replyReviewSchema);
  const actorUserId = String(c.get('user')!.id);
  return ok(c, await replyToReview(c, c.req.param('id'), dto.body.trim(), actorUserId));
});

reviewsRoutes.get('/:id/events', async (c) =>
  ok(c, await listReviewEvents(c, c.req.param('id'))),
);

reviewsRoutes.get('/:id/notes', async (c) =>
  ok(c, await listReviewNotes(c, c.req.param('id'))),
);

reviewsRoutes.post('/:id/notes', async (c) => {
  const dto = await parseBody(c, createReviewNoteSchema);
  return ok(c, await addReviewNote(c, c.req.param('id'), dto, c.get('user')!), 201);
});
