import { Hono } from 'hono';
import type { AppEnv } from '../../config/env';
import { clearAuthCookies, readRefreshToken, setAuthCookies } from '../../lib/cookies';
import { ok, parseBody } from '../../lib/http';
import { isRegistrationEnabled } from './auth-capabilities';
import { authMiddleware, requestMeta } from './auth.middleware';
import { loginSchema, registerSchema } from './auth.schema';
import { login, logout, me, refresh, register } from './auth.service';

export const authRoutes = new Hono<AppEnv>();

authRoutes.get('/capabilities', (c) =>
  ok(c, {
    registrationEnabled: isRegistrationEnabled(c.env.ALLOW_PUBLIC_REGISTRATION),
    passwordResetEnabled: false,
  }),
);

authRoutes.post('/register', async (c) => {
  const dto = await parseBody(c, registerSchema);
  const result = await register(c, dto, requestMeta(c));
  setAuthCookies(c, result.tokens);
  return ok(
    c,
    {
      user: result.user,
      workspacePublicId: result.workspacePublicId,
      accessExpiresAt: result.tokens.accessExpiresAt,
    },
    201,
  );
});

authRoutes.post('/login', async (c) => {
  const dto = await parseBody(c, loginSchema);
  const result = await login(c, dto, requestMeta(c));
  setAuthCookies(c, result.tokens);
  return ok(c, {
    user: result.user,
    accessExpiresAt: result.tokens.accessExpiresAt,
  });
});

authRoutes.post('/refresh', async (c) => {
  const result = await refresh(c, readRefreshToken(c), requestMeta(c));
  setAuthCookies(c, result.tokens);
  return ok(c, {
    user: result.user,
    accessExpiresAt: result.tokens.accessExpiresAt,
  });
});

authRoutes.post('/logout', async (c) => {
  await logout(c, readRefreshToken(c));
  clearAuthCookies(c);
  return c.body(null, 204);
});

authRoutes.get('/me', authMiddleware, async (c) => {
  const user = c.get('user');
  return ok(c, await me(c, user!.id));
});
