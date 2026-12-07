/**
 * Cloudflare Worker bindings. Secrets come from `wrangler secret put` (prod) or
 * `.dev.vars` (local); the same variable names as the Node API are kept so the
 * existing deployment docs still apply.
 */
export interface Env {
  DB: D1Database;

  /** "production" enables Secure cookies and stricter defaults. */
  ENVIRONMENT?: string;

  JWT_ACCESS_SECRET: string;
  JWT_REFRESH_SECRET: string;
  JWT_ADMIN_SECRET: string;
  CREDENTIAL_ENCRYPTION_KEY: string;

  ACCESS_TOKEN_TTL?: string;
  REFRESH_TOKEN_TTL?: string;
  CREDENTIAL_KEY_VERSION?: string;

  /** CSRF Origin allow-list, comma separated. */
  WEB_ORIGIN?: string;
  DASH_ORIGIN?: string;

  ALLOW_PUBLIC_REGISTRATION?: string;
  STORE_MOCK_ENABLED?: string;
  TELEGRAM_API_BASE?: string;

  /** HMAC shared with the scheduler/worker invocations. */
  INTERNAL_TRIGGER_SECRET?: string;
}

export interface Variables {
  requestId: string;
  db: import('../db/client').Db;
  user?: import('../modules/auth/auth.service').AuthUser;
  workspace?: import('../modules/workspaces/workspaces.service').WorkspaceContext;
}

export interface AppEnv {
  Bindings: Env;
  Variables: Variables;
}

export function isProduction(env: Env): boolean {
  return env.ENVIRONMENT === 'production';
}

export function requireSecret(env: Env, name: keyof Env): string {
  const value = env[name];
  if (typeof value !== 'string' || value.length < 16) {
    throw new Error(`${String(name)} must be set and at least 16 characters long`);
  }
  return value;
}

export function allowedOrigins(env: Env): string[] {
  return [env.WEB_ORIGIN, env.DASH_ORIGIN]
    .flatMap((value) => (value ?? '').split(','))
    .map((value) => value.trim())
    .filter(Boolean);
}
