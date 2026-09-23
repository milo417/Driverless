import test from 'node:test';
import assert from 'node:assert/strict';
import { openTestDatabase } from './helpers/test-database.mjs';
import { handleApi } from '../server/api.mjs';
import { DEMO_DEVICE } from '../shared/device-schema.mjs';

const origin = 'https://review04.test';
function report() {
  return { schemaVersion: 1, consentVersion: 'device-report-v1', consent: true, submissionId: crypto.randomUUID(),
    device: { ...structuredClone(DEMO_DEVICE), vendorId: 1234, productId: 5678, productName: 'Synthetic device' },
    context: { model: '', connection: 'wired', firmware: '', notes: 'Synthetic report' } };
}
async function setup() {
  const DB = await openTestDatabase();
  const env = { DB, PUBLIC_ORIGIN: origin };
  const call = (body) => handleApi(new Request(origin + '/api/v1/reports', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), env);
  return { DB, call };
}

// Both requests must observe an absent report before either transaction starts.
// This makes the actual database race reproducible without sleep/timing luck.
function gateInitialLookups(DB) {
  const prepare = DB.prepare;
  let arrivals = 0, release;
  const gate = new Promise(resolve => { release = resolve; });
  DB.prepare = (sql) => {
    const statement = prepare(sql);
    if (!sql.startsWith('SELECT fingerprint,product_name,model,connection,firmware,notes,consent_version FROM reports WHERE id=')) return statement;
    const bind = statement.bind;
    statement.bind = (...values) => {
      const bound = bind(...values), first = bound.first;
      bound.first = async () => {
        const row = await first();
        if (!row && ++arrivals <= 2) { if (arrivals === 2) release(); await gate; }
        return row;
      };
      return bound;
    };
    return statement;
  };
}

test('review04: concurrent identical report retries return one creation and one duplicate', { timeout: 3000 }, async () => {
  const { DB, call } = await setup();
  gateInitialLookups(DB);
  try {
    const body = report();
    const responses = await Promise.all([call(body), call(body)]);
    assert.deepEqual(responses.map(r => r.status).sort(), [200, 201]);
    const data = await Promise.all(responses.map(r => r.json()));
    assert.deepEqual(data.map(r => r.duplicate).sort(), [false, true]);
    assert.equal((await DB.prepare('SELECT COUNT(*) AS count FROM reports').first()).count, 1);
    assert.equal((await DB.prepare('SELECT reports_count FROM devices').first()).reports_count, 1);
  } finally { await DB.close(); }
});

test('review04: rejected concurrent context changes do not touch device last_seen', { timeout: 3000 }, async () => {
  const { DB, call } = await setup();
  gateInitialLookups(DB);
  const batch = DB.batch;
  const sentinel = '2001-01-01T00:00:00.000Z';
  let batches = 0, winner;
  DB.batch = async (statements) => {
    if (++batches === 1) return winner = batch(statements);
    // Let the first transaction commit, then stamp a known time immediately
    // before the losing transaction, so only the loser's side effect is visible.
    await winner.catch(() => {});
    await DB.prepare('UPDATE devices SET last_seen=?').bind(sentinel).run();
    return batch(statements);
  };
  try {
    const a = report(), b = structuredClone(a); b.context.notes = 'Conflicting context';
    const responses = await Promise.all([call(a), call(b)]);
    assert.deepEqual(responses.map(r => r.status).sort(), [201, 409]);
    const device = await DB.prepare('SELECT reports_count,last_seen FROM devices').first();
    assert.equal(device.reports_count, 1);
    assert.equal(device.last_seen, sentinel);
  } finally { await DB.close(); }
});
