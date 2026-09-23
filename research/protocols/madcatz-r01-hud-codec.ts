// Evidence: madcatz-r01/hud-static/{selected-cil.txt,native-settings.json}.
// Offline Windows feature buffers include the report ID at byte zero.
export const HUD_R01_STATUS = "offline-unregistered" as const;
export const HUD_R01_ID_CANDIDATES = Object.freeze({ vendorId: 0x0738, usbProductId: 0x0c19, dongleProductId: 0x1c02 });

export class HudR01Error extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "HudR01Error";
    this.code = code;
  }
}

function fail(code: string, message: string): never {
  throw new HudR01Error(code, message);
}

function integer(value: number, low: number, high: number, name: string): number {
  if (!Number.isInteger(value) || value < low || value > high) fail("value", `${name} must be ${low}..${high}`);
  return value;
}

function bytes(value: Uint8Array, size: number): Uint8Array {
  if (!(value instanceof Uint8Array) || value.length !== size) fail("length", `Expected ${size} bytes`);
  return Uint8Array.from(value);
}

const RATE_INTERVALS = new Map<number, number>([[125, 8], [250, 4], [500, 2], [1000, 1]]);
const RATE_HZ = new Map<number, number>([[8, 125], [4, 250], [2, 500], [1, 1000]]);

export function decodeHudSensor(input: Uint8Array) {
  const raw = bytes(input, 48);
  return {
    raw,
    profileId: raw[0],
    liftRaw: raw[1],
    angleSnapRaw: raw[2],
    enabledMask: raw[3],
    reserved: raw[4],
    centerOffsetRaw: raw[5],
    dpiX: Array.from(raw.subarray(6, 14), value => value * 200),
    dpiY: Array.from(raw.subarray(14, 22), value => value * 200),
    currentLevel: raw[22],
    indication: raw.slice(23, 47),
    indicationTypeRaw: raw[47],
  };
}

export function patchHudDpi(input: Uint8Array, slot: number, x: number, y: number): Uint8Array {
  const raw = bytes(input, 48);
  integer(slot, 0, 3, "UI DPI slot");
  for (const [name, value] of [["X DPI", x], ["Y DPI", y]] as const) {
    integer(value, 200, 51000, name);
    if (value % 200 !== 0) fail("value", `${name} must use 200-DPI wire steps`);
  }
  raw[6 + slot] = x / 200;
  raw[14 + slot] = y / 200;
  return raw;
}

export function patchHudCurrentLevel(input: Uint8Array, level: number): Uint8Array {
  const raw = bytes(input, 48);
  integer(level, 1, 4, "UI DPI level");
  if ((raw[3] & (1 << (level - 1))) === 0) fail("value", "DPI level is disabled");
  raw[22] = level;
  return raw;
}

function checksumBody(raw: Uint8Array): number {
  let sum = 0;
  for (let index = 1; index < raw.length; index++) sum += raw[index];
  return sum & 0xffff;
}

export function encodeHudSensor(input: Uint8Array): Uint8Array {
  const raw = bytes(input, 48);
  integer(raw[0], 1, 255, "Profile ID");
  integer(raw[22], 1, 8, "DPI level");
  if ((raw[3] & (1 << (raw[22] - 1))) === 0) fail("value", "DPI level is disabled");
  const result = new Uint8Array(56);
  result.set([0x04, 56]);
  result.set(raw, 2);
  const sum = checksumBody(raw);
  result[50] = sum >>> 8;
  result[51] = sum & 0xff;
  return result;
}

export function encodeHudRate(profileId: number, hz: number): Uint8Array {
  integer(profileId, 1, 255, "Profile ID");
  const interval = RATE_INTERVALS.get(hz);
  if (interval === undefined) fail("enum", "Supported wire rates: 125, 250, 500, 1000 Hz; 2000 is ambiguous in the source DLL");
  return Uint8Array.of(0x06, 9, profileId, interval, interval ^ 0xff, 0, 0, 0, 0);
}

export function encodeHudProfile(profileId: number, profileCount: number): Uint8Array {
  integer(profileCount, 1, 255, "Profile count");
  integer(profileId, 1, profileCount, "Profile ID");
  return Uint8Array.of(0x0c, 10, profileId, profileId ^ 0xff, profileCount, profileCount ^ 0xff, 0, 0, 0, 0);
}

const ORDINARY_BUTTON_FUNCTIONS = new Map<string, number>([
  ["disabled", 1], ["left", 2], ["right", 3], ["middle", 4], ["back", 5], ["forward", 6],
  ["doubleClick", 7], ["scrollUp", 9], ["scrollDown", 10], ["tiltLeft", 11], ["tiltRight", 12],
  ["dpiCycle", 13], ["dpiUp", 14], ["dpiDown", 15], ["fn", 39], ["rateCycle", 40],
  ["profileCycle", 52], ["profileUp", 53], ["profileDown", 54],
]);

export function decodeHudKeys(input: Uint8Array) {
  const raw = bytes(input, 91);
  return {
    raw,
    profileId: raw[0],
    buttons: Array.from({ length: 30 }, (_, slot) => ({
      slot,
      functionCode: raw[1 + slot * 3],
      modifierRaw: raw[2 + slot * 3],
      keyIndexRaw: raw[3 + slot * 3],
    })),
  };
}

export function patchHudButton(input: Uint8Array, slot: number, action: string): Uint8Array {
  const raw = bytes(input, 91);
  integer(slot, 0, 29, "Button slot");
  const code = ORDINARY_BUTTON_FUNCTIONS.get(action);
  if (code === undefined) fail("enum", "Unsupported ordinary button action");
  raw.set([code, 0, 0], 1 + slot * 3);
  return raw;
}

export function encodeHudKeys(input: Uint8Array, fnLayer = false): readonly [Uint8Array, Uint8Array] {
  const raw = bytes(input, 91);
  integer(raw[0], 1, 255, "Profile ID");
  if (typeof fnLayer !== "boolean") fail("enum", "Layer must be boolean");
  const payload = new Uint8Array(120);
  payload.set(raw.subarray(1));
  const sum = checksumBody(raw);
  payload[90] = sum >>> 8;
  payload[91] = sum & 0xff;
  const chunk = (index: number): Uint8Array => {
    const result = new Uint8Array(95);
    result.set([fnLayer ? 0x18 : 0x08, index === 0 ? 64 : 36, raw[0], index]);
    result.set(payload.subarray(index * 60, index * 60 + 60), 4);
    return result;
  };
  return [chunk(0), chunk(1)];
}

export type HudReadKind = "profile" | "sensor" | "rate" | "keys" | "keysFn" | "oneProfile";
const READS = new Map<HudReadKind, readonly [number, number]>([
  ["profile", [0x0c, 10]], ["sensor", [0x04, 56]], ["rate", [0x06, 9]],
  ["keys", [0x08, 93]], ["keysFn", [0x18, 93]], ["oneProfile", [0x0a, 255]],
]);

function readSpec(kind: HudReadKind): readonly [number, number] {
  const spec = READS.get(kind);
  if (!spec) fail("enum", "Unknown read kind");
  return spec;
}

export function buildHudReadPlan(kind: HudReadKind, profileId: number) {
  const [reportId, totalLength] = readSpec(kind);
  integer(profileId, kind === "profile" ? 0 : 1, kind === "profile" ? 0 : 255, "Query profile ID");
  return {
    status: HUD_R01_STATUS,
    request: Uint8Array.of(0xa0, reportId, totalLength, 0, profileId, 0, 0, 0),
    ackReportId: 0xa0,
    ackTotalLength: 8,
    responseReportId: reportId,
    responseTotalLength: totalLength,
  };
}

export interface HudCaptureResult {
  ok: boolean;
  disconnected?: boolean;
  data?: Uint8Array;
}

function captured(result: HudCaptureResult, size: number): Uint8Array {
  if (!result || result.disconnected) fail("disconnected", "Capture exchange was disconnected");
  if (result.ok !== true) fail("transport", "Capture transport failed");
  if (!result.data) fail("length", "Missing capture bytes");
  return bytes(result.data, size);
}

export function decodeHudQueryAck(result: HudCaptureResult): Uint8Array {
  const raw = captured(result, 8);
  if (raw[0] !== 0xa0) fail("identity", "Wrong acknowledgment report ID");
  if (raw[1] !== 1) fail("ack", `Query acknowledgment status ${raw[1]}`);
  return raw;
}

export function decodeHudReply(kind: HudReadKind, result: HudCaptureResult, expectedProfile?: number) {
  const [id, size] = readSpec(kind);
  const raw = captured(result, size);
  if (raw[0] !== id) fail("identity", "Wrong response report ID");
  if (expectedProfile !== undefined) {
    integer(expectedProfile, 1, 255, "Expected profile ID");
    if (raw[2] !== expectedProfile) fail("identity", "Wrong response profile ID");
  }
  const base = { kind, raw, profileId: raw[2], headerByte: raw[1] };
  if (kind === "sensor") return { ...base, sensor: decodeHudSensor(raw.slice(2, 50)), unknownTail: raw.slice(50) };
  if (kind === "keys" || kind === "keysFn") return { ...base, keys: decodeHudKeys(raw.slice(2)) };
  if (kind === "rate") return { ...base, intervalRaw: raw[3], hz: RATE_HZ.get(raw[3]) ?? null, unknownTail: raw.slice(4) };
  if (kind === "profile") return { ...base, profileCount: raw[3], unknownTail: raw.slice(4) };
  const sensor = raw.slice(4, 52);
  const keys = raw.slice(64, 155);
  const keysFn = raw.slice(156, 247);
  sensor[0] = keys[0] = keysFn[0] = raw[2];
  return {
    ...base,
    intervalRaw: raw[3],
    hz: RATE_HZ.get(raw[3]) ?? null,
    sensor: decodeHudSensor(sensor),
    keys: decodeHudKeys(keys),
    keysFn: decodeHudKeys(keysFn),
    lightRaw: raw.slice(54, 63),
    unknownTail: raw.slice(247),
  };
}
