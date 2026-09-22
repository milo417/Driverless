import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';

// The shared API uses bound `?` parameters. Only replace tokens outside SQL
// strings/comments, never interpolate parameter values into statement text.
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

export async function openPostgres(connectionString, { schema, max = 8 } = {}) {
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
  let client;
  try { client = await pool.connect(); }
  catch (error) { await pool.end().catch(() => {}); throw error; }
  let migrationError, releaseError;
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('mouselab-schema-migrations'))");
    if (schema) await client.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
    await client.query('CREATE TABLE IF NOT EXISTS _mouselab_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
    const directory = new URL('./migrations/postgres/', import.meta.url);
    for (const name of (await readdir(directory)).filter(name => name.endsWith('.sql')).sort()) {
      if ((await client.query('SELECT name FROM _mouselab_migrations WHERE name=$1', [name])).rowCount) continue;
      await client.query(await readFile(new URL(name, directory), 'utf8'));
      await client.query('INSERT INTO _mouselab_migrations (name,applied_at) VALUES ($1,$2)', [name, new Date().toISOString()]);
    }
    await client.query('COMMIT');
  } catch (error) {
    migrationError = error;
    try { await client.query('ROLLBACK'); }
    catch (rollbackError) { releaseError = rollbackError; }
  } finally { client.release(releaseError); }
  if (migrationError) { await pool.end().catch(() => {}); throw migrationError; }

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
      // Serializable batches preserve SQLite's existing single-writer semantics:
      // two submissions with the same id cannot create an orphan device, and
      // concurrent reports cannot leave reports_count behind the actual count.
      for (let attempt = 0; attempt < 4; attempt++) {
        const transaction = await pool.connect();
        let releaseError;
        try {
          await transaction.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
          const results = [];
          for (const statement of statements) results.push(await statement.execute(transaction, results.at(-1)?.meta.changes ?? 0));
          await transaction.query('COMMIT');
          return results;
        } catch (error) {
          try { await transaction.query('ROLLBACK'); }
          catch (rollbackError) {
            // Do not reuse or retry a connection whose transaction state is unknown.
            releaseError = rollbackError;
            throw error;
          }
          if (!['40001', '40P01'].includes(error.code) || attempt === 3) throw error;
        } finally { transaction.release(releaseError); }
      }
    },
    async close() { await pool.end(); },
  };
}
