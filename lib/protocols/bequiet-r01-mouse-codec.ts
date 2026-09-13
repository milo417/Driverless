import { BeQuietR01ProtocolError, bytes, integer } from './bequiet-r01-packet.ts';

export const POLLING_RATES = [125, 250, 500, 1000, 2000, 4000, 8000] as const;
export const SOFT_SLEEP_SECONDS = [60, 300, 600, 900] as const;
export const DEEP_SLEEP_SECONDS = [300, 600, 900, 1800] as const;

function bool(value: boolean, name: string): boolean {
  if (typeof value !== 'boolean') throw new BeQuietR01ProtocolError('enum', `${name} must be boolean`);
  return value;
}

function objectKeys(value: object, allowed: readonly string[]): void {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    throw new BeQuietR01ProtocolError('patch', 'Expected a plain patch object');
  }
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw new BeQuietR01ProtocolError('patch', `Unknown patch key: ${key}`);
  }
}

function put16(raw: Uint8Array, offset: number, value: number): void {
  raw[offset] = value & 255;
  raw[offset + 1] = value >>> 8;
}

function get16(raw: Uint8Array, offset: number): number {
  return raw[offset] | (raw[offset + 1] << 8);
}

export interface DpiStage {
  value: number;
  enabled: boolean;
  active: boolean;
  flags: number;
  unknownFlags: number;
}

export interface DpiConfig {
  stages: DpiStage[];
  activeIndices: number[];
  notificationPrefix: number | undefined;
  tail: Uint8Array;
  raw: Uint8Array;
}

export function parseDpiConfig(input: Uint8Array, notification = false): DpiConfig {
  const raw = bytes(input, notification ? 2 : 1, 55, 'DPI payload');
  const offset = notification ? 1 : 0;
  const count = raw[offset];
  const end = offset + 1 + count * 3;
  if (end > raw.length) throw new BeQuietR01ProtocolError('length', 'Truncated DPI stage array');
  const stages: DpiStage[] = [];
  const activeIndices: number[] = [];
  for (let i = 0; i < count; i++) {
    const at = offset + 1 + i * 3;
    const flags = raw[at + 2];
    stages.push({ value: get16(raw, at), enabled: !!(flags & 1), active: !!(flags & 2), flags, unknownFlags: flags & 0xfc });
    if (flags & 2) activeIndices.push(i);
  }
  return { stages, activeIndices, notificationPrefix: notification ? raw[0] : undefined, tail: raw.slice(end), raw };
}

export interface DpiPatch {
  stage?: { index: number; value?: number; enabled?: boolean };
  activeIndex?: number;
}

export function patchDpiConfig(input: Uint8Array, patch: DpiPatch): Uint8Array {
  objectKeys(patch, ['stage', 'activeIndex']);
  const config = parseDpiConfig(input);
  const raw = config.raw.slice();
  if (!config.stages.length) throw new BeQuietR01ProtocolError('state', 'No DPI stages to edit');
  if (patch.stage !== undefined) {
    objectKeys(patch.stage, ['index', 'value', 'enabled']);
    const index = integer(patch.stage.index, 0, config.stages.length - 1, 'stage index');
    const at = 1 + index * 3;
    if (patch.stage.value !== undefined) {
      const value = integer(patch.stage.value, 100, 30000, 'DPI');
      if (value % 50) throw new BeQuietR01ProtocolError('range', 'DPI must use steps of 50');
      put16(raw, at, value);
    }
    if (patch.stage.enabled !== undefined) {
      raw[at + 2] = (raw[at + 2] & 0xfe) | Number(bool(patch.stage.enabled, 'enabled'));
    }
  }
  if (patch.activeIndex !== undefined) {
    const active = integer(patch.activeIndex, 0, config.stages.length - 1, 'activeIndex');
    for (let i = 0; i < config.stages.length; i++) {
      raw[3 + i * 3] = (raw[3 + i * 3] & 0xfd) | (i === active ? 2 : 0);
    }
  }
  const next = parseDpiConfig(raw);
  if (next.activeIndices.length !== 1 || !next.stages[next.activeIndices[0]].enabled) {
    throw new BeQuietR01ProtocolError('state', 'Exactly one enabled DPI stage must be active');
  }
  return raw;
}

export function assertExperimentalDpi(input: Uint8Array): void {
  const c = parseDpiConfig(input);
  if (c.stages.length !== 5 || c.tail.length || c.activeIndices.length !== 1 || !c.stages[c.activeIndices[0]].enabled) {
    throw new BeQuietR01ProtocolError('unsupported-layout', 'Experimental DPI writes require the evidenced five-stage layout');
  }
  for (const stage of c.stages) {
    integer(stage.value, 100, 30000, 'existing DPI');
    if (stage.value % 50) throw new BeQuietR01ProtocolError('range', 'Existing DPI is outside the conservative UI range');
  }
}

export interface MouseSettings {
  sensitivity: number;
  angleSnapping: boolean;
  rippleControl: boolean;
  motionSync: boolean;
  powerManagement: boolean;
  liftOffDistance: number;
  clickSpeed: number;
  responseTime: number;
  softSleepSeconds: number;
  deepSleepSeconds: number;
  flags: number;
  unknownFlags: number;
  tail: Uint8Array;
  raw: Uint8Array;
}

export type MouseSettingsPatch = Partial<Pick<MouseSettings,
  'sensitivity' | 'angleSnapping' | 'rippleControl' | 'motionSync' | 'powerManagement' |
  'liftOffDistance' | 'clickSpeed' | 'responseTime' | 'softSleepSeconds' | 'deepSleepSeconds'>>;

export function parseMouseSettings(input: Uint8Array): MouseSettings {
  const raw = bytes(input, 9, 55, 'mouse settings');
  return {
    sensitivity: raw[0], flags: raw[1], unknownFlags: raw[1] & 0xf0,
    angleSnapping: !!(raw[1] & 1), rippleControl: !!(raw[1] & 2),
    motionSync: !!(raw[1] & 4), powerManagement: !!(raw[1] & 8),
    liftOffDistance: raw[2], clickSpeed: raw[3], responseTime: raw[4],
    softSleepSeconds: get16(raw, 5), deepSleepSeconds: get16(raw, 7), tail: raw.slice(9), raw,
  };
}

export function patchMouseSettings(input: Uint8Array, patch: MouseSettingsPatch): Uint8Array {
  objectKeys(patch, ['sensitivity', 'angleSnapping', 'rippleControl', 'motionSync', 'powerManagement',
    'liftOffDistance', 'clickSpeed', 'responseTime', 'softSleepSeconds', 'deepSleepSeconds']);
  const raw = parseMouseSettings(input).raw.slice();
  const flags = { angleSnapping: 1, rippleControl: 2, motionSync: 4, powerManagement: 8 } as const;
  for (const key of Object.keys(flags) as (keyof typeof flags)[]) {
    if (patch[key] !== undefined) raw[1] = (raw[1] & ~flags[key]) | (bool(patch[key], key) ? flags[key] : 0);
  }
  const fields = { sensitivity: [0, 255], liftOffDistance: [2, 2], clickSpeed: [3, 255], responseTime: [4, 12] } as const;
  for (const key of Object.keys(fields) as (keyof typeof fields)[]) {
    if (patch[key] !== undefined) raw[fields[key][0]] = integer(patch[key], 0, fields[key][1], key);
  }
  if (patch.softSleepSeconds !== undefined) {
    if (!(SOFT_SLEEP_SECONDS as readonly number[]).includes(patch.softSleepSeconds)) throw new BeQuietR01ProtocolError('enum', 'Unknown soft sleep option');
    put16(raw, 5, patch.softSleepSeconds);
  }
  if (patch.deepSleepSeconds !== undefined) {
    if (!(DEEP_SLEEP_SECONDS as readonly number[]).includes(patch.deepSleepSeconds)) throw new BeQuietR01ProtocolError('enum', 'Unknown deep sleep option');
    put16(raw, 7, patch.deepSleepSeconds);
  }
  if ((patch.softSleepSeconds !== undefined || patch.deepSleepSeconds !== undefined) && get16(raw, 5) >= get16(raw, 7)) {
    throw new BeQuietR01ProtocolError('state', 'Soft sleep must precede deep sleep');
  }
  return raw;
}

export function parsePollingRate(input: Uint8Array): { hz: number; known: boolean; tail: Uint8Array; raw: Uint8Array } {
  const raw = bytes(input, 2, 55, 'polling rate');
  const hz = get16(raw, 0);
  return { hz, known: (POLLING_RATES as readonly number[]).includes(hz), tail: raw.slice(2), raw };
}

export function encodePollingRate(hz: number): Uint8Array {
  if (!(POLLING_RATES as readonly number[]).includes(hz)) throw new BeQuietR01ProtocolError('enum', 'Unsupported polling rate');
  return new Uint8Array([hz & 255, hz >>> 8]);
}
