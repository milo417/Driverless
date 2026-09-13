export const HAVIT_V323_SOURCE = Object.freeze({
  family: 'havit-gamingmouse-v323-commonmsch585',
  installerSha256: '134f47cde41fad6f47ee1936d98a7750a55bca9d62de9de1a11b5a06ced060cc',
  moduleSha256: '484cfe08a95c17f36e62bdbeb995673cdac441363fae707939944796b0aa6f3e',
  softwareVersion: '3.2.23',
  hardwareCompatibility: 'unverified',
  registered: false,
} as const);

export class HavitV323Error extends Error {
  readonly code: string;
  constructor(code: string, message: string = code) {
    super(message);
    this.name = 'HavitV323Error';
    this.code = code;
  }
}

export type HavitV323ReadKind = 'identity' | 'parameters' | 'profile' | 'report-rate' | 'dpi' | 'keys';
export type HavitV323Bytes = Uint8Array | DataView;
export type HavitV323ReportLayout = Readonly<{
  reportId: number;
  reportCount: 64;
  format: 'payload-only' | 'prefixed-report';
}>;

const COMMANDS = Object.freeze({ identity: 0x8f, parameters: 0x9f, profile: 0x82,
  'report-rate': 0x88, dpi: 0x90, keys: 0x81 });
const RATES: Readonly<Record<number, number>> = Object.freeze({
  1: 1000, 2: 500, 4: 250, 8: 125, 129: 8000, 130: 4000, 132: 2000,
});

export function havitV323Integer(value: unknown, max: number, code: string): asserts value is number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > max)
    throw new HavitV323Error(code);
}

function bytes(value: HavitV323Bytes): Uint8Array {
  if (!(value instanceof Uint8Array) && !(value instanceof DataView))
    throw new HavitV323Error('INVALID_BYTES');
  return Uint8Array.from(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
}

function image(value: HavitV323Bytes): Uint8Array {
  const result = bytes(value);
  if (result.length !== 64) throw new HavitV323Error('WRONG_LENGTH');
  return result;
}

export function havitV323Equal(left: Uint8Array, right: Uint8Array): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

export function normalizeHavitV323Report(value: HavitV323Bytes, layout: HavitV323ReportLayout): Uint8Array {
  havitV323Integer(layout.reportId, 255, 'WRONG_REPORT_ID');
  if (layout.reportCount !== 64) throw new HavitV323Error('WRONG_REPORT_COUNT');
  const raw = bytes(value);
  if (layout.format === 'payload-only') {
    if (raw.length !== 64) throw new HavitV323Error('WRONG_LENGTH');
    return raw;
  }
  if (layout.format !== 'prefixed-report') throw new HavitV323Error('WRONG_REPORT_FORMAT');
  if (raw.length !== 65) throw new HavitV323Error('WRONG_LENGTH');
  if (raw[0] !== layout.reportId) throw new HavitV323Error('WRONG_REPORT_ID');
  return raw.slice(1);
}

export function havitV323Command(kind: HavitV323ReadKind): number {
  if (!Object.prototype.hasOwnProperty.call(COMMANDS, kind)) throw new HavitV323Error('UNSUPPORTED_READ');
  return COMMANDS[kind];
}

export function buildHavitV323Read(kind: HavitV323ReadKind, profile?: number): Uint8Array {
  const command = havitV323Command(kind);
  const profiled = kind === 'dpi' || kind === 'keys';
  if (profiled) havitV323Integer(profile, 7, 'INVALID_PROFILE');
  else if (profile !== undefined) throw new HavitV323Error('UNEXPECTED_PROFILE');
  const result = new Uint8Array(64);
  result[0] = command;
  if (profiled) result[1] = profile!;
  if (kind === 'keys') result[2] = 1;
  result[7] = 255 - (result.slice(0, 7).reduce((sum, value) => sum + value, 0) & 255);
  return result;
}

export function decodeHavitV323Rate(value: number): Readonly<{ raw: number; hz: number | null }> {
  havitV323Integer(value, 255, 'INVALID_RATE_BYTE');
  return Object.freeze({ raw: value, hz: RATES[value] ?? null });
}

export function decodeHavitV323Identity(value: HavitV323Bytes) {
  const raw = image(value);
  if (raw[0] !== 0x8f) throw new HavitV323Error('WRONG_IDENTITY_COMMAND');
  const view = new DataView(raw.buffer);
  const internalId = view.getUint32(1, true);
  if (internalId === 0xffffffff) throw new HavitV323Error('UNAVAILABLE_IDENTITY');
  const firmwareRaw = view.getUint16(5, true);
  return { raw, internalId, firmwareRaw, firmwareAvailable: firmwareRaw !== 0,
    firmwareCompatibility: 'unverified' as const };
}

export function decodeHavitV323Parameters(value: HavitV323Bytes) {
  const raw = image(value);
  const view = new DataView(raw.buffer);
  const flag = (offset: number) => ({ raw: raw[offset], enabled: raw[offset] === 0 ? false : raw[offset] === 1 ? true : null });
  return { raw, profile: raw[8], debounceRaw: raw[9], scrollUpTimeRaw: raw[10],
    sleep24GRaw: view.getUint16(11, true), sleepBluetoothRaw: view.getUint16(13, true),
    currentReportRate: decodeHavitV323Rate(raw[15]), silentHeightRaw: raw[16],
    lineRepair: flag(17), waveRepair: flag(18), motionSync: flag(19),
    profileReportRates: Array.from({ length: 8 }, (_, index) => decodeHavitV323Rate(raw[20 + index])),
    fps20000: flag(28), keyLowLatencyRaw: raw[40] };
}

export function decodeHavitV323Dpi(value: HavitV323Bytes) {
  const raw = image(value);
  const view = new DataView(raw.buffer);
  return { raw, currentIndexRaw: raw[2], headerProfileByte: raw[1], headerCountByte: raw[3],
    units: 'unqualified-raw-values' as const,
    slots: Array.from({ length: 8 }, (_, index) => ({
      xRaw: view.getUint16(8 + index * 2, true), yRaw: view.getUint16(24 + index * 2, true),
      rgb: raw[40 + index * 3] * 65536 + raw[41 + index * 3] * 256 + raw[42 + index * 3],
    })) };
}

export function decodeHavitV323Keys(value: HavitV323Bytes) {
  const raw = image(value);
  return { raw, semantics: 'opaque-four-byte-records' as const,
    records: Array.from({ length: 16 }, (_, index) => raw.slice(index * 4, index * 4 + 4)) };
}

export function decodeHavitV323Profile(value: HavitV323Bytes) {
  const raw = image(value);
  return { raw, profile: raw[1] };
}

export function decodeHavitV323ReportRate(value: HavitV323Bytes) {
  const raw = image(value);
  return { raw, value: decodeHavitV323Rate(raw[1]) };
}
