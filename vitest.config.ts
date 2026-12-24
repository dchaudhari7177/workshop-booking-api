import { existsSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => {
  // `--mode postgres` reads the connection from .env, like the app does.
  if (mode === 'postgres' && existsSync('.env')) {
    process.loadEnvFile('.env');
  }

  return {
    test: {
      include: ['tests/**/*.test.ts'],
      globalSetup: ['tests/support/global-setup.ts'],
      // Each file boots its own Strapi on its own database, so files can run side by side.
      // Threads, not forks: Strapi's destroy() drops all process listeners, and with them
      // the channel a forked worker reports its results through.
      pool: 'threads',
      maxWorkers: 4,
      testTimeout: 30_000,
      hookTimeout: 120_000,
      env: {
        NODE_ENV: 'test',
        DATABASE_CLIENT: mode === 'postgres' ? 'postgres' : 'sqlite',
        APP_KEYS: 'test-key-1,test-key-2',
        API_TOKEN_SALT: 'test-api-token-salt',
        ADMIN_JWT_SECRET: 'test-admin-jwt-secret',
        TRANSFER_TOKEN_SALT: 'test-transfer-token-salt',
        JWT_SECRET: 'test-jwt-secret',
        ENCRYPTION_KEY: 'test-encryption-key',
        STRAPI_TELEMETRY_DISABLED: 'true',
        LOG_LEVEL: 'error',
      },
    },
  };
});
