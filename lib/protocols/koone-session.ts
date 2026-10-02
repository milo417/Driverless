import type { HidDevice } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions, RuntimeAdapterMatch } from './runtime';
import { DeviceError } from './core/device-error';
import { HidSession } from './core/session';
import { requireTransport, type HidTransport } from './core/transport';
import type { WriteTarget } from './core/write-gate';
import { matchCompxAdapter } from './compx-session';
import {
  decodeCompxReply,
  decodeCompxFirmware,
  decodeCompxProfile,
  decodeCompxDpiStages,
  decodeCompxActiveStage,
  decodeCompxPolling,
  decodeCompxBattery,
  encodeCompxRead,
  type CompxQuery
} from './compx-codec';
import type { DeviceKeyboardBinding, DeviceMacroBinding, DeviceMacroEvent } from './settings-types';
import {
  KOONE_BUTTON_ACTIONS,
  KOONE_KEYBOARD_MODIFIERS,
  KOONE_KEYBOARD_USAGES,
  encodeKooneButtonAction,
  encodeKooneKeyboardBinding,
  kooneButtonActionId,
  kooneKeyboardBinding,
  kooneDpiLock,
  encodeKooneDpiLock
} from './koone-button-codec';

import {
  KOONE_MACRO_MAX_BYTES,
  KOONE_MACRO_MAX_EVENTS,
  KOONE_MACRO_MODIFIERS,
  encodeKooneMacroEvents,
  decodeKooneMacroEvents,
  encodeKooneMacroOperation,
  encodeKooneMacroBinding,
  kooneMacroBinding,
  validKooneMacroBinding
} from './koone-macro-codec';

// Writes: 373e:006a wired / 006b receiver, model marker 006a, profile 1.
// Hardware evidence was recorded on FW 1.7.1.14; the version is not gated.
// Live evidence: koone-live-write-verified-20260908.json and
// koone-wired-write-verified-20260908.json under research/artifacts/.
// 373e:006a wired reads target 2 (koone-wired-read-20260908.json), not the
// target-0 candidate from old metadata.
// The historical profile-0 capture remains read-only with its recorded indexing.
const ID = 'koone-receiver-config';
const WIRED_ID = 'koone-wired-config';
const RATES: Record<number, number> = { 125: 8, 250: 4, 500: 2, 1000: 1, 2000: 32, 4000: 64, 8000: 128 };
const SETTING_READS = {
  debounce: { page: 0, command: 0x88, length: 2 },
  liftOffDistance: { page: 1, command: 0x88, length: 2 },
  motionSync: { page: 1, command: 0x89, length: 2 },
  angleSnapping: { page: 1, command: 0x84, length: 2 },
  angleTuning: { page: 1, command: 0x94, length: 2 },
  sleepTimeout: { page: 0, command: 0x87, length: 3 }
} as const;
type Setting = keyof typeof SETTING_READS;
type KooneRgb = { r: number; g: number; b: number };
type KooneOptionalRead = { status: number; declaredLength: number; payload: number[] };
type KooneBasicSettings = {
  dpiColors: KooneOptionalRead;
  rippleControl: KooneOptionalRead;
  competitiveMode: KooneOptionalRead;
  wheelScroll: KooneOptionalRead;
};
type KooneAssignment = { id: number; type: number; data: number[] };
type KooneMacroSnapshot = {
  slots: {
    id: number;
    read: KooneOptionalRead;
    size?: number;
    data?: number[];
    unavailable?: KooneOptionalRead;
  }[];
  bindings: { profile: number; id: number; read: KooneOptionalRead; assignment?: KooneAssignment }[];
};
type KooneState = DeviceRuntimeState & {
  telemetry?: NonNullable<DeviceRuntimeState['telemetry']> & {
    kooneSensorModel?: number;
    kooneSettings?: KooneBasicSettings;
    koonePerformanceReads?: Partial<Record<Setting, KooneOptionalRead>>;
    kooneReceiverReads?: {
      performance: Partial<Record<Setting, KooneOptionalRead>>;
      buttons: KooneOptionalRead[];
    };
    kooneMacroStore?: KooneMacroSnapshot;
  };
};
interface KooneAdapterMatch extends RuntimeAdapterMatch {
  target: 0 | 2;
}

/**
 * Trailing bytes of the six-byte firmware reply. Bytes 0-3 are the version
 * (decodeCompxFirmware renders them as 1.7.1.14); these two are constant
 * across both the wired and the receiver captures, so they identify the
 * model. Writes are gated on them, never on the version bytes.
 */
const KOONE_MODEL_ID = [0, 106] as const;

export function matchKooneAdapter(device: HidDevice): KooneAdapterMatch | null {
  const match = matchCompxAdapter(device);
  if (!match || device.vendorId !== 0x373e || ![0x006a, 0x006b].includes(device.productId)) return null;
  // matchCompxAdapter already bounds traversal and rejects ambiguous/protected
  // reports. Both KO-ONE modes additionally require the observed vendor usage.
  const pending = [...device.collections];
  while (pending.length) {
    const collection = pending.shift()!;
    if (
      collection.featureReports.some(report => report.reportId === 0) &&
      (collection.usagePage !== 0xffff || collection.usage !== 0)
    )
      return null;
    if (Array.isArray(collection.children)) pending.push(...collection.children);
  }
  const receiver = device.productId === 0x006b;
  return {
    ...match,
    target: 2,
    adapterId: receiver ? ID : WIRED_ID,
    writeMode: 'experimental-device',
    evidence: ['/docs/compatibility#docs-ko-one', 'https://panel.crdrako.com/']
  };
}

export function encodeKooneDpiTable(stages: { x: number; y: number }[]): Uint8Array<ArrayBuffer> {
  if (stages.length < 1 || stages.length > 6)
    throw new DeviceError('invalid-value', 'Invalid KO-ONE DPI table.', { setting: 'dpi' });
  const frame = new Uint8Array(64);
  frame.set([0, 0, 2, 26, 1, 1, 1, stages.length]);
  const view = new DataView(frame.buffer);
  stages.forEach((stage, i) => {
    for (const value of [stage.x, stage.y])
      if (!Number.isInteger(value) || value < 1 || value > 65535)
        throw new DeviceError('invalid-value', 'Invalid KO-ONE DPI value.', { setting: 'dpi' });
    view.setUint16(8 + i * 4, stage.x);
    view.setUint16(10 + i * 4, stage.y);
  });
  return frame;
}

function sameSettings(a: DeviceRuntimeState, b: DeviceRuntimeState): boolean {
  const pick = (s: DeviceRuntimeState) => {
    const t = s.telemetry!;
    return [
      t.firmware,
      (s as KooneState).telemetry?.kooneSensorModel,
      t.activeProfile,
      t.activeStage,
      t.dpiStages,
      t.pollingRateHz,
      s.liftOffDistance?.current,
      s.debounce?.current,
      s.motionSync?.current,
      s.angleSnapping?.current,
      s.angleTuning?.current,
      t.sleepTimeoutSeconds,
      t.buttonAssignments,
      (s as KooneState).telemetry?.kooneSettings,
      (s as KooneState).telemetry?.kooneReceiverReads,
      (s as KooneState).telemetry?.koonePerformanceReads,
      (s as KooneState).telemetry?.kooneMacroStore
    ];
  };
  return JSON.stringify(pick(a)) === JSON.stringify(pick(b));
}

function kooneSettings(state: DeviceRuntimeState): KooneBasicSettings | undefined {
  return (state as KooneState).telemetry?.kooneSettings;
}

function validRgb(color: KooneRgb): boolean {
  return (
    !!color &&
    [color.r, color.g, color.b].every(value => Number.isInteger(value) && value >= 0 && value <= 255)
  );
}

type Change =
  | 'dpi'
  | 'rate'
  | 'stage'
  | 'lod'
  | 'debounce'
  | 'dpi-stage'
  | 'motionSync'
  | 'angleSnapping'
  | 'angleTuning'
  | 'sleepTimeout';

/** The setting, and the stage it names, that a scalar change writes. */
function changeTarget(kind: Change, value: number, stage?: number): WriteTarget {
  switch (kind) {
    case 'dpi':
      return { setting: 'dpi' };
    case 'dpi-stage':
      return { setting: 'dpiStage', item: stage };
    case 'rate':
      return { setting: 'pollingRate' };
    case 'stage':
      return { setting: 'activeDpiStage', item: value };
    case 'lod':
      return { setting: 'liftOffDistance' };
    default:
      return { setting: kind };
  }
}

/** Whether a setting value is in range. DPI values are multiples of 50 up to dpiMax. */
function validChangeValue(kind: Change, value: number, dpiMax: number): boolean {
  if (kind === 'lod') return [0.7, 1, 2].includes(value);
  if (!Number.isInteger(value)) return false;
  switch (kind) {
    case 'rate':
      return Object.hasOwn(RATES, value);
    case 'stage':
      return value >= 1 && value <= 6;
    case 'debounce':
      return value >= 0 && value <= 8;
    case 'motionSync':
    case 'angleSnapping':
      return value === 0 || value === 1;
    case 'angleTuning':
      return value >= -30 && value <= 30;
    case 'sleepTimeout':
      return value >= 1 && value <= 30;
    default:
      return value >= 50 && value <= dpiMax && value % 50 === 0;
  }
}

class KooneSession extends HidSession implements MouseSession {
  constructor(
    device: HidTransport,
    private match: KooneAdapterMatch,
    options: MouseSessionOptions
  ) {
    super(device, options, { label: 'KO-ONE', timeoutMs: options.timeoutMs ?? 1800 });
  }
  protected identityHolds(): boolean {
    const current = matchKooneAdapter(this.device);
    return (
      !!current &&
      current.vendorId === this.match.vendorId &&
      current.productId === this.match.productId &&
      current.connection === this.match.connection &&
      current.target === this.match.target
    );
  }
  /** The vendor's settle delay. The macro tests stub it on the session to skip the waits. */
  private pause(ms: number): Promise<void> {
    return this.sleep(ms);
  }
  private async query(operation: CompxQuery['operation'], profile?: number): Promise<Uint8Array> {
    const query: CompxQuery = {
      target: this.match.target,
      dialect: 'koone-r11',
      operation,
      ...(profile === undefined ? {} : { profile })
    };
    await this.io(() => this.device.sendFeatureReport!(0, encodeCompxRead(query)));
    await this.pause(['firmware', 'battery', 'dpi-stages'].includes(operation) ? 100 : 20);
    for (let attempt = 0; attempt < 8; attempt++) {
      const response = decodeCompxReply(await this.io(() => this.device.receiveFeatureReport!(0)), query);
      if (response.status === 'ready') {
        if (['dpi-stage', 'dpi-stages'].includes(operation)) await this.pause(20);
        return response.payload;
      }
      if (attempt < 7) await this.pause(20);
    }
    throw this.fail('device-not-ready', 'KO-ONE did not return a ready response.');
  }
  private async readSetting(kind: Setting): Promise<KooneOptionalRead> {
    // Closed operation list from the selected official sv driver. Each layout
    // has independent wired read/write/restoration evidence in research/artifacts.
    const { page, command, length } = SETTING_READS[kind];
    const frame = new Uint8Array(64);
    frame.set([0, 0, this.match.target, length, page, command, 1]);
    await this.io(() => this.device.sendFeatureReport!(0, frame));
    await this.pause(20);
    for (let attempt = 0; attempt < 8; attempt++) {
      const view = await this.io(() => this.device.receiveFeatureReport!(0));
      if (view.byteLength !== 64) throw this.fail('protocol', 'Invalid KO-ONE performance response size.');
      const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
      if (
        bytes[1] !== 0 ||
        bytes[2] !== this.match.target ||
        bytes[3] !== length ||
        bytes[4] !== page ||
        bytes[5] !== command ||
        bytes[6] !== 1
      )
        throw this.fail('protocol', 'KO-ONE performance response did not match the request.');
      // Keep transport validation strict; interpret unfamiliar values in the
      // same non-throwing path used by the receiver below.
      if (bytes[0] === 0xa1)
        return { status: bytes[0], declaredLength: length, payload: [...bytes.slice(6, 6 + length)] };
      if (bytes[0] !== 0xa0)
        throw this.fail('protocol', 'KO-ONE performance response status is unsupported.');
      if (attempt < 7) await this.pause(20);
    }
    throw this.fail('device-not-ready', 'KO-ONE performance read timed out.');
  }
  private async readOptional(
    page: 0 | 1 | 2,
    command: number,
    length: number,
    settleMs: number
  ): Promise<KooneOptionalRead> {
    const frame = new Uint8Array(64);
    frame.set([0, 0, this.match.target, length, page, command, 1]);
    await this.io(() => this.device.sendFeatureReport!(0, frame));
    await this.pause(settleMs);
    let latest: KooneOptionalRead = { status: 0, declaredLength: length, payload: [] };
    for (let attempt = 0; attempt < 8; attempt++) {
      const view = await this.io(() => this.device.receiveFeatureReport!(0));
      if (view.byteLength !== 64)
        throw this.fail('protocol', 'Invalid KO-ONE optional-setting response size.');
      const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
      if (bytes[1] !== 0 || bytes[2] !== this.match.target || bytes[4] !== page || bytes[5] !== command)
        throw this.fail('protocol', 'KO-ONE optional-setting response did not match the request.');
      latest = {
        status: bytes[0],
        declaredLength: bytes[3],
        payload: [...bytes.slice(6, 6 + Math.min(bytes[3], 58))]
      };
      if (bytes[0] === 0xa1) {
        if (bytes[3] !== length || bytes[6] !== 1)
          throw this.fail('protocol', 'KO-ONE optional-setting response has an invalid length or profile.');
        return latest;
      }
      // A2/A3 are the vendor's unsupported/unserviced replies. Keep the raw
      // record and omit only this capability so older firmware retains its
      // already verified DPI and polling support.
      if (bytes[0] !== 0xa0) return latest;
      if (attempt < 7) await this.pause(20);
    }
    return latest;
  }
  private async readButton(
    id: number,
    profile = 1,
    optional = false,
    records?: KooneOptionalRead[]
  ): Promise<KooneAssignment | undefined> {
    const frame = new Uint8Array(64);
    frame.set([0, 0, this.match.target, 15, 3, 0x80, profile, id, 0, 0xff, 10]);
    await this.io(() => this.device.sendFeatureReport!(0, frame));
    await this.pause(20);
    let raw: KooneOptionalRead = { status: 0, declaredLength: 15, payload: [] };
    for (let attempt = 0; attempt < 8; attempt++) {
      const view = await this.io(() => this.device.receiveFeatureReport!(0));
      if (view.byteLength !== 64) throw this.fail('protocol', 'Invalid KO-ONE button response size.');
      const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
      if (bytes[1] !== 0 || bytes[2] !== this.match.target || bytes[4] !== 3 || bytes[5] !== 0x80)
        throw this.fail('protocol', 'KO-ONE button response did not match the request.');
      raw = {
        status: bytes[0],
        declaredLength: bytes[3],
        payload: [...bytes.slice(6, 6 + Math.min(bytes[3], 58))]
      };
      if (bytes[0] === 0xa1) {
        if (bytes[3] !== 15 || bytes[6] !== profile || bytes[7] !== id || bytes[8] !== 0) {
          if (optional) {
            records?.push(raw);
            return undefined;
          }
          throw this.fail('protocol', 'KO-ONE button response did not match the request.');
        }
        const length = bytes[10];
        if (length > 10 || !bytes.slice(11 + length).every(value => value === 0))
          throw this.fail('protocol', 'Invalid KO-ONE button action layout.');
        records?.push(raw);
        return { id, type: bytes[9], data: [...bytes.slice(11, 11 + length)] };
      }
      if (bytes[0] !== 0xa0) {
        if (optional) {
          records?.push(raw);
          return undefined;
        }
        throw this.fail('protocol', 'Unsupported KO-ONE button response status.');
      }
      if (attempt < 7) await this.pause(20);
    }
    if (optional) {
      records?.push(raw);
      return undefined;
    }
    throw this.fail('device-not-ready', 'KO-ONE button read timed out.');
  }
  private async readMacroOperation(
    operation:
      { operation: 'size'; slot: number } | { operation: 'read'; slot: number; offset: number; count: number }
  ): Promise<KooneOptionalRead> {
    const frame = encodeKooneMacroOperation(operation);
    await this.io(() => this.device.sendFeatureReport!(0, frame));
    await this.pause(operation.operation === 'size' ? 50 : 30);
    let raw: KooneOptionalRead = { status: 0, declaredLength: frame[3], payload: [] };
    for (let attempt = 0; attempt < 8; attempt++) {
      const view = await this.io(() => this.device.receiveFeatureReport!(0));
      if (view.byteLength !== 64) throw this.fail('protocol', 'Invalid KO-ONE macro response size.');
      const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
      // A reply whose header does not match the request is not our answer: it is a
      // frame left in the stream by an earlier operation. Drain it and keep waiting
      // within the same bounded loop, exactly as the 0xa0 pending case does. Raising
      // here aborted the whole snapshot, and because snapshot() also runs as the
      // post-write readback, a write that had already landed was reported to the
      // user as unfinished with the device possibly changed. Reconnecting "fixed"
      // it only because that clears the stream.
      if (
        bytes[1] !== 0 ||
        bytes[2] !== this.match.target ||
        bytes[4] !== 4 ||
        bytes[5] !== frame[5] ||
        bytes[3] > 58
      ) {
        // Transient: drain and keep waiting. Persistent: still a fault. A reply that
        // never matches across every attempt means the transport is desynchronised
        // or the device is answering something else entirely, and that must stay
        // loud. Only the stale-frame case is downgraded here.
        if (attempt < 7) {
          await this.pause(30);
          continue;
        }
        throw this.fail('protocol', 'KO-ONE macro response identity mismatch.');
      }
      raw = { status: bytes[0], declaredLength: bytes[3], payload: [...bytes.slice(6, 6 + bytes[3])] };
      if (bytes[0] === 0xa1) {
        const echoEnd = operation.operation === 'size' ? 8 : 13;
        if (
          bytes[3] !== frame[3] ||
          bytes.slice(6, echoEnd).some((value, index) => value !== frame[6 + index]) ||
          bytes.slice(6 + bytes[3]).some(Boolean)
        )
          throw this.fail('protocol', 'KO-ONE macro response length or request echo mismatch.');
        return raw;
      }
      if (bytes[0] !== 0xa0) return raw;
      if (attempt < 7) await this.pause(30);
    }
    return raw;
  }
  private async readMacroStore(assignments: KooneAssignment[]): Promise<KooneMacroSnapshot> {
    const store: KooneMacroSnapshot = { slots: [], bindings: [] };
    for (let id = 1; id <= 3; id++) {
      const read = await this.readMacroOperation({ operation: 'size', slot: id }),
        slot: KooneMacroSnapshot['slots'][number] = { id, read };
      store.slots.push(slot);
      if (read.status !== 0xa1) continue;
      slot.size = read.payload.slice(2).reduce((sum, byte) => sum * 256 + byte, 0);
      if (slot.size > KOONE_MACRO_MAX_BYTES) continue;
      slot.data = [];
      for (let offset = 0; offset < slot.size; offset += 50) {
        const chunk = await this.readMacroOperation({
          operation: 'read',
          slot: id,
          offset,
          count: Math.min(50, slot.size - offset)
        });
        if (chunk.status !== 0xa1) {
          delete slot.data;
          slot.unavailable = chunk;
          break;
        }
        slot.data.push(...chunk.payload.slice(7));
      }
      const again = await this.readMacroOperation({ operation: 'size', slot: id });
      if (JSON.stringify(again) !== JSON.stringify(read))
        throw this.fail('changed-during-read', 'KO-ONE macro size changed while reading.');
    }
    // Macros have no profile field. Read all three official profiles before
    // exposing storage edits, so a hidden profile cannot keep a dangling binding.
    if (store.slots.every(slot => slot.data !== undefined))
      for (let profile = 1; profile <= 3; profile++)
        for (let id = 1; id <= 5; id++) {
          const records: KooneOptionalRead[] = [],
            assignment = await this.readButton(id, profile, true, records);
          store.bindings.push({ profile, id, read: records[0], ...(assignment ? { assignment } : {}) });
          if (
            profile === 1 &&
            JSON.stringify(assignment) !== JSON.stringify(assignments.find(row => row.id === id))
          )
            throw this.fail('changed-during-read', 'KO-ONE macro references changed during reading.');
        }
    return store;
  }
  private macroCapabilities(state: DeviceRuntimeState, store: KooneMacroSnapshot): void {
    const complete =
      store.slots.every(slot => slot.data !== undefined) &&
      store.bindings.length === 15 &&
      store.bindings.every(
        row =>
          row.assignment !== undefined &&
          (kooneButtonActionId(row.assignment) !== undefined ||
            kooneDpiLock(row.assignment) !== undefined ||
            kooneMacroBinding(row.assignment) !== undefined)
      );
    const slots = store.slots.flatMap(slot => {
      if (slot.size === undefined) return [];
      const events = slot.data === undefined ? undefined : decodeKooneMacroEvents(slot.data);
      const references = store.bindings.filter(
          row => row.assignment && kooneMacroBinding(row.assignment)?.slot === slot.id
        ).length,
        editable = complete && events !== undefined;
      return [
        {
          id: slot.id,
          byteLength: slot.size,
          editable,
          deletable: editable && !references,
          ...(events ? { events } : {}),
          references
        }
      ];
    });
    if (slots.length)
      state.macros = {
        slots,
        maxBytes: KOONE_MACRO_MAX_BYTES,
        maxEvents: KOONE_MACRO_MAX_EVENTS,
        keyboardUsages: structuredClone([...KOONE_KEYBOARD_USAGES]),
        modifierMasks: [...KOONE_MACRO_MODIFIERS],
        mouseButtons: [0, 1, 2, 4, 8, 16],
        delay: { min: 0, max: 0xffffffff },
        repeat: { min: 1, max: 255 },
        storageCost: {
          key: 2,
          modifier: 2,
          mouse: 2,
          wheel: 2,
          delay: [
            { max: 255, bytes: 2 },
            { max: 65535, bytes: 3 },
            { max: 16777215, bytes: 4 },
            { max: 4294967295, bytes: 5 }
          ]
        }
      };
    const actions = state.buttonActions;
    if (!actions) return;
    const defined = complete && slots.some(slot => slot.events !== undefined && slot.byteLength > 0);
    const assignments = state.telemetry!.buttonAssignments!,
      leftCount = assignments.filter(row => kooneButtonActionId(row) === 'mouse.left').length;
    if (defined || assignments.some(row => kooneMacroBinding(row))) {
      actions.actions.push({
        id: 'macro.binding',
        label: { zh: '设备宏', en: 'Device macro' },
        category: 'macro'
      });
      actions.macro = { actionId: 'macro.binding', modes: ['repeat', 'hold', 'toggle'] };
    }
    for (const row of assignments) {
      const binding = kooneMacroBinding(row),
        existing = actions.buttons.find(button => button.id === row.id);
      if (binding)
        actions.buttons.push({
          id: row.id,
          current: 'macro.binding',
          macro: binding,
          options:
            leftCount === 0 ? ['macro.binding', 'mouse.left'] : actions.actions.map(action => action.id)
        });
      else if (
        existing &&
        defined &&
        leftCount > 0 &&
        !(existing.current === 'mouse.left' && leftCount === 1)
      )
        existing.options.push('macro.binding');
    }
    actions.buttons.sort((a, b) => a.id - b.id);
  }
  private async snapshot(): Promise<DeviceRuntimeState> {
    this.requireOpen();
    const version = await this.query('firmware');
    const firmware = decodeCompxFirmware(version, 'koone-r11');
    const profile = decodeCompxProfile(await this.query('profile'), 'koone-r11');
    if (profile !== 0 && profile !== 1)
      throw this.fail('unsupported', `KO-ONE profile ${profile} is outside the validated scope (0 / 1).`);
    const stages = decodeCompxDpiStages(await this.query('dpi-stages', 1), 1);
    // Current hardware and official UI agree: raw 3 selects the third, 1600-DPI stage.
    const activeStage = decodeCompxActiveStage(
      await this.query('dpi-stage', 1),
      1,
      stages.length,
      profile === 0 ? 'koone-r11' : 'lamzu'
    );
    const rate = decodeCompxPolling(await this.query('polling-rate', 1), 1);
    const battery = decodeCompxBattery(await this.query('battery'));
    // Official getSensorModel: 0a01ddd146dc.js, search "getSensorModel".
    // Current no-report-ID replies use hidIndex=1, so o[7-hidIndex] is payload[0].
    const sensorReply = await this.query('sensor-model');
    if (sensorReply.length !== 1) throw this.fail('protocol', 'Invalid KO-ONE sensor response length.');
    const sensorModel = sensorReply[0];
    // f635560f42de.js: "T==0||(T==1?". Codes identify capability branches;
    // chip names are not established. Zero/unknown codes keep the model defaults.
    const dpiMax = sensorModel === 1 ? 26000 : 30000,
      lodOptions = sensorModel === 1 ? [1, 2] : [0.7, 1, 2];
    // Gate on model identity, not firmware version. The official configurator
    // has no firmware gate at all: the firmware reply only selects hidIndex,
    // and every capability is switched by a model-table field (MacroEnable,
    // HyperModeEnable, DPIXYEnable, ...). The six-byte reply is four version
    // bytes followed by KOONE_MODEL_ID, which is identical across the wired
    // and receiver captures, so it identifies the model rather than the build.
    // Pinning all six locked writes to one exact build and sent every other
    // firmware, newer ones included, down the read-only path.
    const writable =
      [0x006a, 0x006b].includes(this.match.productId) &&
      profile === 1 &&
      version.length === 6 &&
      KOONE_MODEL_ID.every((byte, index) => version[4 + index] === byte) &&
      stages.every(stage =>
        [stage.x, stage.y].every(value => value >= 50 && value <= dpiMax && value % 50 === 0)
      );
    const active = stages[activeStage - 1];
    const result: DeviceRuntimeState = {
      adapterId: this.match.adapterId,
      model: this.match.connection === 'receiver' ? 'CRDRAKO KO-ONE 8K' : 'CRDRAKO KO-ONE',
      protocolVersion: 'CompX / KO-ONE',
      hardwareVerified: writable,
      writeMode: writable ? 'experimental-device' : 'read-only',
      telemetry: {
        firmware,
        activeProfile: profile,
        activeStage,
        dpiX: active.x,
        dpiY: active.y,
        dpiStages: stages,
        pollingRateHz: rate,
        batteryPercent: battery.percent,
        charging: battery.charging
      },
      // Both routes share the source-defined table SET (01/01) and independent
      // active-stage SET (01/02). Editing a stored value never selects its slot.
      ...(writable
        ? {
            dpi: {
              current: active.x,
              min: 50,
              max: dpiMax,
              step: 50,
              axes: 'xy',
              editableStages: stages.map((_, i) => i + 1)
            },
            activeDpiStage: { current: activeStage, options: stages.map((_, i) => i + 1) },
            pollingRate: { current: rate, options: Object.keys(RATES).map(Number) }
          }
        : {})
    };
    (result as KooneState).telemetry!.kooneSensorModel = sensorModel;
    if (writable) {
      const receiver = this.match.connection === 'receiver';
      const receiverReads: NonNullable<NonNullable<KooneState['telemetry']>['kooneReceiverReads']> = {
        performance: {},
        buttons: []
      };
      if (receiver) (result as KooneState).telemetry!.kooneReceiverReads = receiverReads;
      const performanceReads = receiverReads.performance;
      if (!receiver) (result as KooneState).telemetry!.koonePerformanceReads = performanceReads;
      for (const kind of Object.keys(SETTING_READS) as Setting[]) {
        const spec = SETTING_READS[kind],
          raw = receiver
            ? await this.readOptional(spec.page, spec.command, spec.length, 20)
            : await this.readSetting(kind);
        performanceReads[kind] = raw;
        if (raw.status !== 0xa1) continue;
        const value = raw.payload[1];
        if (kind === 'debounce' && value <= 8) result.debounce = { current: value, min: 0, max: 8, step: 1 };
        else if (kind === 'liftOffDistance' && [0x87, 1, 2].includes(value))
          result.liftOffDistance = { current: value === 0x87 ? 0.7 : value, options: [...lodOptions] };
        else if ((kind === 'motionSync' || kind === 'angleSnapping') && [0, 1].includes(value))
          result[kind] = { current: value === 1 };
        else if (kind === 'angleTuning') {
          const signed = value < 128 ? value : value - 256;
          if (signed >= -30 && signed <= 30)
            result.angleTuning = { current: signed, min: -30, max: 30, step: 1 };
        } else if (kind === 'sleepTimeout') {
          const seconds = value * 256 + raw.payload[2];
          result.telemetry!.sleepTimeoutSeconds = [0, 0xff00, 0xffff].includes(seconds) ? null : seconds;
          if (seconds >= 60 && seconds <= 1800 && seconds % 60 === 0)
            result.sleepTimeout = { current: seconds / 60, min: 1, max: 30, step: 1 };
        }
      }
      // Both transports use the same profile-1 button query. Wired layout verified by
      // koone-wired-buttons-verified-20260908.json. Unknown actions stay read-only.
      const assignments = [];
      for (let id = 1; id <= 5; id++) {
        const row = await this.readButton(id, 1, receiver, receiver ? receiverReads.buttons : undefined);
        if (row) assignments.push(row);
      }
      result.telemetry!.buttonAssignments = assignments;
      const basic = assignments.filter(
        row => row.type === 1 && row.data.length === 1 && row.data[0] >= 1 && row.data[0] <= 5
      );
      const leftCount = basic.filter(row => row.data[0] === 1).length;
      result.buttonMappings = {
        buttons: basic.map(row => ({
          id: row.id,
          current: row.data[0],
          options:
            leftCount === 0
              ? [...new Set([row.data[0], 1])]
              : row.data[0] === 1 && leftCount === 1
                ? [1]
                : [1, 2, 3, 4, 5]
        }))
      };
      // Source-backed extensions share the exact firmware/profile
      // gate. Unknown assignments remain raw and cannot be overwritten.
      const known = assignments.flatMap(row => {
        const parameters = kooneDpiLock(row),
          current = parameters ? 'dpi.lock' : kooneButtonActionId(row),
          keyboard = kooneKeyboardBinding(row);
        return current
          ? [
              {
                id: row.id,
                current,
                ...(keyboard ? { keyboard } : {}),
                ...(parameters ? { parameters } : {})
              }
            ]
          : [];
      });
      const actions = [
        ...KOONE_BUTTON_ACTIONS.map(({ id, label, category }) => ({ id, label: { ...label }, category })),
        {
          id: 'keyboard.combo',
          label: { zh: '键盘按键 / 组合键', en: 'Keyboard key / shortcut' },
          category: 'keyboard' as const
        },
        { id: 'dpi.lock', label: { zh: 'DPI 锁定', en: 'DPI lock' }, category: 'dpi' as const }
      ];
      result.buttonActions = {
        actions,
        parameters: [
          {
            actionId: 'dpi.lock',
            fields: [
              { key: 'dpi', label: { zh: 'DPI', en: 'DPI' }, kind: 'number', min: 50, max: dpiMax, step: 50 }
            ]
          }
        ],
        keyboard: {
          actionId: 'keyboard.combo',
          usages: structuredClone([...KOONE_KEYBOARD_USAGES]),
          modifierMask: 15,
          modifierOptions: [...KOONE_KEYBOARD_MODIFIERS]
        },
        buttons: known.map(row => ({
          ...row,
          options:
            leftCount === 0
              ? [...new Set([row.current, 'mouse.left'])]
              : row.current === 'mouse.left' && leftCount === 1
                ? ['mouse.left']
                : actions.map(action => action.id)
        }))
      };

      if (assignments.length === 0) {
        delete result.buttonMappings;
        delete result.buttonActions;
      }
      const basicSettings: KooneBasicSettings = {
        dpiColors: await this.readOptional(2, 0x81, 19, 100),
        rippleControl: await this.readOptional(1, 0x8a, 2, 20),
        competitiveMode: await this.readOptional(1, 0x93, 2, 20),
        wheelScroll: await this.readOptional(0, 0x99, 4, 20)
      };
      (result as KooneState).telemetry!.kooneSettings = basicSettings;
      const colorPayload = basicSettings.dpiColors.payload;
      if (basicSettings.dpiColors.status === 0xa1 && colorPayload.length === 19 && colorPayload[0] === 1) {
        result.dpiColors = {
          colors: Array.from({ length: 6 }, (_, index) => ({
            r: colorPayload[1 + index * 3],
            g: colorPayload[2 + index * 3],
            b: colorPayload[3 + index * 3]
          }))
        };
      }
      const competitive = basicSettings.competitiveMode.payload;
      const ripple = basicSettings.rippleControl.payload;
      const wheel = basicSettings.wheelScroll.payload;
      const groups = [];
      if (
        basicSettings.rippleControl.status === 0xa1 &&
        ripple.length === 2 &&
        ripple[0] === 1 &&
        [0, 1].includes(ripple[1])
      )
        groups.push({
          id: 'rippleControl',
          label: { zh: '涟漪控制', en: 'Ripple control' },
          section: 'performance' as const,
          fields: [
            {
              key: 'enabled',
              label: { zh: '启用', en: 'Enabled' },
              kind: 'boolean' as const,
              current: ripple[1]
            }
          ]
        });
      if (
        basicSettings.competitiveMode.status === 0xa1 &&
        competitive.length === 2 &&
        competitive[0] === 1 &&
        [0, 1].includes(competitive[1])
      )
        groups.push({
          id: 'competitiveMode',
          label: { zh: '竞技模式', en: 'Competitive mode' },
          section: 'performance' as const,
          fields: [
            {
              key: 'enabled',
              label: { zh: '启用', en: 'Enabled' },
              kind: 'boolean' as const,
              current: competitive[1]
            }
          ]
        });
      const windowTime = wheel[2] * 256 + wheel[3];
      if (
        basicSettings.wheelScroll.status === 0xa1 &&
        wheel.length === 4 &&
        wheel[0] === 1 &&
        [0, 2, 3, 1].includes(wheel[1]) &&
        [100, 200, 300, 400, 500, 1000].includes(windowTime)
      )
        groups.push({
          id: 'wheelScroll',
          label: { zh: '滚轮高精度', en: 'Wheel scroll' },
          section: 'buttons' as const,
          fields: [
            {
              key: 'roller',
              label: { zh: '方向', en: 'Direction' },
              kind: 'number' as const,
              current: wheel[1],
              options: [0, 2, 3, 1],
              optionLabels: {
                0: { zh: '关闭', en: 'Off' },
                2: { zh: '向上滚动', en: 'Scroll up' },
                3: { zh: '向下滚动', en: 'Scroll down' },
                1: { zh: '双向', en: 'Both' }
              }
            },
            {
              key: 'windowTime',
              label: { zh: '窗口时间', en: 'Window time' },
              kind: 'number' as const,
              current: windowTime,
              options: [100, 200, 300, 400, 500, 1000],
              unit: 'ms' as const
            }
          ]
        });
      if (groups.length) result.settingGroups = groups;
      const macroStore = await this.readMacroStore(assignments);
      if (
        macroStore.slots.every(slot => slot.data !== undefined) &&
        JSON.stringify(await this.readMacroStore(assignments)) !== JSON.stringify(macroStore)
      )
        throw this.fail('changed-during-read', 'KO-ONE macro contents or references changed during reading.');
      (result as KooneState).telemetry!.kooneMacroStore = macroStore;
      this.macroCapabilities(result, macroStore);
      const issues: NonNullable<DeviceRuntimeState['featureIssues']> = [];
      if (
        assignments.length !== 5 ||
        assignments.some(
          row =>
            kooneButtonActionId(row) === undefined &&
            kooneDpiLock(row) === undefined &&
            kooneMacroBinding(row) === undefined
        )
      )
        issues.push({
          feature: 'buttons',
          message: 'Some KO-ONE button records could not be read or decoded. Raw replies are preserved.'
        });
      if (
        macroStore.slots.some(
          slot => slot.data === undefined || decodeKooneMacroEvents(slot.data) === undefined
        ) ||
        macroStore.bindings.length !== 15 ||
        macroStore.bindings.some(
          row =>
            !row.assignment ||
            (kooneButtonActionId(row.assignment) === undefined &&
              kooneDpiLock(row.assignment) === undefined &&
              kooneMacroBinding(row.assignment) === undefined)
        )
      )
        issues.push({
          feature: 'macros',
          message:
            'Complete KO-ONE macro contents or all-profile button references could not be read. No empty slots or defaults were inferred.'
        });
      for (const kind of Object.keys(SETTING_READS) as Setting[]) {
        if (kind === 'sleepTimeout' || result[kind]) continue;
        const raw = performanceReads[kind]!,
          spec = SETTING_READS[kind];
        issues.push({
          feature: 'sensor',
          message: `KO-ONE ${kind} (page ${spec.page}, command 0x${spec.command.toString(16)}) is unknown: status ${raw.status}, raw [${raw.payload.join(',')}]. The control is hidden; its raw reply is preserved.`
        });
      }
      const sleepRead = performanceReads.sleepTimeout;
      if (
        sleepRead &&
        (sleepRead.status !== 0xa1 ||
          (!result.sleepTimeout && result.telemetry!.sleepTimeoutSeconds !== null))
      )
        issues.push({
          feature: 'power',
          message: `KO-ONE sleepTimeout (page 0, command 0x87) could not be read as an editable minute value: status ${sleepRead.status}, raw [${sleepRead.payload.join(',')}]. Its raw reply is preserved.`
        });
      if (issues.length) result.featureIssues = issues;
    }
    if (
      writable &&
      JSON.stringify(decodeCompxDpiStages(await this.query('dpi-stages', 1), 1)) !== JSON.stringify(stages)
    )
      throw this.fail('changed-during-read', 'KO-ONE DPI table changed during reading.');
    if (
      decodeCompxActiveStage(
        await this.query('dpi-stage', 1),
        1,
        stages.length,
        profile === 0 ? 'koone-r11' : 'lamzu'
      ) !== activeStage
    )
      throw this.fail('changed-during-read', 'KO-ONE active stage changed during reading.');
    if (decodeCompxProfile(await this.query('profile'), 'koone-r11') !== profile)
      throw this.fail('changed-during-read', 'KO-ONE profile changed during reading.');
    this.check();
    // Set directly, not with showState(): KO-ONE has never dispatched
    // 'statechange', and moving onto the core kept it that way. The core's
    // sending() gate still reads this state.
    this.state = structuredClone(result);
    return result;
  }
  connect(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      if (!this.owned) await this.open();
      return this.snapshot();
    });
  }
  read(): Promise<DeviceRuntimeState> {
    return this.enqueue(() => this.snapshot());
  }
  private write(frame: Uint8Array<ArrayBuffer>, polling: boolean, opaqueAck = false): Promise<void> {
    return this.sending(async () => {
      await this.io(() => this.device.sendFeatureReport!(0, frame));
      await this.pause(100);
      const view = await this.io(() => this.device.receiveFeatureReport!(0));
      if (view.byteLength !== 64) throw this.fail('protocol', 'Invalid KO-ONE write response size.');
      const reply = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
      // Observed polling reconfiguration notification is not proof of success.
      // The snapshot below must independently confirm the requested rate.
      const notification =
        polling &&
        this.match.connection === 'receiver' &&
        reply.slice(0, 8).join(',') === '161,0,2,2,0,127,1,1' &&
        reply.slice(8).every(x => x === 0);
      const ack = reply[0] === 0xa1 && (opaqueAck || reply.slice(1).every((x, i) => x === frame[i + 1]));
      if (!ack && !notification)
        throw this.fail(
          'write-unconfirmed',
          'Unverified KO-ONE write response. Reconnect to check the actual settings.'
        );
    });
  }
  private change(
    kind: Change,
    value: number,
    consent?: { confirm: true },
    stage?: number
  ): Promise<DeviceRuntimeState> {
    return this.writeSetting(changeTarget(kind, value, stage), consent, () => {
      const valid = validChangeValue(kind, value, this.state?.dpi?.max ?? 30000);
      if (!valid || (kind === 'dpi-stage' && (!Number.isInteger(stage) || stage! < 1 || stage! > 6)))
        throw this.fail('invalid-value', 'Invalid KO-ONE setting value.', { keepSession: true });
      if (!this.state)
        throw this.fail('read-only', 'Read a supported KO-ONE configuration before writing.', {
          keepSession: true
        });
      if (kind === 'dpi-stage' && !this.state.dpi?.editableStages?.includes(stage!))
        throw this.fail('unavailable', 'This KO-ONE DPI stage cannot be edited.', {
          keepSession: true,
          setting: 'dpiStage'
        });
      if (kind === 'stage' && !this.state.activeDpiStage?.options.includes(value))
        throw this.fail('unavailable', 'KO-ONE stage selection is unavailable.', {
          keepSession: true,
          setting: 'activeDpiStage'
        });
      if (kind === 'lod' && !this.state.liftOffDistance?.options.includes(value))
        throw this.fail('unavailable', 'KO-ONE lift-off adjustment is unavailable.', {
          keepSession: true,
          setting: 'liftOffDistance'
        });
      if (kind === 'debounce' && !this.state.debounce)
        throw this.fail('unavailable', 'KO-ONE debounce adjustment is unavailable.', {
          keepSession: true,
          setting: 'debounce'
        });
      if (
        ['motionSync', 'angleSnapping', 'angleTuning', 'sleepTimeout'].includes(kind) &&
        !this.state[kind as 'motionSync' | 'angleSnapping' | 'angleTuning' | 'sleepTimeout']
      )
        throw this.fail('unavailable', 'This KO-ONE performance adjustment is unavailable.', {
          keepSession: true
        });
      return this.settingWriteBody(kind, value, stage);
    });
  }
  /** Captures the displayed state and returns the queued setting write. */
  private settingWriteBody(
    kind: Change,
    value: number,
    stage: number | undefined
  ): () => Promise<DeviceRuntimeState> {
    const shown = structuredClone(this.state!);
    return async () => {
      if (!this.state || !sameSettings(shown, this.state))
        throw this.fail(
          'stale',
          'KO-ONE settings changed since this edit was requested. Read again before writing.'
        );
      const before = await this.snapshot();
      if (before.writeMode !== 'experimental-device' || !sameSettings(shown, before))
        throw this.fail('stale', 'KO-ONE settings changed. Read again before applying the change.');
      const expected = structuredClone(before);
      const telemetry = expected.telemetry!;
      let frame: Uint8Array<ArrayBuffer>;
      if (kind === 'dpi' || kind === 'dpi-stage') {
        const index = kind === 'dpi-stage' ? stage! : telemetry.activeStage!;
        if (kind === 'dpi-stage' && !before.dpi?.editableStages?.includes(index))
          throw this.fail('unavailable', 'This KO-ONE DPI stage cannot be edited.', { setting: 'dpiStage' });
        telemetry.dpiStages![index - 1] = { x: value, y: value };
        frame = encodeKooneDpiTable(telemetry.dpiStages!);
      } else if (kind === 'rate') {
        telemetry.pollingRateHz = value;
        frame = new Uint8Array(64);
        frame.set([0, 0, 2, 2, 1, 0, 1, RATES[value]]);
      } else if (kind === 'stage') {
        if (!before.activeDpiStage?.options.includes(value))
          throw this.fail('unavailable', 'KO-ONE stage selection is unavailable.', {
            setting: 'activeDpiStage'
          });
        telemetry.activeStage = value;
        expected.activeDpiStage!.current = value;
        frame = new Uint8Array(64);
        frame.set([0, 0, 2, 2, 1, 2, 1, value]);
      } else if (kind === 'lod') {
        if (!before.liftOffDistance?.options.includes(value))
          throw this.fail('unavailable', 'KO-ONE lift-off adjustment is unavailable.', {
            setting: 'liftOffDistance'
          });
        expected.liftOffDistance!.current = value;
        frame = new Uint8Array(64);
        frame.set([0, 0, 2, 2, 1, 8, 1, value === 0.7 ? 0x87 : value]);
      } else if (kind === 'debounce') {
        if (!before.debounce)
          throw this.fail('unavailable', 'KO-ONE debounce adjustment is unavailable.', {
            setting: 'debounce'
          });
        expected.debounce!.current = value;
        frame = new Uint8Array(64);
        frame.set([0, 0, 2, 2, 0, 8, 1, value]);
      } else {
        if (!before[kind])
          throw this.fail('unavailable', 'This KO-ONE performance adjustment is unavailable.');
        const { page, command, length } = SETTING_READS[kind];
        frame = new Uint8Array(64);
        frame.set([0, 0, 2, length, page, command - 0x80, 1]);
        if (kind === 'motionSync' || kind === 'angleSnapping') {
          expected[kind]!.current = value === 1;
          frame[7] = value;
        } else if (kind === 'angleTuning') {
          expected.angleTuning!.current = value;
          frame[7] = value & 255;
        } else {
          expected.sleepTimeout!.current = value;
          telemetry.sleepTimeoutSeconds = value * 60;
          frame[7] = (value * 60) >> 8;
          frame[8] = (value * 60) & 255;
        }
      }
      if (sameSettings(before, expected)) return before;
      this.updateExpectedRaw(expected, frame);
      await this.write(frame, kind === 'rate');
      const after = await this.verifying(() => this.snapshot());
      if (after.writeMode !== 'experimental-device' || !sameSettings(expected, after))
        throw this.fail(
          'readback-mismatch',
          'KO-ONE write readback did not match. Reconnect to inspect the device.'
        );
      return after;
    };
  }
  private updateExpectedRaw(state: DeviceRuntimeState, frame: Uint8Array): void {
    const reads = (state as KooneState).telemetry?.kooneReceiverReads,
      store = (state as KooneState).telemetry?.kooneMacroStore;
    if (frame[4] === 3 && frame[5] === 0) {
      const assignment = state.telemetry!.buttonAssignments!.find(row => row.id === frame[7])!;
      const payload = [
        1,
        frame[7],
        0,
        assignment.type,
        assignment.data.length,
        ...assignment.data,
        ...Array(10 - assignment.data.length).fill(0)
      ];
      if (reads) reads.buttons[frame[7] - 1] = { status: 0xa1, declaredLength: 15, payload };
      const reference = store?.bindings.find(row => row.profile === 1 && row.id === frame[7]);
      if (reference) {
        reference.assignment = structuredClone(assignment);
        reference.read = { status: 0xa1, declaredLength: 15, payload: [...payload] };
      }
    } else {
      const performance = (state as KooneState).telemetry?.koonePerformanceReads ?? reads?.performance;
      const kind = (Object.keys(SETTING_READS) as Setting[]).find(
        kind => SETTING_READS[kind].page === frame[4] && SETTING_READS[kind].command === frame[5] + 128
      );
      if (kind && performance)
        performance[kind] = {
          status: 0xa1,
          declaredLength: frame[3],
          payload: [...frame.slice(6, 6 + frame[3])]
        };
    }
  }
  /** Captures the displayed state and returns the queued macro write. */
  private macroWriteBody(slot: number, data: number[] | undefined): () => Promise<DeviceRuntimeState> {
    const shown = structuredClone(this.state!);
    return async () => {
      if (!this.state || !sameSettings(shown, this.state))
        throw this.fail('stale', 'KO-ONE settings changed since this macro edit was requested.');
      const before = await this.snapshot();
      const beforeSlot = before.macros?.slots.find(row => row.id === slot);
      if (
        before.writeMode !== 'experimental-device' ||
        !sameSettings(shown, before) ||
        !beforeSlot?.editable ||
        (data === undefined && !beforeSlot.deletable)
      )
        throw this.fail('stale', 'KO-ONE macro storage changed. Read again before applying the edit.');
      const old = (before as KooneState).telemetry!.kooneMacroStore!.slots.find(row => row.id === slot)!;
      if (JSON.stringify(old.data) === JSON.stringify(data ?? [])) return before;
      const expected = structuredClone(before),
        expectedSlot = (expected as KooneState).telemetry!.kooneMacroStore!.slots.find(
          row => row.id === slot
        )!;
      const bytes = data ?? [],
        size = bytes.length;
      expectedSlot.size = size;
      expectedSlot.data = [...bytes];
      expectedSlot.read = {
        status: 0xa1,
        declaredLength: 6,
        payload: [0, slot, 0, 0, size >> 8, size & 255]
      };
      if (data) {
        await this.write(encodeKooneMacroOperation({ operation: 'allocate', slot, size }), false);
        const allocated = await this.verifying(() => this.readMacroOperation({ operation: 'size', slot }));
        if (JSON.stringify(allocated) !== JSON.stringify(expectedSlot.read))
          throw this.fail(
            'readback-mismatch',
            'KO-ONE macro allocation readback mismatch. The operation may have partially applied.'
          );
        for (let offset = 0; offset < size; offset += 51) {
          const chunk = data.slice(offset, offset + 51);
          await this.write(
            encodeKooneMacroOperation({ operation: 'write', slot, offset, data: chunk }),
            false
          );
          await this.verifying(async () => {
            for (let start = 0; start < chunk.length; start += 50) {
              const count = Math.min(50, chunk.length - start),
                read = await this.readMacroOperation({
                  operation: 'read',
                  slot,
                  offset: offset + start,
                  count
                });
              if (
                read.status !== 0xa1 ||
                JSON.stringify(read.payload.slice(7)) !== JSON.stringify(chunk.slice(start, start + count))
              )
                throw this.fail(
                  'readback-mismatch',
                  'KO-ONE macro chunk readback mismatch. The operation may have partially applied.'
                );
            }
          });
        }
      } else await this.write(encodeKooneMacroOperation({ operation: 'delete', slot }), false);
      const after = await this.verifying(() => this.snapshot());
      if (after.writeMode !== 'experimental-device' || !sameSettings(expected, after))
        throw this.fail(
          'readback-mismatch',
          'KO-ONE macro readback did not match. Reconnect to inspect the device.'
        );
      return after;
    };
  }
  setMacro(
    slot: number,
    events: DeviceMacroEvent[],
    consent?: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    return this.writeSetting({ setting: 'macro', item: slot }, consent, () => {
      if (
        !this.state ||
        !Number.isInteger(slot) ||
        !this.state.macros?.slots.find(row => row.id === slot)?.editable
      )
        throw this.fail(
          'read-only',
          'Read this KO-ONE macro completely with every profile reference before editing.',
          { keepSession: true, setting: 'macro' }
        );
      return this.macroWriteBody(slot, encodeKooneMacroEvents(events));
    });
  }
  deleteMacro(slot: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.writeSetting({ setting: 'macro', item: slot }, consent, () => {
      if (
        !this.state ||
        !Number.isInteger(slot) ||
        !this.state.macros?.slots.find(row => row.id === slot)?.deletable
      )
        throw this.fail(
          'rule-violation',
          'Read this KO-ONE macro completely and remove its button bindings before deleting.',
          { keepSession: true, setting: 'macro', params: { rule: 'unbind-before-delete' } }
        );
      return this.macroWriteBody(slot, undefined);
    });
  }
  setMacroBinding(
    button: number,
    binding: DeviceMacroBinding,
    consent?: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    if (
      !validKooneMacroBinding(binding) ||
      !this.state?.macros?.slots.some(
        slot => slot.id === binding.slot && slot.byteLength > 0 && slot.events !== undefined
      )
    )
      return Promise.reject(
        this.fail('unavailable', 'Read a nonempty KO-ONE macro before binding it.', {
          keepSession: true,
          setting: 'macroBinding'
        })
      );
    let frame: Uint8Array<ArrayBuffer>;
    try {
      frame = encodeKooneMacroBinding(button, binding);
    } catch (error) {
      return Promise.reject(error);
    }
    return this.changeButton('macroBinding', button, 'macro.binding', frame, consent);
  }
  setButtonMapping(button: number, action: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.writeSetting({ setting: 'buttonMapping', item: button }, consent, () => {
      if (
        !Number.isInteger(button) ||
        button < 1 ||
        button > 5 ||
        !Number.isInteger(action) ||
        action < 1 ||
        action > 5
      )
        throw this.fail('invalid-value', 'Invalid KO-ONE button mapping.', {
          keepSession: true,
          setting: 'buttonMapping'
        });
      if (
        !this.state ||
        !this.state.buttonMappings?.buttons.find(row => row.id === button)?.options.includes(action)
      )
        throw this.fail('unavailable', 'This KO-ONE button mapping is unavailable.', {
          keepSession: true,
          setting: 'buttonMapping'
        });
      const shown = structuredClone(this.state);
      return async () => {
        if (!this.state || !sameSettings(shown, this.state))
          throw this.fail(
            'stale',
            'KO-ONE settings changed since this edit was requested. Read again before writing.'
          );
        const before = await this.snapshot();
        if (before.writeMode !== 'experimental-device' || !sameSettings(shown, before))
          throw this.fail('stale', 'KO-ONE settings changed. Read again before applying the change.');
        const row = before.buttonMappings?.buttons.find(row => row.id === button);
        if (!row?.options.includes(action))
          throw this.fail('unavailable', 'This KO-ONE button mapping is unavailable.', {
            setting: 'buttonMapping'
          });
        if (row.current === action) return before;
        const expected = structuredClone(before);
        expected.telemetry!.buttonAssignments!.find(row => row.id === button)!.data = [action];
        const frame = new Uint8Array(64);
        frame.set([0, 0, this.match.target, 6, 3, 0, 1, button, 0, 1, 1, action]);
        this.updateExpectedRaw(expected, frame);
        await this.write(frame, false);
        const after = await this.verifying(() => this.snapshot());
        if (after.writeMode !== 'experimental-device' || !sameSettings(expected, after))
          throw this.fail(
            'readback-mismatch',
            'KO-ONE write readback did not match. Reconnect to inspect the device.'
          );
        return after;
      };
    });
  }
  private changeButton(
    setting: 'buttonAction' | 'buttonParameters' | 'keyboardBinding' | 'macroBinding',
    button: number,
    actionId: string,
    frame: Uint8Array<ArrayBuffer>,
    consent?: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    return this.writeSetting({ setting, item: button }, consent, () => {
      if (
        !this.state ||
        !this.state.buttonActions?.buttons.find(row => row.id === button)?.options.includes(actionId)
      )
        throw this.fail(
          'unavailable',
          'This KO-ONE button action is unavailable. Keep at least one left-click binding.',
          { keepSession: true, setting }
        );
      const shown = structuredClone(this.state);
      return async () => {
        if (!this.state || !sameSettings(shown, this.state))
          throw this.fail(
            'stale',
            'KO-ONE settings changed since this edit was requested. Read again before writing.'
          );
        const before = await this.snapshot();
        if (before.writeMode !== 'experimental-device' || !sameSettings(shown, before))
          throw this.fail('stale', 'KO-ONE settings changed. Read again before applying the change.');
        if (!before.buttonActions?.buttons.find(row => row.id === button)?.options.includes(actionId))
          throw this.fail('stale', 'This KO-ONE button action is no longer available.', { setting });
        const expected = structuredClone(before),
          assignment = expected.telemetry!.buttonAssignments!.find(row => row.id === button)!;
        assignment.type = frame[9];
        assignment.data = [...frame.slice(11, 11 + frame[10])];
        if (sameSettings(before, expected)) return before;
        // A parameterized action's unchanged ID is not necessarily a no-op.
        // With no known left click, permit only an exact no-op or its repair.
        if (!expected.telemetry!.buttonAssignments!.some(row => kooneButtonActionId(row) === 'mouse.left'))
          throw this.fail('rule-violation', 'Keep at least one KO-ONE left-click binding.', {
            setting,
            params: { rule: 'keep-left-click' }
          });
        this.updateExpectedRaw(expected, frame);
        await this.write(frame, false);
        const after = await this.verifying(() => this.snapshot());
        if (after.writeMode !== 'experimental-device' || !sameSettings(expected, after))
          throw this.fail(
            'readback-mismatch',
            'KO-ONE write readback did not match. Reconnect to inspect the device.'
          );
        return after;
      };
    });
  }
  setButtonAction(
    button: number,
    actionId: string,
    consent?: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    let frame: Uint8Array<ArrayBuffer>;
    try {
      frame = encodeKooneButtonAction(button, actionId);
    } catch (error) {
      return Promise.reject(error);
    }
    return this.changeButton('buttonAction', button, actionId, frame, consent);
  }
  setButtonParameters(
    button: number,
    actionId: string,
    values: Record<string, number>,
    consent?: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    if (actionId !== 'dpi.lock')
      return Promise.reject(
        this.fail('invalid-value', 'Invalid KO-ONE parameterized action.', {
          keepSession: true,
          setting: 'buttonParameters'
        })
      );
    let frame: Uint8Array<ArrayBuffer>;
    try {
      frame = encodeKooneDpiLock(button, values);
    } catch (error) {
      return Promise.reject(error);
    }
    if (values.dpi > (this.state?.dpi?.max ?? 30000))
      return Promise.reject(
        this.fail('invalid-value', 'KO-ONE DPI Lock exceeds the current sensor limit.', {
          keepSession: true,
          setting: 'buttonParameters'
        })
      );
    return this.changeButton('buttonParameters', button, actionId, frame, consent);
  }
  setKeyboardBinding(
    button: number,
    binding: DeviceKeyboardBinding,
    consent?: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    let frame: Uint8Array<ArrayBuffer>;
    try {
      frame = encodeKooneKeyboardBinding(button, binding);
    } catch (error) {
      return Promise.reject(error);
    }
    return this.changeButton('keyboardBinding', button, 'keyboard.combo', frame, consent);
  }
  setDpiColor(stage: number, color: KooneRgb, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.writeSetting({ setting: 'dpiColor', item: stage }, consent, () => {
      if (!this.state?.dpiColors || !Number.isInteger(stage) || stage < 1 || stage > 6 || !validRgb(color))
        throw this.fail('unavailable', 'This KO-ONE DPI color is unavailable.', {
          keepSession: true,
          setting: 'dpiColor'
        });
      const captured = { r: color.r, g: color.g, b: color.b };
      const shown = structuredClone(this.state);
      return async () => {
        if (!this.state || !sameSettings(shown, this.state))
          throw this.fail(
            'stale',
            'KO-ONE settings changed since this edit was requested. Read again before writing.'
          );
        const before = await this.snapshot();
        if (before.writeMode !== 'experimental-device' || !sameSettings(shown, before))
          throw this.fail('stale', 'KO-ONE settings changed. Read again before applying the change.');
        const settings = kooneSettings(before),
          raw = settings?.dpiColors;
        if (!before.dpiColors || !raw || raw.status !== 0xa1 || raw.payload.length !== 19)
          throw this.fail('stale', 'This KO-ONE DPI color is no longer available.', { setting: 'dpiColor' });
        if (
          before.dpiColors.colors[stage - 1].r === captured.r &&
          before.dpiColors.colors[stage - 1].g === captured.g &&
          before.dpiColors.colors[stage - 1].b === captured.b
        )
          return before;
        const expected = structuredClone(before),
          expectedRaw = kooneSettings(expected)!.dpiColors.payload;
        expectedRaw.splice(1 + (stage - 1) * 3, 3, captured.r, captured.g, captured.b);
        expected.dpiColors!.colors[stage - 1] = captured;
        const frame = new Uint8Array(64);
        frame.set([0, 0, this.match.target, 19, 2, 0x01, ...expectedRaw]);
        await this.write(frame, false, true);
        const after = await this.verifying(() => this.snapshot());
        if (after.writeMode !== 'experimental-device' || !sameSettings(expected, after))
          throw this.fail(
            'readback-mismatch',
            'KO-ONE write readback did not match. Reconnect to inspect the device.'
          );
        return after;
      };
    });
  }
  setSettingGroup(
    id: string,
    values: Record<string, number>,
    consent?: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    return this.writeSetting({ setting: 'settingGroup', item: id }, consent, () => {
      const group = this.state?.settingGroups?.find(candidate => candidate.id === id);
      if (!this.state || !group || !['rippleControl', 'competitiveMode', 'wheelScroll'].includes(id))
        throw this.fail('unavailable', 'This KO-ONE setting group is unavailable.', {
          keepSession: true,
          setting: 'settingGroup'
        });
      if (
        !values ||
        typeof values !== 'object' ||
        Array.isArray(values) ||
        Object.keys(values).length !== group.fields.length ||
        group.fields.some(
          field =>
            !Object.hasOwn(values, field.key) ||
            !Number.isInteger(values[field.key]) ||
            (field.kind === 'boolean'
              ? ![0, 1].includes(values[field.key])
              : !field.options?.includes(values[field.key]))
        )
      )
        throw this.fail(
          'invalid-value',
          'Invalid KO-ONE setting group. Supply exactly its complete fields.',
          { keepSession: true, setting: 'settingGroup' }
        );
      const captured = Object.fromEntries(group.fields.map(field => [field.key, values[field.key]]));
      const shown = structuredClone(this.state);
      return async () => {
        if (!this.state || !sameSettings(shown, this.state))
          throw this.fail(
            'stale',
            'KO-ONE settings changed since this edit was requested. Read again before writing.'
          );
        const before = await this.snapshot();
        if (before.writeMode !== 'experimental-device' || !sameSettings(shown, before))
          throw this.fail('stale', 'KO-ONE settings changed. Read again before applying the change.');
        const current = before.settingGroups?.find(candidate => candidate.id === id);
        if (!current)
          throw this.fail('stale', 'This KO-ONE setting group is no longer available.', {
            setting: 'settingGroup'
          });
        if (current.fields.every(field => field.current === captured[field.key])) return before;
        const expected = structuredClone(before),
          raw = kooneSettings(expected)!;
        const frame = new Uint8Array(64);
        if (id === 'rippleControl') {
          raw.rippleControl.payload = [1, captured.enabled];
          frame.set([0, 0, this.match.target, 2, 1, 0x0a, 1, captured.enabled]);
        } else if (id === 'competitiveMode') {
          raw.competitiveMode.payload = [1, captured.enabled];
          frame.set([0, 0, this.match.target, 2, 1, 0x13, 1, captured.enabled]);
        } else {
          raw.wheelScroll.payload = [1, captured.roller, captured.windowTime >> 8, captured.windowTime & 255];
          frame.set([
            0,
            0,
            this.match.target,
            4,
            0,
            0x19,
            1,
            captured.roller,
            captured.windowTime >> 8,
            captured.windowTime & 255
          ]);
        }
        const expectedGroup = expected.settingGroups!.find(candidate => candidate.id === id)!;
        for (const field of expectedGroup.fields) field.current = captured[field.key];
        await this.write(frame, false, true);
        const after = await this.verifying(() => this.snapshot());
        if (after.writeMode !== 'experimental-device' || !sameSettings(expected, after))
          throw this.fail(
            'readback-mismatch',
            'KO-ONE write readback did not match. Reconnect to inspect the device.'
          );
        return after;
      };
    });
  }
  setDpi(value: number, consent?: { confirm: true }) {
    return this.change('dpi', value, consent);
  }
  setPollingRate(value: number, consent?: { confirm: true }) {
    return this.change('rate', value, consent);
  }
  setDpiStage(stage: number, value: number, consent?: { confirm: true }) {
    return this.change('dpi-stage', value, consent, stage);
  }
  setActiveDpiStage(stage: number, consent?: { confirm: true }) {
    return this.change('stage', stage, consent);
  }
  setLiftOffDistance(value: number, consent?: { confirm: true }) {
    return this.change('lod', value, consent);
  }
  setDebounce(value: number, consent?: { confirm: true }) {
    return this.change('debounce', value, consent);
  }
  setMotionSync(value: boolean, consent?: { confirm: true }) {
    return typeof value === 'boolean'
      ? this.change('motionSync', value ? 1 : 0, consent)
      : Promise.reject(
          this.fail('invalid-value', 'Invalid KO-ONE boolean.', { keepSession: true, setting: 'motionSync' })
        );
  }
  setAngleSnapping(value: boolean, consent?: { confirm: true }) {
    return typeof value === 'boolean'
      ? this.change('angleSnapping', value ? 1 : 0, consent)
      : Promise.reject(
          this.fail('invalid-value', 'Invalid KO-ONE boolean.', {
            keepSession: true,
            setting: 'angleSnapping'
          })
        );
  }
  setAngleTuning(value: number, consent?: { confirm: true }) {
    return this.change('angleTuning', value, consent);
  }
  setSleepTimeout(value: number, consent?: { confirm: true }) {
    return this.change('sleepTimeout', value, consent);
  }
}

export function createKooneSession(device: HidDevice, options: MouseSessionOptions = {}): MouseSession {
  const feature = requireTransport(device, ['feature']);
  const match = matchKooneAdapter(device);
  if (!match || !feature) throw new DeviceError('unsupported', 'No KO-ONE configuration channel.');
  return new KooneSession(feature, match, options);
}
