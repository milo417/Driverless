import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';

export const MIGRATIONS_DIRECTORY = new URL('./migrations/postgres/', import.meta.url);
const MIGRATION_LOCK = "SELECT pg_advisory_xact_lock(hashtext('mouselab-schema-migrations'))";
const CREATE_LEDGER = 'CREATE TABLE IF NOT EXISTS _mouselab_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)';
const UNDEFINED_TABLE = '42P01';

// server/api.mjs writes `?` parameters and, inside db.batch(), `changes()`:
// the row count of the previous statement in the same transaction, so a
// follow-up write happens only when the first one changed a row. Both become
// numbered PostgreSQL parameters here. (One data-modifying CTE would not do:
// its reports_count subquery cannot see a report inserted by the same query.)
// Tokens inside SQL strings and comments are left alone, and values are never
// interpolated into statement text.
export function postgresStatement(sql, values = [], previousChanges = 0) {
  let output = '', offset = 0, index = 0;
  const parameters = [...values];
  while (offset < sql.length) {
    const rest = sql.slice(offset);
    const quoted = rest.match(/^(?:'(?:[^']|'')*'|"(?:[^"]|"")*"|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)/);
    if (quoted) { output += quoted[0]; offset += quoted[0].length; continue; }
    if (rest.startsWith('changes()')) {
      parameters.push(previousChanges);
      output += `$${parameters.length}`;
      offset += 9;
      continue;
    }
    if (sql[offset] === '?') { output += `$${++index}`; offset++; continue; }
    output += sql[offset++];
  }
  if (index !== values.length) throw new Error('SQL parameter count does not match bound values.');
  return { text: output, values: parameters };
}

const resultMeta = result => ({ success: true, meta: { changes: result.rowCount ?? 0 } });

function acquiredClient(client) {
  let connectionError;
  const onError = error => { connectionError ??= error; };
  client.on?.('error', onError);
  const check = () => { if (connectionError) throw connectionError; };
  return {
    get error() { return connectionError; },
    check,
    async query(...args) {
      check();
      const result = await client.query(...args);
      check();
      return result;
    },
    release(error) {
      // pg-pool restores its idle listener synchronously during release.
      try { client.release(error ?? connectionError); }
      finally { client.removeListener?.('error', onError); }
    },
  };
}

function createPool(connectionString, { schema, max = 8 } = {}) {
  if (!connectionString) throw new Error('DATABASE_URL is required for PostgreSQL.');
  if (schema && !/^[a-z][a-z0-9_]{0,62}$/.test(schema)) throw new Error('Invalid PostgreSQL schema.');
  const types = { getTypeParser(oid, format) {
    // COUNT/SUM return int8 in PostgreSQL. Preserve the existing numeric API
    // contract, but never silently round values larger than Number.MAX_SAFE_INTEGER.
    if (oid === 20 && format !== 'binary') return value => {
      const number = Number(value);
      return Number.isSafeInteger(number) ? number : value;
    };
    return pg.types.getTypeParser(oid, format);
  } };
  const pool = new pg.Pool({ connectionString, max, connectionTimeoutMillis: 10000,
    idleTimeoutMillis: 30000, statement_timeout: 15000, types,
    ...(schema ? { options: `-c search_path=${schema}` } : {}) });
  pool.on('error', error => console.error('PostgreSQL idle connection error', error.code));
  return pool;
}

export async function listMigrations(directory = MIGRATIONS_DIRECTORY) {
  return (await readdir(directory)).filter(name => name.endsWith('.sql')).sort();
}

async function appliedMigrationNames(client) {
  try {
    return (await client.query('SELECT name FROM _mouselab_migrations')).rows.map(row => row.name);
  } catch (error) {
    // A database that never ran the migration step has no ledger yet.
    if (error.code === UNDEFINED_TABLE) return [];
    throw error;
  }
}

/**
 * Applies every pending migration in one transaction. The advisory lock
 * serializes concurrent migrators; any failure rolls back all of them.
 */
export async function migratePostgres(connectionString, { schema, directory = MIGRATIONS_DIRECTORY, log = () => {} } = {}) {
  const pool = createPool(connectionString, { schema, max: 1 });
  try { return await applyMigrations(pool, { schema, directory, log }); }
  finally { await pool.end().catch(() => {}); }
}

async function applyMigrations(pool, { schema, directory, log }) {
  const names = await listMigrations(directory);
  const client = await pool.connect();
  const acquired = acquiredClient(client);
  let releaseError;
  try {
    await acquired.query('BEGIN');
    await acquired.query(MIGRATION_LOCK);
    if (schema) await acquired.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
    await acquired.query(CREATE_LEDGER);
    const applied = new Set(await appliedMigrationNames(acquired));
    const pending = names.filter(name => !applied.has(name));
    log(`${names.length - pending.length} of ${names.length} migrations already applied; ${pending.length} pending.`);
    for (const name of pending) {
      log(`Applying ${name}`);
      await acquired.query(await readFile(new URL(name, directory), 'utf8'));
      await acquired.query('INSERT INTO _mouselab_migrations (name,applied_at) VALUES ($1,$2)', [name, new Date().toISOString()]);
    }
    await acquired.query('COMMIT');
    return { applied: pending, total: names.length };
  } catch (error) {
    try { await client.query('ROLLBACK'); }
    catch (rollbackError) { releaseError = rollbackError; }
    throw error;
  } finally { acquired.release(releaseError); }
}

// Startup never changes the schema. It refuses to serve with code that expects
// migrations the database does not have; extra newer migrations are allowed so
// an application rollback can still start.
async function requireMigratedSchema(pool, directory) {
  const names = await listMigrations(directory);
  const client = await pool.connect();
  const acquired = acquiredClient(client);
  try {
    const applied = new Set(await appliedMigrationNames(acquired));
    const pending = names.filter(name => !applied.has(name));
    if (pending.length) {
      throw new Error(`PostgreSQL schema is missing migrations: ${pending.join(', ')}. Run "node server/migrate.mjs" before starting this release.`);
    }
  } finally { acquired.release(); }
}

export async function openPostgres(connectionString, { schema, max = 8, directory = MIGRATIONS_DIRECTORY } = {}) {
  const pool = createPool(connectionString, { schema, max });
  try { await requireMigratedSchema(pool, directory); }
  catch (error) { await pool.end().catch(() => {}); throw error; }
  return databaseApi(pool);
}

function databaseApi(pool) {
  const prepare = (sql, values = []) => ({
    bind(...parameters) { return prepare(sql, parameters); },
    async first() { return (await pool.query(postgresStatement(sql, values))).rows[0] ?? null; },
    async all() { return { results: (await pool.query(postgresStatement(sql, values))).rows, success: true }; },
    async run() { return resultMeta(await pool.query(postgresStatement(sql, values))); },
    async execute(transaction, previousChanges) {
      return resultMeta(await transaction.query(postgresStatement(sql, values, previousChanges)));
    },
  });
  return {
    prepare,
    async batch(statements) {
      // Serializable batches give each write a single-writer view: two
      // submissions with the same id cannot create an orphan device, and
      // concurrent reports cannot leave reports_count behind the actual count.
      for (let attempt = 0; attempt < 4; attempt++) {
        const transaction = await pool.connect();
        const acquired = acquiredClient(transaction);
        let releaseError;
        try {
          await acquired.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
          const results = [];
          for (const statement of statements) {
            acquired.check();
            results.push(await statement.execute(transaction, results.at(-1)?.meta.changes ?? 0));
            acquired.check();
          }
          await acquired.query('COMMIT');
          return results;
        } catch (error) {
          try { await transaction.query('ROLLBACK'); }
          catch (rollbackError) {
            // Do not reuse or retry a connection whose transaction state is unknown.
            releaseError = rollbackError;
            throw error;
          }
          if (acquired.error || !['40001', '40P01'].includes(error.code) || attempt === 3) throw error;
        } finally { acquired.release(releaseError); }
      }
    },
    async close() { await pool.end(); },
  };
}
