import { defineConfig } from 'vitest/config';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';

export default defineConfig(async () => {
  const migrations = await readD1Migrations('migrations');
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: './wrangler.jsonc' },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            ENVIRONMENT: 'test',
            JWT_ACCESS_SECRET: 'test-access-secret-0123456789',
            JWT_REFRESH_SECRET: 'test-refresh-secret-0123456789',
            JWT_ADMIN_SECRET: 'test-admin-secret-0123456789',
            CREDENTIAL_ENCRYPTION_KEY: 'test-credential-key-0123456789',
            ALLOW_PUBLIC_REGISTRATION: 'true',
            WEB_ORIGIN: 'http://127.0.0.1:5160',
          },
        },
      }),
    ],
    test: {
      setupFiles: ['./test/apply-migrations.ts'],
    },
  };
});
