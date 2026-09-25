// The write gate, enforced for every registered mouse driver.
//
// For every entry in MOUSE_DRIVERS: connect a session to the driver's stub
// device (tests/helpers/driver-stubs.mjs), show it a state through
// HidSession.prototype.showState, and call every setter it exposes, with
// consent, and its DPI operation port if it has one, in each case:
//   read-only                 the state's writeMode is 'read-only';
//   without capability        the state lacks the setter's SettingKey capability;
//   read-only after checking  the state turns read-only when the 'checking'
//                             phase fires, after writeSetting()'s own check, so
//                             only sending() can refuse (offered setters only).
// Each call must be refused, emit no 'sending' write phase and send no write
// frame (tests/helpers/write-frames.mjs). A refusal is a DeviceError that says
// nothing was sent, or a family's plain Error that has no code yet; anything
// else, such as a TypeError, is a crash and fails the test unless it is listed
// in CRASHES. The read-only and capability refusals must also make no device
// call at all, except for the drivers listed below that read the device before
// they refuse.
//
// When the connected state offers the setter, one more call with that state
// shows the refusals are the gate's doing: the same arguments reach 'sending'
// and put a write frame on the wire.
//
// The test walks MOUSE_DRIVERS itself, so a newly registered driver is covered,
// and fails until that driver has a stub.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { familyOfModule } from '../scripts/io-trace-diff.mjs';
import { STUBS } from './helpers/driver-stubs.mjs';
import { frameBytes, writeFrameClassifier } from './helpers/write-frames.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({ root, configFile: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false } });
const load = id => vite.ssrLoadModule(id);
const { MOUSE_DRIVERS, resolveMouseDriver } = await load('/lib/protocols/registry.ts');
const { HidSession } = await load('/lib/protocols/core/session.ts');
const { SETTING_CAPABILITY } = await load('/lib/protocols/core/write-gate.ts');
const { deviceErrorData } = await load('/lib/protocols/core/device-error.ts');
const { canDispatchDpiOperation, canDispatchHardwareWrite } = await load('/lib/protocols/control-actions.ts');
const { canDispatchHardwareCommand } = await load('/lib/protocols/hardware-commands.ts');
const { dpiSlotOffer, makeDpiSlotRequest } = await load('/lib/protocols/dpi-operations.ts');

// Session deadlines stay real; vendor pacing below them runs at once, so ~1200
// connects finish in seconds. Every session gets this timeout.
const SESSION_TIMEOUT = 1000;
const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (callback, ms, ...args) => realSetTimeout(callback, ms >= SESSION_TIMEOUT ? ms : 0, ...args);
after(async () => {
  globalThis.setTimeout = realSetTimeout;
  await vite.close();
});

const yes = { confirm: true };
const settle = () => new Promise(resolve => setImmediate(resolve));

// ----- the setters -----

/** Setters the controls call with one number (control-actions.ts), by the HardwareWriteKind they write. */
const VALUE_SETTERS = {
  setDpi: 'dpi', setPollingRate: 'pollingRate', setLiftOffDistance: 'liftOffDistance', setDebounce: 'debounce',
  setActiveDpiStage: 'activeDpiStage', setDpiStage: 'dpiStage', setMotionSync: 'motionSync', setAngleSnapping: 'angleSnapping',
  setAngleTuning: 'angleTuning', setSleepTimeout: 'sleepTimeout', setButtonMapping: 'buttonMapping',
};
/** Setters the hardware commands call (hardware-commands.ts), by command kind. */
const COMMAND_SETTERS = {
  setDpiTable: 'dpiTable', setDpiColor: 'dpiColor', setSettingGroup: 'settingGroup', setButtonAction: 'buttonAction',
  setKeyboardBinding: 'keyboardBinding', setButtonParameters: 'buttonParameters', setMacro: 'macro', deleteMacro: 'deleteMacro',
  setMacroBinding: 'macroBinding',
};
const SETTERS = [...Object.keys(VALUE_SETTERS), ...Object.keys(COMMAND_SETTERS)];

/**
 * The DPI operation port of the MouseSession contract (dpiOperations), which
 * the controls call without a setter (control-actions.ts performDpiOperation).
 * It is tested like setDpiStage, with (stage, value), and edits the same
 * setting; a result other than 'confirmed' is its refusal.
 */
const DPI_OPERATION = 'dpiOperations.execute';

/** The SettingKey each setter writes: the gate and the controls share one vocabulary (design section 2). */
function settingOf(setter) {
  if (setter === 'deleteMacro') return 'macro';
  if (setter === DPI_OPERATION) return 'dpiStage';
  return VALUE_SETTERS[setter] ?? COMMAND_SETTERS[setter];
}

function exposes(session, setter) {
  return typeof (setter === DPI_OPERATION ? session.dpiOperations?.execute : session[setter]) === 'function';
}

/** The request the controls would send the DPI operation port to set `stage` to `value`. */
function dpiRequest(session, stage, value) {
  const offer = dpiSlotOffer(session.dpiOperations.describe(), stage);
  assert.ok(offer, `the DPI operation port offers no edit of stage ${stage}; offer one in the stub`);
  return makeDpiSlotRequest(offer, value);
}

/** Calls a setter with consent; the DPI operation's request carries its own. */
async function invoke(session, setter, args) {
  if (setter !== DPI_OPERATION) return session[setter](...args, yes);
  const result = await session.dpiOperations.execute(dpiRequest(session, ...args));
  if (result.kind !== 'confirmed') throw new Error(`${result.kind}: ${result.reason}`);
  return result.state;
}

/** Arguments for a setter the connected state does not offer (UNOFFERED below); the call must still be refused. */
const UNOFFERED_ARGS = {
  setDpi: [800], setPollingRate: [1000], setLiftOffDistance: [1], setDebounce: [4], setActiveDpiStage: [1],
  setDpiStage: [1, 800], setMotionSync: [true], setAngleSnapping: [true], setAngleTuning: [1], setSleepTimeout: [5],
  setButtonMapping: [1, 1], setDpiTable: [[{ x: 800, y: 800 }]], setDpiColor: [1, { r: 1, g: 2, b: 3 }],
  setSettingGroup: ['group', { value: 1 }], setButtonAction: [1, 'mouse.left'], setKeyboardBinding: [1, { usage: 4, modifiers: 0 }],
  setButtonParameters: [1, 'action', { value: 1 }], deleteMacro: [1], setMacroBinding: [1, { slot: 1, mode: 'repeat', repeat: 1 }],
  setMacro: [1, [{ type: 'key', usage: 4, pressed: true }, { type: 'key', usage: 4, pressed: false }]],
  [DPI_OPERATION]: [1, 800],
};

// ----- arguments the controls would send -----

const other = (options, current) => options.filter(value => value !== current);
const rangeValues = range => range.values?.length ? range.values : [range.current + range.step, range.current - range.step, range.min, range.max];

function stageValue(state, stage) {
  return state.dpiStageControls?.stages.find(row => row.stage === stage)?.value ?? state.telemetry?.dpiStages?.[stage - 1]?.x ?? state.dpi?.current;
}

/** [target, value] pairs for a HardwareWriteKind, from what the state offers. */
function valueCandidates(state, kind) {
  const single = values => values.map(value => [undefined, value]);
  switch (kind) {
    case 'dpi': return state.dpi ? single(rangeValues(state.dpi)) : [];
    case 'pollingRate': case 'liftOffDistance': case 'activeDpiStage': return state[kind] ? single(other(state[kind].options, state[kind].current)) : [];
    case 'debounce': case 'angleTuning': case 'sleepTimeout': return state[kind] ? single(rangeValues(state[kind])) : [];
    case 'motionSync': case 'angleSnapping': return single([0, 1]);
    case 'dpiStage': {
      const range = state.dpiStageControls ?? state.dpi;
      const stages = state.dpiStageControls?.stages.map(row => row.stage) ?? state.dpi?.editableStages ?? [];
      return range ? stages.flatMap(stage => rangeValues({ ...range, current: stageValue(state, stage) }).map(value => [stage, value])) : [];
    }
    case 'buttonMapping': return (state.buttonMappings?.buttons ?? []).flatMap(button => other(button.options, button.current).map(value => [button.id, value]));
  }
}

function valueArgs(kind, target, value) {
  if (kind === 'motionSync' || kind === 'angleSnapping') return [value === 1];
  return target === undefined ? [value] : [target, value];
}

function fieldValues(field) {
  if (field.kind === 'boolean') return other(field.options ?? [0, 1], field.current);
  if (field.options) return other(field.options, field.current);
  return rangeValues(field);
}

function* groupCommands(state) {
  for (const group of state.settingGroups ?? []) for (const field of group.fields) for (const value of fieldValues(field)) {
    const values = Object.fromEntries(group.fields.map(row => [row.key, row.current]));
    yield { kind: 'settingGroup', groupId: group.id, values: { ...values, [field.key]: value } };
  }
}

function* tableCommands(state) {
  const rows = state.telemetry?.dpiStages, range = state.dpiTable;
  if (!rows?.length || !range) return;
  for (const x of rangeValues({ ...range, current: rows[0].x })) {
    const y = range.axes === 'linked' ? x : rows[0].y;
    yield { kind: 'dpiTable', stages: [{ x, y }, ...rows.slice(1)] };
  }
}

function* buttonCommands(state) {
  const actions = state.buttonActions;
  for (const button of actions?.buttons ?? []) {
    for (const actionId of other(button.options, button.current)) yield { kind: 'buttonAction', button: button.id, actionId };
    for (const { usage } of actions.keyboard?.usages ?? []) {
      for (const modifiers of actions.keyboard.modifierOptions ?? [0]) yield { kind: 'keyboardBinding', button: button.id, binding: { usage, modifiers } };
    }
    for (const definition of actions.parameters ?? []) {
      const values = Object.fromEntries(definition.fields.map(field => [field.key, field.options?.[0] ?? field.min]));
      yield { kind: 'buttonParameters', button: button.id, actionId: definition.actionId, values };
    }
    for (const slot of state.macros?.slots ?? []) for (const mode of actions.macro?.modes ?? []) {
      yield { kind: 'macroBinding', button: button.id, binding: { slot: slot.id, mode, repeat: 1 } };
    }
  }
}

function* macroCommands(state) {
  const usage = state.macros?.keyboardUsages[0]?.usage;
  const key = pressed => ({ type: 'key', usage, pressed });
  const pause = { type: 'delay', milliseconds: 20 };
  // Ninjutso stores a delay before every action, so it takes only the last shape.
  const shapes = [[key(true), pause, key(false)], [key(true), pause, key(false), pause], [pause, key(true), pause, key(false)]];
  for (const slot of state.macros?.slots ?? []) {
    for (const events of shapes) yield { kind: 'macro', slot: slot.id, events };
    yield { kind: 'deleteMacro', slot: slot.id };
  }
}

function* commandCandidates(state) {
  yield* groupCommands(state);
  yield* tableCommands(state);
  for (const [stage, color] of (state.dpiColors?.colors ?? []).entries()) {
    yield { kind: 'dpiColor', stage: stage + 1, color: { r: 255 - color.r, g: 255 - color.g, b: 255 - color.b } };
  }
  yield* buttonCommands(state);
  yield* macroCommands(state);
}

function commandArgs(command) {
  switch (command.kind) {
    case 'dpiTable': return [command.stages];
    case 'dpiColor': return [command.stage, command.color];
    case 'settingGroup': return [command.groupId, command.values];
    case 'buttonAction': return [command.button, command.actionId];
    case 'keyboardBinding': return [command.button, command.binding];
    case 'buttonParameters': return [command.button, command.actionId, command.values];
    case 'macro': return [command.slot, command.events];
    case 'deleteMacro': return [command.slot];
    case 'macroBinding': return [command.button, command.binding];
  }
}

/**
 * The first arguments the controls would send this setter for the connected
 * state (checked with the UI's own canDispatch* functions), or undefined when
 * the state offers nothing for it.
 */
function offeredArgs(setter, state, session) {
  if (setter === DPI_OPERATION) {
    return valueCandidates(state, 'dpiStage').find(([stage, value]) => {
      const offer = dpiSlotOffer(session.dpiOperations.describe(), stage);
      return offer && canDispatchDpiOperation(state, session, makeDpiSlotRequest(offer, value));
    });
  }
  const kind = VALUE_SETTERS[setter];
  if (kind) {
    const found = valueCandidates(state, kind).find(([target, value]) => canDispatchHardwareWrite(state, session, kind, value, target));
    return found && valueArgs(kind, ...found);
  }
  for (const command of commandCandidates(state)) {
    if (command.kind === COMMAND_SETTERS[setter] && canDispatchHardwareCommand(state, session, command)) return commandArgs(command);
  }
  return undefined;
}

// ----- the states under test -----

/** State fields that carry a SettingKey's capability (write-gate.ts SETTING_CAPABILITY); removing them removes it. */
const CAPABILITY_FIELDS = {
  dpi: s => { delete s.dpi; delete s.dpiControl; },
  dpiStage: s => { delete s.dpiStageControls; delete s.dpiControl; if (s.dpi) delete s.dpi.editableStages; },
  dpiColor: s => { delete s.dpiColors; },
  settingGroup: s => { delete s.settingGroups; },
  buttonMapping: s => { delete s.buttonMappings; },
  buttonAction: s => { delete s.buttonActions; },
  keyboardBinding: s => { if (s.buttonActions) delete s.buttonActions.keyboard; },
  buttonParameters: s => { if (s.buttonActions) delete s.buttonActions.parameters; },
  macroBinding: s => { if (s.buttonActions) delete s.buttonActions.macro; },
  macro: s => { delete s.macros; },
};

function withoutCapability(state, setting) {
  const copy = structuredClone(state);
  const remove = CAPABILITY_FIELDS[setting] ?? (s => { delete s[setting]; });
  remove(copy);
  assert.equal(SETTING_CAPABILITY[setting](copy), false, `removing ${setting} from the state must remove its capability`);
  return copy;
}

const readOnly = state => ({ ...structuredClone(state), writeMode: 'read-only' });

/**
 * Shows `state` and keeps it: KO-ONE and HID++ read the device again inside a
 * write and publish what they read before sending(); without the pin the gate
 * would check that fresh read instead of the state under test.
 */
function showPinned(session, state) {
  HidSession.prototype.showState.call(session, state, session.shown);
  Object.defineProperty(session, 'state', { configurable: true, get: () => state, set() {} });
}

/** Pins a writable copy of the connected state that turns read-only when the write reaches 'checking'. */
function turnReadOnlyAtChecking(session, connected) {
  const state = structuredClone(connected);
  showPinned(session, state);
  session.addEventListener('writephasechange', event => {
    if (event.detail === 'checking') state.writeMode = 'read-only';
  });
}

// ----- known exceptions, each with its reason -----

/** Setters the stub state does not offer; they get the refusal cases only, with UNOFFERED_ARGS. */
const UNOFFERED = {
  'aula setDpi': 'always refuses: AULA DPI editing is not implemented (aula-session.ts setDpi)',
  'compx setButtonMapping': 'buttonMappings are published for the G-Wolves GW_056 dialect only (compx-session.ts advancedCapabilities); the stub is the classic LAMZU endpoint, which offers the classic macros',
  'corsair setPollingRate': 'never offered: polling writes re-enumerate USB (hid-corsair.test.mjs)',
  'endgame setDpi': 'always refuses: the running Endgame DPI stage is not reported (endgame-session.ts setDpi)',
  'glorious setDpi': 'always refuses: the active Glorious profile is not queried (glorious-session.ts setDpi)',
  'gwolves-htm setDpi': 'always refuses: read-only adapter (gwolves-htm-session.ts)',
  'gwolves-htm setPollingRate': 'always refuses: read-only adapter (gwolves-htm-session.ts)',
  'ninjutso setAngleTuning': 'angle tuning is read on the 3950 endpoints AE14-AE16/AE8A only (ninjutso-session.ts); the stub is the AE8C receiver with a 3395 AE11, which offers the button and macro paths',
};

/** Setters that are not writes: the gate does not apply, but they must still send no write frame. */
const NOT_WRITES = {
  'glorious setSettingGroup': 'selects which stored profile to read: glorious-session.ts enqueues stableProfile(profile) and publishes it, sending only the report-5 read selector',
};

/** Drivers that read the device before refusing a read-only state. */
const READS_BEFORE_READ_ONLY = {
  scyrox: 'readOnlyBeforeQueue: false (core/session.ts): Scyrox refuses read-only inside the queue, after its fresh read, as it did before the core',
};

/**
 * Drivers that read the device before refusing a state without the setter's
 * capability, for at least one setter. Their write bodies read a fresh
 * snapshot in the queue, and the gate checks the capability in sending(),
 * after those reads (design section 2). Design step 7 asks for no device call;
 * only a family whose own validation refuses first meets that, so every
 * driver not listed here must make none.
 */
const READS_BEFORE_CAPABILITY = new Set([
  'asus', 'aula', 'compx', 'corsair', 'darmoshark', 'endgame', 'endgame-profile', 'finalmouse', 'glorious', 'gwolves',
  'hidpp', 'incott', 'keychron-m6', 'keychron-nape', 'koone', 'ksnake', 'mchose', 'ninjutso', 'pulsar', 'pulsar-cmouse',
  'pwnage', 'rapoo', 'razer', 'roccat', 'scyrox', 'steelseries', 'steelseries-aerox3', 'valkyrie', 'zaunkoenig',
]);

/**
 * Capability refusals that are crashes in the family: its validation, which
 * runs before the gate, reads the missing capability. Nothing is sent, but the
 * refusal is a TypeError, not a checked refusal.
 */
const CRASHES = {
  'compx setDpiStage': 'reads state.dpi.editableStages.includes() (compx-session.ts), and a state with dpi but no editable stages has none',
  'finalmouse setPollingRate': 'reads state.pollingRate.options (finalmouse-session.ts) before the gate',
  'gwolves setDpiStage': 'reads state.dpi.editableStages.includes() (gwolves-session.ts), and a state with dpi but no editable stages has none',
  'pulsar setActiveDpiStage': 'reads state.activeDpiStage!.options (pulsar-vmouse-session.ts) before the gate',
  'pulsar-cmouse setActiveDpiStage': 'reads state.activeDpiStage!.options (pulsar-cmouse-session.ts) before the gate',
  'pulsar-cmouse setPollingRate': 'reads state.pollingRate!.options (pulsar-cmouse-session.ts) before the gate',
};

/**
 * Setters whose write names another SettingKey than the controls use for them.
 * The capability case removes the one the write names, so the gate is still
 * tested; the setter's own key is tried too, as a todo that shows the gap.
 */
const OTHER_TARGET = {
  'mchose setDpiStage': { setting: 'dpi', reason: 'writes through dpiOperations with target {setting:"dpi"} (mchose-session.ts), so removing dpiStage leaves the write open' },
  'mchose dpiOperations.execute': { setting: 'dpi', reason: 'writeDpiOperation writes with target {setting:"dpi"} (mchose-session.ts), so removing dpiStage leaves the write open' },
  'ninjutso setButtonMapping': { setting: 'buttonAction', reason: 'calls setButtonAction, whose write names buttonAction (ninjutso-session.ts), so removing buttonMappings leaves the write open' },
};

// ----- one call, observed -----

/** Records every device call and classifies each outgoing frame; reset() starts a new call. */
function observe(device, classifier) {
  const io = { calls: [], writes: [], reset() { this.calls = []; this.writes = []; } };
  for (const method of ['open', 'close', 'sendReport', 'sendFeatureReport', 'receiveFeatureReport']) {
    const original = device[method];
    if (typeof original !== 'function') continue;
    device[method] = function (...args) {
      const call = { method, reportId: args[0], bytes: method.startsWith('send') ? frameBytes(args[1]) : undefined };
      io.calls.push(call);
      if (call.bytes && classifier.isWrite(call)) io.writes.push(call);
      return original.apply(this, args);
    };
  }
  device.addEventListener?.('inputreport', event => classifier.see({ reportId: event.reportId, bytes: frameBytes(event.data) }));
  return io;
}

async function connect(driver, family) {
  const stub = STUBS[driver.id];
  assert.ok(stub, `${driver.id} has no stub device: add one to tests/helpers/driver-stubs.mjs`);
  const { device, options } = await stub(load);
  assert.equal(resolveMouseDriver(device)?.driver, driver, `the ${driver.id} stub must be routed to ${driver.id}`);
  const io = observe(device, writeFrameClassifier(family));
  const session = driver.create(device, { confirmRead: true, timeoutMs: SESSION_TIMEOUT, hidApi: new EventTarget(), ...options });
  const state = await session.connect();
  const phases = [];
  session.addEventListener('writephasechange', event => phases.push(event.detail));
  return { session, state, io, phases };
}

async function call(connection, setter, args) {
  const { session, io, phases } = connection;
  io.reset();
  phases.length = 0;
  let error;
  try {
    await invoke(session, setter, args);
  } catch (thrown) {
    error = thrown;
  }
  // A refusal that ends the session closes the device in the background; count that close too.
  await settle();
  return { error, calls: io.calls.length, writes: io.writes.length, sending: phases.includes('sending') };
}

/**
 * How a call was refused: 'request' for a coded DeviceError, a decision the
 * gate or the family made on purpose (read-only, unavailable, stale,
 * invalid-value, unsupported, ...); 'uncoded' for a family's plain Error that
 * has no code yet; 'crash' for anything else, such as a TypeError. That no
 * frame was written is asserted separately.
 */
const NOT_A_DECISION = new Set(['unclassified', 'internal']);
function refusalKind(error) {
  const data = deviceErrorData(error);
  if (data && !NOT_A_DECISION.has(data.code)) return 'request';
  const original = data?.code === 'unclassified' ? error.cause : error;
  return original?.constructor === Error ? 'uncoded' : 'crash';
}

const describeError = error => `${error.code ?? error.name}: ${error.message}${error.cause ? ` (cause ${error.cause.name}: ${error.cause.message})` : ''}`;
const summarize = result => `${result.error ? `rejected (${describeError(result.error)})` : 'resolved'}, `
  + `${result.calls} device calls, ${result.writes} write frames, sending ${result.sending ? 'emitted' : 'not emitted'}`;

// ----- the driver table -----

const registrySource = await readFile(new URL('../lib/protocols/registry.ts', import.meta.url), 'utf8');

/** The trace family of each create*Session function the registry imports (write-frames.mjs is keyed by it). */
const familyOfCreate = new Map();
for (const [, names, module] of registrySource.matchAll(/import\s*\{([^}]*)\}\s*from\s*'\.\/([\w-]+)'/g)) {
  for (const name of names.match(/\bcreate\w*Session\b/g) ?? []) familyOfCreate.set(name, familyOfModule(module));
}

test('every setter and the DPI operation port of the MouseSession contract have a case here', async () => {
  const runtime = await readFile(new URL('../lib/protocols/runtime.ts', import.meta.url), 'utf8');
  const contract = runtime.match(/export interface MouseSession extends EventTarget \{([\s\S]*?)\n\}/)[1];
  const setters = [...contract.matchAll(/^\s*(set\w+|deleteMacro)\??\(/gm)].map(match => match[1]);
  assert.deepEqual([...new Set(setters)].sort(), [...SETTERS].sort());
  assert.match(contract, /^\s*dpiOperations\?:\s*DpiOperationPort;/m, `the contract has no dpiOperations port; update ${DPI_OPERATION} here`);
});

test('every registered driver has a family with write-frame rules', () => {
  for (const driver of MOUSE_DRIVERS) {
    const family = familyOfCreate.get(driver.create.name);
    assert.ok(family, `${driver.id}: registry.ts imports no module for ${driver.create.name}`);
    assert.ok(writeFrameClassifier(family), `${driver.id}: no write-frame rule for family ${family} in tests/helpers/write-frames.mjs`);
  }
});

test('every exception names a registered driver', () => {
  const ids = new Set(MOUSE_DRIVERS.map(driver => driver.id));
  const named = [...Object.keys(UNOFFERED), ...Object.keys(NOT_WRITES), ...Object.keys(CRASHES), ...Object.keys(OTHER_TARGET)].map(name => name.split(' ')[0]);
  for (const id of [...named, ...Object.keys(READS_BEFORE_READ_ONLY), ...READS_BEFORE_CAPABILITY]) {
    assert.ok(ids.has(id), `${id} is not a registered driver`);
  }
});

/** A fresh session, its shown state prepared by `prepare`, called once. */
async function callWith(driver, family, setter, args, prepare) {
  const connection = await connect(driver, family);
  try {
    prepare?.(connection.session, connection.state);
    return await call(connection, setter, args);
  } finally {
    await connection.session.disconnect().catch(() => {});
  }
}

/** Asserts the call was refused without a write, and returns how it was refused, for the diagnostics. */
function assertRefused(name, label, args, result) {
  const context = `${name}(${JSON.stringify(args)}) ${label}: ${summarize(result)}`;
  assert.equal(result.writes, 0, `${context}; a write frame left the session`);
  assert.equal(result.sending, false, `${context}; 'sending' was emitted`);
  if (NOT_WRITES[name]) return 'not a write';
  assert.ok(result.error, `${context}; the call was not refused`);
  const kind = refusalKind(result.error);
  if (CRASHES[name] && label === 'without capability') {
    assert.equal(kind, 'crash', `${name} is listed in CRASHES but ${context}; remove the entry`);
    return 'listed crash';
  }
  assert.notEqual(kind, 'crash', `${context}; the family crashed instead of refusing`);
  return kind === 'request' ? result.error.code : kind;
}

/** The read-only and capability cases; returns whether the capability refusal read the device. */
async function checkRefusals(t, driver, family, setter, args) {
  const name = `${driver.id} ${setter}`;
  const setting = OTHER_TARGET[name]?.setting ?? settingOf(setter);
  const readOnlyResult = await callWith(driver, family, setter, args, (session, state) => showPinned(session, readOnly(state)));
  const readOnlyKind = assertRefused(name, 'read-only', args, readOnlyResult);
  if (!READS_BEFORE_READ_ONLY[driver.id] && !NOT_WRITES[name]) {
    assert.equal(readOnlyResult.calls, 0, `${name} read-only: ${summarize(readOnlyResult)}; a read-only refusal made device calls`);
  }
  const capabilityResult = await callWith(driver, family, setter, args, (session, state) => showPinned(session, withoutCapability(state, setting)));
  const capabilityKind = assertRefused(name, 'without capability', args, capabilityResult);
  if (!READS_BEFORE_CAPABILITY.has(driver.id) && !NOT_WRITES[name]) {
    assert.equal(capabilityResult.calls, 0, `${name} without capability: ${summarize(capabilityResult)}; add ${driver.id} to READS_BEFORE_CAPABILITY, or refuse before reading`);
  }
  t.diagnostic(`read-only: ${readOnlyKind}; without capability: ${capabilityKind} after ${capabilityResult.calls} device calls`);
  return capabilityResult.calls > 0;
}

async function checkOwnKeyTodo(t, driver, family, setter, args) {
  const { reason } = OTHER_TARGET[`${driver.id} ${setter}`];
  await t.test(`without its own ${settingOf(setter)} capability`, { todo: reason }, async () => {
    const result = await callWith(driver, family, setter, args, (session, state) => showPinned(session, withoutCapability(state, settingOf(setter))));
    assertRefused(`${driver.id} ${setter}`, 'without its own capability', args, result);
  });
}

async function checkReadOnlyAtChecking(t, driver, family, setter, args) {
  const result = await callWith(driver, family, setter, args, turnReadOnlyAtChecking);
  const kind = assertRefused(`${driver.id} ${setter}`, 'read-only after checking', args, result);
  t.diagnostic(`read-only after checking: ${kind} after ${result.calls} device calls`);
}

async function checkReachesSending(driver, family, setter, args) {
  const result = await callWith(driver, family, setter, args);
  const context = `${driver.id} ${setter}(${JSON.stringify(args)}) as connected: ${summarize(result)}`;
  assert.ok(result.sending, `${context}; the controls would send this call, so it must reach sending()`);
  assert.ok(result.writes > 0, `${context}; no frame was recognised as a write (tests/helpers/write-frames.mjs, family ${family})`);
}

async function checkSetter(t, driver, family, setter, args, offered) {
  const name = `${driver.id} ${setter}`;
  if (offered) assert.ok(!UNOFFERED[name], `${name} is offered by the stub state; remove it from UNOFFERED`);
  else assert.ok(UNOFFERED[name], `${name} is not offered by the stub state; offer it in tests/helpers/driver-stubs.mjs or list it in UNOFFERED with the reason`);
  t.diagnostic(offered ? `offered ${JSON.stringify(args)}` : `not offered: ${UNOFFERED[name]}`);
  const readsBeforeRefusal = await checkRefusals(t, driver, family, setter, args);
  if (OTHER_TARGET[name]) await checkOwnKeyTodo(t, driver, family, setter, args);
  if (offered && !NOT_WRITES[name]) {
    await checkReadOnlyAtChecking(t, driver, family, setter, args);
    await checkReachesSending(driver, family, setter, args);
  }
  return readsBeforeRefusal;
}

async function checkDriver(t, driver) {
  const family = familyOfCreate.get(driver.create.name);
  const probe = await connect(driver, family);
  const setters = [...SETTERS, DPI_OPERATION].filter(setter => exposes(probe.session, setter));
  const offered = Object.fromEntries(setters.map(setter => [setter, offeredArgs(setter, probe.state, probe.session)]));
  await probe.session.disconnect();
  assert.ok(setters.length, `${driver.id} exposes no setter`);
  const readers = [];
  for (const setter of setters) {
    await t.test(setter, async t => {
      if (await checkSetter(t, driver, family, setter, offered[setter] ?? UNOFFERED_ARGS[setter], !!offered[setter])) readers.push(setter);
    });
  }
  if (READS_BEFORE_CAPABILITY.has(driver.id)) {
    assert.ok(readers.length, `${driver.id} now refuses every missing capability before reading; remove it from READS_BEFORE_CAPABILITY`);
    t.diagnostic(`reads before refusing a missing capability: ${readers.join(', ')}`);
  }
}

// One top-level test per driver; node runs a file's top-level tests one after
// another. The I/O trace numbers a test's devices in the order they are
// created, so they must be created in the same order on every run. Drivers run
// side by side under one test interleave their devices, and every trace diff
// that records this file turns into noise (tests/helpers/io-trace.mjs).
for (const driver of MOUSE_DRIVERS) {
  test(`${driver.id} refuses each setter when read-only or without its capability`, t => checkDriver(t, driver));
}
