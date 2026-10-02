// Explicit schema migration step. The deploy runs this before the new release
// starts; the API itself only checks that the schema is current.
//   DATABASE_URL=postgresql://... node server/migrate.mjs
import { migratePostgres } from './postgres.mjs';

/** @param {string} message */
function log(message) {
  console.log(`[migrate ${new Date().toISOString()}] ${message}`);
}

// Host, port and database name only: the log never contains credentials.
/** @param {string | undefined} connectionString */
function describeDatabase(connectionString) {
  try {
    const url = new URL(/** @type {string} */ (connectionString));
    return `${url.hostname}:${url.port || '5432'}${url.pathname}`;
  } catch {
    return 'an unreadable DATABASE_URL';
  }
}

try {
  log(`Migrating ${describeDatabase(process.env.DATABASE_URL)}`);
  const { applied, total } = await migratePostgres(process.env.DATABASE_URL, { log });
  if (applied.length)
    log(`Committed ${applied.length} migration(s): ${applied.join(', ')}. Schema has ${total} migrations.`);
  else log(`Schema already current (${total} migrations). Nothing applied.`);
} catch (error) {
  const failure = /** @type {Error & {code?: string}} */ (error);
  const code = failure.code ? ` (${failure.code})` : '';
  log(`FAILED${code}: ${failure.message}. The migration transaction was rolled back; nothing was committed.`);
  process.exitCode = 1;
}
