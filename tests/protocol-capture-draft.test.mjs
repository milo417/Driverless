import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createCaptureDraftStore,
  CAPTURE_DRAFT_KEY,
  CAPTURE_DRAFT_MAX_BYTES
} from '../lib/protocol-capture-draft.mjs';
import { createProtocolRecorder } from '../lib/protocol-capture.mjs';
import { captureSchema } from '../shared/protocol-capture-schema.mjs';

const fixture = (extra = {}) => ({
  format: 'driverless-hid-capture',
  version: 1,
  captureId: '11111111-1111-4111-8111-111111111111',
  startedAt: '2026-09-08T08:00:00.000Z',
  sourceOrigin: 'https://synthetic.test',
  device: {
    vendorId: 0x373e,
    productId: 0x006a,
    collections: [
      {
        path: '0',
        usagePage: 0xffff,
        usage: 0,
        input: [],
        output: [],
        feature: [{ id: 0, items: [{ size: 8, count: 64 }] }]
      }
    ]
  },
  stopReason: 'manual',
  frames: [
    {
      sequence: 0,
      elapsedMs: 1,
      operation: 'sendFeatureReport',
      reportId: 0,
      label: 'Synthetic settings',
      status: 'ok',
      hex: '000002'
    }
  ],
  ...extra
});
function storage() {
  const entries = new Map();
  let writes = 0;
  return {
    entries,
    get writes() {
      return writes;
    },
    getItem: key => entries.get(key) ?? null,
    setItem(key, value) {
      writes++;
      entries.set(key, value);
    },
    removeItem: key => entries.delete(key)
  };
}

test('a user recording checkpoint restores a stopped copy with neither consent nor active recording', () => {
  const memory = storage(),
    store = createCaptureDraftStore(() => memory),
    original = fixture({ stopReason: 'active' });
  const saved = store.save(original, 'checkpoint');
  assert.equal(saved.error, null);
  assert.equal(original.stopReason, 'active');
  const nextPage = createCaptureDraftStore(() => memory).load();
  assert.equal(nextPage.active, false);
  assert.equal(nextPage.consent, false);
  assert.equal(nextPage.draft.capture.stopReason, 'manual');
  assert.equal(nextPage.draft.reason, 'checkpoint');
  assert.equal(captureSchema.safeParse(nextPage.draft.capture).success, true);
  const persisted = JSON.parse(memory.getItem(CAPTURE_DRAFT_KEY));
  assert.deepEqual(Object.keys(persisted).sort(), ['capture', 'reason', 'savedAt', 'version']);
  assert.equal(memory.writes, 1); // Loading cannot start a new checkpoint or recorder.
});

test('manual and automatic stop reasons remain valid protocol capture data', () => {
  for (const stopReason of ['manual', 'timeout', 'disconnect', 'limit']) {
    const memory = storage(),
      store = createCaptureDraftStore(() => memory);
    assert.equal(
      store.save(fixture({ stopReason }), stopReason === 'manual' ? 'manual' : 'automatic').error,
      null
    );
    assert.equal(store.load().draft.capture.stopReason, stopReason);
  }
});

test('navigation stops the selected recorder and saves only observed synthetic IO', async () => {
  let calls = 0;
  const report = { reportId: 0, items: [{ reportSize: 8, reportCount: 64 }] };
  const device = Object.assign(new EventTarget(), {
    vendorId: 0x373e,
    productId: 0x006a,
    collections: [
      {
        usagePage: 0xffff,
        usage: 0,
        inputReports: [],
        outputReports: [],
        featureReports: [report],
        children: []
      }
    ],
    sendFeatureReport() {
      calls++;
      return Promise.resolve();
    }
  });
  const original = device.sendFeatureReport;
  const recorder = createProtocolRecorder(device, { sourceOrigin: 'https://synthetic.test' });
  await device.sendFeatureReport(0, Uint8Array.of(0, 0, 2));
  await Promise.resolve();
  recorder.stop();
  const memory = storage(),
    store = createCaptureDraftStore(() => memory);
  assert.equal(store.save(recorder.snapshot(), 'navigation').error, null);
  const loaded = store.load();
  assert.equal(loaded.draft.reason, 'navigation');
  assert.equal(loaded.draft.capture.stopReason, 'manual');
  assert.equal(loaded.draft.capture.frames.length, 1);
  assert.equal(loaded.draft.capture.frames[0].hex, '000002');
  assert.equal(calls, 1);
  assert.equal(device.sendFeatureReport, original);
  assert.equal(recorder.active, false);
  assert.equal(loaded.active, false);
  assert.equal(loaded.consent, false);
});

test('starting another user capture replaces the imported draft, leaving only one entry', () => {
  const memory = storage(),
    store = createCaptureDraftStore(() => memory);
  store.save(fixture(), 'import');
  const next = fixture({
    captureId: '22222222-2222-4222-8222-222222222222',
    stopReason: 'active',
    frames: []
  });
  store.save(next, 'checkpoint');
  assert.equal(memory.entries.size, 1);
  assert.equal(store.load().draft.capture.captureId, next.captureId);
  assert.equal(store.load().draft.capture.frames.length, 0);
});

test('clear removes only this draft and cannot resurrect a cached checkpoint', () => {
  const memory = storage(),
    store = createCaptureDraftStore(() => memory),
    value = fixture({ stopReason: 'active' });
  memory.setItem('unrelated-tab-data', 'keep');
  store.save(value, 'checkpoint');
  assert.equal(store.clear().error, null);
  assert.equal(store.load().draft, null);
  assert.equal(memory.getItem('unrelated-tab-data'), 'keep');
  store.save(value, 'checkpoint');
  assert.equal(store.load().draft.capture.frames.length, 1);
});

test('malformed, oversized, foreign-version and permission-bearing wrappers are not restored', () => {
  const valid = { version: 1, reason: 'manual', savedAt: '2026-09-08T08:00:00.000Z', capture: fixture() };
  for (const raw of [
    '{broken',
    'x'.repeat(CAPTURE_DRAFT_MAX_BYTES + 1),
    JSON.stringify({ ...valid, version: 2 }),
    JSON.stringify({ ...valid, consent: true }),
    JSON.stringify({ ...valid, active: true }),
    JSON.stringify({ ...valid, capture: fixture({ stopReason: 'active' }) }),
    JSON.stringify({ ...valid, reason: 'upload' }),
    JSON.stringify({ ...valid, capture: fixture({ sourceOrigin: 'https://synthetic.test/private' }) })
  ]) {
    const memory = storage();
    memory.setItem(CAPTURE_DRAFT_KEY, raw);
    const result = createCaptureDraftStore(() => memory).load();
    assert.equal(result.error, 'invalid');
    assert.equal(result.draft, null);
    assert.equal(result.active, false);
    assert.equal(result.consent, false);
    assert.equal(memory.getItem(CAPTURE_DRAFT_KEY), null);
  }
});

test('invalid capture contents and normal input reports never become persisted drafts', () => {
  for (const mutate of [
    value => (value.frames[0].sequence = 1),
    value =>
      (value.frames = Array.from({ length: 257 }, (_, sequence) => ({ ...value.frames[0], sequence }))),
    value => (value.device.collections[0].usagePage = 1),
    value => (value.frames[0].operation = 'inputreport'),
    value => (value.privateToken = 'must not persist')
  ]) {
    const memory = storage(),
      value = fixture();
    mutate(value);
    assert.equal(createCaptureDraftStore(() => memory).save(value).error, 'invalid');
    assert.equal(memory.writes, 0);
  }
});

test('quota failure keeps the last good draft and returns only a bounded error code', () => {
  const memory = storage(),
    store = createCaptureDraftStore(() => memory);
  store.save(fixture(), 'import');
  const before = memory.getItem(CAPTURE_DRAFT_KEY);
  memory.setItem = () => {
    throw new Error('QuotaExceededError with private browser details');
  };
  const result = store.save(fixture({ frames: [] }), 'manual');
  assert.equal(result.error, 'write');
  assert.equal(result.draft, null);
  assert.equal(memory.getItem(CAPTURE_DRAFT_KEY), before);
  assert.doesNotMatch(JSON.stringify(result), /private browser/);
});

test('denied storage getters and individual read/write/clear failures do not throw or enable consent', () => {
  const unavailable = createCaptureDraftStore(() => {
    throw new Error('Storage denied');
  });
  for (const [action, error] of [
    [() => unavailable.load(), 'read'],
    [() => unavailable.save(fixture()), 'write'],
    [() => unavailable.clear(), 'clear']
  ]) {
    const result = action();
    assert.equal(result.error, error);
    assert.equal(result.consent, false);
    assert.equal(result.active, false);
  }
  const memory = storage();
  memory.getItem = () => {
    throw new Error('Read denied');
  };
  assert.equal(createCaptureDraftStore(() => memory).load().error, 'read');
  memory.removeItem = () => {
    throw new Error('Clear denied');
  };
  assert.equal(createCaptureDraftStore(() => memory).clear().error, 'clear');
  // An invalid draft stays unavailable even when removing the corrupt entry fails.
  const corrupt = storage();
  corrupt.setItem(CAPTURE_DRAFT_KEY, 'broken');
  corrupt.removeItem = () => {
    throw new Error('Denied');
  };
  const invalid = createCaptureDraftStore(() => corrupt).load();
  assert.equal(invalid.error, 'invalid');
  assert.equal(invalid.draft, null);
});
