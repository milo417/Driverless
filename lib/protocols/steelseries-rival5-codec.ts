/**
 * Experimental wired Rival 5 1038:183c, original GG118 firmware 1.0.16
 * +344d4866 only. Native dispatcher 0x08007824: 64-byte unnumbered
 * Output/Input reports; normal control is USB interface 0, usage ffc0/1.
 * Host HIDIO 65 includes the report-ID-zero placeholder, excluded here.
 * Evidence: docs/reverse-engineering/steelseries-rival5-20261021.md.
 * No hardware acceptance or cross-model compatibility is claimed.
 */
export const RIVAL5_REPORT_ID = 0;
export const RIVAL5 = Object.freeze({
  vendorId: 0x1038,
  productId: 0x183c,
  model: 'SteelSeries Rival 5',
  firmware: '1.0.16 +344d4866',
  reportBytes: 64,
  source: 'https://engine.steelseriescdn.com/SteelSeriesGG118.0.0Setup.exe',
});
export const RIVAL5_PAYLOAD_BYTES = 64;
export const RIVAL5_DPI_MIN = 100;
export const RIVAL5_DPI_MAX = 18000;
export const RIVAL5_DPI_STEP = 100;
export const RIVAL5_STAGE_COUNT = 5;
export const RIVAL5_POLLING_RATES = Object.freeze([125, 250, 500, 1000] as const);
export const RIVAL5_READ_COMMAND = Object.freeze({ buttons: 0xaa, polling: 0xab, dpi: 0xad, active: 0xae, firmware: 0x90 });
export const RIVAL5_BUTTON_ACTIONS = Object.freeze(([
  { id: 'left', code: 1, label: { zh: '左键', en: 'Left click' } },
  { id: 'right', code: 2, label: { zh: '右键', en: 'Right click' } },
  { id: 'middle', code: 3, label: { zh: '中键', en: 'Middle click' } },
  { id: 'button4', code: 4, label: { zh: '鼠标按钮 4', en: 'Mouse button 4' } },
  { id: 'button5', code: 5, label: { zh: '鼠标按钮 5', en: 'Mouse button 5' } },
] as const).map(action => Object.freeze({ ...action, label: Object.freeze({ ...action.label }) })));
export type Rival5ReadKind = keyof typeof RIVAL5_READ_COMMAND;
export type Rival5Bytes = Uint8Array | DataView;
export type Rival5PollingRate = 125 | 250 | 500 | 1000;
export interface Rival5DpiTable {
  count: number;
  active: number;
  codes: number[];
}
export interface Rival5DpiSnapshot extends Rival5DpiTable {
  frame: Uint8Array;
  /** Unknown raw codes remain readable and are never invented as DPI. */
  dpi: (number | null)[];
}
export class Rival5CodecError extends Error {}

// All 180 mappings re-derived from the ORIGINAL rival-5.scm case table.
// Index n denotes (n+1)*100 DPI. Do not reuse another model's sensor table.
const DPI_CODES = Object.freeze([
  0x00, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x0e, 0x10, 0x11,
  0x12, 0x13, 0x14, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x1b, 0x1d, 0x1e, 0x1f, 0x20, 0x21, 0x23,
  0x25, 0x26, 0x27, 0x28, 0x29, 0x2a, 0x2c, 0x2d, 0x2e, 0x2f, 0x30, 0x32, 0x33, 0x34, 0x35,
  0x36, 0x38, 0x39, 0x3a, 0x3b, 0x3c, 0x3e, 0x3f, 0x40, 0x41, 0x42, 0x44, 0x45, 0x46, 0x47,
  0x48, 0x4a, 0x4b, 0x4c, 0x4d, 0x4e, 0x50, 0x51, 0x52, 0x53, 0x54, 0x56, 0x57, 0x58, 0x59,
  0x5a, 0x5c, 0x5d, 0x5e, 0x5f, 0x60, 0x62, 0x63, 0x64, 0x65, 0x66, 0x68, 0x69, 0x6a, 0x6b,
  0x6c, 0x6e, 0x6f, 0x70, 0x71, 0x72, 0x74, 0x75, 0x76, 0x77, 0x78, 0x7a, 0x7b, 0x7c, 0x7d,
  0x7e, 0x80, 0x81, 0x82, 0x83, 0x84, 0x86, 0x87, 0x88, 0x89, 0x8a, 0x8c, 0x8d, 0x8e, 0x8f,
  0x90, 0x92, 0x93, 0x94, 0x95, 0x96, 0x98, 0x99, 0x9a, 0x9b, 0x9c, 0x9e, 0x9f, 0xa0, 0xa1,
  0xa2, 0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xaa, 0xab, 0xac, 0xad, 0xae, 0xb0, 0xb1, 0xb2, 0xb3,
  0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xbb, 0xbc, 0xbd, 0xbf, 0xc0, 0xc2, 0xc3, 0xc4,
  0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcc, 0xcd, 0xcf, 0xd0, 0xd1, 0xd2, 0xd3, 0xd5, 0xd6,
]);
const RATE_CODES = new Map<number, Rival5PollingRate>([[1, 1000], [2, 500], [3, 250], [4, 125]]);

function integer(value: number, min: number, max: number, name: string): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Rival5CodecError(`${name} must be an integer in ${min}..${max}`);
  }
}

export function copyRival5Bytes(data: Rival5Bytes): Uint8Array {
  if (!(data instanceof Uint8Array) && !(data instanceof DataView)) throw new Rival5CodecError('Expected a byte view');
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice();
}

function frame(data: Rival5Bytes): Uint8Array {
  const bytes = copyRival5Bytes(data);
  if (bytes.length !== RIVAL5_PAYLOAD_BYTES) throw new Rival5CodecError('Rival 5 payload must contain exactly 64 bytes excluding report ID');
  return bytes;
}

function packet(prefix: readonly number[]): Uint8Array {
  const bytes = new Uint8Array(RIVAL5_PAYLOAD_BYTES);
  bytes.set(prefix);
  return bytes;
}

function table(value: Rival5DpiTable): void {
  if (!value || typeof value !== 'object') throw new Rival5CodecError('Expected a complete DPI table');
  integer(value.count, 1, RIVAL5_STAGE_COUNT, 'DPI stage count');
  integer(value.active, 0, value.count - 1, 'Active DPI stage');
  if (!Array.isArray(value.codes) || value.codes.length !== RIVAL5_STAGE_COUNT) throw new Rival5CodecError('All five raw DPI slots are required');
  for (let index = 0; index < RIVAL5_STAGE_COUNT; index++) integer(value.codes[index], 0, 0xff, 'Raw DPI code');
}

export function rival5Read(kind: Rival5ReadKind): Uint8Array {
  if (!Object.hasOwn(RIVAL5_READ_COMMAND, kind)) throw new Rival5CodecError('Unknown Rival 5 GET');
  return packet([RIVAL5_READ_COMMAND[kind]]);
}

export function rival5Reply(data: Rival5Bytes, kind: Rival5ReadKind): Uint8Array {
  const bytes = frame(data), request = rival5Read(kind);
  if (bytes[0] !== request[0]) throw new Rival5CodecError(`Mismatched Rival 5 ${kind} GET reply`);
  const used = kind === 'buttons' ? 56 : kind === 'dpi' ? 8 : kind === 'firmware' ? undefined : 2;
  if (used !== undefined && bytes.subarray(used).some(value => value !== 0)) throw new Rival5CodecError(`Unexpected Rival 5 ${kind} GET padding`);
  return bytes;
}

/** Own native 0x0800729c copies nine physical records (45B) and two wheel records (10B). */
export function rival5DecodeButtons(data: Rival5Bytes): { frame: Uint8Array; records: Uint8Array[] } {
  const bytes = rival5Reply(data, 'buttons');
  return { frame: bytes, records: Array.from({ length: 11 }, (_, index) => bytes.slice(1 + index * 5, 6 + index * 5)) };
}

/** Edit only a source-numbered B1..B5 function byte; preserve all 54 other observed bytes. */
export function rival5EditButton(data: Rival5Bytes, button: number, actionId: string): Uint8Array {
  const value = rival5DecodeButtons(data);
  integer(button, 1, 5, 'Editable physical button');
  const action = RIVAL5_BUTTON_ACTIONS.find(item => item.id === actionId);
  if (!action) throw new Rival5CodecError('Unsupported Rival 5 button action');
  const offset = 1 + (button - 1) * 5, current = value.frame[offset];
  integer(current, 1, 5, 'Current basic mouse action');
  if (action.code !== current && action.code !== 1 && !value.records.slice(0, 5).some((record, index) => index !== button - 1 && record[0] === 1)) {
    throw new Rival5CodecError('Keep at least one editable physical primary mouse button');
  }
  const bytes = value.frame.slice(); bytes[0] = 0x2a; bytes[offset] = action.code;
  return bytes;
}

/** Native 0x08007344 returns count, active, then all five sensor-code bytes. */
export function rival5DecodeDpi(data: Rival5Bytes): Rival5DpiSnapshot {
  const bytes = rival5Reply(data, 'dpi');
  const result = { frame: bytes, count: bytes[1], active: bytes[2], codes: Array.from(bytes.slice(3, 8)) };
  table(result);
  return { ...result, dpi: result.codes.map(code => { const index = DPI_CODES.indexOf(code); return index === -1 ? null : (index + 1) * RIVAL5_DPI_STEP; }) };
}

export function rival5DecodePolling(data: Rival5Bytes): { frame: Uint8Array; selector: number; hz: Rival5PollingRate | null } {
  const bytes = rival5Reply(data, 'polling');
  return { frame: bytes, selector: bytes[1], hz: RATE_CODES.get(bytes[1]) ?? null };
}

export function rival5DecodeActive(data: Rival5Bytes): { frame: Uint8Array; active: number } {
  const bytes = rival5Reply(data, 'active');
  integer(bytes[1], 0, RIVAL5_STAGE_COUNT - 1, 'Active DPI stage');
  return { frame: bytes, active: bytes[1] };
}

/** Native 0x0800779c always copies the ASCII version and build suffix. */
export function rival5DecodeFirmware(data: Rival5Bytes): string {
  const raw = rival5Reply(data, 'firmware').slice(1);
  const nul = raw.indexOf(0);
  if (nul === -1 || raw.subarray(nul).some(value => value !== 0)) throw new Rival5CodecError('Invalid Rival 5 firmware padding');
  const bytes = raw.slice(0, nul);
  if (!bytes.every(value => value >= 0x20 && value <= 0x7e)) throw new Rival5CodecError('Invalid Rival 5 firmware ASCII');
  const value = String.fromCharCode(...bytes);
  if (!/^\d+\.\d+\.\d+(?: \+[a-f0-9]{8})?$/.test(value)) throw new Rival5CodecError('Invalid Rival 5 firmware version');
  return value;
}

/** Complete raw serialization. Unknown codes may only be carried from a GET.
 * Native 0x080076c4 copies ALL five bytes, including disabled slots. */
export function rival5EncodeDpi(value: Rival5DpiTable): Uint8Array {
  table(value);
  const bytes = packet([0x2d, value.count, value.active]);
  bytes.set(value.codes, 3);
  return bytes;
}

/** Edit an enabled slot after a live whole-table GET; indices are zero based. */
export function rival5EditDpi(data: Rival5Bytes, index: number, dpi: number): Uint8Array {
  const value = rival5DecodeDpi(data);
  integer(index, 0, value.count - 1, 'DPI stage');
  integer(dpi, RIVAL5_DPI_MIN, RIVAL5_DPI_MAX, 'DPI');
  if (dpi % RIVAL5_DPI_STEP !== 0) throw new Rival5CodecError('DPI must use 100 DPI steps');
  value.codes[index] = DPI_CODES[dpi / RIVAL5_DPI_STEP - 1];
  return rival5EncodeDpi(value);
}

/** Explicit linked stages replace enabled values; disabled codes and active index survive. */
export function rival5EditDpiTable(data: Rival5Bytes, stages: readonly { x: number; y: number }[]): Uint8Array {
  const value = rival5DecodeDpi(data);
  if (!Array.isArray(stages) || stages.length < 1 || stages.length > 5 || value.active >= stages.length) {
    throw new Rival5CodecError('DPI table must contain one to five stages and retain the active stage');
  }
  for (let index = 0; index < stages.length; index++) {
    const row = stages[index];
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Rival5CodecError('Each DPI stage requires linked X/Y axes');
    const x = row.x, y = row.y;
    if (x !== y) throw new Rival5CodecError('Each DPI stage requires linked X/Y axes');
    integer(x, RIVAL5_DPI_MIN, RIVAL5_DPI_MAX, 'DPI');
    if (x % RIVAL5_DPI_STEP !== 0) throw new Rival5CodecError('DPI must use 100 DPI steps');
    value.codes[index] = DPI_CODES[x / RIVAL5_DPI_STEP - 1];
  }
  value.count = stages.length;
  return rival5EncodeDpi(value);
}

export function rival5EncodePolling(hz: number): Uint8Array {
  const selector = [...RATE_CODES].find(([, rate]) => rate === hz)?.[0];
  if (selector === undefined) throw new Rival5CodecError('Polling rate must be 125, 250, 500, or 1000 Hz');
  return packet([0x2b, selector]);
}

export function rival5EncodeActive(index: number, count: number): Uint8Array {
  integer(count, 1, RIVAL5_STAGE_COUNT, 'DPI stage count');
  integer(index, 0, count - 1, 'Active DPI stage');
  return packet([0x2e, index]);
}

/** Only this wave's source-backed opcodes can be constructed. No firmware updates. */
export function rival5Command(command: number, ...parameters: number[]): Uint8Array {
  integer(command, 0, 255, 'Command');
  if (parameters.length > RIVAL5_PAYLOAD_BYTES - 1) throw new Rival5CodecError('Too many command bytes');
  for (const value of parameters) integer(value, 0, 255, 'Command argument');
  return rival5ValidateRequest(packet([command, ...parameters]));
}

/** Independent native AC read cross-checks both disabled flag and stored codes. */
export function rival5VerifySlot(data: Rival5Bytes, value: Rival5DpiTable, index: number): void {
  table(value);
  integer(index, 0, RIVAL5_STAGE_COUNT - 1, 'DPI slot');
  const bytes = frame(data);
  const code = bytes[2];
  if (bytes[0] !== 0xac || bytes[1] !== Number(index < value.count) || code !== value.codes[index]
    || bytes.subarray(3).some(byte => byte !== 0)) throw new Rival5CodecError('Rival 5 independent DPI slot readback mismatch');
}

/** Structural framing only: unknown stored DPI codes can be preserved unchanged. */
export function rival5ValidateRequest(data: Rival5Bytes): Uint8Array {
  const bytes = frame(data);
  let used: number;
  if (Object.values(RIVAL5_READ_COMMAND).some(command => command === bytes[0]) || bytes[0] === 0x11) {
    used = 1;
  } else if (bytes[0] === 0xac) {
    integer(bytes[1], 0, RIVAL5_STAGE_COUNT - 1, 'DPI slot');
    used = 2;
  } else if (bytes[0] === 0x2b) {
    if (!RATE_CODES.has(bytes[1])) throw new Rival5CodecError('Invalid polling selector');
    used = 2;
  } else if (bytes[0] === 0x2e) {
    integer(bytes[1], 0, RIVAL5_STAGE_COUNT - 1, 'Active DPI stage');
    used = 2;
  } else if (bytes[0] === 0x2a) {
    used = 56;
  } else if (bytes[0] === 0x2d) {
    const reply = bytes.slice(); reply[0] = RIVAL5_READ_COMMAND.dpi;
    rival5DecodeDpi(reply);
    used = 8;
  } else {
    throw new Rival5CodecError('Unsupported Rival 5 request');
  }
  if (bytes.subarray(used).some(value => value !== 0)) throw new Rival5CodecError('Unexpected Rival 5 request padding');
  return bytes;
}

/** Generic success-shaped reply is insufficient; every SET also needs a GET. */
export function rival5Acknowledgement(data: Rival5Bytes, request: Rival5Bytes): void {
  const command = rival5ValidateRequest(request)[0];
  if (![0x2a, 0x2b, 0x2d, 0x2e, 0x11].includes(command)) throw new Rival5CodecError('Expected a supported SET request');
  const bytes = frame(data);
  if (bytes[0] !== command || bytes.subarray(1).some(value => value !== 0)) throw new Rival5CodecError('Mismatched or unsuccessful Rival 5 SET reply');
}
