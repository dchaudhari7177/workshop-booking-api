import path from 'path';
import type { Core } from '@strapi/strapi';

/**
 * Postgres is the target. SQLite is the zero-setup option for local work and tests.
 * Booking relies on row locks (`SELECT ... FOR UPDATE`), so other clients are refused
 * instead of being left untested.
 */
const config = ({ env }: Core.Config.Shared.ConfigParams): Core.Config.Database => {
  const client = env('DATABASE_CLIENT', 'sqlite');
  const acquireConnectionTimeout = env.int('DATABASE_CONNECTION_TIMEOUT', 60000);

  if (client === 'sqlite') {
    return {
      connection: {
        client: 'sqlite',
        connection: {
          // From dist/config, two levels up is the project root.
          filename: path.resolve(
            __dirname,
            '..',
            '..',
            env('DATABASE_FILENAME', '') || '.tmp/data.db'
          ),
        },
        useNullAsDefault: true,
        acquireConnectionTimeout,
      },
    };
  }

  if (client === 'postgres') {
    return {
      connection: {
        client: 'postgres',
        connection: {
          connectionString: env('DATABASE_URL'),
          host: env('DATABASE_HOST', 'localhost'),
          port: env.int('DATABASE_PORT', 5432),
          database: env('DATABASE_NAME', 'workshops'),
          user: env('DATABASE_USERNAME', 'workshops'),
          password: env('DATABASE_PASSWORD', 'workshops'),
          schema: env('DATABASE_SCHEMA', 'public'),
          ssl: env.bool('DATABASE_SSL', false) && {
            rejectUnauthorized: env.bool('DATABASE_SSL_REJECT_UNAUTHORIZED', true),
          },
        },
        pool: { min: env.int('DATABASE_POOL_MIN', 2), max: env.int('DATABASE_POOL_MAX', 10) },
        acquireConnectionTimeout,
      },
    };
  }

  throw new Error(`Unsupported DATABASE_CLIENT "${client}". Use "sqlite" or "postgres".`);
};

export default config;
