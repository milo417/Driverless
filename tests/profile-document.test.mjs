import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

// Pure module tests with fake destination states and spy sessions. They prove
// parsing, preview verdicts and staging into drafts; no device or browser is used.
const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({ root, configFile: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false } });
after(() => vite.close());
const profile = await vite.ssrLoadModule('/lib/device-app/profile-document.ts');
const { createDpiDraftStore, dpiScalarSource, dpiDraftKey, projectDpiDraft } = await vite.ssrLoadModule('/lib/protocols/dpi-drafts.ts');
const { settingDraftScope } = await vite.ssrLoadModule('/lib/protocols/setting-drafts.ts');
const { exportProfile, parseProfile, previewProfile, stageProfile, IMPORTED_POLLING_KEY } = profile;

const scalarState = (overrides = {}) => ({
  adapterId: 'scalar-fixture', model: 'Scalar Mouse', protocolVersion: 'fixture', hardwareVerified: false, writeMode: 'experimental-device', connection: 'wired',
  dpi: { current: 800, min: 100, max: 26000, step: 100, axes: 'xy' },
  pollingRate: { current: 1000, options: [125, 500, 1000] },
  telemetry: { dpiX: 800, dpiY: 800, pollingRateHz: 1000, firmware: '1.2.3' },
  ...overrides,
});
const target = { kind: 'stored-bank', sessionId: 'native-session', deviceId: 'dev', linkId: 'link', profileId: 'p1', bankId: 'b1' };
const offer = (id, slotId, axes, domain, availability = { kind: 'ready' }) => ({ kind: 'editSlot', id, target, expected: { config: 'c1', capability: 'k1' }, rule: { slotId, axes, domain }, availability });
const nativeState = (overrides = {}) => ({
  adapterId: 'native-fixture', model: 'Native Mouse', protocolVersion: 'fixture', hardwareVerified: false, writeMode: 'experimental-device', connection: 'receiver',
  pollingRate: { current: 1000, options: [500, 1000, 2000] },
  dpiControl: {
    observed: { target, activeSlotId: 's1', enabledSlots: [{ id: 's1', stage: 1, x: 400, y: 400 }, { id: 's2', stage: 2, x: 800 }, { id: 's3', stage: 3, x: 1600 }] },
    operations: [
      offer('op1', 's1', 'linked-xy', { kind: 'grid', min: 100, max: 26000, step: 100, origin: 100 }),
      offer('op2', 's2', 'x-only', { kind: 'values', values: [400, 800, 1600, 3200] }),
      offer('op3', 's3', 'x-only', { kind: 'values', values: [400, 800, 1600] }, { kind: 'blocked', reason: 'Firmware unknown.' }),
    ],
  },
  telemetry: { pollingRateHz: 1000, firmware: '7' },
  ...overrides,
});

function spySession() {
  const calls = [];
  const record = name => () => { calls.push(name); return Promise.reject(new Error(`unexpected ${name}`)); };
  return { calls, session: { setDpi: record('setDpi'), setPollingRate: record('setPollingRate'), setActiveDpiStage: record('setActiveDpiStage'), setDpiStage: record('setDpiStage'), cancel: record('cancel'),
    dpiOperations: { describe: () => { calls.push('describe'); return nativeState().dpiControl; }, execute: record('execute') } } };
}
function destination(state, extra = {}) {
  const spy = spySession();
  return { spy, dest: { state, sessionId: 'session-A', fresh: true, session: spy.session, vendorId: 0x1209, productId: 0x8001, dpiDrafts: createDpiDraftStore().getSnapshot(), settingDrafts: new Map(), ...extra } };
}
const doc = (settings, source = {}) => ({ schema: 'driverless-profile', version: 1,
  source: { adapterId: 'scalar-fixture', model: 'Scalar Mouse', vendorId: 0x1209, productId: 0x8001, connection: 'wired', firmware: '1.2.3', exportedAt: '2026-10-21T00:00:00.000Z', build: null, ...source },
  settings });
const verdicts = preview => Object.fromEntries(preview.fields.map(field => [field.id, field.verdict]));

test('export carries only last-read values with a strict, round-trippable shape', () => {
  const exported = exportProfile(scalarState(), { vendorId: 0x1209, productId: 0x8001, now: new Date('2026-10-21T12:00:00Z') });
  assert.deepEqual(exported.settings, { dpi: { x: 800, y: 800 }, pollingRate: 1000 });
  assert.deepEqual(Object.keys(exported), ['schema', 'version', 'source', 'settings']);
  assert.deepEqual(Object.keys(exported.source), ['adapterId', 'model', 'vendorId', 'productId', 'connection', 'firmware', 'exportedAt', 'build']);
  assert.equal(exported.source.build, null);
  const text = JSON.stringify(exported);
  assert.doesNotMatch(text, /writeMode|hardwareVerified|sessionId|operationId|expected|confirm|scope|binding|options|min|max/);
  const parsed = parseProfile(text);
  assert.equal(parsed.ok, true); assert.deepEqual(parsed.document, exported);
});

test('native export carries registered stored slots with one-based stages, never a scalar DPI or blocked-free assumptions', () => {
  const exported = exportProfile(nativeState(), { vendorId: 0x1209, productId: 0x8001 });
  // Slot 3 has an offer (blocked) and is still an observed value; export does not decide writability.
  assert.deepEqual(exported.settings, { pollingRate: 1000, dpiSlots: [{ stage: 1, x: 400, y: 400 }, { stage: 2, x: 800 }, { stage: 3, x: 1600 }] });
  assert.equal(exported.settings.dpi, undefined);
  assert.equal(exportProfile({ ...scalarState(), dpi: undefined, pollingRate: undefined }, { vendorId: 1, productId: 2 }), null, 'nothing exportable');
});

test('strict parsing rejects authority, unknown, prototype and command-bearing keys without touching prototypes', () => {
  const base = doc({ dpi: { x: 1200 }, pollingRate: 500 });
  const reject = (mutate, code) => {
    const value = structuredClone(base); mutate(value);
    const result = parseProfile(JSON.stringify(value));
    assert.equal(result.ok, false, JSON.stringify(value)); if (code) assert.equal(result.error.code, code);
  };
  for (const key of ['writeMode', 'hardwareVerified', 'sessionId', 'capabilities', 'consent', 'confirm']) reject(value => { value[key] = true; }, 'unknown-field');
  for (const key of ['activeDpiStage', 'buttons', 'macros', 'keyboard', 'dpiTable', 'options', 'expected', 'operationId', 'scope', 'binding', 'target']) reject(value => { value.settings[key] = 1; }, 'unknown-field');
  for (const key of ['writeMode', 'revision', 'sessionId', 'hardwareVerified']) reject(value => { value.source[key] = 'x'; }, 'unknown-field');
  reject(value => { value.settings.dpiSlots = [{ stage: 1, x: 400, operationId: 'op1' }]; }, 'unknown-field');
  for (const raw of ['{"__proto__":{"polluted":1},"schema":"driverless-profile","version":1}', '{"schema":"driverless-profile","version":1,"constructor":{"prototype":{"polluted":1}}}']) {
    const result = parseProfile(raw.replace('"version":1', '"version":1,"source":{},"settings":{}'));
    assert.equal(result.ok, false);
  }
  const proto = JSON.stringify(base).replace('"settings":{', '"settings":{"__proto__":{"polluted":1},');
  assert.equal(parseProfile(proto).ok, false);
  assert.equal({}.polluted, undefined, 'no prototype pollution');
  reject(value => { value.schema = 'openmouse'; }, 'wrong-schema');
  reject(value => { value.version = 2; }, 'wrong-version');
  reject(value => { value.settings = {}; }, 'empty');
  reject(value => { value.settings.dpi.x = 800.5; }, 'invalid-value');
  reject(value => { value.settings.pollingRate = -1; }, 'invalid-value');
  reject(value => { value.settings.dpiSlots = [{ stage: 0, x: 400 }]; }, 'invalid-value');
  reject(value => { value.settings.dpiSlots = [{ stage: 1, x: 400 }, { stage: 1, x: 800 }]; }, 'duplicate-stage');
  reject(value => { value.settings.dpiSlots = Array.from({ length: 33 }, (_, i) => ({ stage: (i % 32) + 1, x: 400 })); }, 'too-many-slots');
  reject(value => { delete value.source.firmware; }, 'missing-field');
  assert.equal(parseProfile(JSON.stringify(base).replace('"x":1200', '"x":1e999')).ok, false, 'non-finite numbers are rejected');
  assert.deepEqual(parseProfile('not json').error, { code: 'not-json' });
  assert.deepEqual(parseProfile('[]').error, { code: 'invalid-value', path: '' });
  assert.deepEqual(parseProfile(' '.repeat(64 * 1024 + 1)).error, { code: 'too-large' });
});

test('the 64 KiB parser boundary counts UTF-8 bytes, including Unicode model names', () => {
  const raw = JSON.stringify(doc({ dpi: { x: 1200 } }, { model: '中'.repeat(200) }));
  const exact = raw + ' '.repeat(profile.PROFILE_MAX_BYTES - Buffer.byteLength(raw));
  assert.equal(Buffer.byteLength(exact), profile.PROFILE_MAX_BYTES);
  assert.equal(parseProfile(exact).ok, true);
  assert.deepEqual(parseProfile(exact + ' ').error, { code: 'too-large' });
});

test('scalar preview uses the destination validators and keeps unchanged separate', () => {
  const { dest } = destination(scalarState());
  assert.deepEqual(verdicts(previewProfile(doc({ dpi: { x: 1200 }, pollingRate: 500 }), dest)), { dpi: 'applicable', pollingRate: 'applicable' });
  assert.deepEqual(verdicts(previewProfile(doc({ dpi: { x: 1250 }, pollingRate: 750 }), dest)), { dpi: 'out-of-range', pollingRate: 'out-of-range' }, 'step and option sets come from the device');
  assert.deepEqual(verdicts(previewProfile(doc({ dpi: { x: 800 }, pollingRate: 1000 }), dest)), { dpi: 'unchanged', pollingRate: 'unchanged' });
  assert.deepEqual(verdicts(previewProfile(doc({ dpiSlots: [{ stage: 1, x: 800 }] }), dest)), { 'dpiSlot:1': 'unavailable' }, 'no legacy fallback for stored slots');
});

test('axes: linked X/Y and X-only destinations never drop or coerce an imported Y', () => {
  const linked = destination(scalarState()).dest;
  assert.equal(verdicts(previewProfile(doc({ dpi: { x: 1200, y: 1300 } }), linked)).dpi, 'incompatible-axes');
  assert.equal(verdicts(previewProfile(doc({ dpi: { x: 1200, y: 1200 } }), linked)).dpi, 'applicable');
  const xOnly = destination(scalarState({ dpi: { current: 800, min: 100, max: 26000, step: 100, axes: 'x' }, telemetry: { dpiX: 800, dpiY: 900 } })).dest;
  assert.equal(verdicts(previewProfile(doc({ dpi: { x: 1200, y: 1200 } }), xOnly)).dpi, 'incompatible-axes', 'x-only would drop Y');
  assert.equal(verdicts(previewProfile(doc({ dpi: { x: 1200, y: 900 } }), xOnly)).dpi, 'applicable', 'Y equal to the kept value is fine');
  const native = destination(nativeState()).dest;
  const nativeDoc = settings => doc(settings, { adapterId: 'native-fixture', connection: 'receiver' });
  assert.equal(verdicts(previewProfile(nativeDoc({ dpiSlots: [{ stage: 1, x: 800, y: 900 }] }), native))['dpiSlot:1'], 'incompatible-axes');
  assert.equal(verdicts(previewProfile(nativeDoc({ dpiSlots: [{ stage: 2, x: 1600, y: 1600 }] }), native))['dpiSlot:2'], 'incompatible-axes', 'slot 2 has no Y to keep');
});

test('native slot preview uses the registered offers: domain, blocked, absent and ambiguous stages', () => {
  const { dest } = destination(nativeState());
  const nativeDoc = settings => doc(settings, { adapterId: 'native-fixture', connection: 'receiver', firmware: '7' });
  const result = previewProfile(nativeDoc({ dpi: { x: 800 }, dpiSlots: [{ stage: 1, x: 1600 }, { stage: 2, x: 1200 }, { stage: 3, x: 800 }, { stage: 4, x: 800 }] }), dest);
  assert.deepEqual(verdicts(result), { dpi: 'unavailable', 'dpiSlot:1': 'applicable', 'dpiSlot:2': 'out-of-range', 'dpiSlot:3': 'unavailable', 'dpiSlot:4': 'unavailable' });
  assert.equal(verdicts(previewProfile(nativeDoc({ dpiSlots: [{ stage: 2, x: 800 }] }), dest))['dpiSlot:2'], 'unchanged');
  const ambiguous = nativeState();
  ambiguous.dpiControl.observed.enabledSlots.push({ id: 's4', stage: 1, x: 400 });
  ambiguous.dpiControl.operations.push(offer('op4', 's4', 'linked-xy', { kind: 'grid', min: 100, max: 26000, step: 100, origin: 100 }));
  assert.equal(verdicts(previewProfile(nativeDoc({ dpiSlots: [{ stage: 1, x: 1600 }] }), destination(ambiguous).dest))['dpiSlot:1'], 'unavailable', 'duplicate stage matches are never resolved by picking one');
  assert.equal(result.firmware, 'same'); assert.equal(result.endpoint, 'same');
  const otherEndpoint = previewProfile(doc({ dpiSlots: [{ stage: 1, x: 1600 }] }, { adapterId: 'native-fixture', connection: 'receiver', productId: 0x8002 }), dest);
  assert.equal(otherEndpoint.endpoint, 'different', 'another product ID is shown as a different endpoint');
  assert.equal(verdicts(otherEndpoint)['dpiSlot:1'], 'applicable', 'an endpoint difference asks for review; the destination still decides the value');
});

test('blocks: adapter mismatch, stale destination and read-only; missing setters are unavailable', () => {
  const stale = destination(scalarState(), { fresh: false }).dest;
  assert.equal(previewProfile(doc({ pollingRate: 500 }), stale).block, 'not-fresh');
  const other = destination(scalarState()).dest;
  assert.equal(previewProfile(doc({ pollingRate: 500 }, { adapterId: 'another-adapter' }), other).block, 'adapter-mismatch');
  const readOnly = destination(scalarState({ writeMode: 'read-only' })).dest;
  const ro = previewProfile(doc({ dpi: { x: 1200 }, pollingRate: 500 }), readOnly);
  assert.equal(ro.block, 'read-only'); assert.deepEqual(verdicts(ro), { dpi: 'unavailable', pollingRate: 'unavailable' });
  const noSetter = destination(scalarState()).dest; noSetter.session = { setDpi() {} };
  assert.equal(verdicts(previewProfile(doc({ pollingRate: 500 }), noSetter)).pollingRate, 'unavailable');
  const firmwareUnknown = previewProfile(doc({ pollingRate: 500 }, { firmware: null }), other);
  assert.equal(firmwareUnknown.firmware, 'unknown'); assert.equal(firmwareUnknown.endpoint, 'same');
  assert.equal(previewProfile(doc({ pollingRate: 500 }, { firmware: '9.9' }), other).firmware, 'different');
});

test('staging writes only selected applicable fields into drafts, with zero session calls', () => {
  const state = scalarState(), store = createDpiDraftStore(), { spy, dest } = destination(state);
  const document = doc({ dpi: { x: 1200 }, pollingRate: 500 });
  const result = stageProfile(document, dest, [{ id: 'pollingRate', replace: false }], store);
  assert.deepEqual(result.staged.map(field => field.id), ['pollingRate']);
  assert.deepEqual(result.skipped, [{ id: 'dpi', reason: 'not-selected' }]);
  assert.deepEqual(store.getSnapshot().cells, {}, 'the unselected DPI field is untouched');
  const polling = dest.settingDrafts.get(IMPORTED_POLLING_KEY);
  assert.equal(polling.value, 500); assert.equal(polling.scope, settingDraftScope(state, 'session-A'), 'scope comes from the destination');
  assert.equal(verdicts(previewProfile(document, dest)).pollingRate, 'already-staged');
  stageProfile(document, dest, [{ id: 'dpi', replace: false }], store);
  assert.equal(projectDpiDraft(store.getSnapshot(), dpiScalarSource(state, 'session-A')).raw, '1200');
  assert.deepEqual(spy.calls, [], 'preview and staging never call the session');
});

test('existing dirty drafts, including intermediate text, survive unless that one field is explicitly replaced', () => {
  const state = scalarState(), store = createDpiDraftStore(), { spy, dest } = destination(state);
  const source = dpiScalarSource(state, 'session-A');
  store.dispatch({ type: 'edit', source, raw: '' });
  dest.settingDrafts.set(IMPORTED_POLLING_KEY, { scope: 'old-session-scope', baseline: '1000', value: 125 });
  const document = doc({ dpi: { x: 1200 }, pollingRate: 500 });
  assert.deepEqual(verdicts(previewProfile(document, { ...dest, dpiDrafts: store.getSnapshot() })), { dpi: 'draft-exists', pollingRate: 'draft-exists' });
  const kept = stageProfile(document, dest, [{ id: 'dpi', replace: false }, { id: 'pollingRate', replace: false }], store);
  assert.deepEqual(kept.staged, []);
  assert.equal(store.getSnapshot().cells[dpiDraftKey(source)].raw, '', 'the intermediate raw text is kept');
  assert.equal(dest.settingDrafts.get(IMPORTED_POLLING_KEY).scope, 'old-session-scope', 'the old draft keeps its scope; no automatic review');
  const replaced = stageProfile(document, dest, [{ id: 'pollingRate', replace: true }], store);
  assert.deepEqual(replaced.staged.map(field => field.id), ['pollingRate']);
  assert.equal(dest.settingDrafts.get(IMPORTED_POLLING_KEY).value, 500);
  assert.equal(store.getSnapshot().cells[dpiDraftKey(source)].raw, '', 'replacing polling does not touch the DPI draft');
  assert.deepEqual(spy.calls, []);
});

test('staging re-checks the destination: a stale or mismatched destination stages nothing', () => {
  const store = createDpiDraftStore();
  const stale = destination(scalarState(), { fresh: false });
  const result = stageProfile(doc({ dpi: { x: 1200 }, pollingRate: 500 }), stale.dest, [{ id: 'dpi', replace: false }, { id: 'pollingRate', replace: false }], store);
  assert.deepEqual(result.staged, []); assert.deepEqual(result.skipped.map(entry => entry.reason), ['blocked', 'blocked']);
  assert.deepEqual(store.getSnapshot().cells, {}); assert.equal(stale.dest.settingDrafts.size, 0);
});
