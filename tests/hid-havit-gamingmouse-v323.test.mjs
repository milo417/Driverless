import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { HAVIT_V323_SOURCE, buildHavitV323Read, normalizeHavitV323Report, decodeHavitV323Rate,
  decodeHavitV323Identity, decodeHavitV323Parameters, decodeHavitV323Dpi, decodeHavitV323Keys }
  from '../lib/protocols/havit-gamingmouse-v323-codec.ts';
import { HavitV323ReadOnlySession } from '../lib/protocols/havit-gamingmouse-v323-session.ts';
import { HavitV323MemoryFixture, deferred } from './helpers/havit-gamingmouse-v323-memory.mjs';

const vectors = JSON.parse(fs.readFileSync(new URL('./fixtures/havit-gamingmouse-v323-vectors.json', import.meta.url), 'utf8'));
const code = expected => error => error?.code === expected;
const setup = (options, sessionOptions) => {
  const fixture = new HavitV323MemoryFixture(options);
  return { fixture, session: new HavitV323ReadOnlySession(fixture, sessionOptions) };
};
const idle = async fixture => {
  for (let count = 0; count < 20 && fixture.active; count++) await new Promise(resolve => setImmediate(resolve));
  assert.equal(fixture.active, 0);
};

for (const vector of vectors.readHeaders) test(`read request golden header: ${vector.kind}`, () => {
  const raw = buildHavitV323Read(vector.kind, vector.profile);
  assert.equal(raw.length, 64);
  assert.deepEqual([...raw.slice(0, 8)], vector.bytes);
  assert.ok(raw.slice(8).every(value => value === 0));
});

for (const profile of [-1, 8, 1.5, NaN, Infinity, undefined]) test(`reject invalid DPI profile ${String(profile)}`, () => {
  assert.throws(() => buildHavitV323Read('dpi', profile), code('INVALID_PROFILE'));
});
for (const kind of ['setDpi', 'reset', 'upgrade', null, 0, '__proto__', 'constructor']) test(`no read fallback for ${String(kind)}`, () => {
  assert.throws(() => buildHavitV323Read(kind), code('UNSUPPORTED_READ'));
});
test('non-profile read rejects an accidental profile', () => {
  assert.throws(() => buildHavitV323Read('identity', 0), code('UNEXPECTED_PROFILE'));
});

test('rate table preserves an unknown encoding', () => {
  for (const [raw, hz] of vectors.rates) assert.deepEqual(decodeHavitV323Rate(raw), { raw, hz });
  for (const invalid of [-1, 256, 1.5, '1']) assert.throws(() => decodeHavitV323Rate(invalid), code('INVALID_RATE_BYTE'));
});
test('report normalization honors a DataView window and detaches data', () => {
  const backing = Uint8Array.from({ length: 80 }, (_, index) => index);
  const actual = normalizeHavitV323Report(new DataView(backing.buffer, 8, 64), { reportId: 0, reportCount: 64, format: 'payload-only' });
  assert.deepEqual(actual, backing.slice(8, 72));
  actual[0] = 255;
  assert.equal(backing[8], 8);
});
test('explicit prefixed report checks the ID and the DataView window', () => {
  const data = new Uint8Array(80);
  data[5] = 7;
  data[6] = 99;
  assert.equal(normalizeHavitV323Report(new DataView(data.buffer, 5, 65), { reportId: 7, reportCount: 64, format: 'prefixed-report' })[0], 99);
  assert.throws(() => normalizeHavitV323Report(new DataView(data.buffer, 5, 65), { reportId: 8, reportCount: 64, format: 'prefixed-report' }), code('WRONG_REPORT_ID'));
});
for (const length of [0, 63, 65, 128]) test(`payload format rejects length ${length}`, () => {
  assert.throws(() => normalizeHavitV323Report(new Uint8Array(length), { reportId: 0, reportCount: 64, format: 'payload-only' }), code('WRONG_LENGTH'));
});
test('normalizer never infers a missing report layout', () => {
  assert.throws(() => normalizeHavitV323Report(new Uint8Array(64), { reportId: 0, reportCount: 63, format: 'payload-only' }), code('WRONG_REPORT_COUNT'));
  assert.throws(() => normalizeHavitV323Report(new Uint8Array(64), { reportId: -1, reportCount: 64, format: 'payload-only' }), code('WRONG_REPORT_ID'));
  assert.throws(() => normalizeHavitV323Report(new Uint8Array(64), { reportId: 0, reportCount: 64, format: 'auto' }), code('WRONG_REPORT_FORMAT'));
  assert.throws(() => normalizeHavitV323Report([], { reportId: 0, reportCount: 64, format: 'payload-only' }), code('INVALID_BYTES'));
});
test('identity decoder validates only proven identity fields', () => {
  const f = new HavitV323MemoryFixture();
  const raw = f.image('identity');
  const decoded = decodeHavitV323Identity(raw);
  assert.equal(decoded.internalId, 4090);
  assert.equal(decoded.firmwareRaw, 0x2345);
  assert.equal(decoded.firmwareCompatibility, 'unverified');
  raw[0] = 0;
  assert.throws(() => decodeHavitV323Identity(raw), code('WRONG_IDENTITY_COMMAND'));
  raw[0] = 143;
  raw.fill(255, 1, 5);
  assert.throws(() => decodeHavitV323Identity(raw), code('UNAVAILABLE_IDENTITY'));
});
test('parameters preserve unknown flags, rates and every raw byte', () => {
  const f = new HavitV323MemoryFixture(), raw = f.image('parameters');
  const decoded = decodeHavitV323Parameters(raw);
  assert.deepEqual(decoded.raw, raw);
  assert.equal(decoded.sleep24GRaw, 0x1234);
  assert.equal(decoded.sleepBluetoothRaw, 0x5678);
  assert.deepEqual(decoded.waveRepair, { raw: 2, enabled: null });
  assert.deepEqual(decoded.fps20000, { raw: 3, enabled: null });
  assert.deepEqual(decoded.profileReportRates[7], { raw: 238, hz: null });
  decoded.raw[63] ^= 255;
  assert.notDeepEqual(decoded.raw, raw);
});
test('DPI decoder preserves all eight slots without interpreting the UI count or units', () => {
  const f = new HavitV323MemoryFixture(), raw = f.image('dpi', 7);
  const decoded = decodeHavitV323Dpi(raw);
  assert.equal(decoded.headerCountByte, 6);
  assert.equal(decoded.slots.length, 8);
  assert.deepEqual(decoded.slots[7], { xRaw: 7057, yRaw: 7107, rgb: 7 * 65536 + 7 * 256 + 248 });
  assert.equal(decoded.units, 'unqualified-raw-values');
  assert.deepEqual(decoded.raw, raw);
});
test('key record splitting preserves unknown assignments without translating defaults', () => {
  const f = new HavitV323MemoryFixture(), raw = f.image('keys', 4);
  const decoded = decodeHavitV323Keys(raw);
  assert.equal(decoded.records.length, 16);
  assert.deepEqual(Uint8Array.from(decoded.records.flatMap(record => [...record])), raw);
  decoded.records[15].fill(0);
  assert.deepEqual(decoded.raw, raw);
});

test('fresh snapshot performs two complete 20-GET sweeps with independent data', async () => {
  const { fixture, session } = setup();
  const snapshot = await session.refresh();
  assert.equal(fixture.sent.length, 40);
  assert.equal(fixture.received.length, 40);
  assert.equal(fixture.maxActive, 1);
  assert.equal(snapshot.profiles.length, 8);
  assert.equal(snapshot.parameters.currentReportRate.hz, 8000);
  assert.equal(snapshot.writable, false);
  assert.equal(snapshot.validation, 'synthetic-only');
  for (let p = 0; p < 8; p++) {
    assert.deepEqual(snapshot.profiles[p].dpi.raw, fixture.image('dpi', p));
    assert.deepEqual(snapshot.profiles[p].keys.raw, fixture.image('keys', p));
  }
  assert.deepEqual(fixture.events.map(event => event.method), Array.from({ length: 40 }, () => ['send', 'receive']).flat());
  assert.ok(fixture.sent.every(({ ticket, payload }) => typeof ticket.requestToken === 'symbol' && payload[0] >= 128));
  session.close();
});
test('verification rereads all raw data and invalidates the prior revision', async () => {
  const { fixture, session } = setup();
  const first = await session.refresh();
  first.parameters.raw.fill(0);
  first.profiles[7].dpi.raw.fill(0);
  first.profiles[6].keys.records[15].fill(0);
  const second = await session.verifyUnchanged(first);
  assert.equal(fixture.received.length, 80);
  assert.notEqual(first.revision, second.revision);
  assert.deepEqual(second.parameters.raw, fixture.image('parameters'));
  await assert.rejects(session.verifyUnchanged(first), code('FOREIGN_OR_STALE_SNAPSHOT'));
  assert.equal(fixture.received.length, 80);
  session.close();
});
for (const [kind, profile, byte] of [['parameters', undefined, 63], ['dpi', 7, 6], ['keys', 4, 60], ['identity', undefined, 6]])
  test(`fresh baseline detects external ${kind} byte ${byte}`, async () => {
    const { fixture, session } = setup();
    const snapshot = await session.refresh();
    fixture.image(kind, profile)[byte] ^= 0x40;
    await assert.rejects(session.verifyUnchanged(snapshot), code('EXTERNAL_CHANGE'));
    assert.equal(fixture.received.length, 80);
    assert.equal(session.closed, true);
  });
test('a mutation between complete sweeps prevents publication', async () => {
  const { fixture, session } = setup();
  fixture.hooks.beforeReceive = () => { if (fixture.received.length === 21) fixture.image('dpi', 2)[5] ^= 1; };
  await assert.rejects(session.refresh(), code('UNSTABLE_SNAPSHOT'));
  assert.equal(session.closed, true);
});
test('current profile consistency is checked independently', async () => {
  const { fixture, session } = setup();
  fixture.image('profile')[1] = 2;
  await assert.rejects(session.refresh(), code('PROFILE_MISMATCH'));
});
test('current report rate consistency compares raw encodings', async () => {
  const { fixture, session } = setup();
  fixture.image('report-rate')[1] = 1;
  await assert.rejects(session.refresh(), code('RATE_MISMATCH'));
});
test('unknown but matching rate bytes remain unknown', async () => {
  const { fixture, session } = setup();
  fixture.image('parameters')[15] = 238;
  fixture.image('report-rate')[1] = 238;
  const snapshot = await session.refresh();
  assert.equal(snapshot.reportRate.value.hz, null);
  session.close();
});
test('unproven DPI and parameter header bytes are preserved as opaque data', async () => {
  const { fixture, session } = setup();
  fixture.image('parameters')[0] = 19;
  fixture.image('dpi', 0)[0] = 34;
  fixture.image('dpi', 0)[1] = 255;
  const snapshot = await session.refresh();
  assert.equal(snapshot.parameters.raw[0], 19);
  assert.equal(snapshot.profiles[0].dpi.headerProfileByte, 255);
  session.close();
});

for (const [field, replacement] of [['requestToken', Symbol('foreign')], ['sequence', 999], ['connectionEpoch', 'foreign'],
  ['command', 0], ['kind', 'keys'], ['profile', 7], ['reportId', 8]])
  test(`synthetic response association rejects wrong ${field}`, async () => {
    const { fixture, session } = setup();
    fixture.hooks.afterReceive = ({ reply }) => ({ ...reply, ticket: { ...reply.ticket, [field]: replacement } });
    await assert.rejects(session.refresh(), code('RESPONSE_ASSOCIATION'));
    assert.equal(session.closed, true);
    assert.equal(fixture.sent.length, 1);
  });
for (const origin of ['ack', 'cache', 'request-echo', undefined]) test(`reject ${String(origin)} response provenance`, async () => {
  const { fixture, session } = setup();
  fixture.hooks.afterReceive = ({ reply }) => ({ ...reply, origin });
  await assert.rejects(session.refresh(), code('UNQUALIFIED_RESPONSE'));
});
test('an echoed read request cannot become a snapshot', async () => {
  const { fixture, session } = setup();
  fixture.hooks.afterReceive = ({ reply }) => ({ ...reply, data: fixture.sent.at(-1).payload.slice() });
  await assert.rejects(session.refresh(), code('REQUEST_ECHO'));
});
test('short response closes the session', async () => {
  const { fixture, session } = setup();
  fixture.hooks.afterReceive = ({ reply }) => ({ ...reply, data: reply.data.slice(0, 63) });
  await assert.rejects(session.refresh(), code('WRONG_LENGTH'));
});
test('identity command mismatch is rejected on the actual image byte', async () => {
  const { fixture, session } = setup();
  fixture.image('identity')[0] = 142;
  await assert.rejects(session.refresh(), code('WRONG_IDENTITY_COMMAND'));
});
test('incorrect internal ID is rejected', async () => {
  const { fixture, session } = setup();
  fixture.image('identity')[1] ^= 1;
  await assert.rejects(session.refresh(), code('WRONG_INTERNAL_ID'));
});
test('unknown and zero firmware never grant write admission', async () => {
  const { session } = setup({ firmware: 0 });
  const snapshot = await session.refresh();
  assert.equal(snapshot.identity.firmwareAvailable, false);
  assert.equal(snapshot.identity.firmwareCompatibility, 'unverified');
  assert.throws(() => session.writeSettings({ dpi: 800 }), code('WRITES_DISABLED'));
  session.close();
});
test('prefixed feature responses are explicitly normalized', async () => {
  const { fixture, session } = setup({ identity: { reportId: 7, responseFormat: 'prefixed-report' } });
  const snapshot = await session.refresh();
  assert.equal(snapshot.identity.internalId, 4090);
  assert.equal(fixture.received.length, 40);
  session.close();
});
test('wrong report prefix is rejected independently of the ticket', async () => {
  const { fixture, session } = setup({ identity: { reportId: 7, responseFormat: 'prefixed-report' } });
  fixture.hooks.afterReceive = ({ reply }) => { reply.data[0] = 8; return reply; };
  await assert.rejects(session.refresh(), code('WRONG_REPORT_ID'));
});

for (const [field, value, expected] of [
  ['kind', 'real-hid', 'SYNTHETIC_ONLY'], ['family', 'other-brand', 'WRONG_FAMILY'],
  ['sourceSha256', 'unknown', 'WRONG_FAMILY'], ['connection', '24g', 'UNQUALIFIED_CONNECTION'],
  ['connection', 'bt', 'UNQUALIFIED_CONNECTION'], ['endpointId', '', 'INVALID_ENDPOINT'],
  ['connectionEpoch', '', 'INVALID_ENDPOINT'], ['vendorId', -1, 'INVALID_VENDOR_ID'],
  ['productId', 65536, 'INVALID_PRODUCT_ID'], ['expectedInternalId', 0xffffffff, 'INVALID_INTERNAL_ID'],
  ['reportId', 256, 'WRONG_REPORT_ID'], ['reportCount', 63, 'WRONG_REPORT_COUNT'],
  ['responseFormat', 'auto', 'WRONG_REPORT_FORMAT'],
]) test(`constructor rejects ${field}=${String(value)}`, () => {
  const fixture = new HavitV323MemoryFixture({ identity: { [field]: value } });
  assert.throws(() => new HavitV323ReadOnlySession(fixture), code(expected));
  assert.equal(fixture.sent.length, 0);
});
test('timeout option is finite and positive', () => {
  for (const timeoutMs of [0, -1, NaN, Infinity, 60001])
    assert.throws(() => new HavitV323ReadOnlySession(new HavitV323MemoryFixture(), { timeoutMs }), code('INVALID_TIMEOUT'));
});
test('a transport cannot be rebound after closure', () => {
  const { fixture, session } = setup();
  session.close();
  assert.throws(() => new HavitV323ReadOnlySession(fixture), code('TRANSPORT_ALREADY_BOUND'));
});
test('separate wrappers cannot reuse the same endpoint epoch', () => {
  const { fixture, session } = setup();
  const other = new HavitV323MemoryFixture({ identity: fixture.describe() });
  assert.throws(() => new HavitV323ReadOnlySession(other), code('TRANSPORT_ALREADY_BOUND'));
  session.close();
});
test('snapshot tokens do not cross independent instances', async () => {
  const first = setup(), second = setup();
  const snapshot = await first.session.refresh();
  await second.session.refresh();
  await assert.rejects(second.session.verifyUnchanged(snapshot), code('FOREIGN_OR_STALE_SNAPSHOT'));
  assert.equal(second.fixture.received.length, 40);
  first.session.close(); second.session.close();
});
test('concurrent refresh calls are serialized as complete transactions', async () => {
  const { fixture, session } = setup();
  const [first, second] = await Promise.all([session.refresh(), session.refresh()]);
  assert.equal(fixture.received.length, 80);
  assert.equal(fixture.maxActive, 1);
  assert.deepEqual(fixture.received.map(ticket => ticket.sequence), Array.from({ length: 80 }, (_, index) => index + 1));
  await assert.rejects(session.verifyUnchanged(first), code('FOREIGN_OR_STALE_SNAPSHOT'));
  await session.verifyUnchanged(second);
  session.close();
});
test('refresh always rereads instead of returning a cached snapshot', async () => {
  const { fixture, session } = setup();
  const first = await session.refresh();
  fixture.image('keys', 0)[60] ^= 1;
  const second = await session.refresh();
  assert.notDeepEqual(first.profiles[0].keys.raw, second.profiles[0].keys.raw);
  assert.equal(fixture.received.length, 80);
  session.close();
});
test('queued verification cannot use a revision replaced by refresh', async () => {
  const { fixture, session } = setup();
  const first = await session.refresh();
  const refresh = session.refresh();
  const verify = session.verifyUnchanged(first);
  await refresh;
  await assert.rejects(verify, code('FOREIGN_OR_STALE_SNAPSHOT'));
  assert.equal(fixture.received.length, 80);
  session.close();
});

test('send timeout closes the session and never advances to receive', async () => {
  const { fixture, session } = setup(undefined, { timeoutMs: 15 });
  const gate = deferred();
  fixture.hooks.beforeSend = () => gate.promise;
  await assert.rejects(session.refresh(), code('TIMEOUT'));
  assert.equal(session.closed, true);
  assert.equal(fixture.received.length, 0);
  gate.resolve();
  await idle(fixture);
  await assert.rejects(session.refresh(), code('CLOSED'));
  assert.equal(fixture.sent.length, 1);
});
test('receive timeout rejects queued reads and ignores a late response', async () => {
  const { fixture, session } = setup(undefined, { timeoutMs: 15 });
  const gate = deferred();
  fixture.hooks.beforeReceive = () => gate.promise;
  const first = session.refresh(), second = session.refresh();
  const results = await Promise.allSettled([first, second]);
  assert.equal(results[0].reason.code, 'TIMEOUT');
  assert.equal(results[1].reason.code, 'CLOSED');
  gate.resolve();
  await idle(fixture);
  assert.equal(fixture.received.length, 1);
});
test('explicit close rejects an in-flight read before late completion', async () => {
  const { fixture, session } = setup();
  const entered = deferred(), gate = deferred();
  fixture.hooks.beforeReceive = () => { entered.resolve(); return gate.promise; };
  const work = session.refresh();
  await entered.promise;
  session.close();
  await assert.rejects(work, code('CLOSED'));
  gate.resolve();
  await idle(fixture);
  assert.equal(fixture.sent.length, 1);
});
test('close at the final GET prevents publication', async () => {
  const { fixture, session } = setup();
  fixture.hooks.afterReceive = ({ reply }) => { if (fixture.received.length === 40) session.close(); return reply; };
  await assert.rejects(session.refresh(), code('CLOSED'));
  assert.equal(fixture.received.length, 40);
});
test('endpoint replacement during the final GET prevents publication', async () => {
  const { fixture, session } = setup();
  fixture.hooks.afterReceive = ({ reply }) => { if (fixture.received.length === 40) fixture.descriptor.endpointId += '-changed'; return reply; };
  await assert.rejects(session.refresh(), code('IDENTITY_CHANGED'));
});
test('connection epoch change is terminal even with matching image data', async () => {
  const { fixture, session } = setup();
  fixture.hooks.afterReceive = ({ reply }) => { fixture.descriptor.connectionEpoch += '-changed'; return reply; };
  await assert.rejects(session.refresh(), code('IDENTITY_CHANGED'));
  assert.equal(fixture.sent.length, 1);
});
test('closed session performs no I/O', async () => {
  const { fixture, session } = setup();
  session.close();
  await assert.rejects(session.refresh(), code('CLOSED'));
  assert.equal(fixture.sent.length, 0);
});
test('all configuration changes are rejected without I/O', () => {
  const { fixture, session } = setup();
  for (const change of [{ dpi: 800 }, { reportRate: 1000 }, { keys: [] }, { reset: true }, undefined])
    assert.throws(() => session.writeSettings(change), code('WRITES_DISABLED'));
  assert.equal(fixture.sent.length, 0);
  assert.equal(HAVIT_V323_SOURCE.registered, false);
  session.close();
});
