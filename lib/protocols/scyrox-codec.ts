import type { ScyroxModel } from './scyrox-candidates';
import { decodeEepromScalar, readEepromSystem } from './eeprom16-codec';

export const SCYROX_ADDRESS = {
  rate: 0,
  count: 2,
  active: 4,
  scanning20k: 8,
  lod: 10,
  dpi: 12,
  dpiColor: 44,
  dpiEffectMode: 76,
  dpiEffectBrightness: 78,
  dpiEffectSpeed: 80,
  dpiEffectEnabled: 82,
  debounce: 169,
  motion: 171,
  sleep: 173,
  angle: 175,
  ripple: 177,
  competitive: 181,
  performance: 183,
  sensorMode: 185,
  angleTune: 189,
  angleTuneState: 191,
  fps20k: 225,
  dpi3955: 0x1b00
} as const;
/** A value in an already-framed Scyrox record that this build cannot interpret. */
export interface ScyroxReadIssue {
  field: 'dpi-mode' | 'dpi-range' | 'stage-count' | 'polling-rate';
  /** One-based stage number when the issue belongs to a single stage. */
  stage?: number;
  /** The bytes as received. Never replaced by a default or by the vendor's clamp. */
  raw: number[];
  reason: string;
}
export interface ScyroxSnapshot {
  profile: number | null;
  config: Uint8Array;
  dpi: Uint8Array;
  shortcuts: Uint8Array;
  macros: Uint8Array[];
  count: number;
  active: number;
  /** null when the stored code names no rate this build will state. Never the vendor's clamp. */
  rate: number | null;
  stages: { x: number; y: number }[];
  /** False when the stage table must be withheld whole rather than shown partly. */
  stagesUsable: boolean;
  /** Empty on a clean read. Non-empty means the device is published read-only. */
  issues: ScyroxReadIssue[];
}
export function scyroxDpiValid(value: number, model: ScyroxModel): boolean {
  return (
    Number.isInteger(value) &&
    value >= (model.sensor === '3950' ? 50 : 1) &&
    value <= model.maxDpi &&
    (model.sensor === '3950' ? value % 50 === 0 : value <= 42000 || value % 2 === 0)
  );
}
export function scyroxDpiValues(model: ScyroxModel): number[] {
  return model.sensor === '3950'
    ? Array.from({ length: model.maxDpi / 50 }, (_, i) => (i + 1) * 50)
    : [
        ...Array.from({ length: 42000 }, (_, i) => i + 1),
        ...Array.from({ length: (model.maxDpi - 42000) / 2 }, (_, i) => 42002 + i * 2)
      ];
}
export function encodeScyroxDpi(x: number, y: number, model: ScyroxModel): Uint8Array {
  if (!scyroxDpiValid(x, model) || !scyroxDpiValid(y, model))
    throw new Error('Unsupported Scyrox DPI value.');
  const axis = (value: number) => ({
    raw: value / (value > 42000 ? 2 : 1) / (model.sensor === '3950' ? 50 : 1) - 1,
    mode: value > 42000 ? 1 : 0
  });
  const a = axis(x),
    b = axis(y),
    wide = model.sensor === '3955';
  const result = wide
    ? Uint8Array.of(
        a.raw & 255,
        (a.raw >> 8) & 255,
        b.raw & 255,
        (b.raw >> 8) & 255,
        (((a.raw >> 16) & 3) << 2) | (((b.raw >> 16) & 3) << 6) | a.mode | (b.mode << 4),
        0
      )
    : Uint8Array.of(a.raw & 255, b.raw & 255, (((a.raw >> 8) & 3) << 2) | (((b.raw >> 8) & 3) << 6), 0);
  result[result.length - 1] = (0x55 - result.reduce((sum, byte) => sum + byte, 0)) & 255;
  return result;
}
export interface ScyroxDpiReading {
  x: number | null;
  y: number | null;
  issues: ScyroxReadIssue[];
}
/**
 * Tolerant read of one DPI record.
 *
 * Length and checksum stay fatal. The length is chosen by the already-decoded sensor and
 * fixes the record stride, and the checksum is what establishes that these bytes are one
 * intact record at all. Both value conditions degrade, because the vendor applies neither:
 *
 * `S0(e,t)` (official-app.pretty.js, SHA256 1f20af1d676ea12e…) is arithmetic end to end and
 * never throws. Its generic branch is `n=(n+1)*range[0].step`, then `a && (n*=2)` for bit 0
 * and `r && (…: n*=2)` for bit 1, and `d5()` reads eight records at constant offsets whatever
 * the stage count says. sensor.json confirms 3950 and 3955 each carry only a `range` key, so
 * both take that generic branch.
 *
 * The mode bit is still not decoded as a doubler here, and the reason is sharper than
 * "unconfirmed": sensor.json gives 3950 and 3955 the segment codes `DPIex` 0 and 17 only,
 * neither of which sets bit 1. So the vendor's own editor never writes this pattern, while
 * `S0` would still hand back a doubled number for it. Reporting that number would state a
 * DPI the vendor's own range table does not contain. The axis is reported unread instead.
 * Evidence: audits/scyrox/AUDIT.json.
 */
export function readScyroxDpi(bytes: Uint8Array, model: ScyroxModel, stage?: number): ScyroxDpiReading {
  const wide = model.sensor === '3955';
  if (bytes.length !== (wide ? 6 : 4) || (bytes.reduce((sum, byte) => sum + byte, 0) & 255) !== 0x55)
    throw new Error('Invalid Scyrox DPI record checksum.');
  const flags = bytes[wide ? 4 : 2];
  const issues: ScyroxReadIssue[] = [];
  const axis = (offset: number, nibble: number, name: 'X' | 'Y'): number | null => {
    const raw = wide
      ? bytes[offset] + bytes[offset + 1] * 256 + (nibble >> 2) * 65536
      : bytes[offset] + (nibble >> 2) * 256;
    if (nibble & 2) {
      issues.push({
        field: 'dpi-mode',
        ...(stage === undefined ? {} : { stage }),
        raw: [...bytes],
        reason: `${name} sets the mode bit, which no ${model.sensor} segment in the vendor's sensor table uses; the raw record is preserved and no doubled value is assumed`
      });
      return null;
    }
    const value = (raw + 1) * (wide ? 1 : 50) * (nibble & 1 ? 2 : 1);
    if (!scyroxDpiValid(value, model)) {
      issues.push({
        field: 'dpi-range',
        ...(stage === undefined ? {} : { stage }),
        raw: [...bytes],
        reason: `${name} decodes to ${value}, which is outside this model's reviewed range or step; the raw record is preserved and the stage is not rewritten`
      });
      return null;
    }
    return value;
  };
  const x = axis(0, flags & 15, 'X');
  return { x, y: axis(wide ? 2 : 1, flags >> 4, 'Y'), issues };
}
/** Strict contract for every write path, expressed on the tolerant reader. Messages unchanged. */
export function decodeScyroxDpi(bytes: Uint8Array, model: ScyroxModel): { x: number; y: number } {
  const reading = readScyroxDpi(bytes, model);
  const first = reading.issues[0];
  if (first)
    throw new Error(
      first.field === 'dpi-mode'
        ? 'Unsupported Scyrox DPI sensor mode.'
        : 'Scyrox DPI is outside the model range.'
    );
  return { x: reading.x as number, y: reading.y as number };
}
/**
 * Tolerant read of the whole snapshot. Every length stays fatal; only values degrade.
 *
 * The stage count is read through readEepromSystem, which is the shared ATK/VGN/Scyrox
 * engine's tolerant reader, so a count that cannot index the table is reported rather than
 * used. The table is then withheld whole: a short list would read as if a later stage's
 * value belonged to an earlier stage number. The vendor does not truncate at all - `d5()`
 * reads eight records unconditionally - so the count never sizes anything on its side.
 */
export function readScyroxSnapshot(
  config: Uint8Array,
  extended: Uint8Array,
  profile: number | null,
  model: ScyroxModel,
  shortcuts: Uint8Array = new Uint8Array(),
  macros: Uint8Array[] = []
): ScyroxSnapshot {
  if (config.length !== 256 || extended.length !== (model.sensor === '3955' ? 48 : 0))
    throw new Error('Invalid Scyrox configuration length.');
  if (shortcuts.length !== 0 && shortcuts.length !== 192)
    throw new Error('Invalid Scyrox shortcut storage length.');
  const system = readEepromSystem(config.slice(0, 10));
  const dpi = model.sensor === '3955' ? extended : config.slice(12, 44),
    size = model.sensor === '3955' ? 6 : 4;
  const issues: ScyroxReadIssue[] = [];
  if (!system.stagesUsable)
    issues.push({
      field: 'stage-count',
      raw: [...config.slice(0, 10)],
      reason: `stage count ${system.count} with active stage ${system.active} cannot index the ${dpi.length / size}-record table; no stage table is published`
    });
  if (system.rate === null)
    issues.push({
      field: 'polling-rate',
      raw: [config[0], config[1]],
      reason:
        'the stored polling-rate code is not in the reviewed table; the raw code is preserved and no rate is assumed'
    });
  // Never beyond what the reply actually carries, whatever the count claims.
  const readable = system.stagesUsable ? system.count : 0;
  const stages = Array.from({ length: readable }, (_, i) => {
    const reading = readScyroxDpi(dpi.slice(i * size, i * size + size), model, i + 1);
    issues.push(...reading.issues);
    return { x: reading.x ?? 0, y: reading.y ?? 0 };
  });
  if (macros.length !== 0 && (macros.length !== 6 || macros.some(raw => raw.length < 32 || raw.length > 383)))
    throw new Error('Malformed Scyrox macro storage: record count or record length.');
  const stagesUsable = system.stagesUsable && issues.every(issue => issue.field === 'polling-rate');
  return {
    profile,
    config: config.slice(),
    dpi: dpi.slice(),
    shortcuts: shortcuts.slice(),
    macros: macros.map(raw => raw.slice()),
    count: system.count,
    active: system.active,
    rate: system.rate,
    stages,
    stagesUsable,
    issues
  };
}
/** Strict contract, expressed on the tolerant reader; message order is unchanged. */
export function decodeScyroxSnapshot(
  config: Uint8Array,
  extended: Uint8Array,
  profile: number | null,
  model: ScyroxModel,
  shortcuts: Uint8Array = new Uint8Array(),
  macros: Uint8Array[] = []
): ScyroxSnapshot {
  const snapshot = readScyroxSnapshot(config, extended, profile, model, shortcuts, macros);
  const first = snapshot.issues[0];
  if (first)
    throw new Error(
      first.field === 'stage-count'
        ? 'Invalid EEPROM active DPI stage or stage count.'
        : first.field === 'polling-rate'
          ? 'Unknown EEPROM polling rate code.'
          : first.field === 'dpi-mode'
            ? 'Unsupported Scyrox DPI sensor mode.'
            : 'Scyrox DPI is outside the model range.'
    );
  return snapshot;
}
export function scyroxScalar(snapshot: ScyroxSnapshot, address: number): number | undefined {
  try {
    return decodeEepromScalar(snapshot.config, address);
  } catch {
    return undefined;
  }
}
// Native brightness handler and the saved Web o6() agree on these values.
export const SCYROX_DPI_BRIGHTNESS_CODES = Object.freeze([16, 30, 60, 90, 128, 150, 180, 210, 230, 255]);
export function scyroxDpiEffect(snapshot: ScyroxSnapshot): {
  mode?: number;
  brightness?: number;
  speed?: number;
} {
  const mode = scyroxScalar(snapshot, SCYROX_ADDRESS.dpiEffectMode),
    enabled = scyroxScalar(snapshot, SCYROX_ADDRESS.dpiEffectEnabled);
  const brightness = scyroxScalar(snapshot, SCYROX_ADDRESS.dpiEffectBrightness),
    speed = scyroxScalar(snapshot, SCYROX_ADDRESS.dpiEffectSpeed);
  const level = brightness === undefined ? -1 : SCYROX_DPI_BRIGHTNESS_CODES.indexOf(brightness);
  return {
    ...(mode !== undefined && [1, 2].includes(mode) && enabled !== undefined && [0, 1].includes(enabled)
      ? { mode: enabled ? mode : 0 }
      : {}),
    ...(level >= 0 ? { brightness: level + 1 } : {}),
    // Keep the native slider's range; other raw speed values stay intact.
    ...(speed !== undefined && speed >= 1 && speed <= 5 ? { speed } : {})
  };
}
export function scyroxAngleTune(snapshot: ScyroxSnapshot): { degrees: number; enabled: boolean } | undefined {
  const raw = scyroxScalar(snapshot, SCYROX_ADDRESS.angleTune),
    enabled = scyroxScalar(snapshot, SCYROX_ADDRESS.angleTuneState);
  if (raw === undefined || enabled === undefined || ![0, 1].includes(enabled)) return undefined;
  const degrees = raw >= 128 ? raw - 256 : raw;
  return degrees >= -30 && degrees <= 30 ? { degrees, enabled: enabled === 1 } : undefined;
}
export function scyroxStageCountOptions(snapshot: ScyroxSnapshot, model: ScyroxModel): number[] {
  // All admitted cfg.json branches expose five stored slots in this editor.
  if (snapshot.count > 5) return [];
  const size = model.sensor === '3955' ? 6 : 4;
  let readable = 0;
  for (let index = 0; index < 5; index++) {
    try {
      decodeScyroxDpi(snapshot.dpi.slice(index * size, (index + 1) * size), model);
    } catch {
      break;
    }
    readable++;
  }
  return Array.from({ length: readable }, (_, index) => index + 1).filter(count => count > snapshot.active);
}
export function scyroxDpiColor(
  snapshot: ScyroxSnapshot,
  stage: number
): { r: number; g: number; b: number } | undefined {
  if (!Number.isInteger(stage) || stage < 1 || stage > 5) return undefined;
  const address = SCYROX_ADDRESS.dpiColor + (stage - 1) * 4,
    raw = snapshot.config.slice(address, address + 4);
  if (raw.length !== 4 || (raw.reduce((sum, byte) => sum + byte, 0) & 255) !== 85) return undefined;
  return { r: raw[0], g: raw[1], b: raw[2] };
}
export function encodeScyroxDpiColor(rgb: number): Uint8Array {
  if (!Number.isInteger(rgb) || rgb < 0 || rgb > 0xffffff) throw new Error('Invalid Scyrox RGB value.');
  const r = rgb >>> 16,
    g = (rgb >>> 8) & 255,
    b = rgb & 255;
  return Uint8Array.of(r, g, b, (85 - r - g - b) & 255);
}
export function scyroxSnapshotKey(snapshot: ScyroxSnapshot): string {
  return `${snapshot.profile};${Array.from(snapshot.config)};${Array.from(snapshot.dpi)};${Array.from(snapshot.shortcuts)};${snapshot.macros.map(raw => Array.from(raw).join(',')).join(';')}`;
}
/** Exact source-backed address/length ranges; no firmware operations. */
export function encodeScyroxWrite(address: number, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const scalar =
    [0, 2, 4, 8, 10, 76, 78, 80, 82, 169, 171, 173, 175, 177, 181, 183, 185, 189, 191].includes(address) &&
    data.length === 2;
  const dpi = address >= 12 && address <= 40 && (address - 12) % 4 === 0 && data.length === 4;
  const wideDpi = address >= 0x1b00 && address <= 0x1b2a && (address - 0x1b00) % 6 === 0 && data.length === 6;
  const button = address >= 96 && address <= 116 && (address - 96) % 4 === 0 && data.length === 4;
  const color = address >= 44 && address <= 60 && (address - 44) % 4 === 0 && data.length === 4;
  if (!scalar && !dpi && !wideDpi && !button && !color)
    throw new Error('Scyrox write range is not implemented.');
  if ((data.reduce((sum, byte) => sum + byte, 0) & 255) !== 0x55)
    throw new Error('Scyrox write record checksum is invalid.');
  const frame = new Uint8Array(16);
  frame.set([7, 0, address >> 8, address & 255, data.length]);
  frame.set(data, 5);
  frame[15] = (0x55 - 8 - frame.reduce((sum, byte) => sum + byte, 0)) & 255;
  return frame;
}
