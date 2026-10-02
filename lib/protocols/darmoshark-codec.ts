import type { DarmosharkCandidate } from './darmoshark-candidates';
import type { DarmosharkLightPages } from './darmoshark-light-codec';
import {
  darmosharkActionRecord,
  darmosharkButtonLayout,
  darmosharkKeyboardRecord,
  darmosharkKeepsLeft,
  type DarmosharkButtonRecord
} from './darmoshark-button-codec';
import type { DeviceKeyboardBinding, DeviceMacroBinding } from './settings-types';
import {
  darmosharkMacroBindingRecord,
  encodeDarmosharkMacroBinding,
  type DarmosharkMacroTable
} from './darmoshark-macro-codec';

export type DarmosharkVariant = 'dms' | 'dms_v2';
export const DARMOSHARK_POLLING_RATES = Object.freeze([125, 500, 1000, 2000, 4000, 8000]);
export const DARMOSHARK_POLLING_CODES = Object.freeze([0, 2, 3, 4, 5, 6]);
export const DARMOSHARK_SLEEP_MINUTES = Object.freeze([1, 5, 10, 20, 25, 30, 35, 40]);
const masks = [1, 3, 7, 15, 31];
function integer(value: number, min: number, max: number, label: string): void {
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`Invalid Darmoshark ${label}.`);
}
export function finishDarmosharkPacket(packet: Uint8Array): Uint8Array {
  if (!(packet instanceof Uint8Array) || packet.length !== 64)
    throw new Error('Darmoshark packets contain exactly 64 bytes.');
  const result = packet.slice();
  let sum = 0;
  for (let index = 0; index < 63; index++) sum += result[index];
  result[63] = (0xa1 - sum) & 255;
  return result;
}
export function encodeDarmosharkRead(kind: 'power' | 'sensor' | 'system' | 'version'): Uint8Array {
  const packet = new Uint8Array(64);
  packet[0] = kind === 'power' ? 1 : kind === 'version' ? 0 : 4;
  packet[2] = kind === 'system' ? 0x83 : 0x81;
  packet[3] = kind === 'system' ? 3 : kind === 'version' ? 0 : 1;
  return finishDarmosharkPacket(packet);
}
export function encodeDarmosharkSave(): Uint8Array {
  const packet = new Uint8Array(64);
  packet[0] = 10;
  packet[2] = 0x81;
  packet[3] = 1;
  return finishDarmosharkPacket(packet);
}
export function encodeDarmosharkProfile(variant: DarmosharkVariant, profile: number): Uint8Array {
  if (variant !== 'dms' && variant !== 'dms_v2') throw new Error('Unknown Darmoshark profile protocol.');
  integer(profile, 0, 4, 'profile');
  const packet = new Uint8Array(64);
  packet.set([2, 0, 0x82, variant === 'dms' ? 1 : 2, profile]);
  return finishDarmosharkPacket(packet);
}
export function encodeDarmosharkButtonRead(index: number): Uint8Array {
  integer(index, 0, 8, 'button index');
  const packet = new Uint8Array(64);
  packet.set([3, 0, 0x82, 3, index]);
  return finishDarmosharkPacket(packet);
}
export function decodeDarmosharkReply(reply: DataView, command: number, subcommand: number): Uint8Array {
  if (!(reply instanceof DataView) || reply.byteLength !== 64)
    throw new Error('Malformed Darmoshark reply length.');
  const bytes = new Uint8Array(reply.buffer, reply.byteOffset, reply.byteLength).slice();
  if (bytes[0] !== command || bytes[3] !== subcommand)
    throw new Error('Unexpected Darmoshark reply command.');
  // The source defines the outgoing checksum but does not validate a checksum
  // or an ACK status/sequence byte on these input paths. Do not invent them.
  return bytes;
}
export interface DarmosharkPower {
  variant: DarmosharkVariant;
  profile: number;
  rateCount: number;
  battery: number;
  charge: number;
}
export function decodeDarmosharkPower(bytes: Uint8Array, candidate: DarmosharkCandidate): DarmosharkPower {
  if (bytes.length !== 64 || bytes[0] !== 1 || bytes[3] !== 1)
    throw new Error('Invalid Darmoshark power record.');
  // Exact discriminator used by createByMouse/createByDangle in the source.
  const variant: DarmosharkVariant = bytes[6] === 0x15 && bytes[7] === 0x19 ? 'dms_v2' : 'dms';
  if (variant === 'dms_v2' && (bytes[8] | (bytes[9] << 8)) !== candidate.productId)
    throw new Error('Darmoshark reported a different model identity.');
  const profile = bytes[variant === 'dms' ? 7 : 12],
    rateCount = bytes[variant === 'dms' ? 10 : 5];
  const battery = bytes[variant === 'dms' ? 6 : 11],
    charge = bytes[variant === 'dms' ? 5 : 10];
  integer(profile, 0, 4, 'profile');
  integer(rateCount, 1, 6, 'polling capability');
  integer(battery, 0, 100, 'battery percentage');
  integer(charge, 0, 3, 'charge state');
  return { variant, profile, rateCount, battery, charge };
}
export interface DarmosharkSnapshot {
  variant: DarmosharkVariant;
  profile: number;
  rateCount: number;
  power: Uint8Array;
  sensor: Uint8Array;
  system?: Uint8Array;
  buttons: DarmosharkButtonRecord[];
  macros?: DarmosharkMacroTable;
  lightPages?: DarmosharkLightPages;
}
export interface DarmosharkSettings {
  stages: { x: number; y: number }[];
  stageCount: number;
  activeStage: number;
  pollingRate: number;
  pollingOptions: number[];
  lod: number;
  angle: number;
  motion: boolean;
  line: boolean;
  ripple: boolean;
  fullSpeed: boolean;
  maxSpeed: boolean;
  scrollReverse: boolean;
  sleepSeconds: number;
  bleSleepSeconds: number;
  debounce: number;
  quickResponse?: number;
}
export function validateDarmosharkDpi(value: number, candidate: DarmosharkCandidate): void {
  integer(value, candidate.dpiMin, candidate.dpiMax, 'DPI');
  if (value % candidate.dpiStep) throw new Error('Darmoshark DPI must use a 50-DPI step.');
}
const u16 = (bytes: Uint8Array, offset: number) => bytes[offset] | (bytes[offset + 1] << 8);
function put16(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = value & 255;
  bytes[offset + 1] = value >>> 8;
}
/** A value in an already-framed Darmoshark reply that this build cannot interpret. */
export interface DarmosharkReadIssue {
  field:
    | 'dpi-stage-mask'
    | 'active-stage'
    | 'dpi'
    | 'polling-rate'
    | 'lift-off'
    | 'angle'
    | 'sensor-boolean'
    | 'system-boolean';
  offset?: number;
  raw: number[];
  reason: string;
}
export interface DarmosharkSettingsReading {
  settings: DarmosharkSettings | null;
  issues: DarmosharkReadIssue[];
}
/**
 * The vendor's own read path applies none of the value checks below.
 *
 * getSensorParams builds the same 64-byte request this codec does (D[0]=4, D[2]=129,
 * D[3]=1) and gates the reply on one predicate only — the command echo
 * `(4===re[0]||68===re[0]) && 1===re[3]`. Everything after it is a plain map of constant
 * indexes into the reply: angleSnapping re[0] .. dpiCurrentLevel re[9], dpiFlag re[10],
 * dpiTable at 11+4*floor(i/2) for a literal ten entries, dpiRGB at 39+3*i for five. No
 * range, no step, no enum membership. getSystemParams reads reportRate as re[4] the same
 * way. Vendor bundle SHA256 6eb9d758…, audits/darmoshark/AUDIT.json.
 *
 * Because `re` is `reply.slice(4)`, re[n] is this codec's s[n+4]; that maps onto the
 * dms_v2 offsets exactly (re[7]=s[11] lod, re[10]=s[14] mask, table from s[15]). The
 * non-v2 layout has no matching read function in the bundle, so question 3 is unanswered
 * for it and it keeps every check. Degrading is scoped to v2 on purpose.
 */
export function readDarmosharkSettings(
  snapshot: DarmosharkSnapshot,
  candidate: DarmosharkCandidate
): DarmosharkSettingsReading {
  if (snapshot.variant !== 'dms_v2')
    return { settings: decodeDarmosharkSettings(snapshot, candidate), issues: [] };
  const s = snapshot.sensor,
    system = snapshot.system;
  const issues: DarmosharkReadIssue[] = [];
  // Framing and identity first, exactly as the strict decoder orders them.
  const p = decodeDarmosharkPower(snapshot.power, candidate);
  if (
    p.variant !== snapshot.variant ||
    p.profile !== snapshot.profile ||
    p.rateCount !== snapshot.rateCount ||
    s.length !== 64 ||
    s[0] !== 4 ||
    s[3] !== 1
  )
    throw new Error('Darmoshark sensor record length or report identity disagrees with the power record.');
  if (!system || system.length !== 64 || system[0] !== 4 || system[3] !== 3)
    throw new Error('Darmoshark system record is missing or has the wrong length or report identity.');
  const maskIndex = masks.indexOf(s[14]);
  if (maskIndex < 0)
    issues.push({
      field: 'dpi-stage-mask',
      offset: 14,
      raw: [s[14]],
      reason: `DPI stage mask 0x${s[14].toString(16)} is not one of the five contiguous masks this build reads; the vendor counts set bits instead, so no stage count is assumed and the table is withheld whole`
    });
  const stageCount = maskIndex + 1,
    activeStage = s[13];
  if (maskIndex >= 0 && !(Number.isInteger(activeStage) && activeStage >= 0 && activeStage <= stageCount - 1))
    issues.push({
      field: 'active-stage',
      offset: 13,
      raw: [activeStage],
      reason: `active DPI stage ${activeStage} is outside the 0-${stageCount - 1} the mask declares; no stage is assumed current`
    });
  const rateCode = system[8],
    rateIndex = DARMOSHARK_POLLING_CODES.indexOf(rateCode);
  const pollingOptions = DARMOSHARK_POLLING_RATES.slice(0, p.rateCount),
    pollingRate = DARMOSHARK_POLLING_RATES[rateIndex];
  if (!pollingOptions.includes(pollingRate))
    issues.push({
      field: 'polling-rate',
      offset: 8,
      raw: [rateCode],
      reason: `polling code ${rateCode} is not in this build's table for a device declaring ${p.rateCount} rates; the raw code is preserved and no rate is assumed`
    });
  const lod = s[11];
  if (!(Number.isInteger(lod) && lod >= 0 && lod <= 2))
    issues.push({
      field: 'lift-off',
      offset: 11,
      raw: [lod],
      reason: `lift-off level ${lod} is outside the 0-2 this build reads`
    });
  const rawAngle = s[12],
    angle = rawAngle > 127 ? rawAngle - 256 : rawAngle;
  if (!(Number.isInteger(angle) && angle >= -30 && angle <= 30))
    issues.push({
      field: 'angle',
      offset: 12,
      raw: [rawAngle],
      reason: `angle tuning ${angle} is outside the -30..30 this build reads; byte 12 is ${rawAngle}`
    });
  for (const offset of [4, 5, 6, 7, 8, 9, 10])
    if (s[offset] > 1)
      issues.push({
        field: 'sensor-boolean',
        offset,
        raw: [s[offset]],
        reason: `sensor byte ${offset} is ${s[offset]}, which has no established boolean meaning`
      });
  for (const offset of [10, 14])
    if (system[offset] > 1)
      issues.push({
        field: 'system-boolean',
        offset,
        raw: [system[offset]],
        reason: `system byte ${offset} is ${system[offset]}, which has no established boolean meaning`
      });
  if (maskIndex >= 0)
    for (const [index, stage] of Array.from({ length: 5 }, (_, i) => ({
      x: u16(s, 15 + i * 4),
      y: u16(s, 17 + i * 4)
    }))
      .slice(0, stageCount)
      .entries()) {
      for (const [axis, value] of [
        ['x', stage.x],
        ['y', stage.y]
      ] as const) {
        if (
          !Number.isInteger(value) ||
          value < candidate.dpiMin ||
          value > candidate.dpiMax ||
          value % candidate.dpiStep
        )
          issues.push({
            field: 'dpi',
            offset: 15 + index * 4,
            raw: [...s.slice(15 + index * 4, 19 + index * 4)],
            reason: `stage ${index + 1} ${axis} is ${value}, which is not a whole ${candidate.dpiStep}-DPI step within this model's ${candidate.dpiMin}-${candidate.dpiMax} range; the raw record is preserved and the table is withheld whole`
          });
      }
    }
  if (issues.length) return { settings: null, issues };
  return { settings: decodeDarmosharkSettings(snapshot, candidate), issues };
}
export function decodeDarmosharkSettings(
  snapshot: DarmosharkSnapshot,
  candidate: DarmosharkCandidate
): DarmosharkSettings {
  const p = decodeDarmosharkPower(snapshot.power, candidate),
    s = snapshot.sensor,
    v2 = snapshot.variant === 'dms_v2';
  if (
    p.variant !== snapshot.variant ||
    p.profile !== snapshot.profile ||
    p.rateCount !== snapshot.rateCount ||
    s.length !== 64 ||
    s[0] !== 4 ||
    s[3] !== 1
  )
    throw new Error('Darmoshark sensor record length or report identity disagrees with the power record.');
  const system = v2 ? snapshot.system : s;
  if (!system || system.length !== 64 || (v2 && (system[0] !== 4 || system[3] !== 3)))
    throw new Error('Darmoshark system record is missing or has the wrong length or report identity.');
  const stageCount = masks.indexOf(s[v2 ? 14 : 6]) + 1,
    activeStage = s[v2 ? 13 : 7];
  integer(stageCount, 1, 5, 'DPI stage mask');
  integer(activeStage, 0, stageCount - 1, 'active DPI stage');
  const stages = Array.from({ length: 5 }, (_, index) => {
    const offset = (v2 ? 15 : 8) + index * 4;
    return { x: u16(s, offset), y: u16(s, offset + 2) };
  });
  for (const stage of stages.slice(0, stageCount)) {
    validateDarmosharkDpi(stage.x, candidate);
    validateDarmosharkDpi(stage.y, candidate);
  }
  const pollingOptions = DARMOSHARK_POLLING_RATES.slice(0, p.rateCount),
    rateCode = system[v2 ? 8 : 5];
  const rateIndex = DARMOSHARK_POLLING_CODES.indexOf(rateCode),
    pollingRate = DARMOSHARK_POLLING_RATES[rateIndex];
  if (!pollingOptions.includes(pollingRate))
    throw new Error('Unsupported Darmoshark polling code or capability.');
  if (v2) for (const offset of [4, 5, 6, 7, 8, 9, 10]) integer(s[offset], 0, 1, 'sensor boolean');
  const lod = s[v2 ? 11 : 43],
    rawAngle = s[v2 ? 12 : 44],
    angle = rawAngle > 127 ? rawAngle - 256 : rawAngle;
  integer(lod, 0, 2, 'lift-off level');
  integer(angle, -30, 30, 'angle tuning');
  if (v2) {
    integer(system[14], 0, 1, 'wheel direction');
    integer(system[10], 0, 1, 'quick response');
  }
  return {
    stages,
    stageCount,
    activeStage,
    pollingRate,
    pollingOptions,
    lod,
    angle,
    motion: v2 ? !!s[6] : !!(s[4] & 32),
    line: v2 ? !!s[4] : !!(s[4] & 1),
    ripple: v2 ? !!s[5] : !!(s[4] & 16),
    fullSpeed: v2 ? !!s[7] : !!(s[4] & 64),
    maxSpeed: v2 ? !!s[8] : !!(s[4] & 2),
    scrollReverse: v2 ? !!system[14] : !!(s[4] & 128),
    sleepSeconds: u16(system, v2 ? 4 : 52),
    bleSleepSeconds: u16(system, v2 ? 6 : 50),
    debounce: system[v2 ? 9 : 54],
    ...(v2 ? { quickResponse: system[10] } : {})
  };
}
export function sameDarmosharkSnapshot(a: DarmosharkSnapshot, b: DarmosharkSnapshot): boolean {
  return (
    a.variant === b.variant &&
    a.profile === b.profile &&
    a.rateCount === b.rateCount &&
    a.buttons.length === b.buttons.length &&
    a.buttons.every(
      (row, i) =>
        row.index === b.buttons[i].index &&
        row.raw.length === 4 &&
        b.buttons[i].raw.length === 4 &&
        row.raw.every((value, j) => value === b.buttons[i].raw[j])
    ) &&
    a.sensor.slice(4, 63).every((value, index) => value === b.sensor[index + 4]) &&
    (a.variant === 'dms' ||
      (!!a.system &&
        !!b.system &&
        a.system.slice(4, 63).every((value, index) => value === b.system![index + 4])))
  );
}
export type DarmosharkChange =
  | { kind: 'dpi'; value: number; stage?: number }
  | { kind: 'stage' | 'polling' | 'lod' | 'angle' | 'debounce' | 'sleep'; value: number }
  | { kind: 'motion' | 'line'; value: boolean }
  | { kind: 'table'; stages: { x: number; y: number }[] }
  | { kind: 'color'; stage: number; color: { r: number; g: number; b: number } }
  | { kind: 'button'; button: number; actionId: string }
  | { kind: 'keyboard'; button: number; binding: DeviceKeyboardBinding }
  | { kind: 'macro-binding'; button: number; binding: DeviceMacroBinding }
  | { kind: 'group'; id: string; values: Record<string, number> };
export interface DarmosharkWrite {
  packet: Uint8Array;
  expected: DarmosharkSnapshot;
}
function sensorFlag(
  snapshot: DarmosharkSnapshot,
  key: 'line' | 'motion' | 'ripple' | 'fullSpeed' | 'maxSpeed' | 'scrollReverse',
  value: boolean
): void {
  const v2 = snapshot.variant === 'dms_v2';
  if (v2 && key === 'scrollReverse') {
    snapshot.system![14] = Number(value);
    return;
  }
  const offset = { line: 4, ripple: 5, motion: 6, fullSpeed: 7, maxSpeed: 8, scrollReverse: 14 }[key];
  if (v2) snapshot.sensor[offset] = Number(value);
  else {
    const mask = { line: 1, motion: 32, ripple: 16, fullSpeed: 64, maxSpeed: 2, scrollReverse: 128 }[key];
    snapshot.sensor[4] = (snapshot.sensor[4] & ~mask) | (value ? mask : 0);
  }
}
export function planDarmosharkChange(
  before: DarmosharkSnapshot,
  candidate: DarmosharkCandidate,
  change: DarmosharkChange
): DarmosharkWrite[] {
  const config = decodeDarmosharkSettings(before, candidate),
    next = structuredClone(before),
    v2 = before.variant === 'dms_v2';
  if (change.kind === 'button' || change.kind === 'keyboard' || change.kind === 'macro-binding') {
    const layout = darmosharkButtonLayout(candidate.productId),
      target = layout.find(row => row.id === change.button);
    if (
      !target ||
      before.buttons.length !== layout.length ||
      !layout.every((row, i) => before.buttons[i]?.index === row.index && before.buttons[i].raw.length === 4)
    )
      throw new Error('Invalid Darmoshark button target or readback.');
    if (change.kind === 'macro-binding' && !v2)
      throw new Error('This Darmoshark protocol has no verified macro readback.');
    const raw =
      change.kind === 'button'
        ? darmosharkActionRecord(change.actionId)
        : change.kind === 'keyboard'
          ? darmosharkKeyboardRecord(change.binding)
          : darmosharkMacroBindingRecord(before.macros, change.binding);
    if (!darmosharkKeepsLeft(before.buttons, target.index, raw))
      throw new Error('Keep at least one Darmoshark button assigned to Left click.');
    const record = next.buttons.find(row => row.index === target.index)!;
    if (raw.every((value, index) => value === record.raw[index])) return [];
    record.raw = raw;
    if (change.kind === 'macro-binding')
      return [{ packet: encodeDarmosharkMacroBinding(target.index, raw), expected: next }];
    const packet = new Uint8Array(64);
    // Disabled uses the vendor's empty data list (length marker 0x81).
    packet.set([3, 0, raw.every(value => value === 0) ? 0x81 : 0x85, 4, target.index]);
    packet.set(raw, 5);
    return [{ packet: finishDarmosharkPacket(packet), expected: next }];
  }
  const sensor = next.sensor,
    system = v2 ? next.system! : sensor;
  const setStage = (stage: number, value: { x: number; y: number }) => {
    integer(stage, 1, 5, 'DPI stage');
    validateDarmosharkDpi(value.x, candidate);
    validateDarmosharkDpi(value.y, candidate);
    const offset = (v2 ? 15 : 8) + (stage - 1) * 4;
    put16(sensor, offset, value.x);
    put16(sensor, offset + 2, value.y);
  };
  switch (change.kind) {
    case 'dpi': {
      validateDarmosharkDpi(change.value, candidate);
      const stage = change.stage ?? config.activeStage + 1;
      integer(stage, 1, config.stageCount, 'DPI stage');
      const old = config.stages[stage - 1];
      setStage(stage, { x: change.value, y: old.x === old.y ? change.value : old.y });
      break;
    }
    case 'table':
      if (!Array.isArray(change.stages)) throw new Error('Invalid Darmoshark DPI table.');
      integer(change.stages.length, 1, 5, 'DPI stage count');
      change.stages.forEach((stage, index) => setStage(index + 1, stage));
      sensor[v2 ? 14 : 6] = masks[change.stages.length - 1];
      sensor[v2 ? 13 : 7] = Math.min(config.activeStage, change.stages.length - 1);
      break;
    case 'stage':
      integer(change.value, 1, config.stageCount, 'DPI stage');
      sensor[v2 ? 13 : 7] = change.value - 1;
      break;
    case 'polling': {
      if (!config.pollingOptions.includes(change.value))
        throw new Error('Unsupported Darmoshark polling rate.');
      system[v2 ? 8 : 5] = DARMOSHARK_POLLING_CODES[DARMOSHARK_POLLING_RATES.indexOf(change.value)];
      // The vendor enables game mode when selecting 4/8 kHz. Preserve an
      // existing high-performance mode and only supply the missing prerequisite.
      if (change.value >= 4000 && !config.fullSpeed && !config.maxSpeed) sensorFlag(next, 'fullSpeed', true);
      break;
    }
    case 'lod':
      integer(change.value, 0, 2, 'lift-off level');
      sensor[v2 ? 11 : 43] = change.value;
      break;
    case 'angle':
      integer(change.value, -30, 30, 'angle tuning');
      sensor[v2 ? 12 : 44] = change.value & 255;
      break;
    case 'motion':
    case 'line':
      if (typeof change.value !== 'boolean') throw new Error('Invalid Darmoshark boolean setting.');
      sensorFlag(next, change.kind, change.value);
      break;
    case 'debounce':
      integer(change.value, 0, 255, 'debounce');
      system[v2 ? 9 : 54] = change.value;
      break;
    case 'sleep':
      if (!DARMOSHARK_SLEEP_MINUTES.includes(change.value))
        throw new Error('Unsupported Darmoshark sleep interval.');
      put16(system, v2 ? 4 : 52, change.value * 60);
      put16(system, v2 ? 6 : 50, change.value * 60);
      break;
    case 'color':
      if (!v2) throw new Error('DPI colors are not exposed by this Darmoshark protocol.');
      integer(change.stage, 1, config.stageCount, 'DPI color stage');
      for (const [index, key] of (['r', 'g', 'b'] as const).entries()) {
        integer(change.color[key], 0, 255, 'DPI color');
        sensor[43 + (change.stage - 1) * 3 + index] = change.color[key];
      }
      break;
    case 'group': {
      const keys = ['ripple', 'performanceMode', 'scrollReverse', ...(v2 ? ['quickResponse'] : [])];
      if (
        change.id !== 'darmoshark-sensor' ||
        !change.values ||
        Object.keys(change.values).length !== keys.length ||
        !keys.every(key => Object.hasOwn(change.values, key))
      )
        throw new Error('Invalid Darmoshark setting group.');
      for (const key of keys) integer(change.values[key], 0, key === 'performanceMode' ? 2 : 1, key);
      const mode = change.values.performanceMode,
        currentMode = config.maxSpeed ? 2 : config.fullSpeed ? 1 : 0;
      if (mode === 0 && config.pollingRate >= 4000)
        throw new Error('Lower the polling rate before disabling Darmoshark performance mode.');
      sensorFlag(next, 'ripple', !!change.values.ripple);
      sensorFlag(next, 'scrollReverse', !!change.values.scrollReverse);
      if (mode !== currentMode) {
        sensorFlag(next, 'fullSpeed', mode === 1);
        sensorFlag(next, 'maxSpeed', mode === 2);
      }
      if (v2) system[10] = change.values.quickResponse;
      break;
    }
  }
  decodeDarmosharkSettings(next, candidate);
  if (sameDarmosharkSnapshot(before, next)) return [];
  if (!v2) {
    const packet = next.sensor.slice();
    packet[0] = 4;
    packet[1] = 0;
    packet[2] = 0xb5;
    packet[3] = 2;
    return [{ packet: finishDarmosharkPacket(packet), expected: next }];
  }
  const writes: DarmosharkWrite[] = [],
    sensorChanged = !before.sensor.slice(4, 63).every((value, index) => value === next.sensor[index + 4]);
  let intermediate = structuredClone(before);
  // Enable any required sensor mode before changing the system report rate.
  if (sensorChanged) {
    intermediate.sensor = next.sensor.slice();
    const packet = next.sensor.slice();
    packet[0] = 4;
    packet[1] = 0;
    packet[2] = 0xbc;
    packet[3] = 2;
    writes.push({ packet: finishDarmosharkPacket(packet), expected: structuredClone(intermediate) });
  }
  if (!before.system!.slice(4, 63).every((value, index) => value === next.system![index + 4])) {
    intermediate = structuredClone(next);
    const packet = next.system!.slice();
    packet[0] = 4;
    packet[1] = 0;
    packet[2] = 0x90;
    packet[3] = 4;
    writes.push({ packet: finishDarmosharkPacket(packet), expected: intermediate });
  }
  return writes;
}
