import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

export async function openConfiguredDatabase(env = process.env) {
  if (env.DATABASE_URL) {
    const { openPostgres } = await import('./postgres.mjs');
    const DB = await openPostgres(env.DATABASE_URL);
    return { DB, storage: 'vps-postgres' };
  }
  const { openDatabase } = await import('./sqlite.mjs');
  const filename = env.DB_PATH || '/data/mouselab.sqlite';
  if (filename !== ':memory:') await mkdir(dirname(filename), { recursive: true });
  return { DB: openDatabase(filename), storage: 'vps-sqlite' };
}
