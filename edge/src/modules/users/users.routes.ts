import { Hono } from 'hono';
import type { AppEnv } from '../../config/env';
import { ok, parseBody } from '../../lib/http';
import { authMiddleware } from '../auth/auth.middleware';
import { updateProfileSchema } from '../auth/auth.schema';
import { updateProfile } from '../auth/auth.service';

export const usersRoutes = new Hono<AppEnv>();

usersRoutes.use('*', authMiddleware);

usersRoutes.patch('/me', async (c) => {
  const dto = await parseBody(c, updateProfileSchema);
  return ok(c, await updateProfile(c, c.get('user')!.id, dto));
});
