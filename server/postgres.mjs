import { readdir, readFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import pg from 'pg';

/** @typedef {Error & { code?: string }} DatabaseError */
/** PostgreSQL int8 remains text outside the safe integer range. @typedef {number | string} DatabaseCount */
/** @typedef {{ schema?: string, max?: number, directory?: URL }} DatabaseOptions */
/** @typedef {ReturnType<typeof databaseApi>} Database */

export const MIGRATIONS_DIRECTORY = new URL('./migrations/postgres/', import.meta.url);
const MIGRATION_LOCK = "SELECT pg_advisory_xact_lock(hashtext('mouselab-schema-migrations'))";
const CREATE_LEDGER =
  'CREATE TABLE IF NOT EXISTS _mouselab_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)';
const UNDEFINED_TABLE = '42P01';
const RETRYABLE = new Set(['40001', '40P01']);
/** Waits before each retry of a failed transaction, each scaled by 0.5 to 1.5: at most 1.2 s in all. */
export const RETRY_DELAYS_MS = [20, 60, 180, 540];

/** @param {import('pg').PoolClient} client */
function acquiredClient(client) {
  /** @type {Error | undefined} */
  let connectionError;
  /** @param {Error} error */
  const onError = error => {
    connectionError ??= error;
  };
  client.on?.('error', onError);
  const check = () => {
    if (connectionError) throw connectionError;
  };
  return {
    get error() {
      return connectionError;
    },
    /**
     * @template {import('pg').QueryResultRow} [Row=Record<string, unknown>]
     * @param {[string | import('pg').QueryConfig<unknown[]>, unknown[]?]} args
     * @returns {Promise<import('pg').QueryResult<Row>>}
     */
    async query(...args) {
      check();
      const result = await client.query(...args);
      check();
      return result;
    },
    /** @param {Error | undefined} [error] */
    release(error) {
      // pg-pool restores its idle listener synchronously during release.
      try {
        client.release(error ?? connectionError);
      } finally {
        client.removeListener?.('error', onError);
      }
    }
  };
}

/** @param {string | undefined} connectionString @param {DatabaseOptions} [options] */
function createPool(connectionString, { schema, max = 8 } = {}) {
  if (!connectionString) throw new Error('DATABASE_URL is required for PostgreSQL.');
  if (schema && !/^[a-z][a-z0-9_]{0,62}$/.test(schema)) throw new Error('Invalid PostgreSQL schema.');
  /** @type {import('pg').CustomTypesConfig} */
  const types = {
    getTypeParser(oid, format) {
      // COUNT/SUM return int8 in PostgreSQL. Preserve the existing numeric API
      // contract, but never silently round values larger than Number.MAX_SAFE_INTEGER.
      if (oid === 20 && format !== 'binary')
        return /** @type {ReturnType<import('pg').CustomTypesConfig['getTypeParser']>} */ (
          /** @param {string} value */ value => {
            const number = Number(value);
            return Number.isSafeInteger(number) ? number : value;
          }
        );
      return pg.types.getTypeParser(oid, format);
    }
  };
  const pool = new pg.Pool({
    connectionString,
    max,
    connectionTimeoutMillis: 10000,
    idleTimeoutMillis: 30000,
    statement_timeout: 15000,
    types,
    ...(schema ? { options: `-c search_path=${schema}` } : {})
  });
  pool.on('error', error =>
    console.error('PostgreSQL idle connection error', /** @type {DatabaseError} */ (error).code)
  );
  return pool;
}

/** @param {URL} [directory] */
export async function listMigrations(directory = MIGRATIONS_DIRECTORY) {
  return (await readdir(directory)).filter(name => name.endsWith('.sql')).sort();
}

/** @param {ReturnType<typeof acquiredClient>} client */
async function appliedMigrationNames(client) {
  try {
    /** @type {import('pg').QueryResult<{ name: string }>} */
    const result = await client.query('SELECT name FROM _mouselab_migrations');
    return result.rows.map(row => row.name);
  } catch (error) {
    // A database that never ran the migration step has no ledger yet.
    if (/** @type {DatabaseError} */ (error).code === UNDEFINED_TABLE) return [];
    throw error;
  }
}

/**
 * Applies every pending migration in one transaction. The advisory lock
 * serializes concurrent migrators; any failure rolls back all of them.
 * @param {string | undefined} connectionString
 * @param {DatabaseOptions & { log?: (message: string) => void }} [options]
 */
export async function migratePostgres(
  connectionString,
  { schema, directory = MIGRATIONS_DIRECTORY, log = () => {} } = {}
) {
  const pool = createPool(connectionString, { schema, max: 1 });
  try {
    return await applyMigrations(pool, { schema, directory, log });
  } finally {
    await pool.end().catch(() => {});
  }
}

/** @param {import('pg').Pool} pool @param {{schema?: string, directory: URL, log: (message: string) => void}} options */
async function applyMigrations(pool, { schema, directory, log }) {
  const names = await listMigrations(directory);
  const client = await pool.connect();
  const acquired = acquiredClient(client);
  /** @type {Error | undefined} */
  let releaseError;
  try {
    await acquired.query('BEGIN');
    await acquired.query(MIGRATION_LOCK);
    if (schema) await acquired.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
    await acquired.query(CREATE_LEDGER);
    const applied = new Set(await appliedMigrationNames(acquired));
    const pending = names.filter(name => !applied.has(name));
    log(
      `${names.length - pending.length} of ${names.length} migrations already applied; ${pending.length} pending.`
    );
    for (const name of pending) {
      log(`Applying ${name}`);
      await acquired.query(await readFile(new URL(name, directory), 'utf8'));
      await acquired.query('INSERT INTO _mouselab_migrations (name,applied_at) VALUES ($1,$2)', [
        name,
        new Date().toISOString()
      ]);
    }
    await acquired.query('COMMIT');
    return { applied: pending, total: names.length };
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      releaseError = /** @type {Error} */ (rollbackError);
    }
    throw error;
  } finally {
    acquired.release(releaseError);
  }
}

// Startup never changes the schema. It refuses to serve with code that expects
// migrations the database does not have; extra newer migrations are allowed so
// an application rollback can still start.
/** @param {import('pg').Pool} pool @param {URL} directory */
async function requireMigratedSchema(pool, directory) {
  const names = await listMigrations(directory);
  const client = await pool.connect();
  const acquired = acquiredClient(client);
  try {
    const applied = new Set(await appliedMigrationNames(acquired));
    const pending = names.filter(name => !applied.has(name));
    if (pending.length) {
      throw new Error(
        `PostgreSQL schema is missing migrations: ${pending.join(', ')}. Run "node server/migrate.mjs" before starting this release.`
      );
    }
  } finally {
    acquired.release();
  }
}

/** @param {string | undefined} connectionString @param {DatabaseOptions} [options] */
export async function openPostgres(
  connectionString,
  { schema, max = 8, directory = MIGRATIONS_DIRECTORY } = {}
) {
  const pool = createPool(connectionString, { schema, max });
  try {
    await requireMigratedSchema(pool, directory);
  } catch (error) {
    await pool.end().catch(() => {});
    throw error;
  }
  return databaseApi(pool);
}

/**
 * `query(text, values)` is pg's Pool.query. `transaction(work)` runs
 * `work(client)` in one serializable transaction and returns what it returns;
 * `client.query` takes pg's arguments and fails once the connection reported
 * an error. A serialization failure or deadlock reruns `work` on a fresh
 * connection after a wait (RETRY_DELAYS_MS): retried at once, it meets the
 * same conflict while the other transaction is still open.
 * @param {import('pg').Pool} pool
 */
function databaseApi(pool) {
  return {
    /**
     * @template {import('pg').QueryResultRow} [Row=Record<string, unknown>]
     * @param {string} text
     * @param {unknown[]} [values]
     * @returns {Promise<import('pg').QueryResult<Row>>}
     */
    query: (text, values) => pool.query(text, values),
    /** @template Result @param {(client: ReturnType<typeof acquiredClient>) => Promise<Result>} work */
    async transaction(work) {
      // Serializable transactions give each write a single-writer view: two
      // submissions with the same id cannot create an orphan device, and
      // concurrent reports cannot leave reports_count behind the actual count.
      for (let attempt = 0; ; attempt++) {
        const client = await pool.connect();
        const acquired = acquiredClient(client);
        /** @type {Error | undefined} */
        let releaseError;
        try {
          await acquired.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
          const result = await work(acquired);
          await acquired.query('COMMIT');
          return result;
        } catch (error) {
          try {
            await client.query('ROLLBACK');
          } catch (rollbackError) {
            // Do not reuse or retry a connection whose transaction state is unknown.
            releaseError = /** @type {Error} */ (rollbackError);
            throw error;
          }
          if (
            acquired.error ||
            !RETRYABLE.has(/** @type {DatabaseError & {code: string}} */ (error).code) ||
            attempt === RETRY_DELAYS_MS.length
          )
            throw error;
        } finally {
          acquired.release(releaseError);
        }
        await sleep(RETRY_DELAYS_MS[attempt] * (0.5 + Math.random()));
      }
    },
    async close() {
      await pool.end();
    }
  };
}
