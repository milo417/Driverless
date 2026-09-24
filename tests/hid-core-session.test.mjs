import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({ root, configFile: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false } });
after(() => vite.close());
const { HidSession, sessionText } = await vite.ssrLoadModule('/lib/protocols/core/session.ts');
const { DeviceError, isTransportRejection } = await vite.ssrLoadModule('/lib/protocols/core/device-error.ts');
const { groupSelectedFeatureInterfaces } = await vite.ssrLoadModule('/lib/protocols/hid-feature-group.ts');
const registry = await vite.ssrLoadModule('/lib/protocols/registry.ts');

const tick = () => new Promise(resolve => setImmediate(resolve));
const yes = { confirm: true };
const hex = bytes => Buffer.from(Uint8Array.from(bytes)).toString('hex');
const never = () => new Promise(() => {});
const unplug = device => Object.assign(new Event('disconnect'), { device });

/** A scripted HID device: every call is logged, and tests replace methods where they need a fault. */
class Device extends EventTarget {
  vendorId = 0x1209; productId = 0x0001; productName = 'Core probe'; collections = [];
  opened = false; calls = []; openGate;
  async open() { this.calls.push('open'); if (this.openGate) await this.openGate; this.opened = true; }
  async close() { this.calls.push('close'); this.opened = false; }
  async sendReport(id, data) { this.calls.push(`out ${id} ${hex(data)}`); return this.onSend?.(id, data); }
  async sendFeatureReport(id, data) { this.calls.push(`set ${id} ${hex(data)}`); }
  async receiveFeatureReport(id) { this.calls.push(`get ${id}`); return new DataView(new ArrayBuffer(8)); }
  input(reportId, bytes, device = this) {
    this.dispatchEvent(Object.assign(new Event('inputreport'), { device, reportId, data: new DataView(Uint8Array.from(bytes).buffer) }));
  }
  count(call) { return this.calls.filter(entry => entry === call).length; }
  writes() { return this.calls.filter(entry => entry.startsWith('set') || entry.startsWith('out')); }
}

const STATE = {
  adapterId: 'core-probe', model: 'Probe', protocolVersion: 'test', hardwareVerified: false, writeMode: 'experimental-device',
  dpi: { current: 800, min: 100, max: 1600, step: 100 },
  dpiStageControls: { min: 100, max: 1600, step: 100, stages: [{ stage: 1, value: 400 }, { stage: 2, value: 800 }] },
};

/** The smallest family: identity is a flag the test flips, connect opens and shows STATE. */
class Probe extends HidSession {
  identity = true;
  constructor(device, options = {}, config = {}) {
    super(device, { confirmRead: true, ...options }, { label: 'Probe', timeoutMs: 30, ...config });
  }
  identityHolds() { return this.identity; }
  connect(state = STATE) { return this.enqueue(async () => { await this.open(); return this.showState(state, { raw: [1, 2] }); }); }
  run(work) { return this.enqueue(work); }
}

async function connected(options, config) {
  const device = new Device();
  const session = new Probe(device, options, config);
  await session.connect();
  return { device, session };
}

function phases(session) {
  const seen = [];
  session.addEventListener('writephasechange', event => seen.push(event.detail));
  return seen;
}

// ----- queue -----

test('the queue runs work in order, and a plain error ends the session with its message and cause', async () => {
  const { device, session } = await connected();
  const order = [];
  const first = session.run(async () => { await tick(); order.push(1); });
  const second = session.run(async () => { order.push(2); });
  await Promise.all([first, second]);
  assert.deepEqual(order, [1, 2]);

  const disconnects = [];
  session.addEventListener('disconnect', event => disconnects.push(event.detail));
  const bug = new Error('Probe family bug.');
  const failure = await session.run(async () => { throw bug; }).catch(error => error);
  assert.ok(failure instanceof DeviceError);
  assert.equal(failure.code, 'unclassified');
  assert.equal(failure.message, 'Probe family bug.');
  assert.equal(failure.cause, bug);
  assert.equal(failure.terminal, true);
  assert.deepEqual(disconnects, [failure]);
  await assert.rejects(session.run(async () => 'late'), error => error === failure);
  await tick();
  assert.equal(device.opened, false);
  assert.equal(device.count('close'), 1);
});

test('a thrown string leaves the queue as an unclassified error with that text', async () => {
  const { session } = await connected();
  await assert.rejects(session.run(async () => { throw 'Probe string failure'; }), { code: 'unclassified', message: 'Probe string failure', cause: 'Probe string failure' });
});

test('a kept error leaves the session open, and only refresh marks the next write as needing a read', async () => {
  const { session } = await connected();
  const kept = session.fail('stale', 'Refresh Probe settings before editing.', { keepSession: true });
  await assert.rejects(session.run(async () => { throw kept; }), error => error === kept);
  assert.equal(kept.terminal, false);
  assert.equal(session.refreshRequired, false);
  assert.equal(session.failure, undefined);

  await assert.rejects(session.run(async () => { throw session.fail('stale', 'Probe changed.', { keepSession: true, refresh: true }); }));
  assert.equal(session.refreshRequired, true);
  assert.equal(await session.run(async () => 'still open'), 'still open');
  session.showState(STATE);
  assert.equal(session.refreshRequired, false);
});

test('queueErrors keep: a queue error never ends the session (HID++ ends it from its own catch)', async () => {
  const { session } = await connected({}, { queueErrors: 'keep' });
  await assert.rejects(session.run(async () => { throw new Error('Probe probe failed.'); }), { code: 'unclassified', message: 'Probe probe failed.' });
  assert.equal(session.failure, undefined);
  assert.equal(await session.run(async () => 1), 1);
});

test('kept() can be overridden: Aerox forgets the shown snapshot', async () => {
  class Forgetful extends Probe {
    kept(error) { super.kept(error); this.shown = undefined; }
  }
  const session = new Forgetful(new Device());
  await session.connect();
  assert.deepEqual(session.shown, { raw: [1, 2] });
  await assert.rejects(session.run(async () => { throw session.fail('stale', 'Probe changed.', { keepSession: true }); }));
  assert.equal(session.shown, undefined);
  assert.deepEqual(session.state.dpi, STATE.dpi);
});

// ----- io -----

test('io starts the device call in a microtask after a fresh check, so a late identity change sends nothing', async () => {
  const { device, session } = await connected();
  await assert.rejects(session.run(async () => {
    const call = session.io(() => device.sendFeatureReport(0, [1]));
    assert.deepEqual(device.writes(), []);
    session.identity = false;
    return call;
  }), { code: 'identity-changed', message: 'Probe device identity or descriptor changed.' });
  assert.deepEqual(device.writes(), []);
});

test('an io timeout ends the session before it rejects, so a local catch that calls check() sees the failure', async () => {
  const { session } = await connected();
  let caught;
  await assert.rejects(session.run(async () => {
    try {
      await session.io(never);
    } catch (error) {
      caught = error;
      assert.throws(() => session.check(), thrown => thrown === error);
      throw error;
    }
  }), { code: 'timeout', message: 'Probe communication timed out. Reconnect before trying again.' });
  assert.equal(caught.terminal, true);
  assert.equal(session.failure, caught);
});

test('an optional io timeout rejects with a kept timeout; otherwise the per-call text ends the session', async () => {
  const { session } = await connected();
  await assert.rejects(session.run(() => session.io(never, { optional: () => true, optionalText: 'Probe optional read timed out.' })),
    { code: 'timeout', keepSession: true, message: 'Probe optional read timed out.' });
  assert.equal(session.failure, undefined);
  await assert.rejects(session.run(() => session.io(never, { optional: () => false, timeoutText: 'Probe write timed out.' })),
    { code: 'timeout', keepSession: false, message: 'Probe write timed out.' });
  assert.equal(session.failure.message, 'Probe write timed out.');
});

test('io checks identity again after the call, unless checkAfterIo is false', async () => {
  const strict = await connected();
  await assert.rejects(strict.session.run(() => strict.session.io(async () => { strict.session.identity = false; return 'read'; })), { code: 'identity-changed' });
  const lenient = await connected({}, { checkAfterIo: false });
  assert.equal(await lenient.session.run(() => lenient.session.io(async () => { lenient.session.identity = false; return 'read'; })), 'read');
});

test('a device rejection passes through io unchanged and tagged, and leaves the queue as a transport error', async () => {
  const { device, session } = await connected();
  const rejection = new DOMException('Feature reports are not supported.', 'NotSupportedError');
  device.receiveFeatureReport = async () => { throw rejection; };
  let raw;
  const failure = await session.run(async () => {
    try { await session.io(() => device.receiveFeatureReport(9)); } catch (error) { raw = error; throw error; }
  }).catch(error => error);
  assert.equal(raw, rejection);
  assert.equal(raw.name, 'NotSupportedError');
  assert.equal(isTransportRejection(raw), true);
  assert.equal(failure.code, 'transport');
  assert.equal(failure.message, 'Feature reports are not supported.');
  assert.equal(failure.cause, rejection);
});

test('a device that returns a plain value instead of a promise still works through io', async () => {
  const { device, session } = await connected();
  device.receiveFeatureReport = () => 'plain';
  assert.equal(await session.run(() => session.io(() => device.receiveFeatureReport(1))), 'plain');
});

test('end() interrupts a waiting io call and a vendor delay at once', async () => {
  for (const wait of [session => session.io(never), session => session.sleep(5000)]) {
    const { session } = await connected({}, { timeoutMs: 5000 });
    const started = Date.now();
    const waiting = session.run(() => wait(session));
    await tick();
    session.cancel();
    await assert.rejects(waiting, { code: 'cancelled', message: 'Probe session cancelled.' });
    assert.ok(Date.now() - started < 1000);
  }
});

test('sleep schedules exactly one timer through the setTimeout installed at call time, even for 0 ms', async () => {
  const { session } = await connected();
  const real = globalThis.setTimeout;
  const scheduled = [];
  // Record only timers the session core sets: module loading and the test runner
  // can schedule their own timers in the same window.
  const fromCore = () => /lib\/protocols\/core\/session\.ts/.test(new Error().stack ?? '');
  globalThis.setTimeout = (callback, ms, ...args) => {
    if (fromCore()) scheduled.push(ms);
    return real(callback, 0, ...args);
  };
  try {
    await session.run(async () => { await session.sleep(200); await session.sleep(0); });
  } finally {
    globalThis.setTimeout = real;
  }
  assert.deepEqual(scheduled, [200, 0]);
});

// ----- request -----

test('request registers before sending: a reply during send is kept, and it settles only after send finished', async () => {
  const { device, session } = await connected({}, { input: 'construct' });
  let finishSend;
  device.onSend = (_, data) => {
    device.input(8, [data[0], 0x42]);
    return new Promise(resolve => { finishSend = resolve; });
  };
  let settled = false;
  const reply = session.run(() => session.request({
    send: () => device.sendReport(8, Uint8Array.of(0x10)),
    accept: input => input.data.getUint8(0) === 0x10 ? { value: input.data.getUint8(1) } : undefined,
  }));
  void reply.then(() => { settled = true; });
  await tick();
  assert.equal(settled, false);
  finishSend();
  assert.equal(await reply, 0x42);
});

test('an error reply wins over a value, unless the first reply wins (AULA)', async () => {
  for (const [firstReplyWins, expected] of [[undefined, 'error'], [true, 'value']]) {
    const { device, session } = await connected({}, { input: 'construct' });
    const refused = session.fail('device-rejected', 'Probe refused the request.', { keepSession: true });
    device.onSend = () => { device.input(8, [1]); device.input(8, [0xff]); };
    const result = session.run(() => session.request({
      send: () => device.sendReport(8, [1]),
      accept: input => input.data.getUint8(0) === 0xff ? { error: refused } : { value: 'reply' },
      firstReplyWins,
    }));
    if (expected === 'error') await assert.rejects(result, error => error === refused);
    else assert.equal(await result, 'reply');
    assert.equal(session.failure, undefined);
  }
});

test('a request timeout ends the session with the reply timeout text by default', async () => {
  const { session } = await connected({}, { input: 'construct', text: { replyTimeout: 'Probe reply timed out.' } });
  await assert.rejects(session.run(() => session.request({ send: async () => {}, accept: () => undefined })), { code: 'timeout', message: 'Probe reply timed out.' });
  assert.equal(session.failure.message, 'Probe reply timed out.');
});

test('onTimeout can end with its own error, resolve a value or reject a kept error, and learns whether send finished', async () => {
  const ended = await connected({}, { input: 'construct' });
  const own = ended.session.fail('timeout', 'Probe write acknowledgement timed out.');
  await assert.rejects(ended.session.run(() => ended.session.request({ send: async () => {}, accept: () => undefined, onTimeout: () => ({ end: own }) })), error => error === own);
  assert.equal(ended.session.failure, own);

  const valued = await connected({}, { input: 'construct' });
  const sentFlags = [];
  const value = await valued.session.run(() => valued.session.request({
    send: async () => {}, accept: () => ({ value: 'late' }), onTimeout: sent => { sentFlags.push(sent); return { value: 'optional-empty' }; },
  }));
  assert.equal(value, 'optional-empty');
  valued.device.input(8, [1]); // the late reply finds no request and is ignored
  assert.equal(valued.session.failure, undefined);

  const kept = await connected({}, { input: 'construct' });
  const notAnswered = kept.session.fail('timeout', 'Probe did not return the requested configuration.', { keepSession: true });
  await assert.rejects(kept.session.run(() => kept.session.request({
    send: never, accept: () => undefined, onTimeout: sent => { sentFlags.push(sent); return { error: notAnswered }; },
  })), error => error === notAnswered);
  assert.equal(kept.session.failure, undefined);
  assert.deepEqual(sentFlags, [true, false]);
});

test('unsolicited input is ignored by default and ends the session when configured; input before open is not heard', async () => {
  const quiet = await connected({}, { input: 'construct' });
  quiet.device.input(8, [1]);
  assert.equal(quiet.session.failure, undefined);

  const device = new Device();
  const strict = new Probe(device, {}, { input: 'open', unsolicitedInput: 'end' });
  device.input(0, [1]);
  assert.equal(strict.failure, undefined);
  await strict.connect();
  device.input(0, [1]);
  assert.equal(strict.failure.code, 'protocol');
  assert.equal(strict.failure.message, 'Unexpected Probe input report.');
});

test('input from another device object is not read as the reply', async () => {
  const { device, session } = await connected({}, { input: 'construct' });
  device.onSend = () => {
    device.input(8, [1], new Device());
    device.input(8, [2]);
  };
  const reply = await session.run(() => session.request({ send: () => device.sendReport(8, [1]), accept: input => ({ value: input.data.getUint8(0) }) }));
  assert.equal(reply, 2);
});

test('a reply the family cannot decode ends the session', async () => {
  const { device, session } = await connected({}, { input: 'construct' });
  device.onSend = () => device.input(8, [2]);
  await assert.rejects(session.run(() => session.request({
    send: () => device.sendReport(8, [1]),
    accept: () => { throw new Error('Probe reply is malformed.'); },
  })), { code: 'unclassified', message: 'Probe reply is malformed.' });
  assert.equal(session.failure.message, 'Probe reply is malformed.');
});

test('a send the device rejects ends the session as a transport error', async () => {
  const { device, session } = await connected({}, { input: 'construct' });
  device.sendReport = async () => { throw new DOMException('The device was lost.', 'NetworkError'); };
  await assert.rejects(session.run(() => session.request({ send: () => device.sendReport(8, [1]), accept: () => undefined })), { code: 'transport', message: 'The device was lost.' });
});

test('a second request while one is waiting is refused as a family bug', async () => {
  const { session } = await connected({}, { input: 'construct' });
  const first = session.request({ send: async () => {}, accept: () => undefined, onTimeout: () => ({ value: 'done' }) });
  assert.throws(() => session.request({ send: async () => {}, accept: () => undefined }), { code: 'internal', message: 'Concurrent Probe command blocked.' });
  assert.equal(await first, 'done');
});

// ----- lifecycle -----

test('open refuses a device that is already open, or owned by another session, before any I/O', async () => {
  const open = new Device();
  open.opened = true;
  const text = { busy: 'Probe device is already open.', busyOpening: 'Probe device is still opening or closing.' };
  await assert.rejects(new Probe(open, {}, { text }).connect(), { code: 'busy-elsewhere', message: 'Probe device is already open.' });
  assert.deepEqual(open.calls, []);

  const { device, session } = await connected();
  await assert.rejects(new Probe(device, {}, { text }).connect(), { code: 'busy-elsewhere', message: 'Probe device is still opening or closing.' });
  assert.equal(device.count('open'), 1);
  await session.disconnect();
  const next = new Probe(device);
  await next.connect();
  assert.equal(device.opened, true);
  await next.disconnect();
});

test('open uses the family open when given one, and times out with the open text', async () => {
  class Mapped extends Probe {
    connect() {
      return this.enqueue(() => this.open(() => this.device.open().catch(error => { throw new Error(`Probe access was refused: ${error.message}`, { cause: error }); })));
    }
  }
  const refused = new Device();
  refused.open = async () => { refused.calls.push('open'); throw new DOMException('Access denied.', 'NotAllowedError'); };
  await assert.rejects(new Mapped(refused).connect(), { code: 'transport', message: 'Probe access was refused: Access denied.' });

  const slow = new Device();
  slow.openGate = never();
  await assert.rejects(new Probe(slow, {}, { text: { openTimeout: 'Probe open timed out.' } }).connect(), { code: 'timeout', message: 'Probe open timed out.' });
});

test('a family open that refuses with access-denied keeps that code through the queue and ends the session (Razer on macOS)', async () => {
  class Guarded extends Probe {
    connect() {
      return this.enqueue(() => this.open(() => this.device.open().catch(error => {
        throw this.fail('access-denied', `Probe could not open: ${error.message}`, { cause: error });
      })));
    }
  }
  const refused = new Device();
  const denial = new DOMException('Failed to open the device.', 'NotAllowedError');
  refused.open = async () => { refused.calls.push('open'); throw denial; };
  const session = new Guarded(refused);
  const failure = await session.connect().catch(error => error);
  assert.ok(failure instanceof DeviceError);
  assert.equal(failure.code, 'access-denied');
  assert.equal(failure.category, 'link');
  assert.equal(failure.message, 'Probe could not open: Failed to open the device.');
  assert.equal(failure.cause, denial);
  assert.equal(failure.terminal, true);
  assert.equal(session.failure, failure);
  assert.equal(refused.opened, false);
});

test('openBeforeDeadline calls device.open() before arming the open deadline (Pulsar cMouse, HID++)', async () => {
  const real = globalThis.setTimeout;
  for (const [config, expected] of [[{}, ['timer 30', 'open']], [{ openBeforeDeadline: true }, ['open', 'timer 30']]]) {
    const device = new Device();
    const order = [];
    const open = device.open.bind(device);
    device.open = () => { order.push('open'); return open(); };
    globalThis.setTimeout = (callback, ms, ...args) => { order.push(`timer ${ms}`); return real(callback, ms, ...args); };
    try {
      await new Probe(device, {}, config).connect();
    } finally {
      globalThis.setTimeout = real;
    }
    assert.deepEqual(order, expected);
  }

  const late = new Device();
  let release;
  late.openGate = new Promise(resolve => { release = resolve; });
  const session = new Probe(late, {}, { timeoutMs: 1000, openBeforeDeadline: true });
  const connecting = session.connect();
  await tick();
  session.cancel();
  await assert.rejects(connecting, { code: 'cancelled' });
  release();
  await tick();
  assert.equal(late.opened, false);
  assert.equal(late.count('close'), 1);
});

test('an open that finishes after cancel is closed exactly once and releases the device', async () => {
  const device = new Device();
  let release;
  device.openGate = new Promise(resolve => { release = resolve; });
  const session = new Probe(device, {}, { timeoutMs: 1000 });
  const connecting = session.connect();
  await tick();
  session.cancel();
  await assert.rejects(connecting, { code: 'cancelled' });
  release();
  await tick();
  assert.equal(device.opened, false);
  assert.equal(device.count('close'), 1);
  const next = new Probe(device);
  await next.connect();
  assert.equal(device.opened, true);
  await next.disconnect();
});

test('unplugging any member of a feature group ends the session; another device is ignored', async () => {
  const query = new Device();
  const reply = new Device();
  const group = groupSelectedFeatureInterfaces([query, reply], new Map([[1, query], [2, reply]]));
  const hid = new EventTarget();
  const session = new Probe(group, { hidApi: hid });
  await session.connect();
  hid.dispatchEvent(unplug(new Device()));
  assert.equal(session.failure, undefined);
  hid.dispatchEvent(unplug(reply));
  assert.equal(session.failure.code, 'disconnected');
  assert.equal(session.failure.message, 'Probe device disconnected.');
});

test('end() runs once: it clears the state, rejects the waiting request, removes listeners, dispatches once and closes', async () => {
  const device = new Device();
  const hid = new EventTarget();
  const removed = [];
  device.removeEventListener = (type, listener) => { removed.push(`device ${type}`); EventTarget.prototype.removeEventListener.call(device, type, listener); };
  hid.removeEventListener = (type, listener) => { removed.push(`hid ${type}`); EventTarget.prototype.removeEventListener.call(hid, type, listener); };
  const session = new Probe(device, { hidApi: hid }, { input: 'construct' });
  await session.connect();
  const details = [];
  session.addEventListener('disconnect', event => details.push(event.detail));
  const waiting = session.request({ send: async () => {}, accept: () => ({ value: 'reply' }) });
  session.cancel();
  session.cancel();
  session.end(new Error('ignored'));
  await assert.rejects(waiting, { code: 'cancelled', message: 'Probe session cancelled.' });
  assert.equal(details.length, 1);
  assert.equal(details[0].terminal, true);
  assert.equal(session.state, undefined);
  assert.equal(session.shown, undefined);
  device.input(8, [1]);
  hid.dispatchEvent(unplug(device));
  await tick();
  assert.equal(details.length, 1);
  assert.deepEqual(removed, ['device inputreport', 'hid disconnect']);
  assert.equal(device.count('close'), 1);
});

test('disconnectDetail shapes the event for HID++, and disconnect() ends with the closed text', async () => {
  const { device, session } = await connected({}, { disconnectDetail: error => ({ reason: error.message, error }), text: { closed: 'Probe session disconnected.' } });
  const details = [];
  session.addEventListener('disconnect', event => details.push(event.detail));
  await session.disconnect();
  assert.equal(details.length, 1);
  assert.equal(details[0].reason, 'Probe session disconnected.');
  assert.equal(details[0].error, session.failure);
  assert.equal(device.opened, false);
});

test('a close that fails rejects disconnect() as close-failed with the closer message', async () => {
  const { device, session } = await connected();
  device.close = async () => { device.calls.push('close'); };
  await assert.rejects(session.disconnect(), { code: 'close-failed', message: 'Probe device remained open after close.' });
});

test('check() refuses unconfirmed reads and a changed identity; HID++ skips read consent and ends on identity', async () => {
  await assert.rejects(new Probe(new Device(), { confirmRead: false }).connect(), { code: 'consent-required', message: 'Explicit confirmation is required for Probe reads.' });
  await new Probe(new Device(), { confirmRead: false }, { readConsent: false }).connect();

  const lenient = await connected();
  lenient.session.identity = false;
  assert.throws(() => lenient.session.check(), { code: 'identity-changed' });
  assert.equal(lenient.session.failure, undefined);

  const strict = await connected({}, { endOnIdentityChange: true });
  strict.session.identity = false;
  assert.throws(() => strict.session.check(), { code: 'identity-changed' });
  assert.equal(strict.session.failure.code, 'identity-changed');
  assert.throws(() => strict.session.check(), error => error === strict.session.failure);
});

test('requireOpen refuses before connect and after the device closed underneath', async () => {
  const device = new Device();
  const session = new Probe(device);
  assert.throws(() => session.requireOpen(), { code: 'not-connected', message: 'Connect the Probe device first.' });
  await session.connect();
  session.requireOpen();
  device.opened = false;
  assert.throws(() => session.requireOpen(), { code: 'not-connected' });
});

// ----- state -----

test('showState stores and publishes clones and clears refreshRequired', async () => {
  const session = new Probe(new Device());
  const published = [];
  session.addEventListener('statechange', event => published.push(event.detail));
  const state = structuredClone(STATE);
  const shown = { raw: [1] };
  session.refreshRequired = true;
  const returned = session.showState(state, shown);
  state.dpi.current = 100;
  shown.raw.push(2);
  returned.dpi.current = 200;
  published[0].dpi.current = 300;
  assert.equal(session.state.dpi.current, 800);
  assert.deepEqual(session.shown, { raw: [1] });
  assert.equal(session.refreshRequired, false);
  assert.equal(published.length, 1);
});

// ----- writes -----

test('writeSetting checks consent, then prepare, then read-only; a refusal sends nothing and emits nothing', async () => {
  const { device, session } = await connected();
  const seen = phases(session);
  let prepared = 0;
  const prepare = () => {
    prepared++;
    return async () => { await session.sending(() => session.io(() => device.sendFeatureReport(1, [1]))); return 'written'; };
  };
  await assert.rejects(session.writeSetting({ setting: 'dpi' }, undefined, prepare), { code: 'consent-required', keepSession: true, message: 'Explicit confirmation is required for Probe writes.' });
  await assert.rejects(session.writeSetting({ setting: 'dpi' }, { confirm: false }, prepare, { consentText: 'Confirm the Probe macro write.' }), { message: 'Confirm the Probe macro write.' });
  assert.equal(prepared, 0);

  await assert.rejects(session.writeSetting({ setting: 'dpi' }, yes, () => { throw new Error('Probe DPI must be a multiple of 100.'); }),
    { code: 'unclassified', keepSession: true, message: 'Probe DPI must be a multiple of 100.' });
  // A family's own validation error from prepare() is kept too, with its code, message and details.
  const range = { min: 100, max: 1600 };
  const invalid = session.fail('invalid-value', 'Probe DPI is out of range.', { setting: 'dpi', params: range });
  assert.equal(invalid.keepSession, false);
  await assert.rejects(session.writeSetting({ setting: 'dpi' }, yes, () => { throw invalid; }),
    { code: 'invalid-value', message: 'Probe DPI is out of range.', setting: 'dpi', params: range, keepSession: true });

  session.showState({ ...STATE, writeMode: 'read-only' });
  await assert.rejects(session.writeSetting({ setting: 'dpi' }, yes, prepare), { code: 'read-only', keepSession: true, setting: 'dpi' });
  assert.equal(prepared, 1);
  assert.deepEqual(seen, []);
  assert.deepEqual(device.writes(), []);
  assert.equal(session.failure, undefined);
});

test('readOnlyBeforeQueue false lets a read-only write run its fresh read in the queue; sending() still refuses it (Scyrox)', async () => {
  const { device, session } = await connected({}, { readOnlyBeforeQueue: false });
  session.showState({ ...STATE, writeMode: 'read-only' });
  const seen = phases(session);
  const write = () => session.writeSetting({ setting: 'dpi' }, yes, () => async () => {
    await session.io(() => device.receiveFeatureReport(1));
    await session.sending(() => session.io(() => device.sendFeatureReport(1, [1])));
  });

  const refused = await write().catch(error => error);
  assert.equal(refused.code, 'read-only');
  assert.equal(refused.keepSession, true);
  assert.equal(refused.setting, 'dpi');
  assert.equal(refused.mayHaveChanged, false);
  assert.deepEqual(seen, ['checking']);
  assert.equal(device.count('get 1'), 1);
  assert.deepEqual(device.writes(), []);
  assert.equal(session.failure, undefined);

  // The family's own refusal after its read is what the caller sees.
  const stale = session.fail('read-only', 'Probe is read-only because a field could not be decoded.', { keepSession: true, refresh: true });
  await assert.rejects(session.writeSetting({ setting: 'dpi' }, yes, () => async () => {
    await session.io(() => device.receiveFeatureReport(1));
    throw stale;
  }), error => error === stale);
  assert.equal(device.count('get 1'), 2);
  assert.equal(session.refreshRequired, true);
  assert.deepEqual(device.writes(), []);
});

test('a prepare() that finds the session already ended rejects with that terminal failure, not a kept one', async () => {
  const { session } = await connected();
  session.cancel();
  const rejected = await session.writeSetting({ setting: 'dpi' }, yes, () => {
    session.check();
    return async () => {};
  }).catch(error => error);
  assert.equal(rejected, session.failure);
  assert.equal(rejected.code, 'cancelled');
  assert.equal(rejected.terminal, true);
  assert.equal(rejected.keepSession, false);
});

test('a write emits checking, then every sending and verifying call in order, without merging repeats', async () => {
  const { device, session } = await connected();
  const seen = phases(session);
  const result = await session.writeSetting({ setting: 'dpi' }, yes, () => async () => {
    await session.sending(() => session.io(() => device.sendFeatureReport(1, [1])));
    await session.verifying(() => session.io(() => device.receiveFeatureReport(1)));
    await session.verifying(async () => 'again');
    await session.sending(async () => {});
    return 'written';
  });
  assert.equal(result, 'written');
  assert.deepEqual(seen, ['checking', 'sending', 'verifying', 'verifying', 'sending']);
  assert.deepEqual(device.writes(), ['set 1 01']);
});

test('sending() is refused outside writeSetting, and when the shown state does not offer the setting or item', async () => {
  const { device, session } = await connected();
  await assert.rejects(session.sending(() => device.sendFeatureReport(1, [1])), { code: 'internal' });
  const seen = phases(session);
  for (const target of [{ setting: 'pollingRate' }, { setting: 'dpiStage', item: 3 }]) {
    const refused = await session.writeSetting(target, yes, () => async () => {
      await session.sending(() => session.io(() => device.sendFeatureReport(1, [1])));
    }).catch(error => error);
    assert.equal(refused.code, 'unavailable');
    assert.equal(refused.setting, target.setting);
    assert.equal(refused.keepSession, true);
    assert.equal(refused.mayHaveChanged, false);
  }
  assert.deepEqual(seen, ['checking', 'checking']);
  assert.deepEqual(device.writes(), []);
  assert.equal(session.failure, undefined);
  await session.writeSetting({ setting: 'dpiStage', item: 2 }, yes, () => () => session.sending(async () => {}));
});

test('sending() checks the state a read queued ahead of the write left behind', async () => {
  const { device, session } = await connected();
  const seen = phases(session);
  const write = () => session.writeSetting({ setting: 'dpi' }, yes, () => async () => {
    await session.sending(() => session.io(() => device.sendFeatureReport(1, [1])));
  });

  // Each write passes the pre-check when it is called; the read queued ahead of it then changes the state.
  const readOnlyRead = session.run(async () => { session.showState({ ...STATE, writeMode: 'read-only' }); });
  const readOnly = await write().catch(error => error);
  await readOnlyRead;
  assert.equal(readOnly.code, 'read-only');
  assert.equal(readOnly.message, 'Probe settings are read-only. Read settings again before applying.');
  assert.equal(readOnly.setting, 'dpi');
  assert.equal(readOnly.keepSession, true);
  assert.equal(readOnly.mayHaveChanged, false);

  session.showState(STATE);
  const clearingRead = session.run(async () => { session.state = undefined; });
  const notConnected = await write().catch(error => error);
  await clearingRead;
  assert.equal(notConnected.code, 'not-connected');
  assert.equal(notConnected.message, 'Connect the Probe device first.');
  assert.equal(notConnected.keepSession, true);
  assert.equal(notConnected.mayHaveChanged, false);

  assert.deepEqual(seen, ['checking', 'checking']);
  assert.deepEqual(device.writes(), []);
  assert.equal(session.failure, undefined);
});

test('an error after a frame was sent says the device may have changed; an error before it does not', async () => {
  const early = await connected();
  const before = await early.session.writeSetting({ setting: 'dpi' }, yes, () => async () => { throw new Error('Probe encoder failed.'); }).catch(error => error);
  assert.equal(before.mayHaveChanged, false);

  const late = await connected();
  const after = await late.session.writeSetting({ setting: 'dpi' }, yes, () => async () => {
    await late.session.sending(() => late.session.io(() => late.device.sendFeatureReport(1, [1])));
    throw late.session.fail('readback-mismatch', 'Probe readback differs.', { setting: 'dpi', expected: 800, observed: 400, keepSession: true, refresh: true });
  }).catch(error => error);
  assert.equal(after.mayHaveChanged, true);
  assert.equal(late.session.refreshRequired, true);
  assert.equal(late.session.failure, undefined);
});

// ----- text and composition root -----

test('default texts come from the label, and the derived slots follow the texts a family passes', () => {
  const text = sessionText('Probe', { timeout: 'Probe timed out.', cancelled: 'Probe stopped.', busy: 'Probe is busy.' });
  assert.equal(text.openTimeout, 'Probe timed out.');
  assert.equal(text.replyTimeout, 'Probe timed out.');
  assert.equal(text.closed, 'Probe stopped.');
  assert.equal(text.busyOpening, 'Probe is busy.');
  assert.equal(sessionText('Probe', { openTimeout: 'Probe open timed out.' }).openTimeout, 'Probe open timed out.');
  assert.equal(sessionText('Probe').consentRead, 'Explicit confirmation is required for Probe reads.');
});

test('the registry gives a session navigator.hid, unless the caller brings its own hidApi', () => {
  const channel = () => ({ usagePage: 0xff05, usage: 1, children: [], inputReports: [], outputReports: [], featureReports: [{ reportId: 9, items: [{ reportSize: 8, reportCount: 8 }] }] });
  class Incott extends Device { vendorId = 0x093a; productId = 0x622c; collections = [channel()]; }
  const browserHid = new EventTarget();
  Object.defineProperty(globalThis.navigator, 'hid', { value: browserHid, configurable: true });
  try {
    const device = new Incott();
    const session = registry.createMouseSession(device, { confirmRead: true });
    const ended = [];
    session.addEventListener('disconnect', event => ended.push(event.detail));
    browserHid.dispatchEvent(unplug(device));
    assert.equal(ended.length, 1);

    const own = new EventTarget();
    const other = new Incott();
    const mine = registry.createMouseSession(other, { confirmRead: true, hidApi: own });
    const mineEnded = [];
    mine.addEventListener('disconnect', event => mineEnded.push(event.detail));
    browserHid.dispatchEvent(unplug(other));
    assert.equal(mineEnded.length, 0);
    own.dispatchEvent(unplug(other));
    assert.equal(mineEnded.length, 1);
  } finally {
    delete globalThis.navigator.hid;
  }
});
