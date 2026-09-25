import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { openTestDatabase } from './helpers/test-database.mjs';
import { researchQueue, recordFeatureEvidence } from '../server/support.mjs';
import { importCompatibility } from '../server/compatibility.mjs';
import { canonicalDevice, sha256 } from '../shared/device-schema.mjs';

async function fixture(count = 16) {
  const DB = await openTestDatabase();
  for (let index = 0; index < count; index++) {
    const descriptor = { vendorId: 1234, productId: 5678, collections: [{ path: '0', usagePage: 65535, usage: 1, input: [], output: [], feature: [{ id: 0, items: [{ size: 8, count: index + 1 }] }] }] };
    const json = canonicalDevice(descriptor), fingerprint = await sha256(json), date = `2026-09-01T00:00:${String(index).padStart(2, '0')}.000Z`;
    await DB.prepare('INSERT INTO devices (fingerprint,vendor_id,product_id,display_name,descriptor_json,reports_count,first_seen,last_seen) VALUES (?,?,?,?,?,1,?,?)').bind(fingerprint,1234,5678,'Synthetic',json,date,date).run();
    await DB.prepare('INSERT INTO reports (id,fingerprint,product_name,model,connection,firmware,notes,consent_version,created_at) VALUES (?,?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),fingerprint,'Private product','Private model','wired','Private firmware','Private note','device-report-v1',date).run();
  }
  await importCompatibility(DB, { schemaVersion:1,id:'review04',repository:'https://example.test/catalog',commit:'a'.repeat(40),fetchedAt:'2026-09-01T00:00:00.000Z',license:{status:'fixture'},records:[{id:'one',brand:'Synthetic',model:'Shared USB identity',protocol:'fixture',identifiers:[{vendorId:1234,productId:5678}],sourceUrl:'https://example.test/catalog',upstreamStatus:'not-stated',upstreamVerified:null,mouseLabStatus:'catalog-only'}] });
  return DB;
}

function observed(DB) {
  const queries = [];
  let active = 0, maximum = 0;
  const wrap = (sql, statement) => ({
    bind(...args) { return wrap(sql, statement.bind(...args)); },
    ...Object.fromEntries(['first', 'all', 'run'].map(method => [method, async () => {
      queries.push(sql); maximum = Math.max(maximum, ++active);
      try { await setImmediate(); return await statement[method](); }
      finally { active--; }
    }])),
  });
  return { DB: { prepare: sql => wrap(sql, DB.prepare(sql)) }, queries, maximum: () => maximum };
}

test('review04: research queue deduplicates VID/PID lookups and batches connection totals', async () => {
  const DB = await fixture();
  try {
    const probe = observed(DB);
    const queue = await researchQueue(probe.DB, new URLSearchParams('limit=16'));
    assert.equal(queue.devices.length, 16);
    assert.equal(new Set(queue.devices.map(device => device.fingerprint)).size, 16);
    for (const device of queue.devices) {
      assert.deepEqual(device.connections.map(row => ({ ...row })), [{ connection: 'wired', reports: 1 }]);
      assert.equal(device.candidates.length, 1);
      assert.equal(device.hardwareControlAvailable, false);
    }
    assert.doesNotMatch(JSON.stringify(queue), /Private/);
    console.log('review04 queue queries=' + probe.queries.length + ' maximumInFlight=' + probe.maximum());
    assert.equal(probe.queries.filter(sql => sql.includes('FROM compatibility_devices')).length, 1);
    assert.equal(probe.queries.filter(sql => sql.includes('FROM reports')).length, 1);
    assert.equal(probe.queries.length, 20); // two page queries + one connections + one catalog + 16 evidence
  } finally { await DB.close(); }
});

test('review04: private research enrichment has bounded in-flight queries and retains privacy opt-in', async () => {
  const DB = await fixture();
  try {
    const probe = observed(DB);
    const queue = await researchQueue(probe.DB, new URLSearchParams('limit=16&includePrivate=true'));
    assert.equal(queue.privacy.privateContextIncluded, true);
    for (const device of queue.devices) assert.equal(device.privateContext.reports[0].notes, 'Private note');
    console.log('review04 private queue queries=' + probe.queries.length + ' maximumInFlight=' + probe.maximum());
    assert.ok(probe.maximum() <= 8, `Queued ${probe.maximum()} queries concurrently`);
    assert.equal(probe.queries.length, 52);
  } finally { await DB.close(); }
});

test('review04: empty research pages do not issue enrichment queries', async () => {
  const DB = await fixture(0);
  try {
    const probe = observed(DB);
    const queue = await researchQueue(probe.DB, new URLSearchParams());
    assert.equal(queue.devices.length, 0);
    assert.equal(probe.queries.length, 2);
  } finally { await DB.close(); }
});

test('review04: shared catalog candidates never share descriptor evidence or private reports', async () => {
  const DB = await fixture(2);
  try {
    const initial = await researchQueue(DB, new URLSearchParams());
    const [a, b] = initial.devices;
    await recordFeatureEvidence(DB, a.fingerprint, { schemaVersion:1,id:crypto.randomUUID(),protocol:'fixture',adapterVersion:'1',feature:'battery',outcome:'pass',kind:'offline-fixture',connection:'wired',firmware:'unknown',notes:'Only descriptor A',testedAt:'2026-09-01T00:00:00.000Z' });
    await DB.prepare('UPDATE reports SET notes=? WHERE fingerprint=?').bind('Only descriptor B', b.fingerprint).run();
    const queue = await researchQueue(DB, new URLSearchParams('includePrivate=true'));
    const first = queue.devices.find(device => device.fingerprint === a.fingerprint);
    const second = queue.devices.find(device => device.fingerprint === b.fingerprint);
    assert.equal(first.evidence.length, 1);
    assert.equal(second.evidence.length, 0);
    assert.equal(first.privateContext.featureEvidence[0].notes, 'Only descriptor A');
    assert.equal(second.privateContext.reports[0].notes, 'Only descriptor B');
    assert.equal(first.privateContext.reports[0].notes, 'Private note');
    assert.ok(queue.devices.every(device => device.hardwareControlAvailable === false));
  } finally { await DB.close(); }
});

test('review04: candidate memoization does not outlive an individual research request', async () => {
  const DB = await fixture(2);
  try {
    const first = await researchQueue(DB, new URLSearchParams());
    assert.ok(first.devices.every(device => device.candidates.length === 1));
    await DB.prepare('DELETE FROM compatibility_identifiers').run();
    await DB.prepare('DELETE FROM compatibility_devices').run();
    const second = await researchQueue(DB, new URLSearchParams());
    assert.ok(second.devices.every(device => device.candidates.length === 0));
  } finally { await DB.close(); }
});
