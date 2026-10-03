// I/O trace preload for the protocol tests.
//
// Records, per test and per device, every call a protocol session makes on its
// HID device (open, close, sendReport, sendFeatureReport, receiveFeatureReport)
// and the ms of every setTimeout scheduled by code under lib/protocols/. Two
// recordings of the same tests, one before and one after a refactor, are then
// compared by scripts/io-trace-diff.mjs. An empty diff means the refactor sent
// the same bytes, in the same order, with the same delays.
//
// Record (scripts/io-trace-record.mjs runs this for every mouse and keyboard family):
//   IO_TRACE_DIR=/tmp/trace/head node --import ./tests/helpers/io-trace.mjs --test tests/hid-incott-session.test.mjs
// Compare:
//   node scripts/io-trace-diff.mjs /tmp/trace/base /tmp/trace/head
//
// How it hooks in, without editing any test or protocol file:
// - A module hook serves 'vite' to test files through a small shim whose
//   createServer() adds one transform plugin (io-trace-transform.mjs). The
//   plugin inserts `globalThis.__ioTrace?.(device, family)` as the first
//   statement of every `export function create*Session(device` under
//   lib/protocols/.
// - __ioTrace shadows the device methods on the device instance itself, so the
//   object the session holds is still the test's own object.
// - The same module hook serves 'node:test' through a shim that runs each test
//   body inside an AsyncLocalStorage scope, so a record made by a timer or a
//   promise callback is filed under the test that started it.
// - __ioTrace also enters a device scope, so a timer, a random value or a
//   clock read made by that session's code is filed under its device. Tests
//   that drive many devices at once interleave them differently from run to
//   run; each device's own stream does not change.
// - globalThis.setTimeout becomes an accessor. It records the ms when the
//   direct caller is a lib/protocols/ file, then calls whatever function the
//   test installed (Incott's test remaps its vendor delays after import).
// - Date.now(), when called from a lib/protocols/ file, reads a clock per
//   device that starts at a fixed time and moves forward only when a protocol
//   timer of that device fires. Finalmouse's readback deadline then takes the
//   same number of retries, with the same waits, on every run. A protocol loop
//   that watched Date.now() without ever waiting on a timer would never end
//   under the trace; no registered family has one.
// - crypto.getRandomValues and crypto.randomUUID are seeded per test and
//   device, so a random handshake challenge is the same bytes on every run.
//
// Output: one JSONL file per test file under $IO_TRACE_DIR, one line per test
// that ran, even a test that recorded nothing, so the diff can tell a test that
// lost its device calls from a test that did not run:
//   {"file":"tests/x.test.mjs","test":"name","events":[...]}
// Events:
//   {"k":"create","f":"incott","d":0,"hid":"3554:f58a"}
//   {"k":"call","f":"incott","d":0,"m":"sendFeatureReport","id":9,"x":"8f00000000000000"}
//   {"k":"timer","d":0,"ms":10,"src":"incott-session.ts"}
// d is the device's index within the test, in the order sessions were first
// created for it. hid is the device's vendorId:productId in hex when the
// session was created, so the diff never pairs two different devices. A timer
// made outside any device scope has no d.

import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdirSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const transformModule = new URL('./io-trace-transform.mjs', import.meta.url).href;

const outputDir = process.env.IO_TRACE_DIR;
if (!outputDir) throw new Error('io-trace: set IO_TRACE_DIR to the directory that receives the trace.');

const testsDir = pathToFileURL(resolve('tests')).href + '/';
const testFile = process.argv[1] ? relative(process.cwd(), process.argv[1]) : '';
const FILE_SCOPE = '(file)';
const NO_DEVICE = 'none';
const CLOCK_START = Date.UTC(2026, 0, 1);
const DEVICE_METHODS = ['open', 'close', 'sendReport', 'sendFeatureReport', 'receiveFeatureReport'];
const REPORT_METHODS = new Set(['sendReport', 'sendFeatureReport', 'receiveFeatureReport']);

const currentTest = new AsyncLocalStorage();
const currentDevice = new AsyncLocalStorage();
const traces = new Map();

function testKey() {
  return currentTest.getStore() ?? FILE_SCOPE;
}

function traceFor(key) {
  let trace = traces.get(key);
  if (!trace) {
    trace = { events: [], devices: new WeakMap(), deviceCount: 0, random: new Map(), clocks: new Map() };
    traces.set(key, trace);
  }
  return trace;
}

function currentTrace() {
  return traceFor(testKey());
}

// ----- device calls -----

function hex(data) {
  if (data === undefined) return undefined;
  let bytes;
  if (data instanceof ArrayBuffer) bytes = new Uint8Array(data);
  else if (ArrayBuffer.isView(data)) bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  else if (Array.isArray(data)) bytes = Uint8Array.from(data);
  else return `unreadable:${Object.prototype.toString.call(data)}`;
  return Buffer.from(bytes).toString('hex');
}

/** The device's index in this test: the order in which the test first created a session for it. */
function deviceIndex(trace, device) {
  let index = trace.devices.get(device);
  if (index === undefined) {
    index = trace.deviceCount++;
    trace.devices.set(device, index);
  }
  return index;
}

const wrappedDevices = new WeakSet();

function wrapDeviceMethods(device, family) {
  wrappedDevices.add(device);
  for (const method of DEVICE_METHODS) {
    const original = device[method];
    if (typeof original !== 'function') continue;
    const traced = function (...args) {
      const trace = currentTrace();
      const event = { k: 'call', f: family, d: deviceIndex(trace, device), m: method };
      if (REPORT_METHODS.has(method)) event.id = args[0];
      if (method === 'sendReport' || method === 'sendFeatureReport') event.x = hex(args[1]);
      trace.events.push(event);
      return original.apply(this, args);
    };
    Object.defineProperty(device, method, {
      value: traced,
      configurable: true,
      writable: true,
      enumerable: false
    });
  }
}

/** A USB id as four hex digits; anything else a fake device holds, as text. */
function usbId(value) {
  return typeof value === 'number' ? value.toString(16).padStart(4, '0') : String(value);
}

function traceDevice(device, family) {
  if (!device || typeof device !== 'object') return;
  const trace = currentTrace();
  const index = deviceIndex(trace, device);
  const hid = `${usbId(device.vendorId)}:${usbId(device.productId)}`;
  trace.events.push({ k: 'create', f: family, d: index, hid });
  if (!wrappedDevices.has(device)) wrapDeviceMethods(device, family);
  // The rest of this create call, and everything it schedules, belongs to this device.
  currentDevice.enterWith(index);
}

globalThis.__ioTrace = traceDevice;

function deviceKey() {
  return currentDevice.getStore() ?? NO_DEVICE;
}

// ----- per-test scope for node:test -----

const RUNNERS = new Set(['test', 'it', 'describe', 'suite', 'skip', 'only', 'todo']);

function scoped(body) {
  const run = function (context, ...rest) {
    const key = context?.fullName ?? context?.name ?? FILE_SCOPE;
    traceFor(key); // the test ran: it gets a line even if it records nothing
    return currentTest.run(key, () => currentDevice.run(undefined, () => body.call(this, context, ...rest)));
  };
  // node:test picks the callback style from the body's declared arity.
  Object.defineProperty(run, 'length', { value: body.length });
  return run;
}

const wrappedRunners = new Map();

export function wrapRunner(runner) {
  if (wrappedRunners.has(runner)) return wrappedRunners.get(runner);
  const wrapped = function (...args) {
    const last = args.length - 1;
    if (typeof args[last] === 'function') args[last] = scoped(args[last]);
    return runner.apply(this, args);
  };
  wrappedRunners.set(runner, wrapped);
  for (const [key, value] of Object.entries(runner)) {
    wrapped[key] = RUNNERS.has(key) && typeof value === 'function' ? wrapRunner(value) : value;
  }
  return wrapped;
}

// ----- module hooks: serve 'vite' and 'node:test' to test files through shims -----

const self = import.meta.url;

function viteShim(realUrl) {
  return [
    `import * as real from ${JSON.stringify(realUrl)};`,
    `import { ioTracePlugin } from ${JSON.stringify(transformModule)};`,
    `export * from ${JSON.stringify(realUrl)};`,
    'export function createServer(config = {}) {',
    '  return real.createServer({ ...config, plugins: [...(config.plugins ?? []), ioTracePlugin()] });',
    '}'
  ].join('\n');
}

function nodeTestShim() {
  return [
    "import * as real from 'node:test';",
    `import { wrapRunner } from ${JSON.stringify(self)};`,
    'const test = wrapRunner(real.test);',
    'export default test;',
    'export { test };',
    'export const it = wrapRunner(real.it), describe = wrapRunner(real.describe), suite = wrapRunner(real.suite);',
    'export const only = wrapRunner(real.only), skip = wrapRunner(real.skip), todo = wrapRunner(real.todo);',
    'export const { after, afterEach, assert, before, beforeEach, mock, run, snapshot } = real;'
  ].join('\n');
}

const asModule = source => `data:text/javascript,${encodeURIComponent(source)}`;

registerHooks({
  resolve(specifier, context, nextResolve) {
    const fromTests = context.parentURL?.startsWith(testsDir);
    if (fromTests && specifier === 'node:test') return { url: asModule(nodeTestShim()), shortCircuit: true };
    if (fromTests && specifier === 'vite') {
      const real = nextResolve(specifier, context);
      return { url: asModule(viteShim(real.url)), shortCircuit: true };
    }
    return nextResolve(specifier, context);
  }
});

// ----- protocol timers and clock -----

/** The lib/protocols/ file that called `wrapper`, or undefined when the caller is elsewhere. */
function protocolCaller(wrapper) {
  const holder = {};
  Error.captureStackTrace(holder, wrapper);
  const caller = holder.stack.split('\n')[1] ?? '';
  return /\/lib\/protocols\/([^:)]+)/.exec(caller)?.[1];
}

function clockOf(trace, device) {
  return trace.clocks.get(device) ?? 0;
}

function advanceClock(trace, device, ms) {
  trace.clocks.set(device, clockOf(trace, device) + (typeof ms === 'number' && ms > 0 ? ms : 0));
}

let installedSetTimeout = globalThis.setTimeout;
const timerWrappers = new WeakMap();
const timerInners = new WeakMap();

function recordingSetTimeout(inner) {
  if (typeof inner !== 'function') return inner;
  let wrapper = timerWrappers.get(inner);
  if (!wrapper) {
    wrapper = function setTimeout(callback, ms, ...args) {
      const source = protocolCaller(wrapper);
      if (!source || typeof callback !== 'function') return inner.call(this, callback, ms, ...args);
      const trace = currentTrace();
      const device = deviceKey();
      const event = { k: 'timer', ms: typeof ms === 'number' ? ms : null, src: source };
      if (device !== NO_DEVICE) event.d = device;
      trace.events.push(event);
      const fire = (...values) => {
        advanceClock(trace, device, ms);
        return callback(...values);
      };
      return inner.call(this, fire, ms, ...args);
    };
    timerWrappers.set(inner, wrapper);
    timerInners.set(wrapper, inner);
  }
  return wrapper;
}

Object.defineProperty(globalThis, 'setTimeout', {
  configurable: true,
  enumerable: true,
  get() {
    return recordingSetTimeout(installedSetTimeout);
  },
  set(value) {
    installedSetTimeout = timerInners.get(value) ?? value;
  }
});

const realNow = Date.now;
Date.now = function now() {
  if (!protocolCaller(now)) return realNow.call(Date);
  return CLOCK_START + clockOf(currentTrace(), deviceKey());
};

// ----- deterministic randomness -----

function hashSeed(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return hash;
}

// mulberry32: small, fast and good enough for test fixtures.
function seededRandom(seed) {
  let state = hashSeed(seed);
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) & 0xff;
  };
}

function randomBytes(length) {
  const trace = currentTrace();
  const device = deviceKey();
  let next = trace.random.get(device);
  if (!next) {
    next = seededRandom(`${testFile}\u0000${testKey()}\u0000${device}`);
    trace.random.set(device, next);
  }
  return Uint8Array.from({ length }, next);
}

const webCrypto = globalThis.crypto;
const realGetRandomValues = webCrypto.getRandomValues.bind(webCrypto);

Object.defineProperty(webCrypto, 'getRandomValues', {
  configurable: true,
  writable: true,
  value(array) {
    realGetRandomValues(array); // keeps the real type and size checks
    new Uint8Array(array.buffer, array.byteOffset, array.byteLength).set(randomBytes(array.byteLength));
    return array;
  }
});

Object.defineProperty(webCrypto, 'randomUUID', {
  configurable: true,
  writable: true,
  value() {
    const bytes = randomBytes(16);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const text = Buffer.from(bytes).toString('hex');
    return `${text.slice(0, 8)}-${text.slice(8, 12)}-${text.slice(12, 16)}-${text.slice(16, 20)}-${text.slice(20)}`;
  }
});

// ----- output -----

function outputName(file) {
  return `${file.replace(/[\\/]/g, '__')}.jsonl`;
}

process.on('exit', () => {
  if (!testFile || !traces.size) return;
  const lines = [...traces].map(([test, trace]) =>
    JSON.stringify({ file: testFile, test, events: trace.events })
  );
  mkdirSync(outputDir, { recursive: true });
  writeFileSync(resolve(outputDir, outputName(testFile)), `${lines.join('\n')}\n`);
});
