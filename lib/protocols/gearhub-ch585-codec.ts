import { decodeGearhubCh585State } from './gearhub-ch585-read-codec.ts';
import { equalBytes, integer, payload64 } from './gearhub-pan1080-codec.ts';

export const CH585_SOURCE = 'desktop-3.1.12' as const;
export const CH585_SCALARS = Object.freeze({
  profile: 0x82, debounce: 0x84, scrollUpTime: 0x85, sleepWireless: 0x86,
  sleepBt: 0x87, rate: 0x88, liftOff: 0x91, angleSnap: 0x92,
  ripple: 0x93, motionSync: 0x94, fps: 0x95, countDown: 0x8b,
});
export type Ch585Scalar = keyof typeof CH585_SCALARS;
export type Ch585Read = Ch585Scalar | 'identity' | 'options' | 'dpi' | 'keys';
export type Ch585Format = 'payload64' | 'report65';
export type Ch585RawState = {
  identity: Uint8Array;
  options: Uint8Array;
  scalars: Record<Ch585Scalar, Uint8Array>;
  profiles: { dpi: Uint8Array; keys: Uint8Array }[];
};

export function normalizeCh585Report(data: Uint8Array | DataView, reportId: number, format: Ch585Format): Uint8Array {
  if (!(data instanceof Uint8Array) && !(data instanceof DataView)) throw new Error('Invalid report view');
  if (!(data.buffer instanceof ArrayBuffer)) throw new Error('Shared report memory is unsupported');
  if (reportId !== 0) throw new Error('CH585 ordinary reports require report ID zero');
  const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  if (format === 'payload64') return payload64(bytes);
  if (format !== 'report65' || bytes.length !== 65 || bytes[0] !== 0)
    throw new Error('Invalid explicit report-ID prefix');
  return Uint8Array.from(bytes.subarray(1));
}

function frame(command: number, args: number[] = [], base?: Uint8Array): Uint8Array {
  const raw = base ? payload64(base) : new Uint8Array(64);
  raw[0] = command;
  args.forEach((value, index) => { integer(value, 0, 255, 'argument'); raw[index + 1] = value; });
  raw[7] = 255 - (raw.subarray(0, 7).reduce((a, b) => a + b, 0) & 255);
  return raw;
}

export function ch585ReadRequest(kind: Ch585Read, profile?: number): Uint8Array {
  if (kind === 'dpi' || kind === 'keys') {
    integer(profile!, 0, 7, 'profile');
    return frame(kind === 'dpi' ? 0x90 : 0x81, kind === 'keys' ? [profile!, 1] : [profile!]);
  }
  if (profile !== undefined) throw new Error('Unexpected profile selector');
  if (kind === 'identity') return frame(0x8f);
  if (kind === 'options') return frame(0x9f);
  if (!Object.hasOwn(CH585_SCALARS, kind)) throw new Error('Unsupported CH585 read');
  return frame(CH585_SCALARS[kind]);
}

export function validateCh585Reply(raw: Uint8Array, kind: Ch585Read, profile?: number): Uint8Array {
  const bytes = payload64(raw);
  const request = ch585ReadRequest(kind, profile);
  if (equalBytes(bytes, request)) throw new Error('Request echo is not device state');
  // Key matrices are headerless; the synthetic exchange must correlate them.
  if (kind !== 'keys' && bytes[0] !== request[0]) throw new Error('Wrong CH585 response family/command');
  if (kind === 'dpi' && bytes[1] !== profile) throw new Error('DPI profile correlation mismatch');
  return bytes;
}

const u16 = (bytes: Uint8Array, offset: number) => bytes[offset] | bytes[offset + 1] << 8;
const optionOffsets = { debounce: 9, scrollUpTime: 10, sleepWireless: 11, sleepBt: 13,
  rate: 15, liftOff: 16, angleSnap: 17, ripple: 18, motionSync: 19 } as const;

export function decodeCh585Ordinary(raw: Ch585RawState, expectedFirmware: number) {
  integer(expectedFirmware, 1, 65534, 'explicit synthetic firmware pin');
  const identity = payload64(raw.identity, 0x8f);
  const id = new DataView(identity.buffer).getUint32(1, true);
  if (id !== 3016) throw new Error('R2 3016 identity required');
  if (u16(identity, 5) !== expectedFirmware) throw new Error('Firmware changed or differs from explicit pin');
  const options = payload64(raw.options, 0x9f);
  integer(options[8], 0, 7, 'active profile');
  if (raw.profiles.length !== 8) throw new Error('All eight profiles are required');
  for (const name of Object.keys(CH585_SCALARS) as Ch585Scalar[]) {
    const scalar = payload64(raw.scalars[name], CH585_SCALARS[name]);
    if (name === 'profile' && scalar[1] !== options[8]) throw new Error('Active profile reads disagree');
    if (Object.hasOwn(optionOffsets, name)) {
      const offset = optionOffsets[name as keyof typeof optionOffsets];
      const wide = name === 'sleepWireless' || name === 'sleepBt';
      if (scalar[1] !== options[offset] || (wide && scalar[2] !== options[offset + 1]))
        throw new Error(`Independent ${name} reads disagree`);
    }
  }
  const profiles = raw.profiles.map((p, index) => {
    const selected = options.slice(); selected[8] = index;
    const decoded = decodeGearhubCh585State(identity, selected, p.dpi, CH585_SOURCE);
    return { index, current: decoded.dpiIndex, countByte: decoded.dpiCountByteUninterpreted,
      slots: decoded.dpiSlots, keys: payload64(p.keys) };
  });
  const active = decodeGearhubCh585State(identity, options, raw.profiles[options[8]].dpi, CH585_SOURCE);
  return { sourceVersion: CH585_SOURCE, model: 'Attack Shark R2' as const, deviceId: 3016 as const,
    firmware: expectedFirmware, profile: options[8], profiles,
    ordinary: { debounce: active.debounce, scrollUpTime: active.scrollUpTime,
      sleepWireless: active.sleepWireless, sleepBt: active.sleepBt, rateCode: active.rateCode, rateHz: active.rateHz,
      liftOffCode: active.liftOffCode, angleSnapCode: active.angleSnapCode, rippleCode: active.rippleCode,
      motionSyncCode: active.motionSyncCode, profileRateCodes: active.profileRateCodes,
      fpsCode: raw.scalars.fps[1], countDownCode: raw.scalars.countDown[1] },
    qmkExtensions: undefined,
  };
}

export function equalCh585State(a: Ch585RawState, b: Ch585RawState): boolean {
  return equalBytes(a.identity, b.identity) && equalBytes(a.options, b.options)
    && (Object.keys(CH585_SCALARS) as Ch585Scalar[]).every(k => equalBytes(a.scalars[k], b.scalars[k]))
    && a.profiles.length === b.profiles.length
    && a.profiles.every((p, i) => equalBytes(p.dpi, b.profiles[i].dpi) && equalBytes(p.keys, b.profiles[i].keys));
}

export type Ch585Setting = Exclude<Ch585Scalar, 'profile'>;
export function ch585SettingPatch(raw: Ch585RawState, field: Ch585Setting, value: number | boolean) {
  const commands = { debounce: 4, scrollUpTime: 5, sleepWireless: 6, sleepBt: 7,
    rate: 8, liftOff: 17, angleSnap: 18, ripple: 19, motionSync: 20, fps: 21, countDown: 11 } as const;
  if (!Object.hasOwn(commands, field)) throw new Error('Unsupported ordinary setting');
  let wire: number;
  if (['angleSnap', 'ripple', 'motionSync', 'fps'].includes(field)) {
    if (typeof value !== 'boolean') throw new Error('Boolean setting requires boolean');
    wire = value ? 1 : 0;
  } else {
    if (typeof value !== 'number') throw new Error('Numeric setting requires number');
    const wide = field === 'sleepWireless' || field === 'sleepBt';
    if (field === 'rate') {
      const codes: Record<number, number> = { 125: 8, 250: 4, 500: 2, 1000: 1 };
      if (!Object.hasOwn(codes, value)) throw new Error('Direct USB rate limited to 125/250/500/1000');
      wire = codes[value];
    } else { integer(value, 0, wide ? 65535 : 255, field); wire = value; }
  }
  const expected = structuredClone(raw);
  const wide = field === 'sleepWireless' || field === 'sleepBt';
  expected.scalars[field][1] = wire & 255;
  if (wide) expected.scalars[field][2] = wire >> 8;
  if (Object.hasOwn(optionOffsets, field)) {
    const offset = optionOffsets[field as keyof typeof optionOffsets];
    expected.options[offset] = wire & 255;
    if (wide) expected.options[offset + 1] = wire >> 8;
  }
  return { command: frame(commands[field], wide ? [wire & 255, wire >> 8] : [wire]), expected };
}

export function ch585DpiPatch(raw: Ch585RawState, profile: number, slot: number, patch: { x?: number; y?: number; rgb?: number }) {
  integer(profile, 0, 7, 'profile'); integer(slot, 0, 5, 'R2 declared DPI slot');
  const old = payload64(raw.profiles[profile].dpi, 0x90);
  if (old[1] !== profile || old[3] !== 6 || old[2] > 5)
    throw new Error('Unresolved DPI count/index semantics; read-only');
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('Invalid DPI patch');
  const keys = Object.keys(patch);
  if (!keys.length || keys.some(k => !['x', 'y', 'rgb'].includes(k))) throw new Error('Unsupported DPI field');
  const expected = structuredClone(raw), dpi = expected.profiles[profile].dpi;
  for (const axis of ['x', 'y'] as const) {
    if (!Object.hasOwn(patch, axis)) continue;
    const value = patch[axis]!;
    integer(value, 50, 42000, axis);
    if (value % 50) throw new Error('DPI requires 50-unit steps');
    const offset = (axis === 'x' ? 8 : 24) + slot * 2;
    dpi[offset] = value & 255; dpi[offset + 1] = value >> 8;
  }
  if (Object.hasOwn(patch, 'rgb')) {
    const value = patch.rgb!; integer(value, 0, 0xffffff, 'RGB');
    dpi.set([value >> 16, value >> 8 & 255, value & 255], 40 + slot * 3);
  }
  return { command: frame(0x10, [], dpi), expected };
}

export function ch585ButtonPatch(raw: Ch585RawState, index: number, button: 'left' | 'right' | 'middle' | 'forward' | 'back') {
  integer(index, 0, 4, 'mouse button');
  const codes = { left: 240, right: 241, middle: 242, forward: 244, back: 243 };
  if (!Object.hasOwn(codes, button)) throw new Error('Unsupported button mapping');
  const profile = raw.options[8]; integer(profile, 0, 7, 'active profile');
  const expected = structuredClone(raw), keys = expected.profiles[profile].keys;
  const mapping = [1, 0, codes[button], 0]; keys.set(mapping, index * 4);
  if (!Array.from({length: 5}, (_, i) => i * 4).some(i => keys[i] === 1 && keys[i + 1] === 0 && keys[i + 2] === 240 && keys[i + 3] === 0))
    throw new Error('Cannot remove the last ordinary left button');
  // This source setter has no profile byte; only the freshly observed active profile is eligible.
  const command = frame(0, [index]); command.set(mapping, 8);
  return { command, expected };
}
