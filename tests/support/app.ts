import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import type { Core } from '@strapi/strapi';
import { Client } from 'pg';
import supertest from 'supertest';
import { createStrapi } from './strapi';

const ROOT = path.resolve(__dirname, '..', '..');

/**
 * Gives this test file a private, empty database.
 *
 * SQLite: a new file under .tmp. Postgres (`npm run test:postgres`): a new schema in the
 * database described by the usual DATABASE_* variables.
 */
const createDatabase = async () => {
  const name = `test_${randomUUID().replaceAll('-', '')}`;

  if (process.env.DATABASE_CLIENT !== 'postgres') {
    const filename = path.join('.tmp', `${name}.db`);
    process.env.DATABASE_CLIENT = 'sqlite';
    process.env.DATABASE_FILENAME = filename;

    return () => rm(path.join(ROOT, filename), { force: true });
  }

  const run = async (sql: string) => {
    const client = new Client(
      process.env.DATABASE_URL
        ? { connectionString: process.env.DATABASE_URL }
        : {
            host: process.env.DATABASE_HOST ?? 'localhost',
            port: Number(process.env.DATABASE_PORT ?? 5432),
            database: process.env.DATABASE_NAME ?? 'workshops',
            user: process.env.DATABASE_USERNAME ?? 'workshops',
            password: process.env.DATABASE_PASSWORD ?? 'workshops',
          }
    );
    await client.connect();
    await client.query(sql);
    await client.end();
  };

  await run(`CREATE SCHEMA ${name}`);
  process.env.DATABASE_SCHEMA = name;

  return () => run(`DROP SCHEMA ${name} CASCADE`);
};

export interface TestApp {
  strapi: Core.Strapi;
  /** Calls the API as `token`'s owner, or anonymously without one. */
  api: (token?: string) => ReturnType<typeof supertest.agent>;
  stop: () => Promise<void>;
}

export const startApp = async (): Promise<TestApp> => {
  const dropDatabase = await createDatabase();
  const strapi = await createStrapi({ appDir: ROOT, distDir: path.join(ROOT, 'dist') }).load();
  strapi.server.mount();

  // One listening server for the whole file, so parallel requests really arrive in parallel.
  await new Promise<void>((resolve) => {
    strapi.server.httpServer.listen(0, '127.0.0.1', resolve);
  });

  return {
    strapi,
    api: (token) => {
      const agent = supertest.agent(strapi.server.httpServer);
      return token ? agent.set('Authorization', `Bearer ${token}`) : agent;
    },
    stop: async () => {
      await strapi.destroy();
      await dropDatabase();
    },
  };
};
