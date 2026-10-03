/**
 * Independently implemented codec; no transport or device registration.
 * Incott GamingMouse 1.4.0.3 SHA-256:
 * 9188e95717df25ccbd0ea1628be35ac9743a9c1686e84bff35a3ce030d5adb60
 * GET82 VA 0x44A570, SET02 VA 0x44A490, read thread VA 0x435CD0.
 * See docs/reverse-engineering/native-batch-incott-zaopin-darmo-20260909.md.
 */
export const INCOTT_FEATURE_REPORT_ID = 9;
export const INCOTT_PAYLOAD_BYTES = 8;
export const INCOTT_STAGE_COUNT = 6;
export type IncottSensor = 0x3395 | 0x3950;
export type IncottAxis = 0 | 1 | 2; // Both, X, Y respectively; never inferred from a reply.
export type IncottLink = 'wired' | 'receiver';
export type IncottReadKind = 'identity' | 'stages' | 'rate' | 'online' | 'profile' | 'motion';

export const INCOTT_MODEL_NAMES: Readonly<Record<number, string>> = Object.freeze({
  1: 'Ghero',
  2: 'G23',
  3: 'G24',
  6: 'G29',
  8: 'G23V2',
  14: 'G23V2',
  9: 'FM23'
});
const RATE_VALUES = Object.freeze([1000, 500, 250, 125, 8000, 4000, 2000]);

function payload(raw: Uint8Array, command?: number): Uint8Array<ArrayBuffer> {
  if (
    !(raw instanceof Uint8Array) ||
    raw.byteLength !== INCOTT_PAYLOAD_BYTES ||
    (command !== undefined && raw[0] !== command)
  ) {
    throw new Error('Invalid Incott eight-byte payload or reply command.');
  }
  return Uint8Array.from(raw);
}

function stageAndAxis(stage: number, axis: number): void {
  if (
    !Number.isInteger(stage) ||
    stage < 0 ||
    stage >= INCOTT_STAGE_COUNT ||
    !Number.isInteger(axis) ||
    axis < 0 ||
    axis > 2
  ) {
    throw new Error('Incott stage must be 0..5 and axis must be 0, 1 or 2.');
  }
}

export function incottDpiMaximum(sensor: IncottSensor): number {
  if (sensor === 0x3395) return 32000;
  if (sensor === 0x3950) return 45000;
  throw new Error('Unconfirmed Incott sensor.');
}

/** These bounds come from the official configuration table, not hardware measurement. */
export function incottDpiToRaw(dpi: number, sensor: IncottSensor): number {
  const maximum = incottDpiMaximum(sensor);
  if (!Number.isInteger(dpi) || dpi < 50 || dpi > maximum || dpi % 50 !== 0) {
    throw new Error('Incott DPI is outside the confirmed sensor table.');
  }
  return dpi / 50 - 1;
}

export function incottRawToDpi(rawCpi: number, sensor: IncottSensor): number {
  const maximum = incottDpiMaximum(sensor);
  if (!Number.isInteger(rawCpi) || rawCpi < 0 || rawCpi > maximum / 50 - 1) {
    throw new Error('Incott raw CPI is outside the confirmed sensor table.');
  }
  return (rawCpi + 1) * 50;
}

/** Return only the eight bytes passed as WebHID sendFeatureReport(9, body). */
export function incottDpiReadRequest(stage: number, axis: IncottAxis): Uint8Array<ArrayBuffer> {
  stageAndAxis(stage, axis);
  return Uint8Array.of(0x82, stage, axis, 0, 0, 0, 0, 0);
}

export function incottStateReadRequest(kind: IncottReadKind): Uint8Array<ArrayBuffer> {
  switch (kind) {
    case 'motion':
      return Uint8Array.of(0x84, 4, 0, 0, 0, 0, 0, 0);
    case 'identity':
      return Uint8Array.of(0x8f, 0, 0, 0, 0, 0, 0, 0);
    case 'stages':
      return Uint8Array.of(0x83, 0, 0, 0, 0, 0, 0, 0);
    case 'rate':
      return Uint8Array.of(0x81, 0, 0, 0, 0, 0, 0, 0);
    case 'online':
      return Uint8Array.of(0x8e, 1, 0, 0, 0, 0, 0, 0);
    case 'profile':
      return Uint8Array.of(0x86, 9, 0, 0, 0, 0, 0, 0);
    default:
      throw new Error('Unconfirmed Incott query.');
  }
}

/**
 * WebHID receiveFeatureReport exposes OS data and may retain the report ID.
 * Accept an exact body or exact ID-9-prefixed frame, never arbitrary padding.
 * A command match is not proof of stage/axis/request identity. GET82 hardware
 * replies echo the requested stage in body byte 1 and axis in body byte 7.
 * The selector-bearing state queries echo their selector in body byte 1.
 */
export function incottFeatureReply(view: DataView, request: Uint8Array): Uint8Array<ArrayBuffer> | null {
  if (
    !(view instanceof DataView) ||
    !(request instanceof Uint8Array) ||
    request.byteLength !== INCOTT_PAYLOAD_BYTES
  )
    return null;
  const offset = view.byteLength === 9 && view.getUint8(0) === INCOTT_FEATURE_REPORT_ID ? 1 : 0;
  if (view.byteLength !== INCOTT_PAYLOAD_BYTES + offset || view.getUint8(offset) !== request[0]) return null;
  const body = new Uint8Array(view.buffer, view.byteOffset + offset, INCOTT_PAYLOAD_BYTES);
  if (request[0] === 0x82 && (body[1] !== request[1] || body[7] !== request[2])) return null;
  if ((request[0] === 0x8e || request[0] === 0x86 || request[0] === 0x84) && body[1] !== request[1])
    return null;
  return Uint8Array.from(body);
}

export interface IncottDpiReading {
  raw: Uint8Array<ArrayBuffer>;
  rawCpi: number;
  dpi: number;
  rgb: readonly [number, number, number];
}

/** Reply bytes 1 and 7 retain the stage and axis echoes checked at correlation time. */
export function decodeIncottDpiReply(body: Uint8Array, sensor: IncottSensor): IncottDpiReading {
  const raw = payload(body, 0x82);
  const rawCpi = raw[2] | (raw[3] << 8);
  return { raw, rawCpi, dpi: incottRawToDpi(rawCpi, sensor), rgb: [raw[4], raw[5], raw[6]] };
}

/** Caller must use a source GET already correlated to the selected stage/axis. */
export function incottDpiWriteRequest(
  stage: number,
  axis: IncottAxis,
  dpi: number,
  sensor: IncottSensor,
  sourceReply: Uint8Array
): Uint8Array<ArrayBuffer> {
  stageAndAxis(stage, axis);
  const before = decodeIncottDpiReply(sourceReply, sensor);
  const rawCpi = incottDpiToRaw(dpi, sensor);
  return Uint8Array.of(0x02, stage, rawCpi & 255, rawCpi >> 8, ...before.rgb, axis);
}

export interface IncottIdentity {
  raw: Uint8Array<ArrayBuffer>;
  modelId: number;
  model: string | null;
  sensor: IncottSensor | null;
  sensorTag: number;
  is8kReceiver: boolean;
  link: IncottLink;
}

export function decodeIncottIdentity(body: Uint8Array, link: IncottLink): IncottIdentity {
  const raw = payload(body, 0x8f);
  if (raw[1] !== 1 || (link !== 'wired' && link !== 'receiver'))
    throw new Error('Invalid Incott identity or link.');
  const sensorTag = raw[link === 'receiver' ? 5 : 4];
  return {
    raw,
    modelId: raw[2],
    model: INCOTT_MODEL_NAMES[raw[2]] ?? null,
    sensor: sensorTag === 0xf0 ? 0x3395 : sensorTag === 0xf1 ? 0x3950 : null,
    sensorTag,
    is8kReceiver: link === 'receiver' && raw[3] === 2,
    link
  };
}

/** Only count and active have confirmed meaning; the full body remains available. */
export function decodeIncottStageState(body: Uint8Array): {
  raw: Uint8Array<ArrayBuffer>;
  count: number;
  active: number;
} {
  const raw = payload(body, 0x83);
  if (raw[1] < 1 || raw[1] > INCOTT_STAGE_COUNT || raw[2] >= raw[1])
    throw new Error('Invalid Incott stage state.');
  return { raw, count: raw[1], active: raw[2] };
}

export function decodeIncottRate(body: Uint8Array): number {
  const raw = payload(body, 0x81);
  if (raw[1] >= RATE_VALUES.length) throw new Error('Invalid Incott rate index.');
  return RATE_VALUES[raw[1]];
}

export function decodeIncottOnline(body: Uint8Array): boolean {
  const raw = payload(body, 0x8e);
  if (raw[6] > 1) throw new Error('Invalid Incott online flag.');
  return raw[6] === 1;
}

export function decodeIncottProfile(body: Uint8Array): number {
  const raw = payload(body, 0x86);
  const profile = new DataView(raw.buffer).getUint32(2, true);
  if (raw[1] !== 9 || profile > 3) throw new Error('Invalid Incott profile index reply.'); // value: the profile bound is a value, mixed here with the command echo
  return profile;
}

/** GET84/04 preserves unknown values and opaque bytes; only 0/1 have Boolean meaning. */
export function decodeIncottMotionSync(body: Uint8Array): {
  raw: Uint8Array<ArrayBuffer>;
  current?: boolean;
} {
  const raw = payload(body, 0x84);
  if (raw[1] !== 4) throw new Error('Invalid Incott Motion Sync selector.');
  return { raw, current: raw[2] <= 1 ? raw[2] === 1 : undefined };
}

/** Official setMt constructs this complete body, with only byte 2 selected by the Boolean. */
export function incottMotionSyncWriteRequest(value: boolean): Uint8Array<ArrayBuffer> {
  if (typeof value !== 'boolean') throw new Error('Incott Motion Sync requires a Boolean.');
  return Uint8Array.of(4, 4, Number(value), 0, 0, 0, 0, 0);
}
