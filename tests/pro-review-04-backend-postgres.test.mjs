import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { listMigrations, migratePostgres, openPostgres } from '../server/postgres.mjs';

// Startup checks this ledger; the fixture reports every migration as applied.
const ledger = (await listMigrations()).map(name => ({ name }));

// Fault-inject the installed pg Pool interface. This is not a live PostgreSQL test.
function poolFixture(t, { connectError, migrationError, rollbackError, transactionError } = {}) {
  const events = [];
  let connections = 0;
  class Pool {
    on() {}
    async connect() {
      const index = connections++;
      events.push(['connect', index]);
      if (connectError) throw connectError;
      return {
        async query(input) {
          const text = typeof input === 'string' ? input : input.text;
          events.push(['query', index, text]);
          if (index === 0 && text.startsWith('CREATE TABLE') && migrationError) throw migrationError;
          if (text === 'ROLLBACK' && rollbackError) throw rollbackError;
          if (index > 0 && text === 'SELECT broken' && transactionError) throw transactionError;
          if (text === 'SELECT name FROM _mouselab_migrations') return { rowCount: ledger.length, rows: ledger };
          return { rowCount: 1, rows: [] };
        },
        release(error) { events.push(['release', index, error]); },
      };
    }
    async end() { events.push(['end']); }
  }
  // Node's mock.method constructor proxy retains the original class prototype;
  // replace this constructor property directly and restore it after the test.
  const originalPool = pg.Pool;
  pg.Pool = Pool;
  t.after(() => { pg.Pool = originalPool; });
  return events;
}

test('review04: PostgreSQL initial connect failure closes the newly-created pool', async (t) => {
  const original = Object.assign(new Error('injected connect error'), { code: 'ECONNREFUSED' });
  const events = poolFixture(t, { connectError: original });
  await assert.rejects(openPostgres('postgresql://unused.invalid/fixture'), error => error === original);
  assert.equal(events.filter(([event]) => event === 'end').length, 1);
});

test('review04: migration connect failure closes the migration pool', async (t) => {
  const original = Object.assign(new Error('injected connect error'), { code: 'ECONNREFUSED' });
  const events = poolFixture(t, { connectError: original });
  await assert.rejects(migratePostgres('postgresql://unused.invalid/fixture'), error => error === original);
  assert.equal(events.filter(([event]) => event === 'end').length, 1);
});

test('review04: migration rollback failure preserves the original error, discards the client and ends the pool', async (t) => {
  const original = Object.assign(new Error('injected migration error'), { code: 'XX001' });
  const rollbackError = new Error('injected rollback connection loss');
  const events = poolFixture(t, { migrationError: original, rollbackError });
  await assert.rejects(migratePostgres('postgresql://unused.invalid/fixture'), error => error === original);
  assert.equal(events.filter(([event]) => event === 'end').length, 1);
  assert.ok(events.find(([event, , error]) => event === 'release' && error));
});

test('review04: failed batch rollback discards the client and does not retry or replace the statement error', async (t) => {
  const original = Object.assign(new Error('injected serialization failure'), { code: '40001' });
  const events = poolFixture(t, { transactionError: original, rollbackError: new Error('injected rollback loss') });
  const DB = await openPostgres('postgresql://unused.invalid/fixture');
  try {
    await assert.rejects(DB.batch([DB.prepare('SELECT broken')]), error => error === original);
    assert.equal(events.filter(([event]) => event === 'connect').length, 2);
    assert.ok(events.find(([event, index, error]) => event === 'release' && index === 1 && error));
  } finally { await DB.close(); }
});

test('review04: serializable transaction retries remain bounded after successful rollback', async (t) => {
  const original = Object.assign(new Error('injected serialization failure'), { code: '40001' });
  const events = poolFixture(t, { transactionError: original });
  const DB = await openPostgres('postgresql://unused.invalid/fixture');
  try {
    await assert.rejects(DB.batch([DB.prepare('SELECT broken')]), error => error === original);
    assert.equal(events.filter(([event]) => event === 'connect').length, 5);
    assert.equal(events.filter(([event, , text]) => event === 'query' && text === 'ROLLBACK').length, 4);
  } finally { await DB.close(); }
});
