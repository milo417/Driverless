import { after } from 'node:test';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { startLocalPostgres } from '../../scripts/lib/local-postgres.mjs';
import { migratePostgres, openPostgres } from '../../server/postgres.mjs';

// Every database test runs on real PostgreSQL. With TEST_DATABASE_URL (the CI
// service) that server is used; otherwise one throwaway local server is started
// per test process on first use (embedded-postgres: no Docker, no setup).
// Each test database is its own uniquely named schema, dropped afterwards.

let localServer;

after(async () => {
  if (!localServer) return;
  const server = await localServer;
  localServer = undefined;
  await server.stop();
});

async function serverUrl() {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  localServer ??= startLocalPostgres();
  return (await localServer).url;
}

async function withClient(connectionString, work) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

/**
 * An empty, unmigrated database: { url, migrate(), open(), drop() }.
 * `url` selects the schema, for child processes such as server/vps.mjs.
 */
export async function createTestDatabase() {
  const base = await serverUrl();
  const schema = `driverless_test_${randomUUID().replaceAll('-', '')}`;
  // Create it now: a connection whose search_path names a missing schema has
  // nowhere to create tables, so nothing can leak into another schema.
  await withClient(base, client => client.query(`CREATE SCHEMA "${schema}"`));
  const url = new URL(base);
  url.searchParams.set('options', `-c search_path=${schema}`);
  return {
    url: url.href,
    migrate: options => migratePostgres(base, { schema, ...options }),
    open: options => openPostgres(base, { schema, ...options }),
    drop: () => withClient(base, client => client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`))
  };
}

/** A migrated database, opened like production. close() also drops it. */
export async function openTestDatabase() {
  const database = await createTestDatabase();
  try {
    await database.migrate();
    const DB = await database.open();
    return {
      ...DB,
      async close() {
        try {
          await DB.close();
        } finally {
          await database.drop();
        }
      }
    };
  } catch (error) {
    await database.drop();
    throw error;
  }
}
