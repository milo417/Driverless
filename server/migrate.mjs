// Explicit schema migration step. The deploy runs this before the new release
// starts; the API itself only checks that the schema is current.
//   DATABASE_URL=postgresql://... node server/migrate.mjs
import { migratePostgres } from './postgres.mjs';

function log(message) {
  console.log(`[migrate ${new Date().toISOString()}] ${message}`);
}

// Host, port and database name only: the log never contains credentials.
function describeDatabase(connectionString) {
  try {
    const url = new URL(connectionString);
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
  const code = error.code ? ` (${error.code})` : '';
  log(`FAILED${code}: ${error.message}. The migration transaction was rolled back; nothing was committed.`);
  process.exitCode = 1;
}
