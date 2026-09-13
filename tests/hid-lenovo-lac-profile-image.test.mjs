import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  LENOVO_LAC_IMAGE_BINDINGS, compareLenovoLacProfileImages, copyLenovoLacProfileImage,
  decodeLenovoLacProfileImage, lenovoLacImageBinding,
} from '../lib/protocols/lenovo-lac-profile-image.ts';
import { LenovoLacProfileReviewSession } from '../lib/protocols/lenovo-lac-profile-review-session.ts';

const fixtures = JSON.parse(await readFile(new URL('./fixtures/lenovo-lac-profile-images.json', import.meta.url), 'utf8'));
const imageInput = (model = 'M300') => ({ ...fixtures[model].input, bytes: Uint8Array.from(fixtures[model].input.bytes) });
const code = (expected) => (error) => error?.code === expected;
const tick = () => new Promise((resolve) => setImmediate(resolve));
const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};

for (const model of ['M300', 'M500', 'M300S']) {
  test(`${model}: exact source binding and profile layout`, () => {
    const image = decodeLenovoLacProfileImage(imageInput(model));
    const expected = fixtures[model].expected;
    assert.equal(image.binding.model, model);
    assert.deepEqual(image.dpi.map(({ xDpi, yDpi }) => [xDpi, yDpi]), expected.dpi);
    assert.equal(image.reportRate.rawCode, expected.rateCode);
    assert.equal(image.reportRate.uiIndex, expected.rateUiIndex);
    assert.equal(image.reportRate.hertz, null);
    assert.equal(image.decodedDpiCount, expected.dpiCount);
    assert.equal(image.activeDpiIndexRaw, expected.activeIndex);
    assert.equal(image.buttonRecords.length, 10);
    assert(image.buttonRecords.every((record) => record.length === 5));
    assert.equal(image.lightingChannels.length, expected.lightingChannels);
    assert.equal(image.lightingLevelRaw, expected.lightingLevel);
    assert.equal(image.hardwareIdentityVerified, false);
    assert.equal(image.persistenceVerified, false);
    assert.equal(image.canWrite, false);
  });

  test(`${model}: every image byte survives a round trip`, () => {
    const input = imageInput(model);
    const image = decodeLenovoLacProfileImage(input);
    assert.deepEqual(copyLenovoLacProfileImage(image), input.bytes);
    assert.deepEqual(image.reservedPrefix, Array.from(input.bytes.slice(0, 2)));
    assert.deepEqual(image.nameBytes, Array.from(input.bytes.slice(2, 32)));
    assert.deepEqual(image.lockBytes, Array.from(input.bytes.slice(106, 112)));
    assert.deepEqual(image.surfaceBytes, Array.from(input.bytes.slice(112, 114)));
    assert.deepEqual(image.unusedBytes, Array.from(input.bytes.slice(114, 117)));
    for (let i = 0; i < 10; i++) assert.deepEqual(image.buttonRecords[i], Array.from(input.bytes.slice(32 + i * 5, 37 + i * 5)));
  });

  test(`${model}: truncated, extended, empty and wrong buffers fail`, () => {
    const input = imageInput(model);
    for (const bytes of [input.bytes.slice(1), new Uint8Array(input.bytes.length + 1), new Uint8Array(0)])
      assert.throws(() => decodeLenovoLacProfileImage({ ...input, bytes }), code('length'));
    assert.throws(() => decodeLenovoLacProfileImage({ ...input, bytes: [...input.bytes] }), code('bytes'));
  });

  test(`${model}: unknown rate, counts and hidden slots remain unchanged`, () => {
    const input = imageInput(model);
    input.bytes[102] = 0xa5;
    input.bytes[103] = 0xfe;
    input.bytes[105] = 0xff;
    const image = decodeLenovoLacProfileImage(input);
    assert.equal(image.reportRate.uiIndex, null);
    assert.equal(image.reportRate.rawCode, 0xa5);
    assert.equal(image.decodedDpiCount, 256);
    assert.equal(image.dpiCountWithinStorage, false);
    assert.equal(image.activeDpiIndexWithinStorage, false);
    assert.equal(image.dpi.length, 5);
    assert.equal(image.binding.visibleDpiSlots, fixtures[model].expected.visibleDpiSlots);
    assert.deepEqual(copyLenovoLacProfileImage(image), input.bytes);
  });

  test(`${model}: rate codes retain their model-specific UI index`, () => {
    const input = imageInput(model);
    const codes = model === 'M500' ? [4, 2, 0] : [8, 4, 2, 0];
    for (const [index, value] of codes.entries()) {
      input.bytes[102] = value;
      assert.equal(decodeLenovoLacProfileImage(input).reportRate.uiIndex, index);
    }
    input.bytes[102] = 1;
    assert.equal(decodeLenovoLacProfileImage(input).reportRate.uiIndex, null);
  });
}

test('M300s keeps its separate source identity despite matching M300 image length', async () => {
  const input = imageInput('M300S');
  assert.throws(() => decodeLenovoLacProfileImage({ ...input, model: 'M300' }), code('identity'));
  const a = decodeLenovoLacProfileImage(input);
  const b = decodeLenovoLacProfileImage(imageInput('M300'));
  assert.throws(() => compareLenovoLacProfileImages(a, b), code('identity'));
  const session = new LenovoLacProfileReviewSession('M300S', async () => input);
  try {
    const review = await session.reload();
    assert.equal(review.image.binding.visibleDpiSlots, 4);
    assert.equal(review.image.dpi.length, 5);
    assert.equal(review.hardwareReadVerified, false);
  } finally { session.close(); }
});

test('wrong software, plugin, UI, model and payload kind are rejected', () => {
  const input = imageInput();
  for (const patch of [{ softwareVersion: '2.0.6.06161' }, { uiSha256: '0'.repeat(64) },
    { pluginSha256: LENOVO_LAC_IMAGE_BINDINGS.M500.pluginSha256 }, { model: 'M600' }])
    assert.throws(() => decodeLenovoLacProfileImage({ ...input, ...patch }), code('identity'));
  for (const kind of ['hid-ack', 'request-echo', 'cached-request', 'hid-report', 'lac-sync-backing'])
    assert.throws(() => decodeLenovoLacProfileImage({ ...input, kind }), code('kind'));
  assert.throws(() => lenovoLacImageBinding('__proto__'), code('identity'));
});

test('subarray inputs, exported copies and decoded arrays do not alias storage', () => {
  const input = imageInput();
  const backing = new Uint8Array(input.bytes.length + 16);
  backing.set(input.bytes, 7);
  const image = decodeLenovoLacProfileImage({ ...input, bytes: backing.subarray(7, 7 + input.bytes.length) });
  backing.fill(0);
  const exported = copyLenovoLacProfileImage(image);
  exported.fill(0);
  assert.deepEqual(copyLenovoLacProfileImage(image), input.bytes);
  assert.throws(() => { image.buttonRecords[0][0] = 0; }, TypeError);
  assert.throws(() => { image.dpi[0].xDpi = 0; }, TypeError);
  assert.throws(() => { image.binding.rateCodesByUiIndex[0] = 0; }, TypeError);
});

test('shared buffers and fabricated image objects are rejected', () => {
  const input = imageInput();
  assert.throws(() => decodeLenovoLacProfileImage({ ...input,
    bytes: new Uint8Array(new SharedArrayBuffer(129)) }), code('shared-buffer'));
  assert.throws(() => copyLenovoLacProfileImage({}), code('image'));
  assert.throws(() => compareLenovoLacProfileImages({}, {}), code('image'));
});

test('byte differences include unknown data and cannot cross model boundaries', () => {
  const input = imageInput();
  const first = decodeLenovoLacProfileImage(input);
  assert.deepEqual(compareLenovoLacProfileImages(first, first), []);
  for (const index of [0, 1, 8, 32, 82, 83, 120]) input.bytes[index] ^= 0x7f;
  const second = decodeLenovoLacProfileImage(input);
  const ranges = compareLenovoLacProfileImages(first, second);
  assert.deepEqual(ranges.map(({ start, endExclusive }) => [start, endExclusive]), [[0, 2], [8, 9], [32, 33], [82, 84], [120, 121]]);
  assert.throws(() => { ranges[0].after[0] = 0; }, TypeError);
  assert.throws(() => compareLenovoLacProfileImages(first, decodeLenovoLacProfileImage(imageInput('M500'))), code('identity'));
});

test('reload calls the image reader again and reports external image changes only', async () => {
  const input = imageInput();
  let reads = 0;
  const session = new LenovoLacProfileReviewSession('M300', async () => { reads++; return input; });
  try {
    const baseline = await session.reload();
    input.bytes[0] ^= 1;
    const comparison = await session.compareWithReload(baseline);
    assert.equal(reads, 2);
    assert.equal(comparison.changed, true);
    assert.equal(comparison.persistenceVerified, false);
    assert.deepEqual(comparison.differences.map((x) => [x.start, x.endExclusive]), [[0, 1]]);
    assert.equal(comparison.review.hardwareReadVerified, false);
    assert.equal(session.cachedReview, comparison.review);
    assert.equal(session.canWrite, false);
    assert.equal('sendReport' in session, false);
    assert.equal('write' in session, false);
  } finally { session.close(); }
});

test('unchanged reload is not a persistence confirmation', async () => {
  const session = new LenovoLacProfileReviewSession('M300', async () => imageInput());
  try {
    const first = await session.reload();
    const result = await session.compareWithReload(first);
    assert.equal(result.changed, false);
    assert.equal(result.persistenceVerified, false);
    assert.equal(result.review.revision, 2);
  } finally { session.close(); }
});

test('foreign and replaced baselines fail without extra reads', async () => {
  let reads = 0;
  const reader = async () => { reads++; return imageInput(); };
  const a = new LenovoLacProfileReviewSession('M300', reader);
  const b = new LenovoLacProfileReviewSession('M300', reader);
  try {
    const first = await a.reload();
    await assert.rejects(b.compareWithReload(first), code('baseline-owner'));
    await a.reload();
    await assert.rejects(a.compareWithReload(first), code('baseline-stale'));
    assert.equal(reads, 2);
  } finally { a.close(); b.close(); }
});

test('concurrent instances serialize a shared image reader', async () => {
  const gates = [deferred(), deferred(), deferred()];
  let calls = 0;
  let active = 0;
  let maximum = 0;
  const reader = async () => {
    const index = calls++;
    maximum = Math.max(maximum, ++active);
    await gates[index].promise;
    active--;
    return imageInput();
  };
  const a = new LenovoLacProfileReviewSession('M300', reader);
  const b = new LenovoLacProfileReviewSession('M300', reader);
  const pending = [a.reload(), b.reload(), a.reload()];
  try {
    await tick(); assert.equal(calls, 1);
    for (let i = 0; i < gates.length; i++) { gates[i].resolve(); await pending[i]; }
    assert.equal(calls, 3);
    assert.equal(maximum, 1);
    assert.equal(a.cachedReview.revision, 2);
    assert.equal(b.cachedReview.revision, 1);
  } finally { gates.forEach((gate) => gate.resolve()); a.close(); b.close(); }
});

test('timeout quarantines a late reader before another instance starts', async () => {
  const gate = deferred();
  let calls = 0;
  let firstSignal;
  const reader = async ({ signal }) => {
    calls++;
    if (calls === 1) { firstSignal = signal; await gate.promise; }
    return imageInput();
  };
  const a = new LenovoLacProfileReviewSession('M300', reader);
  const b = new LenovoLacProfileReviewSession('M300', reader);
  try {
    await assert.rejects(a.reload(10), code('timeout'));
    assert.equal(firstSignal.aborted, true);
    const second = b.reload(1000);
    await tick(); assert.equal(calls, 1);
    gate.resolve();
    await second;
    assert.equal(calls, 2);
    assert.equal(a.cachedReview, null);
    assert.equal(b.cachedReview.revision, 1);
  } finally { gate.resolve(); a.close(); b.close(); }
});

test('a queued timeout never invokes the reader for that request', async () => {
  const gate = deferred();
  let calls = 0;
  const reader = async () => { calls++; if (calls === 1) await gate.promise; return imageInput(); };
  const session = new LenovoLacProfileReviewSession('M300', reader);
  const first = session.reload();
  try {
    await assert.rejects(session.reload(10), code('timeout'));
    gate.resolve(); await first; await tick();
    assert.equal(calls, 1);
    assert.equal(session.cachedReview.revision, 1);
  } finally { gate.resolve(); session.close(); }
});

test('close aborts active and queued reads and rejects late completion', async () => {
  const gate = deferred();
  let calls = 0;
  const session = new LenovoLacProfileReviewSession('M300', async () => { calls++; await gate.promise; return imageInput(); });
  const first = session.reload();
  const second = session.reload();
  const firstRejected = assert.rejects(first, code('closed'));
  const secondRejected = assert.rejects(second, code('closed'));
  await tick(); session.close(); session.close(); gate.resolve();
  await Promise.all([firstRejected, secondRejected]); await tick();
  assert.equal(calls, 1);
  assert.equal(session.cachedReview, null);
  await assert.rejects(session.reload(), code('closed'));
});

test('reader errors and wrong-model images cannot publish a review', async () => {
  let attempt = 0;
  const failure = new Error('synthetic reader failure');
  const session = new LenovoLacProfileReviewSession('M300', async () => {
    attempt++;
    if (attempt === 1) throw failure;
    if (attempt === 2) return imageInput('M500');
    return imageInput();
  });
  try {
    await assert.rejects(session.reload(), (error) => error === failure);
    await assert.rejects(session.reload(), code('identity'));
    assert.equal(session.cachedReview, null);
    assert.equal((await session.reload()).revision, 1);
  } finally { session.close(); }
});

test('invalid timeouts and reader definitions fail before any read', async () => {
  let calls = 0;
  const session = new LenovoLacProfileReviewSession('M300', async () => { calls++; return imageInput(); });
  try {
    for (const timeout of [0, -1, 1.5, NaN, Infinity, 60001])
      await assert.rejects(session.reload(timeout), code('timeout-value'));
    assert.equal(calls, 0);
    assert.throws(() => new LenovoLacProfileReviewSession('M300', null), code('reader'));
  } finally { session.close(); }
});
