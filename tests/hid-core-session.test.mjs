import { tick } from './helpers/tick.mjs';
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { createProtocolTestServer } from './helpers/vite.mjs';

const vite = await createProtocolTestServer(import.meta.url);
after(() => vite.close());
const { HidSession } = await vite.ssrLoadModule('/lib/protocols/core/session.ts');
const { DeviceError, isTransportRejection } = await vite.ssrLoadModule('/lib/protocols/core/device-error.ts');
const { groupSelectedFeatureInterfaces } = await vite.ssrLoadModule('/lib/protocols/hid-feature-group.ts');
const registry = await vite.ssrLoadModule('/lib/protocols/registry.ts');

const yes = { confirm: true };
const hex = bytes => Buffer.from(Uint8Array.from(bytes)).toString('hex');
const never = () => new Promise(() => {});
const unplug = device => Object.assign(new Event('disconnect'), { device });

/** A scripted HID device: every call is logged, and tests replace methods where they need a fault. */
class Device extends EventTarget {
  vendorId = 0x1209;
  productId = 0x0001;
  productName = 'Core probe';
  collections = [];
  opened = false;
  calls = [];
  openGate;
  async open() {
    this.calls.push('open');
    if (this.openGate) await this.openGate;
    this.opened = true;
  }
  async close() {
    this.calls.push('close');
    this.opened = false;
  }
  async sendReport(id, data) {
    this.calls.push(`out ${id} ${hex(data)}`);
    return this.onSend?.(id, data);
  }
  async sendFeatureReport(id, data) {
    this.calls.push(`set ${id} ${hex(data)}`);
  }
  async receiveFeatureReport(id) {
    this.calls.push(`get ${id}`);
    return new DataView(new ArrayBuffer(8));
  }
  input(reportId, bytes, device = this) {
    this.dispatchEvent(
      Object.assign(new Event('inputreport'), {
        device,
        reportId,
        data: new DataView(Uint8Array.from(bytes).buffer)
      })
    );
  }
  count(call) {
    return this.calls.filter(entry => entry === call).length;
  }
  writes() {
    return this.calls.filter(entry => entry.startsWith('set') || entry.startsWith('out'));
  }
}

const STATE = {
  adapterId: 'core-probe',
  model: 'Probe',
  protocolVersion: 'test',
  hardwareVerified: false,
  writeMode: 'experimental-device',
  dpi: { current: 800, min: 100, max: 1600, step: 100 },
  dpiStageControls: {
    min: 100,
    max: 1600,
    step: 100,
    stages: [
      { stage: 1, value: 400 },
      { stage: 2, value: 800 }
    ]
  }
};

/** The smallest family: identity is a flag the test flips, connect opens and shows STATE. */
class Probe extends HidSession {
  identity = true;
  constructor(device, options = {}, config = {}) {
    super(device, options, { label: 'Probe', timeoutMs: 200, ...config });
  }
  identityHolds() {
    return this.identity;
  }
  connect(state = STATE) {
    return this.enqueue(async () => {
      await this.open();
      return this.showState(state, { raw: [1, 2] });
    });
  }
  run(work) {
    return this.enqueue(work);
  }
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
  const first = session.run(async () => {
    await tick();
    order.push(1);
  });
  const second = session.run(async () => {
    order.push(2);
  });
  await Promise.all([first, second]);
  assert.deepEqual(order, [1, 2]);

  const disconnects = [];
  session.addEventListener('disconnect', event => disconnects.push(event.detail));
  const bug = new Error('Probe family bug.');
  const failure = await session
    .run(async () => {
      throw bug;
    })
    .catch(error => error);
  assert.ok(failure instanceof DeviceError);
  assert.equal(failure.code, 'unclassified');
  assert.equal(failure.message, 'Probe family bug.');
  assert.equal(failure.cause, bug);
  assert.equal(failure.terminal, true);
  assert.deepEqual(disconnects, [failure]);
  await assert.rejects(
    session.run(async () => 'late'),
    error => error === failure
  );
  await tick();
  assert.equal(device.opened, false);
  assert.equal(device.count('close'), 1);
});

test('a kept error leaves the session open, and only refresh marks the next write as needing a read', async () => {
  const { session } = await connected();
  const kept = session.fail('stale', 'Refresh Probe settings before editing.', { keepSession: true });
  await assert.rejects(
    session.run(async () => {
      throw kept;
    }),
    error => error === kept
  );
  assert.equal(kept.terminal, false);
  assert.equal(session.refreshRequired, false);
  assert.equal(session.failure, undefined);

  await assert.rejects(
    session.run(async () => {
      throw session.fail('stale', 'Probe changed.', { keepSession: true, refresh: true });
    })
  );
  assert.equal(session.refreshRequired, true);
  assert.equal(await session.run(async () => 'still open'), 'still open');
  session.showState(STATE);
  assert.equal(session.refreshRequired, false);
});

test('queueErrors keep: a queue error never ends the session (HID++ ends it from its own catch)', async () => {
  const { session } = await connected({}, { queueErrors: 'keep' });
  await assert.rejects(
    session.run(async () => {
      throw new Error('Probe probe failed.');
    }),
    { code: 'unclassified', message: 'Probe probe failed.' }
  );
  assert.equal(session.failure, undefined);
  assert.equal(await session.run(async () => 1), 1);
});

// ----- io -----

test('io starts the device call in a microtask after a fresh check, so a late identity change sends nothing', async () => {
  const { device, session } = await connected();
  await assert.rejects(
    session.run(async () => {
      const call = session.io(() => device.sendFeatureReport(0, [1]));
      assert.deepEqual(device.writes(), []);
      session.identity = false;
      return call;
    }),
    { code: 'identity-changed', message: 'Probe device identity or descriptor changed.' }
  );
  assert.deepEqual(device.writes(), []);
});

test('an io timeout ends the session before it rejects, so a local catch that calls check() sees the failure', async () => {
  const { session } = await connected();
  let caught;
  await assert.rejects(
    session.run(async () => {
      try {
        await session.io(never);
      } catch (error) {
        caught = error;
        assert.throws(
          () => session.check(),
          thrown => thrown === error
        );
        throw error;
      }
    }),
    { code: 'timeout', message: 'Probe communication timed out. Reconnect before trying again.' }
  );
  assert.equal(caught.terminal, true);
  assert.equal(session.failure, caught);
});

test('io checks identity again after the call, unless checkAfterIo is false', async () => {
  const strict = await connected();
  await assert.rejects(
    strict.session.run(() =>
      strict.session.io(async () => {
        strict.session.identity = false;
        return 'read';
      })
    ),
    { code: 'identity-changed' }
  );
  const lenient = await connected({}, { checkAfterIo: false });
  assert.equal(
    await lenient.session.run(() =>
      lenient.session.io(async () => {
        lenient.session.identity = false;
        return 'read';
      })
    ),
    'read'
  );
});

test('a device rejection passes through io unchanged and tagged, and leaves the queue as a transport error', async () => {
  const { device, session } = await connected();
  const rejection = new DOMException('Feature reports are not supported.', 'NotSupportedError');
  device.receiveFeatureReport = async () => {
    throw rejection;
  };
  let raw;
  const failure = await session
    .run(async () => {
      try {
        await session.io(() => device.receiveFeatureReport(9));
      } catch (error) {
        raw = error;
        throw error;
      }
    })
    .catch(error => error);
  assert.equal(raw, rejection);
  assert.equal(raw.name, 'NotSupportedError');
  assert.equal(isTransportRejection(raw), true);
  assert.equal(failure.code, 'transport');
  assert.equal(failure.message, 'Feature reports are not supported.');
  assert.equal(failure.cause, rejection);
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
    await session.run(async () => {
      await session.sleep(200);
      await session.sleep(0);
    });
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
    return new Promise(resolve => {
      finishSend = resolve;
    });
  };
  let settled = false;
  const reply = session.run(() =>
    session.request({
      send: () => device.sendReport(8, Uint8Array.of(0x10)),
      accept: input => (input.data.getUint8(0) === 0x10 ? { value: input.data.getUint8(1) } : undefined)
    })
  );
  void reply.then(() => {
    settled = true;
  });
  await tick();
  assert.equal(settled, false);
  finishSend();
  assert.equal(await reply, 0x42);
});

test('an error reply wins over a value, unless the first reply wins (AULA)', async () => {
  for (const [firstReplyWins, expected] of [
    [undefined, 'error'],
    [true, 'value']
  ]) {
    const { device, session } = await connected({}, { input: 'construct' });
    const refused = session.fail('device-rejected', 'Probe refused the request.', { keepSession: true });
    device.onSend = () => {
      device.input(8, [1]);
      device.input(8, [0xff]);
    };
    const result = session.run(() =>
      session.request({
        send: () => device.sendReport(8, [1]),
        accept: input => (input.data.getUint8(0) === 0xff ? { error: refused } : { value: 'reply' }),
        firstReplyWins
      })
    );
    if (expected === 'error') await assert.rejects(result, error => error === refused);
    else assert.equal(await result, 'reply');
    assert.equal(session.failure, undefined);
  }
});

test('a request timeout ends the session with the timeout text by default', async () => {
  const { session } = await connected({}, { input: 'construct' });
  await assert.rejects(
    session.run(() => session.request({ send: async () => {}, accept: () => undefined })),
    { code: 'timeout', message: 'Probe communication timed out. Reconnect before trying again.' }
  );
  assert.equal(session.failure.message, 'Probe communication timed out. Reconnect before trying again.');
});

test('onTimeout can end with its own error, resolve a value or reject a kept error, and learns whether send finished', async () => {
  const ended = await connected({}, { input: 'construct' });
  const own = ended.session.fail('timeout', 'Probe write acknowledgement timed out.');
  await assert.rejects(
    ended.session.run(() =>
      ended.session.request({
        send: async () => {},
        accept: () => undefined,
        onTimeout: () => ({ end: own })
      })
    ),
    error => error === own
  );
  assert.equal(ended.session.failure, own);

  const valued = await connected({}, { input: 'construct' });
  const sentFlags = [];
  const value = await valued.session.run(() =>
    valued.session.request({
      send: async () => {},
      accept: () => ({ value: 'late' }),
      onTimeout: sent => {
        sentFlags.push(sent);
        return { value: 'optional-empty' };
      }
    })
  );
  assert.equal(value, 'optional-empty');
  valued.device.input(8, [1]); // the late reply finds no request and is ignored
  assert.equal(valued.session.failure, undefined);

  const kept = await connected({}, { input: 'construct' });
  const notAnswered = kept.session.fail('timeout', 'Probe did not return the requested configuration.', {
    keepSession: true
  });
  await assert.rejects(
    kept.session.run(() =>
      kept.session.request({
        send: never,
        accept: () => undefined,
        onTimeout: sent => {
          sentFlags.push(sent);
          return { error: notAnswered };
        }
      })
    ),
    error => error === notAnswered
  );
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
  const reply = await session.run(() =>
    session.request({
      send: () => device.sendReport(8, [1]),
      accept: input => ({ value: input.data.getUint8(0) })
    })
  );
  assert.equal(reply, 2);
});

test('a reply the family cannot decode ends the session', async () => {
  const { device, session } = await connected({}, { input: 'construct' });
  device.onSend = () => device.input(8, [2]);
  await assert.rejects(
    session.run(() =>
      session.request({
        send: () => device.sendReport(8, [1]),
        accept: () => {
          throw new Error('Probe reply is malformed.');
        }
      })
    ),
    { code: 'unclassified', message: 'Probe reply is malformed.' }
  );
  assert.equal(session.failure.message, 'Probe reply is malformed.');
});

test('a send the device rejects ends the session as a transport error', async () => {
  const { device, session } = await connected({}, { input: 'construct' });
  device.sendReport = async () => {
    throw new DOMException('The device was lost.', 'NetworkError');
  };
  await assert.rejects(
    session.run(() => session.request({ send: () => device.sendReport(8, [1]), accept: () => undefined })),
    { code: 'transport', message: 'The device was lost.' }
  );
});

test('a second request while one is waiting is refused as a family bug', async () => {
  const { session } = await connected({}, { input: 'construct' });
  const first = session.request({
    send: async () => {},
    accept: () => undefined,
    onTimeout: () => ({ value: 'done' })
  });
  assert.throws(() => session.request({ send: async () => {}, accept: () => undefined }), {
    code: 'internal',
    message: 'Concurrent Probe command blocked.'
  });
  assert.equal(await first, 'done');
});

// ----- lifecycle -----

test('open refuses a device that is already open, or owned by another session, before any I/O', async () => {
  const open = new Device();
  open.opened = true;
  await assert.rejects(new Probe(open).connect(), {
    code: 'busy-elsewhere',
    message: 'Probe device is already open or opening in another session.'
  });
  assert.deepEqual(open.calls, []);

  const { device, session } = await connected();
  await assert.rejects(new Probe(device).connect(), {
    code: 'busy-elsewhere',
    message: 'Probe device is already open or opening in another session.'
  });
  assert.equal(device.count('open'), 1);
  await session.disconnect();
  const next = new Probe(device);
  await next.connect();
  assert.equal(device.opened, true);
  await next.disconnect();
});

test('open uses the family open when given one, and times out with the timeout text', async () => {
  class Mapped extends Probe {
    connect() {
      return this.enqueue(() =>
        this.open(() =>
          this.device.open().catch(error => {
            throw new Error(`Probe access was refused: ${error.message}`, { cause: error });
          })
        )
      );
    }
  }
  const refused = new Device();
  refused.open = async () => {
    refused.calls.push('open');
    throw new DOMException('Access denied.', 'NotAllowedError');
  };
  await assert.rejects(new Mapped(refused).connect(), {
    code: 'transport',
    message: 'Probe access was refused: Access denied.'
  });

  const slow = new Device();
  slow.openGate = never();
  await assert.rejects(new Probe(slow).connect(), {
    code: 'timeout',
    message: 'Probe communication timed out. Reconnect before trying again.'
  });
});

test('a family open that refuses with access-denied keeps that code through the queue and ends the session (Razer on macOS)', async () => {
  class Guarded extends Probe {
    connect() {
      return this.enqueue(() =>
        this.open(() =>
          this.device.open().catch(error => {
            throw this.fail('access-denied', `Probe could not open: ${error.message}`, { cause: error });
          })
        )
      );
    }
  }
  const refused = new Device();
  const denial = new DOMException('Failed to open the device.', 'NotAllowedError');
  refused.open = async () => {
    refused.calls.push('open');
    throw denial;
  };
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

test('an open that finishes after cancel is closed exactly once and releases the device (also with openBeforeDeadline)', async () => {
  for (const config of [{}, { openBeforeDeadline: true }]) {
    const device = new Device();
    let release;
    device.openGate = new Promise(resolve => {
      release = resolve;
    });
    const session = new Probe(device, {}, { timeoutMs: 1000, ...config });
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
  }
});

test('unplugging any member of a feature group ends the session; another device is ignored', async () => {
  const query = new Device();
  const reply = new Device();
  const group = groupSelectedFeatureInterfaces(
    [query, reply],
    new Map([
      [1, query],
      [2, reply]
    ])
  );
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
  device.removeEventListener = (type, listener) => {
    removed.push(`device ${type}`);
    EventTarget.prototype.removeEventListener.call(device, type, listener);
  };
  hid.removeEventListener = (type, listener) => {
    removed.push(`hid ${type}`);
    EventTarget.prototype.removeEventListener.call(hid, type, listener);
  };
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

test('disconnect() ends the session with a cancelled failure, dispatches that failure and closes the device', async () => {
  const { device, session } = await connected();
  const details = [];
  session.addEventListener('disconnect', event => details.push(event.detail));
  await session.disconnect();
  assert.equal(details.length, 1);
  assert.equal(details[0], session.failure);
  assert.equal(details[0].code, 'cancelled');
  assert.equal(details[0].message, 'Probe session cancelled.');
  assert.equal(device.opened, false);
});

test('a close that fails rejects disconnect() as close-failed with the closer message', async () => {
  const { device, session } = await connected();
  device.close = async () => {
    device.calls.push('close');
  };
  await assert.rejects(session.disconnect(), {
    code: 'close-failed',
    message: 'Probe device remained open after close.'
  });
});

test('check() refuses a changed identity; with endOnIdentityChange (HID++) it also ends the session', async () => {
  const lenient = await connected();
  lenient.session.identity = false;
  assert.throws(() => lenient.session.check(), { code: 'identity-changed' });
  assert.equal(lenient.session.failure, undefined);

  const strict = await connected({}, { endOnIdentityChange: true });
  strict.session.identity = false;
  assert.throws(() => strict.session.check(), { code: 'identity-changed' });
  assert.equal(strict.session.failure.code, 'identity-changed');
  assert.throws(
    () => strict.session.check(),
    error => error === strict.session.failure
  );
});

test('requireOpen refuses before connect and after the device closed underneath', async () => {
  const device = new Device();
  const session = new Probe(device);
  assert.throws(() => session.requireOpen(), {
    code: 'not-connected',
    message: 'Connect the Probe device first.'
  });
  await session.connect();
  session.requireOpen();
  device.opened = false;
  assert.throws(() => session.requireOpen(), { code: 'not-connected' });
});

// ----- feature polling -----

test('pollFeature accepts the last allowed reply and never waits before the first or after the last receive', async () => {
  for (const ready of [true, false]) {
    const { session, device } = await connected();
    const events = [];
    let reads = 0;
    const exhausted = session.fail('device-not-ready', 'Probe stayed busy.');
    device.receiveFeatureReport = async reportId => {
      assert.equal(reportId, 7);
      events.push('get');
      return new DataView(Uint8Array.of(++reads).buffer);
    };
    const polling = session.pollFeature({
      reportId: 7,
      attempts: 3,
      accept: view => (ready && view.getUint8(0) === 3 ? 0 : undefined),
      wait: async () => {
        events.push('wait');
      },
      exhausted: () => {
        assert.equal(ready, false);
        return exhausted;
      }
    });
    if (ready) assert.equal(await polling, 0);
    else await assert.rejects(polling, error => error === exhausted);
    assert.deepEqual(events, ['get', 'wait', 'get', 'wait', 'get']);
    await session.disconnect();
  }
});

test('pollFeature does not retry or replace receive, decoder or wait failures', async () => {
  for (const failureAt of ['receive', 'decode', 'wait']) {
    const { session, device } = await connected();
    const failure = new Error(`Probe ${failureAt} failed.`);
    let reads = 0;
    let waits = 0;
    device.receiveFeatureReport = async () => {
      reads++;
      if (failureAt === 'receive') throw failure;
      return new DataView(new ArrayBuffer(1));
    };
    await assert.rejects(
      session.pollFeature({
        reportId: 1,
        attempts: 3,
        accept: () => {
          if (failureAt === 'decode') throw failure;
          return undefined;
        },
        wait: async () => {
          waits++;
          throw failure;
        },
        exhausted: () => assert.fail('an earlier failure must propagate')
      }),
      error => error === failure
    );
    assert.equal(reads, 1);
    assert.equal(waits, failureAt === 'wait' ? 1 : 0);
    await session.disconnect();
  }
});

// ----- stable reads -----

test('readStable waits for the first read before starting the second and returns the second snapshot', async () => {
  const session = new Probe(new Device());
  const first = { value: 1 };
  const second = { value: 1 };
  let finishFirst;
  const pending = new Promise(resolve => {
    finishFirst = resolve;
  });
  let reads = 0;
  const result = session.readStable(
    () => (++reads === 1 ? pending : Promise.resolve(second)),
    (before, after) => {
      assert.equal(before, first);
      assert.equal(after, second);
      return true;
    },
    () => assert.fail('matching reads must not construct a failure')
  );
  await tick();
  assert.equal(reads, 1);
  finishFirst(first);
  assert.equal(await result, second);
  assert.equal(reads, 2);
});

test('readStable propagates each original failure without retrying or replacing its error policy', async () => {
  const session = new Probe(new Device());
  for (const failureAt of ['first', 'second', 'compare', 'mismatch']) {
    const error = new DeviceError('changed-during-read', failureAt, { keepSession: true, refresh: true });
    let reads = 0;
    let changes = 0;
    await assert.rejects(
      session.readStable(
        async () => {
          reads++;
          if (failureAt === (reads === 1 ? 'first' : 'second')) throw error;
          return reads;
        },
        () => {
          if (failureAt === 'compare') throw error;
          return false;
        },
        () => {
          changes++;
          return error;
        }
      ),
      caught => caught === error && caught.keepSession && caught.refresh
    );
    assert.equal(reads, failureAt === 'first' ? 1 : 2);
    assert.equal(changes, failureAt === 'mismatch' ? 1 : 0);
  }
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

test('writeSetting checks an ended session, then consent, then the gate, then prepare; a refusal sends nothing and emits nothing', async () => {
  const { device, session } = await connected();
  const seen = phases(session);
  let prepared = 0;
  const prepare = () => {
    prepared++;
    return async () => {
      await session.sending(() => session.io(() => device.sendFeatureReport(1, [1])));
      return 'written';
    };
  };
  await assert.rejects(session.writeSetting({ setting: 'dpi' }, undefined, prepare), {
    code: 'consent-required',
    keepSession: true,
    message: 'Explicit confirmation is required for Probe writes.'
  });
  await assert.rejects(session.writeSetting({ setting: 'dpi' }, { confirm: false }, prepare), {
    code: 'consent-required'
  });

  // The gate runs on the shown state before prepare(): read-only first, then the setting and its item.
  session.showState({ ...STATE, writeMode: 'read-only' });
  await assert.rejects(session.writeSetting({ setting: 'dpi' }, yes, prepare), {
    code: 'read-only',
    keepSession: true,
    setting: 'dpi',
    message: 'Probe settings are read-only. Read settings again before applying.'
  });
  await assert.rejects(
    session.writeSetting({ setting: 'dpi' }, yes, () => {
      throw new Error('Probe DPI must be a multiple of 100.');
    }),
    { code: 'read-only' }
  );
  session.showState(STATE);
  for (const target of [{ setting: 'pollingRate' }, { setting: 'dpiStage', item: 3 }]) {
    await assert.rejects(session.writeSetting(target, yes, prepare), {
      code: 'unavailable',
      keepSession: true,
      setting: target.setting,
      message: 'Probe does not offer this setting in the current settings.'
    });
  }
  assert.equal(prepared, 0);

  await assert.rejects(
    session.writeSetting({ setting: 'dpi' }, yes, () => {
      throw new Error('Probe DPI must be a multiple of 100.');
    }),
    { code: 'unclassified', keepSession: true, message: 'Probe DPI must be a multiple of 100.' }
  );
  // A family's own validation error from prepare() is kept too, with its code, message and details.
  const range = { min: 100, max: 1600 };
  const invalid = session.fail('invalid-value', 'Probe DPI is out of range.', {
    setting: 'dpi',
    params: range
  });
  assert.equal(invalid.keepSession, false);
  await assert.rejects(
    session.writeSetting({ setting: 'dpi' }, yes, () => {
      throw invalid;
    }),
    {
      code: 'invalid-value',
      message: 'Probe DPI is out of range.',
      setting: 'dpi',
      params: range,
      keepSession: true
    }
  );

  assert.deepEqual(seen, []);
  assert.deepEqual(device.writes(), []);
  assert.equal(session.failure, undefined);

  // An ended session rejects with its terminal failure before consent, the gate or prepare().
  session.cancel();
  for (const consent of [undefined, yes]) {
    const rejected = await session
      .writeSetting({ setting: 'pollingRate' }, consent, prepare)
      .catch(error => error);
    assert.equal(rejected, session.failure);
    assert.equal(rejected.code, 'cancelled');
    assert.equal(rejected.terminal, true);
  }
  assert.equal(prepared, 0);
});

test('with no shown state a write queues behind the connect ahead of it, and sending() checks what that connect showed', async () => {
  const device = new Device();
  const session = new Probe(device);
  const connecting = session.connect();
  const written = await session.writeSetting({ setting: 'dpi' }, yes, () => async () => {
    await session.sending(() => session.io(() => device.sendFeatureReport(1, [1])));
    return 'written';
  });
  await connecting;
  assert.deepEqual(written, { state: 'written' });
  assert.deepEqual(device.writes(), ['set 1 01']);

  const fresh = new Device();
  const unoffered = new Probe(fresh);
  const connectingAgain = unoffered.connect();
  const refused = await unoffered
    .writeSetting({ setting: 'pollingRate' }, yes, () => async () => {
      await unoffered.sending(() => unoffered.io(() => fresh.sendFeatureReport(1, [1])));
    })
    .catch(error => error);
  await connectingAgain;
  assert.equal(refused.code, 'unavailable');
  assert.equal(refused.keepSession, true);
  assert.deepEqual(fresh.writes(), []);
});

test('a write requested after the identity changed ends the session in the queue and sends nothing', async () => {
  const { device, session } = await connected();
  const ended = [];
  session.addEventListener('disconnect', event => ended.push(event.detail));
  session.identity = false;
  const failure = await session
    .writeSetting({ setting: 'dpi' }, yes, () => async () => {
      await session.sending(() => session.io(() => device.sendFeatureReport(1, [1])));
    })
    .catch(error => error);
  assert.equal(failure.code, 'identity-changed');
  assert.equal(failure.terminal, true);
  assert.deepEqual(ended, [failure]);
  assert.deepEqual(device.writes(), []);
});

test('a prepare() that ends the session rejects with that terminal failure, not a kept one', async () => {
  const { session } = await connected({}, { endOnIdentityChange: true });
  session.identity = false;
  const rejected = await session
    .writeSetting({ setting: 'dpi' }, yes, () => {
      session.check();
      return async () => {};
    })
    .catch(error => error);
  assert.equal(rejected, session.failure);
  assert.equal(rejected.code, 'identity-changed');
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
  assert.deepEqual(result, { state: 'written' });
  assert.deepEqual(seen, ['checking', 'sending', 'verifying', 'verifying', 'sending']);
  assert.deepEqual(device.writes(), ['set 1 01']);
});

test('sending() is refused outside writeSetting', async () => {
  const { device, session } = await connected();
  await assert.rejects(
    session.sending(() => device.sendFeatureReport(1, [1])),
    { code: 'internal' }
  );
  await session.writeSetting(
    { setting: 'dpiStage', item: 2 },
    yes,
    () => () => session.sending(async () => {})
  );
});

test('sending() checks the state a read queued ahead of the write left behind', async () => {
  const { device, session } = await connected();
  const seen = phases(session);
  const write = () =>
    session.writeSetting({ setting: 'dpi' }, yes, () => async () => {
      await session.sending(() => session.io(() => device.sendFeatureReport(1, [1])));
    });

  // Each write passes the pre-check when it is called; the read queued ahead of it then changes the state.
  const readOnlyRead = session.run(async () => {
    session.showState({ ...STATE, writeMode: 'read-only' });
  });
  const readOnly = await write().catch(error => error);
  await readOnlyRead;
  assert.equal(readOnly.code, 'read-only');
  assert.equal(readOnly.message, 'Probe settings are read-only. Read settings again before applying.');
  assert.equal(readOnly.setting, 'dpi');
  assert.equal(readOnly.keepSession, true);
  assert.equal(readOnly.mayHaveChanged, false);

  session.showState(STATE);
  const unofferingRead = session.run(async () => {
    session.showState({ ...STATE, dpi: undefined });
  });
  const unavailable = await write().catch(error => error);
  await unofferingRead;
  assert.equal(unavailable.code, 'unavailable');
  assert.equal(unavailable.message, 'Probe does not offer this setting in the current settings.');
  assert.equal(unavailable.setting, 'dpi');
  assert.equal(unavailable.keepSession, true);
  assert.equal(unavailable.mayHaveChanged, false);

  session.showState(STATE);
  const clearingRead = session.run(async () => {
    session.state = undefined;
  });
  const notConnected = await write().catch(error => error);
  await clearingRead;
  assert.equal(notConnected.code, 'not-connected');
  assert.equal(notConnected.message, 'Connect the Probe device first.');
  assert.equal(notConnected.keepSession, true);
  assert.equal(notConnected.mayHaveChanged, false);

  assert.deepEqual(seen, ['checking', 'checking', 'checking']);
  assert.deepEqual(device.writes(), []);
  assert.equal(session.failure, undefined);
});

test('an error after a frame was sent says the device may have changed; an error before it does not', async () => {
  const early = await connected();
  const before = await early.session
    .writeSetting({ setting: 'dpi' }, yes, () => async () => {
      throw new Error('Probe encoder failed.');
    })
    .catch(error => error);
  assert.equal(before.mayHaveChanged, false);

  const late = await connected();
  const after = await late.session
    .writeSetting({ setting: 'dpi' }, yes, () => async () => {
      await late.session.sending(() => late.session.io(() => late.device.sendFeatureReport(1, [1])));
      throw late.session.fail('readback-mismatch', 'Probe readback differs.', {
        setting: 'dpi',
        expected: 800,
        observed: 400,
        keepSession: true,
        refresh: true
      });
    })
    .catch(error => error);
  assert.equal(after.mayHaveChanged, true);
  assert.equal(late.session.refreshRequired, true);
  assert.equal(late.session.failure, undefined);
});

// ----- composition root -----

test('the registry gives a session navigator.hid, unless the caller brings its own hidApi', () => {
  const channel = () => ({
    usagePage: 0xff05,
    usage: 1,
    children: [],
    inputReports: [],
    outputReports: [],
    featureReports: [{ reportId: 9, items: [{ reportSize: 8, reportCount: 8 }] }]
  });
  class Incott extends Device {
    vendorId = 0x093a;
    productId = 0x622c;
    collections = [channel()];
  }
  const browserHid = new EventTarget();
  Object.defineProperty(globalThis.navigator, 'hid', { value: browserHid, configurable: true });
  try {
    const device = new Incott();
    const session = registry.createMouseSession(device);
    const ended = [];
    session.addEventListener('disconnect', event => ended.push(event.detail));
    browserHid.dispatchEvent(unplug(device));
    assert.equal(ended.length, 1);

    const own = new EventTarget();
    const other = new Incott();
    const mine = registry.createMouseSession(other, { hidApi: own });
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

test('write transition ownership clones proof and cannot leak into later success or failure', async () => {
  const { session } = await connected();
  const proof = {
    intent: { kind: 'scalar', setting: 'dpi', value: 1600 },
    before: { settingsTarget: 'old' },
    fromTarget: 'old',
    toTarget: 'new'
  };
  assert.throws(() => session.attachWriteTransition(proof), { code: 'internal' });
  const first = await session.writeSetting({ setting: 'dpi' }, yes, () => async () => {
    session.attachWriteTransition(proof);
    proof.before.settingsTarget = 'mutated';
    return 'first';
  });
  assert.equal(first.state, 'first');
  assert.equal(first.transition.before.settingsTarget, 'old');
  assert.throws(() => session.attachWriteTransition(proof), { code: 'internal' });
  await assert.rejects(
    session.writeSetting({ setting: 'dpi' }, yes, () => async () => {
      session.attachWriteTransition(proof);
      throw session.fail('invalid-value', 'fixture failure', { keepSession: true });
    })
  );
  const next = await session.writeSetting({ setting: 'dpi' }, yes, () => async () => 'next');
  assert.deepEqual(next, { state: 'next' });
  await session.disconnect();
});
