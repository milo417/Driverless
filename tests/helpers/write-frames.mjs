// Which outgoing HID frames are writes, for every registered mouse family.
//
// Test-only (design principle P4): production code has no runtime byte
// classifier. The tests use these rules to check that a write frame only leaves
// a session inside sending() (tests/hid-core-write-phases.test.mjs) and never
// leaves it when the write gate refuses (tests/hid-core-gate-registry.test.mjs).
//
// Families are named as the I/O trace names them: the session module without
// "-session" (incott, pulsar-vmouse, steelseries-aerox), and hidpp for
// runtime.ts. Each rule is derived from the family's own frame builders.
// `evidence` quotes the lines it rests on, as [file, text]; the write-phase
// test checks that every quote still appears in its file, so a rule cannot
// silently outlive the codec it was read from.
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

const COMPX_EVIDENCE = [
  ['lib/protocols/compx-codec.ts', 'frame.set([0, 0, query.target, length, page, command]);'],
  ['lib/protocols/compx-codec.ts', ": query.operation==='debounce'&&query.dialect==='gwolves'?[0,0x88,5] as const"],
  ['lib/protocols/compx-codec.ts', 'frame.set([0,0,2,2,1,0,write.profile,RATE_CODES[write.value]]);'],
];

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
    isWrite: frame => feature(frame) && frame.bytes[0] < 0x80,
    evidence: [
      ['lib/protocols/valkyrie-session.ts', 'const current=await this.query(0x8f,'],
      ['lib/protocols/valkyrie-codec.ts', 'const packet=valkyriePacket(0x10,[profile,dpi.active,6]);'],
      ['lib/protocols/valkyrie-session.ts', 'return valkyriePacket(0x13,[Number(enabled)]);'],
    ],
  },
  scyrox: {
    isWrite: eepromWrite,
    evidence: [
      ['lib/protocols/eeprom16-codec.ts', 'frame.set([8,0,address >> 8,address & 255,length]);'],
      ['lib/protocols/scyrox-codec.ts', 'frame.set([7, 0, address >> 8, address & 255, data.length]);'],
      ['lib/protocols/scyrox-macro-codec.ts', 'frame.set([7,0,address>>8,address&255,data.length]);'],
    ],
  },
  darmoshark: {
    // Reads use subcommand (byte 3) 0, 1 or 3; so do the save (command 10) and
    // the profile switch (command 2). Every other write uses subcommand 2, 4 or 5.
    isWrite: frame => output(frame) && ([2, 10].includes(frame.bytes[0]) || [2, 4, 5].includes(frame.bytes[3])),
    evidence: [
      ['lib/protocols/darmoshark-codec.ts', "packet[3]=kind==='system'?3:kind==='version'?0:1;"],
      ['lib/protocols/darmoshark-codec.ts', 'const packet=new Uint8Array(64);packet[0]=10;packet[2]=0x81;packet[3]=1;'],
      ['lib/protocols/darmoshark-codec.ts', "packet.set([2,0,0x82,variant==='dms'?1:2,profile]);"],
      ['lib/protocols/darmoshark-codec.ts', 'packet.set([3,0,raw.every(value=>value===0)?0x81:0x85,4,target.index]);'],
      ['lib/protocols/darmoshark-codec.ts', 'packet[0]=4;packet[1]=0;packet[2]=0x90;packet[3]=4;'],
      ['lib/protocols/darmoshark-light-codec.ts', 'bytes.set([5,0,0x82,5,mode]);'],
      ['lib/protocols/darmoshark-light-codec.ts', 'packet.set([5,0,0x9d,4,mode]);'],
      ['lib/protocols/darmoshark-macro-codec.ts', 'return packet([3,0,0x88,4,buttonIndex,...raw]);'],
    ],
  },
  incott: {
    isWrite: frame => feature(frame) && frame.bytes[0] < 0x80,
    evidence: [
      ['lib/protocols/incott-codec.ts', 'return Uint8Array.of(0x82, stage, axis, 0, 0, 0, 0, 0);'],
      ['lib/protocols/incott-codec.ts', 'return Uint8Array.of(0x02, stage, rawCpi & 255, rawCpi >> 8, ...before.rgb, axis);'],
      ['lib/protocols/incott-session.ts', 'add(Uint8Array.of(1,index,0,0,0,0,0,0));'],
    ],
  },
  pwnage: {
    isWrite: frame => feature(frame) && (frame.bytes[5] & 0x80) === 0,
    evidence: [
      ['lib/protocols/pwnage-codec.ts', 'const bytes=encodePwnageRead(kind,profile);bytes[5]&=0x7f;'],
      ['lib/protocols/pwnage-button-codec.ts', 'bytes.set([0,0,2,10,3,0x80,profile+1,button]);'],
    ],
  },
  aula: {
    isWrite: eepromWrite,
    evidence: [
      ['lib/protocols/aula-codec.ts', 'return encodeEepromConfigWrite(AULA_ADDRESSES[setting],Uint8Array.of(raw,(85-raw)&255));'],
      ['lib/protocols/eeprom16-codec.ts', 'const frame = new Uint8Array(16); frame.set([7,0,address >> 8,address & 255,data.length]);'],
    ],
  },
  koone: {
    isWrite: compxWrite,
    evidence: [
      ...COMPX_EVIDENCE,
      ['lib/protocols/koone-session.ts', 'frame.set([0,0,2,2,1,0,1,RATES[value]]);'],
    ],
  },
  hidpp: {
    // Feature indices are assigned by the device, so a frame names its feature
    // only through the index the ROOT getFeature reply returned.
    classifier: hidppClassifier,
    evidence: [
      ['lib/protocols/runtime.ts', 'try{return await this.command(0,0,[id>>8,id&255],{target,recoverable:this.routed});}'],
      ['lib/protocols/runtime.ts', 'await this.sending(() => this.command(this.profileFeature,0x10,[2]));'],
      ['lib/protocols/runtime.ts', 'await this.sending(() => this.command(this.dpiFeature, 0x30, [0, value >> 8, value & 0xff]));'],
      ['lib/protocols/runtime.ts', 'await this.sending(() => this.command(this.extendedDpiFeature, 0x60, parameters));'],
      ['lib/protocols/runtime.ts', 'await this.sending(() => this.command(this.extendedRateFeature,0x30,[HIDPP_EXTENDED_RATES.indexOf(value)]));'],
      ['lib/protocols/runtime.ts', 'else await this.sending(() => this.command(this.rateFeature, 0x20, [1000 / value]));'],
    ],
  },
  compx: {
    isWrite: compxWrite,
    evidence: COMPX_EVIDENCE,
  },
  finalmouse: {
    // Reads and writes both set bit 7 on the command; a read carries no payload.
    isWrite: frame => output(frame) && frame.bytes[2] > 0,
    evidence: [
      ['lib/protocols/finalmouse-codec.ts', 'frame.set([2, 0x80 | finalmouseCommand(family, operation), 0]);'],
      ['lib/protocols/finalmouse-codec.ts', "frame.set([length + 2, finalmouseCommand('slx', operation) | 0x80, length]);"],
    ],
  },
  razer: {
    // Byte 7 is the command id; every read id has bit 7 set.
    isWrite: frame => feature(frame) && frame.bytes[7] < 0x80,
    evidence: [
      ['lib/protocols/razer-codec.ts', "'dpi-stages':[4, 0x86, 80, 1], 'polling-rate':[0, 0xc0, 2, 1],"],
      ['lib/protocols/razer-codec.ts', 'return [7,3,2,0];'],
    ],
  },
  'pulsar-vmouse': {
    // Byte 2 is the direction: 1 reads, 2 writes.
    isWrite: frame => feature(frame) && frame.bytes[2] === 2,
    evidence: [
      ['lib/protocols/pulsar-vmouse-codec.ts', 'frame.set([0xa5, command, 1, length]);'],
      ['lib/protocols/pulsar-vmouse-codec.ts', 'frame.set([0xa5,7,2,1,index]);'],
    ],
  },
  'pulsar-cmouse': {
    isWrite: eepromWrite,
    evidence: [
      ['lib/protocols/pulsar-cmouse-codec.ts', "if(count<1)throw new Error('Empty Pulsar flash read.');return packet(8,address,count);"],
      ['lib/protocols/pulsar-cmouse-codec.ts', "return packet(7,address,data.length,data);"],
    ],
  },
  mchose: {
    // Frames are inverted on the wire; only the identity and settings commands read.
    isWrite: frame => feature(frame) && !MCHOSE_READS.has(frame.bytes[0] ^ 0xff),
    evidence: [
      ['lib/protocols/mchose-codec.ts', 'export const MCHOSE_COMMAND = {identity:0x06, settings:0x67, writeSettings:0x57, button:0x52, performance:0x42, sleep:0x0a} as const;'],
      ['lib/protocols/mchose-codec.ts', 'frame[0]=command^0xff;'],
    ],
  },
  corsair: {
    isWrite: frame => feature(frame) && frame.bytes[0] === 7,
    evidence: [
      ['lib/protocols/corsair-codec.ts', 'const bytes=new Uint8Array(64);bytes.set([write?7:14,field,subcommand,0,...payload]);return bytes;'],
    ],
  },
  rapoo: {
    isWrite: frame => output(frame) && frame.bytes[1] === 0xa5,
    evidence: [
      ['lib/protocols/rapoo-codec.ts', 'return Uint8Array.of(0xff,0xa4,length,address&255,address>>>8);'],
      ['lib/protocols/rapoo-codec.ts', 'return Uint8Array.of(0xff,0xa5,data.length,address&255,address>>>8,0,0,...data);'],
    ],
  },
  asus: {
    // 0x12 reads; 0x51 sets a field and 0x50 saves.
    isWrite: frame => output(frame) && frame.bytes[0] !== 0x12,
    evidence: [
      ['lib/protocols/asus-codec.ts', "packet.set([0x12,kind==='profile'?0:4,0]);"],
      ['lib/protocols/asus-codec.ts', 'packet.set([0x51,0x31,field,0,value&255,value>>>8]);'],
      ['lib/protocols/asus-codec.ts', 'packet.set([0x50,3]);'],
    ],
  },
  roccat: {
    // Report 4 selects the profile the next read returns; report 6 stores settings.
    isWrite: frame => feature(frame) && frame.reportId === 6,
    evidence: [
      ['lib/protocols/roccat-session.ts', 'await this.io(() => this.device.sendFeatureReport!(4, Uint8Array.of(profile, 0x80)));'],
      ['lib/protocols/roccat-session.ts', 'await this.io(() => this.device.sendFeatureReport!(6, expected.slice(1)));'],
    ],
  },
  ninjutso: {
    isWrite: frame => feature(frame) && !NINJUTSO_READS.has(frame.bytes[0]),
    evidence: [
      ['lib/protocols/ninjutso-codec.ts', "case 'profile': opcode = 13; parameter = 22; break;"],
      ['lib/protocols/ninjutso-codec.ts', "case 'status': opcode = 21; parameter = 0; break;"],
      ['lib/protocols/ninjutso-codec.ts', "case 'paired-mouse-pid': opcode = 40; parameter = 2; break;"],
      ['lib/protocols/ninjutso-codec.ts', 'opcode = 9;'],
      ['lib/protocols/ninjutso-codec.ts', 'opcode = 38;'],
      ['lib/protocols/ninjutso-macros.ts', 'data.set([16,index,0,long?1:total,0,selector,long?22:0,0]);'],
      ['lib/protocols/ninjutso-codec.ts', 'data.set([5,0,0,1,0,profile,22,0,stages.length]);'],
    ],
  },
  eeprom16: {
    isWrite: eepromWrite,
    evidence: [
      ['lib/protocols/eeprom16-codec.ts', 'frame.set([8,0,address >> 8,address & 255,length]);'],
      ['lib/protocols/eeprom16-codec.ts', 'const frame=new Uint8Array(16);frame.set([7,0,address>>8,address&255,data.length]);frame.set(data,5);return finish(frame);'],
    ],
  },
  endgame: {
    // Report 0xa1 carries the configuration query; report 0xa0 stores the configuration.
    isWrite: frame => feature(frame) && frame.reportId === 0xa0,
    evidence: [
      ['lib/protocols/endgame-codec.ts', 'export const ENDGAME_REPORT = {command:0xa1, config:0xa0} as const;'],
      ['lib/protocols/endgame-session.ts', 'await this.io(() => this.device.sendFeatureReport!(ENDGAME_REPORT.config, frame));'],
    ],
  },
  'endgame-profile': {
    // Command 52 saves a page; 17 and 19 initialise and 51 reads.
    isWrite: frame => feature(frame) && frame.bytes[1] === 52,
    evidence: [
      ['lib/protocols/endgame-profile-codec.ts', 'return encodeEndgameProfileCommand(51, [page, profile]);'],
      ['lib/protocols/endgame-profile-codec.ts', 'return ENDGAME_PROFILE_SAVE_ORDER.map(page => encodeEndgameProfileCommand(52, checked[page]));'],
    ],
  },
  keychron: {
    // Status (6), receiver (3) and sleep GET (0x0a 2) read; 0x40-0x42 and sleep SET (0x0a 1) write.
    isWrite: frame => output(frame) && (KEYCHRON_WRITES.has(frame.bytes[0]) || frame.bytes[0] === 0x0a && frame.bytes[1] === 1),
    evidence: [
      ['lib/protocols/keychron-codec.ts', 'const bytes=new Uint8Array(63); bytes[0]=6; return bytes;'],
      ['lib/protocols/keychron-codec.ts', 'const bytes=new Uint8Array(20);bytes.set([0x0a,0x02]);return bytes;'],
      ['lib/protocols/keychron-codec.ts', 'const bytes=new Uint8Array(20);bytes.set([0x0a,0x01,minutes]);return bytes;'],
      ['lib/protocols/keychron-codec.ts', 'packet[0]=0x40;'],
      ['lib/protocols/keychron-codec.ts', 'packet.set([0x41,index,index]);'],
      ['lib/protocols/keychron-codec.ts', 'packet[0]=0x42;'],
    ],
  },
  gwolves: {
    isWrite: eepromWrite,
    evidence: [
      ['lib/protocols/gwolves-codec.ts', 'return finish(request(8,address,length));'],
      ['lib/protocols/gwolves-codec.ts', 'const frame = request(7,offset,4);'],
    ],
  },
  'gwolves-htm': {
    // Read-only adapter: its only sends are the report-5 profile selectors and its codec has no write
    // encoder, so any other send would be a write.
    isWrite: frame => !(feature(frame) && frame.reportId === 5),
    evidence: [
      ['lib/protocols/gwolves-htm-codec.ts', 'export const HTM_COMMAND_REPORT = 5;'],
      ['lib/protocols/gwolves-htm-session.ts', 'await this.io(()=>this.device.sendFeatureReport!(HTM_COMMAND_REPORT,command));'],
    ],
  },
  steelseries: {
    isWrite: frame => output(frame) && STEELSERIES_WRITES.has(frame.bytes[0]),
    evidence: [
      ['lib/protocols/steelseries-session.ts', 'const reading=readSteelSeriesTable(await this.query(0x1b,0));'],
      ['lib/protocols/steelseries-codec.ts', 'const frame = new Uint8Array(32); frame.set(table); frame[0] = 0x0b;'],
      ['lib/protocols/steelseries-codec.ts', 'return {frame:steelSeriesCommand(0x04,0,code),'],
      ['lib/protocols/steelseries-session.ts', 'await this.io(()=>this.device.sendReport!(0,steelSeriesCommand(0x09,0)));'],
    ],
  },
  'steelseries-aerox': {
    isWrite: frame => output(frame) && frame.bytes[0] < 0x80,
    evidence: [
      ['lib/protocols/steelseries-aerox-session.ts', 'const reading = readAeroxTable(await this.query(0xad));'],
      ['lib/protocols/steelseries-aerox-codec.ts', 'return { frame: aeroxCommand(0x2d, table.count, table.active, ...table.codes),'],
      ['lib/protocols/steelseries-aerox-session.ts', 'verifyAeroxAck(await this.query(0x11), 0x11);'],
    ],
  },
  nape: {
    isWrite: frame => output(frame) && (NAPE_BINDING_WRITES.has(frame.bytes[0]) || frame.bytes[0] === NAPE_USER && NAPE_USER_WRITES.has(frame.bytes[1])),
    evidence: [
      ['lib/protocols/nape-codec.ts', 'pollingSet:0x0e,'],
      ['lib/protocols/nape-codec.ts', 'dpiStageSet:0x22,'],
      ['lib/protocols/nape-codec.ts', 'dpiValueSet:0x23,'],
      ['lib/protocols/nape-codec.ts', 'layerSet:0x2d,'],
      ['lib/protocols/nape-codec.ts', 'orientationSet:0x34,'],
      ['lib/protocols/nape-codec.ts', 'layerOrientationSet:0x39,'],
      ['lib/protocols/nape-codec.ts', 'dpiGearCountSet:0x3d,'],
      ['lib/protocols/nape-bindings-codec.ts', 'keysGet:0x12, keySet:0x05, encoderGet:0x14, encoderSet:0x15,'],
      ['lib/protocols/nape-bindings-codec.ts', 'gestureGet:0x2a, gestureSet:0x29,'],
    ],
  },
  glorious: {
    // Report 5 selects the stored profile the next read returns; report 4 stores it.
    isWrite: frame => feature(frame) && frame.reportId === 4,
    evidence: [
      ['lib/protocols/glorious-session.ts', 'await this.io(()=>this.device.sendFeatureReport!(5,encodeGloriousEternalQuery(profile)));'],
      ['lib/protocols/glorious-session.ts', 'await this.io(()=>this.device.sendFeatureReport!(4,frame));'],
    ],
  },
  ksnake: {
    isWrite: frame => output(frame) && KSNAKE_WRITES.has(frame.bytes[1]),
    evidence: [
      ['lib/protocols/ksnake-codec.ts', 'config:[0x55,0x0e,0xa5,0x0b,0x2f,1,1],'],
      ['lib/protocols/ksnake-codec.ts', 'bytes.set([0x55,0x0f,0xae,0x0a,0x2f,1,1]);'],
      ['lib/protocols/ksnake-codec.ts', 'bytes.set([0x55,0x09,0xa5,0x22,0x20]);'],
    ],
  },
  zaunkoenig: {
    // Reads are receiveFeatureReport only; the one send stores the configuration word.
    isWrite: feature,
    evidence: [
      ['lib/protocols/zaunkoenig-session.ts', 'await this.sending(()=>this.io(()=>this.device.sendFeatureReport!(3,encodeZaunkoenigConfig(config.word,this.candidate))));'],
    ],
  },
};

// ----- HID++ -----

/** HID++ 2.0 feature id -> the function that changes the device (function << 4, as the frame carries it). */
const HIDPP_SETTERS = new Map([
  [0x2201, 0x30], // adjustable DPI: setSensorDpi
  [0x2202, 0x60], // extended DPI: setDpiForSensor
  [0x8060, 0x20], // report rate: setReportRate
  [0x8061, 0x30], // extended report rate: setReportRate
  [0x8100, 0x10], // onboard profiles: setMode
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
    },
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
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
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
  return code.replace(SENDING_CALL, (call, index) => `(globalThis.__sendingSite?.(${JSON.stringify(siteAt(code, index, file))}),this).sending(`);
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
      const close = () => { record.open.splice(record.open.indexOf(site), 1); };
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
  session.addEventListener('writephasechange', event => { record.phase = event.detail; });
}

// ----- the replay recorder -----

const hex = bytes => Buffer.from(bytes).toString('hex');

/** The protocol lines that sent a frame, from the device call's stack. */
function protocolStack(skip) {
  const holder = {};
  Error.captureStackTrace(holder, skip);
  return holder.stack.split('\n').filter(line => line.includes('/lib/protocols/')).slice(0, 4).map(line => line.trim());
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
      Object.defineProperty(device, method, { value: watched, configurable: true, writable: true, enumerable: false });
    }
    device.addEventListener?.('inputreport', event => classifier.see({ reportId: event.reportId, bytes: frameBytes(event.data) }));
  }

  /** A write frame is legal only inside a sending() window whose last phase is 'sending'. */
  function checkWrite(record, frame, watched) {
    const totals = familyTotals(record.family);
    totals.writes++;
    const inWindow = record.open.length > 0, phase = record.phase ?? 'none';
    if (inWindow) {
      const site = record.open.at(-1);
      totals.sites[site] = (totals.sites[site] ?? 0) + 1;
    }
    if (inWindow && phase === 'sending') return;
    totals.violations.push({ inWindow, phase, method: frame.method, reportId: frame.reportId, bytes: hex(frame.bytes), stack: protocolStack(watched) });
  }

  globalThis.__ioTrace = watch;
  globalThis.__writePhaseCore = HidSession => trackSending(HidSession, device => records.get(device));
  globalThis.__sendingSite = site => { nextSite = site; };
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
      if (file === 'lib/protocols/core/session.ts') return { code: `${code}\nglobalThis.__writePhaseCore?.(HidSession);\n`, map: null };
      if (!file.startsWith('lib/protocols/') || !code.includes('this.sending(')) return null;
      return { code: markSendingCalls(code, file), map: null };
    },
  };
}

function serveViteWithPlugins() {
  const testsDir = pathToFileURL(resolve('tests')).href + '/';
  const transform = new URL('./io-trace-transform.mjs', import.meta.url).href;
  const shim = realUrl => [
    `import * as real from ${JSON.stringify(realUrl)};`,
    `import { ioTracePlugin } from ${JSON.stringify(transform)};`,
    `import { writePhasePlugin } from ${JSON.stringify(import.meta.url)};`,
    `export * from ${JSON.stringify(realUrl)};`,
    // writePhasePlugin first, so the sites it names are read from the files as written.
    'export function createServer(config = {}) {',
    '  return real.createServer({ ...config, plugins: [...(config.plugins ?? []), writePhasePlugin(), ioTracePlugin()] });',
    '}',
  ].join('\n');
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier !== 'vite' || !context.parentURL?.startsWith(testsDir)) return nextResolve(specifier, context);
      const real = nextResolve(specifier, context);
      return { url: `data:text/javascript,${encodeURIComponent(shim(real.url))}`, shortCircuit: true };
    },
  });
}
