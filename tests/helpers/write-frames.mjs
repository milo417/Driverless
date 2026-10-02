// Which outgoing HID frames are writes, for every registered mouse family.
//
// Test-only (design principle P4): production code has no runtime byte
// classifier. The tests use these rules to check that a write frame only leaves
// a session inside sending() (tests/hid-core-write-phases.test.mjs) and never
// leaves it when the write gate refuses (tests/hid-core-gate-registry.test.mjs).
//
// Families are named as the I/O trace names them: the session module without
// "-session" (incott, pulsar-vmouse, steelseries-aerox), and hidpp for
// hidpp-session.ts. Each rule is derived from the family's own frame builders.
//
// Every registered family has a rule. HID++ is the one that also reads the
// replies, because its feature indices are assigned by the device; gwolves-htm
// has no write encoder, so every send but its profile selector is a write.
//
// A frame is {method, reportId, bytes}: one sendReport or sendFeatureReport
// call, with its payload as a Uint8Array. Reads through receiveFeatureReport
// carry no payload and are never writes.
//
// The end of this file is the recorder the write-phase test preloads into a
// replay of the family tests (recordWritePhases).

import { mkdirSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const sent = (frame, method) => frame.method === method;
const output = frame => sent(frame, 'sendReport');
const feature = frame => sent(frame, 'sendFeatureReport');

/**
 * The 16-byte report-8 EEPROM protocol shared by EEPROM16, AULA, Scyrox,
 * Pulsar cMouse and G-Wolves HTX: opcode 7 writes, opcode 8 reads, and the
 * handshake and status queries use other opcodes.
 */
const eepromWrite = frame => output(frame) && frame.bytes[0] === 7;

/** CompX and KO-ONE: byte 5 is the command, and every read command has bit 7 set. */
const compxWrite = frame => feature(frame) && frame.bytes[5] < 0x80;

const NINJUTSO_READS = new Set([9, 13, 16, 21, 38, 40]);
const KSNAKE_WRITES = new Set([0x09, 0x0f]);
const STEELSERIES_WRITES = new Set([0x04, 0x09, 0x0b]);
const MCHOSE_READS = new Set([0x06, 0x67]);
const KEYCHRON_WRITES = new Set([0x40, 0x41, 0x42]);
const NAPE_USER = 0xa7;
const NAPE_USER_WRITES = new Set([0x0e, 0x22, 0x23, 0x29, 0x2d, 0x34, 0x39, 0x3d]);
const NAPE_BINDING_WRITES = new Set([0x05, 0x15]);

export const WRITE_FRAMES = {
  valkyrie: {
    isWrite: frame => feature(frame) && frame.bytes[0] < 0x80
  },
  scyrox: {
    isWrite: eepromWrite
  },
  darmoshark: {
    // Reads use subcommand (byte 3) 0, 1 or 3; so do the save (command 10) and
    // the profile switch (command 2). Every other write uses subcommand 2, 4 or 5.
    isWrite: frame =>
      output(frame) && ([2, 10].includes(frame.bytes[0]) || [2, 4, 5].includes(frame.bytes[3]))
  },
  incott: {
    isWrite: frame => feature(frame) && frame.bytes[0] < 0x80
  },
  pwnage: {
    isWrite: frame => feature(frame) && (frame.bytes[5] & 0x80) === 0
  },
  aula: {
    isWrite: eepromWrite
  },
  koone: {
    isWrite: compxWrite
  },
  hidpp: {
    // Feature indices are assigned by the device, so a frame names its feature
    // only through the index the ROOT getFeature reply returned.
    classifier: hidppClassifier
  },
  compx: {
    isWrite: compxWrite
  },
  finalmouse: {
    // Reads and writes both set bit 7 on the command; a read carries no payload.
    isWrite: frame => output(frame) && frame.bytes[2] > 0
  },
  razer: {
    // Byte 7 is the command id; every read id has bit 7 set.
    isWrite: frame => feature(frame) && frame.bytes[7] < 0x80
  },
  'pulsar-vmouse': {
    // Byte 2 is the direction: 1 reads, 2 writes.
    isWrite: frame => feature(frame) && frame.bytes[2] === 2
  },
  'pulsar-cmouse': {
    isWrite: eepromWrite
  },
  mchose: {
    // Frames are inverted on the wire; only the identity and settings commands read.
    isWrite: frame => feature(frame) && !MCHOSE_READS.has(frame.bytes[0] ^ 0xff)
  },
  corsair: {
    isWrite: frame => feature(frame) && frame.bytes[0] === 7
  },
  rapoo: {
    isWrite: frame => output(frame) && frame.bytes[1] === 0xa5
  },
  asus: {
    // 0x12 reads; 0x51 sets a field and 0x50 saves.
    isWrite: frame => output(frame) && frame.bytes[0] !== 0x12
  },
  roccat: {
    // Report 4 selects the profile the next read returns; report 6 stores settings.
    isWrite: frame => feature(frame) && frame.reportId === 6
  },
  ninjutso: {
    isWrite: frame => feature(frame) && !NINJUTSO_READS.has(frame.bytes[0])
  },
  eeprom16: {
    isWrite: eepromWrite
  },
  endgame: {
    // Report 0xa1 carries the configuration query; report 0xa0 stores the configuration.
    isWrite: frame => feature(frame) && frame.reportId === 0xa0
  },
  'endgame-profile': {
    // Command 52 saves a page; 17 and 19 initialise and 51 reads.
    isWrite: frame => feature(frame) && frame.bytes[1] === 52
  },
  keychron: {
    // Status (6), receiver (3) and sleep GET (0x0a 2) read; 0x40-0x42 and sleep SET (0x0a 1) write.
    isWrite: frame =>
      output(frame) &&
      (KEYCHRON_WRITES.has(frame.bytes[0]) || (frame.bytes[0] === 0x0a && frame.bytes[1] === 1))
  },
  gwolves: {
    isWrite: eepromWrite
  },
  'gwolves-htm': {
    // Read-only adapter: its only sends are the report-5 profile selectors and its codec has no write
    // encoder, so any other send would be a write.
    isWrite: frame => !(feature(frame) && frame.reportId === 5)
  },
  steelseries: {
    isWrite: frame => output(frame) && STEELSERIES_WRITES.has(frame.bytes[0])
  },
  'steelseries-aerox': {
    isWrite: frame => output(frame) && frame.bytes[0] < 0x80
  },
  nape: {
    isWrite: frame =>
      output(frame) &&
      (NAPE_BINDING_WRITES.has(frame.bytes[0]) ||
        (frame.bytes[0] === NAPE_USER && NAPE_USER_WRITES.has(frame.bytes[1])))
  },
  glorious: {
    // Report 5 selects the stored profile the next read returns; report 4 stores it.
    isWrite: frame => feature(frame) && frame.reportId === 4
  },
  ksnake: {
    isWrite: frame => output(frame) && KSNAKE_WRITES.has(frame.bytes[1])
  },
  zaunkoenig: {
    // Reads are receiveFeatureReport only; the one send stores the configuration word.
    isWrite: feature
  }
};

// ----- HID++ -----

/** HID++ 2.0 feature id -> the function that changes the device (function << 4, as the frame carries it). */
const HIDPP_SETTERS = new Map([
  [0x2201, 0x30], // adjustable DPI: setSensorDpi
  [0x2202, 0x60], // extended DPI: setDpiForSensor
  [0x8060, 0x20], // report rate: setReportRate
  [0x8061, 0x30], // extended report rate: setReportRate
  [0x8100, 0x10] // onboard profiles: setMode
]);

/**
 * Learns which feature sits at which index from the ROOT getFeature exchanges
 * (feature index 0, function 0): the request names the feature id, the reply
 * with the same device index and software id returns its index.
 */
function hidppClassifier() {
  const asked = new Map();
  const features = new Map();
  const key = (bytes, index) => `${bytes[0]}:${index}`;
  const isRootLookup = bytes => bytes[1] === 0 && (bytes[2] & 0xf0) === 0;
  return {
    isWrite(frame) {
      if (!output(frame)) return false;
      const { bytes } = frame;
      if (isRootLookup(bytes)) asked.set(`${bytes[0]}:${bytes[2] & 0x0f}`, (bytes[3] << 8) | bytes[4]);
      const id = features.get(key(bytes, bytes[1]));
      return id !== undefined && HIDPP_SETTERS.get(id) === (bytes[2] & 0xf0);
    },
    see({ bytes }) {
      if (!isRootLookup(bytes)) return;
      const id = asked.get(`${bytes[0]}:${bytes[2] & 0x0f}`);
      if (id !== undefined && bytes[3]) features.set(key(bytes, bytes[3]), id);
    }
  };
}

// ----- per device -----

const ignoreInput = () => {};

/**
 * The classifier for one device of `family`: isWrite(frame) for each outgoing
 * frame and see(input) for each input report. Undefined for a family with no
 * rule.
 */
export function writeFrameClassifier(family) {
  const rule = WRITE_FRAMES[family];
  if (!rule) return undefined;
  return rule.classifier ? rule.classifier() : { isWrite: rule.isWrite, see: ignoreInput };
}

/** The bytes of a BufferSource, copied. */
export function frameBytes(data) {
  if (data instanceof ArrayBuffer) return new Uint8Array(data.slice(0));
  if (ArrayBuffer.isView(data))
    return new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
  return Uint8Array.from(data ?? []);
}

// ----- sending() call sites -----

const SENDING_CALL = /this\.sending\(/g;

/** The site of the character at `index` in `source`: '<file>:line:column'. */
function siteAt(source, index, file) {
  const lines = source.slice(0, index).split('\n');
  return `${file}:${lines.length}:${lines.at(-1).length + 1}`;
}

/** The site of every this.sending( call in a protocol file; `file` is its path from the repository root. */
export function sendingSites(source, file) {
  return [...source.matchAll(SENDING_CALL)].map(match => siteAt(source, match.index, file));
}

/**
 * Names every this.sending( call for the recorder, on the same line so line
 * numbers do not move. Each call becomes
 *   (globalThis.__sendingSite?.('<site>'),this).sending(
 * which is still a call of this.sending.
 */
function markSendingCalls(code, file) {
  return code.replace(
    SENDING_CALL,
    (call, index) =>
      `(globalThis.__sendingSite?.(${JSON.stringify(siteAt(code, index, file))}),this).sending(`
  );
}

/** The site named by the marked call that runs next; set just before that call. */
let nextSite;

// ----- sending() windows and write phases -----

/**
 * Wraps HidSession.prototype.sending to keep, per watched device, the sending()
 * calls that are running, by call site, and writeSetting() to follow the write
 * phases its session emits from the first one ('checking'). send() is handed
 * through unchanged; its window closes when the promise it returned settles.
 */
function trackSending(HidSession, recordOf) {
  const { sending, writeSetting } = HidSession.prototype;
  HidSession.prototype.writeSetting = function (...args) {
    const record = recordOf(this.device);
    if (record) followPhases(this, record);
    return writeSetting.apply(this, args);
  };
  HidSession.prototype.sending = function (send) {
    const site = nextSite;
    nextSite = undefined;
    const record = recordOf(this.device);
    if (!record) return sending.call(this, send);
    return sending.call(this, () => {
      record.open.push(site);
      const close = () => {
        record.open.splice(record.open.indexOf(site), 1);
      };
      try {
        const result = send();
        Promise.resolve(result).then(close, close);
        return result;
      } catch (error) {
        close();
        throw error;
      }
    });
  };
}

const followed = new WeakSet();

function followPhases(session, record) {
  if (followed.has(session)) return;
  followed.add(session);
  session.addEventListener('writephasechange', event => {
    record.phase = event.detail;
  });
}

// ----- the replay recorder -----

const hex = bytes => Buffer.from(bytes).toString('hex');

/** The protocol lines that sent a frame, from the device call's stack. */
function protocolStack(skip) {
  const holder = {};
  Error.captureStackTrace(holder, skip);
  return holder.stack
    .split('\n')
    .filter(line => line.includes('/lib/protocols/'))
    .slice(0, 4)
    .map(line => line.trim());
}

/**
 * Preload for a replay of the family tests. Every device a create*Session
 * function receives is watched from its first call: each outgoing frame is
 * classified, and a write frame outside a sending() window, or sent while the
 * last phase was not 'sending', is recorded as a violation. A write frame
 * inside a window is counted for the sending() call site that opened it. At
 * exit the process writes {file, families: {family: {writes, violations,
 * sites}}} to <dir>/<pid>.json; sites maps a call site to its write frames.
 *
 * It hooks in the way tests/helpers/io-trace.mjs does: test files get 'vite'
 * through a shim whose createServer adds two plugins, writePhasePlugin() below
 * and the I/O trace transform (a call to globalThis.__ioTrace at the top of
 * every create*Session).
 */
export function recordWritePhases(dir) {
  const families = {};
  const records = new WeakMap();
  const familyTotals = family => (families[family] ??= { writes: 0, violations: [], sites: {} });

  function watch(device, family) {
    const classifier = writeFrameClassifier(family);
    if (!classifier || !device || records.has(device)) return;
    const record = { family, open: [], phase: undefined };
    records.set(device, record);
    for (const method of ['sendReport', 'sendFeatureReport']) {
      const original = device[method];
      if (typeof original !== 'function') continue;
      const watched = function (reportId, data) {
        const frame = { method, reportId, bytes: frameBytes(data) };
        if (classifier.isWrite(frame)) checkWrite(record, frame, watched);
        return original.apply(this, arguments);
      };
      Object.defineProperty(device, method, {
        value: watched,
        configurable: true,
        writable: true,
        enumerable: false
      });
    }
    device.addEventListener?.('inputreport', event =>
      classifier.see({ reportId: event.reportId, bytes: frameBytes(event.data) })
    );
  }

  /** A write frame is legal only inside a sending() window whose last phase is 'sending'. */
  function checkWrite(record, frame, watched) {
    const totals = familyTotals(record.family);
    totals.writes++;
    const inWindow = record.open.length > 0,
      phase = record.phase ?? 'none';
    if (inWindow) {
      const site = record.open.at(-1);
      totals.sites[site] = (totals.sites[site] ?? 0) + 1;
    }
    if (inWindow && phase === 'sending') return;
    totals.violations.push({
      inWindow,
      phase,
      method: frame.method,
      reportId: frame.reportId,
      bytes: hex(frame.bytes),
      stack: protocolStack(watched)
    });
  }

  globalThis.__ioTrace = watch;
  globalThis.__writePhaseCore = HidSession => trackSending(HidSession, device => records.get(device));
  globalThis.__sendingSite = site => {
    nextSite = site;
  };
  serveViteWithPlugins();
  process.on('exit', () => {
    mkdirSync(dir, { recursive: true });
    const file = relative(process.cwd(), process.argv[1] ?? '');
    writeFileSync(join(dir, `${process.pid}.json`), JSON.stringify({ file, families }));
  });
}

/**
 * A vite plugin for the recorder: it hands the HidSession class of every loaded
 * core/session.ts to the recorder, and names every this.sending( call in the
 * other protocol files (markSendingCalls).
 */
export function writePhasePlugin() {
  return {
    name: 'write-phases',
    enforce: 'pre',
    transform(code, id) {
      const file = relative(process.cwd(), id.split('?')[0]);
      if (file === 'lib/protocols/core/session.ts')
        return { code: `${code}\nglobalThis.__writePhaseCore?.(HidSession);\n`, map: null };
      if (!file.startsWith('lib/protocols/') || !code.includes('this.sending(')) return null;
      return { code: markSendingCalls(code, file), map: null };
    }
  };
}

function serveViteWithPlugins() {
  const testsDir = pathToFileURL(resolve('tests')).href + '/';
  const transform = new URL('./io-trace-transform.mjs', import.meta.url).href;
  const shim = realUrl =>
    [
      `import * as real from ${JSON.stringify(realUrl)};`,
      `import { ioTracePlugin } from ${JSON.stringify(transform)};`,
      `import { writePhasePlugin } from ${JSON.stringify(import.meta.url)};`,
      `export * from ${JSON.stringify(realUrl)};`,
      // writePhasePlugin first, so the sites it names are read from the files as written.
      'export function createServer(config = {}) {',
      '  return real.createServer({ ...config, plugins: [...(config.plugins ?? []), writePhasePlugin(), ioTracePlugin()] });',
      '}'
    ].join('\n');
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier !== 'vite' || !context.parentURL?.startsWith(testsDir))
        return nextResolve(specifier, context);
      const real = nextResolve(specifier, context);
      return { url: `data:text/javascript,${encodeURIComponent(shim(real.url))}`, shortCircuit: true };
    }
  });
}
