/**
 * Experimental, wired Prime Mini 1038:184d only. Original GG 118 host
 * prime_mini.scm and firmware 1.0.11 (SHA-256 e3f1a3e698cbfebc9854391c01ec945d496d2564cda299722279237dcff1eb2b).
 * See docs/reverse-engineering/steelseries-firmware-mining-20261014.md.
 * Native dispatcher 0x6040 emits opcode + handler data in a 64-byte report;
 * USB descriptor 0x8074 has no report IDs. The vendor HIDIO 65 includes the
 * host API's report-ID-zero placeholder. All bytes here EXCLUDE that placeholder.
 * No hardware acceptance or cross-model compatibility is claimed.
 */
export const PRIME_MINI_REPORT_ID = 0;
export const PRIME_MINI = Object.freeze({
  vendorId: 0x1038,
  productId: 0x184d,
  model: 'SteelSeries Prime Mini',
  firmware: '1.0.11 +b30061bc',
  reportBytes: 64,
  source: 'https://engine.steelseriescdn.com/SteelSeriesGG118.0.0Setup.exe',
});
export const PRIME_MINI_PAYLOAD_BYTES = 64;
export const PRIME_MINI_DPI_MIN = 50;
export const PRIME_MINI_DPI_MAX = 18000;
export const PRIME_MINI_DPI_STEP = 50;
export const PRIME_MINI_STAGE_COUNT = 5;
export const PRIME_MINI_POLLING_RATES = Object.freeze([125, 250, 500, 1000] as const);
export const PRIME_MINI_READ_COMMAND = Object.freeze({ buttons: 0xaa, polling: 0xab, dpi: 0xad, active: 0xae, firmware: 0x90 });
export const PRIME_MINI_BUTTON_ACTIONS = Object.freeze([
  { id: 'left', code: 1, label: { zh: '左键', en: 'Left click' } },
  { id: 'right', code: 2, label: { zh: '右键', en: 'Right click' } },
  { id: 'middle', code: 3, label: { zh: '中键', en: 'Middle click' } },
  { id: 'button4', code: 4, label: { zh: '后退', en: 'Back' } },
  { id: 'button5', code: 5, label: { zh: '前进', en: 'Forward' } },
] as const);
export type PrimeMiniReadKind = keyof typeof PRIME_MINI_READ_COMMAND;
export type PrimeMiniBytes = Uint8Array | DataView;
export type PrimeMiniPollingRate = 125 | 250 | 500 | 1000;
export interface PrimeMiniDpiTable {
  count: number;
  active: number;
  units: number[];
}
export interface PrimeMiniDpiSnapshot extends PrimeMiniDpiTable {
  frame: Uint8Array;
  /** Unknown/zero raw units remain readable and are never invented as DPI. */
  dpi: (number | null)[];
}
export class PrimeMiniCodecError extends Error {}

const RATE_CODES = new Map<number, PrimeMiniPollingRate>([[1, 1000], [2, 500], [3, 250], [4, 125]]);

function integer(value: number, min: number, max: number, name: string): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new PrimeMiniCodecError(`${name} must be an integer in ${min}..${max}`);
  }
}

export function copyPrimeMiniBytes(data: PrimeMiniBytes): Uint8Array {
  if (!(data instanceof Uint8Array) && !(data instanceof DataView)) throw new PrimeMiniCodecError('Expected a byte view');
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice();
}

function frame(data: PrimeMiniBytes): Uint8Array {
  const bytes = copyPrimeMiniBytes(data);
  if (bytes.length !== PRIME_MINI_PAYLOAD_BYTES) throw new PrimeMiniCodecError('Prime Mini payload must contain exactly 64 bytes excluding report ID');
  return bytes;
}

function packet(prefix: readonly number[]): Uint8Array {
  const bytes = new Uint8Array(PRIME_MINI_PAYLOAD_BYTES);
  bytes.set(prefix);
  return bytes;
}

function table(value: PrimeMiniDpiTable): void {
  if (!value || typeof value !== 'object') throw new PrimeMiniCodecError('Expected a complete DPI table');
  integer(value.count, 1, PRIME_MINI_STAGE_COUNT, 'DPI stage count');
  integer(value.active, 0, value.count - 1, 'Active DPI stage');
  if (!Array.isArray(value.units) || value.units.length !== PRIME_MINI_STAGE_COUNT) throw new PrimeMiniCodecError('All five raw DPI slots are required');
  for (let index = 0; index < PRIME_MINI_STAGE_COUNT; index++) integer(value.units[index], 0, 0xffff, 'Raw DPI units');
}

export function primeMiniRead(kind: PrimeMiniReadKind): Uint8Array {
  if (!Object.hasOwn(PRIME_MINI_READ_COMMAND, kind)) throw new PrimeMiniCodecError('Unknown Prime Mini GET');
  return packet(kind === 'firmware' ? [0x90, 1] : [PRIME_MINI_READ_COMMAND[kind]]);
}

export function primeMiniReply(data: PrimeMiniBytes, kind: PrimeMiniReadKind): Uint8Array {
  const bytes = frame(data), request = primeMiniRead(kind);
  if (bytes[0] !== request[0]) throw new PrimeMiniCodecError(`Mismatched Prime Mini ${kind} GET reply`);
  const used = kind === 'dpi' ? 13 : kind === 'buttons' ? 41 : kind === 'firmware' ? undefined : 2;
  if (used !== undefined && bytes.subarray(used).some(value => value !== 0)) throw new PrimeMiniCodecError(`Unexpected Prime Mini ${kind} GET padding`);
  return bytes;
}

/** Native 0x5cfc returns count, active, then all five uint16 LE slots. */
export function primeMiniDecodeDpi(data: PrimeMiniBytes): PrimeMiniDpiSnapshot {
  const bytes = primeMiniReply(data, 'dpi');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const result = { frame: bytes, count: bytes[1], active: bytes[2], units: Array.from({ length: PRIME_MINI_STAGE_COUNT }, (_, index) => view.getUint16(3 + index * 2, true)) };
  table(result);
  return { ...result, dpi: result.units.map(units => units >= 1 && units <= 360 ? units * PRIME_MINI_DPI_STEP : null) };
}

export function primeMiniDecodePolling(data: PrimeMiniBytes): { frame: Uint8Array; selector: number; hz: PrimeMiniPollingRate | null } {
  const bytes = primeMiniReply(data, 'polling');
  return { frame: bytes, selector: bytes[1], hz: RATE_CODES.get(bytes[1]) ?? null };
}

export function primeMiniDecodeActive(data: PrimeMiniBytes): { frame: Uint8Array; active: number } {
  const bytes = primeMiniReply(data, 'active');
  integer(bytes[1], 0, PRIME_MINI_STAGE_COUNT - 1, 'Active DPI stage');
  return { frame: bytes, active: bytes[1] };
}

/** Native 0x5f84: 90 00 copies six ASCII bytes; 90 01 includes the build hash. */
export function primeMiniDecodeFirmware(data: PrimeMiniBytes): string {
  const raw = primeMiniReply(data, 'firmware').slice(1);
  const nul = raw.indexOf(0);
  if (nul === -1 || raw.subarray(nul).some(value => value !== 0)) throw new PrimeMiniCodecError('Invalid Prime Mini firmware padding');
  const bytes = raw.slice(0, nul);
  if (!bytes.every(value => value >= 0x20 && value <= 0x7e)) throw new PrimeMiniCodecError('Invalid Prime Mini firmware ASCII');
  const value = String.fromCharCode(...bytes);
  if (!/^\d+\.\d+\.\d+(?: \+[a-f0-9]{8})?$/.test(value)) throw new PrimeMiniCodecError('Invalid Prime Mini firmware version');
  return value;
}

/**
 * Low-level complete raw table serialization. Units outside the host's advertised
 * 1..360 range may ONLY be carried forward from a GET, never offered as targets.
 * Native 0x5ebc copies all ten bytes, including disabled slots; no defaults.
 */
export function primeMiniEncodeDpi(value: PrimeMiniDpiTable): Uint8Array {
  table(value);
  const bytes = packet([0x2d, value.count, value.active]);
  const view = new DataView(bytes.buffer);
  value.units.forEach((units, index) => view.setUint16(3 + index * 2, units, true));
  return bytes;
}

/** Edit an enabled slot after a live whole-table GET; indices are zero based. */
export function primeMiniEditDpi(data: PrimeMiniBytes, index: number, dpi: number): Uint8Array {
  const value = primeMiniDecodeDpi(data);
  integer(index, 0, value.count - 1, 'DPI stage');
  integer(dpi, PRIME_MINI_DPI_MIN, PRIME_MINI_DPI_MAX, 'DPI');
  if (dpi % PRIME_MINI_DPI_STEP !== 0) throw new PrimeMiniCodecError('DPI must use 50 DPI steps');
  value.units[index] = dpi / PRIME_MINI_DPI_STEP;
  return primeMiniEncodeDpi(value);
}

/** Preserve current active index and every disabled raw slot, including unknowns. */
export function primeMiniEditDpiTable(data: PrimeMiniBytes, stages: { x: number; y: number }[]): Uint8Array {
  const value = primeMiniDecodeDpi(data);
  if (!Array.isArray(stages)) throw new PrimeMiniCodecError('Expected a DPI stage array');
  integer(stages.length, 1, PRIME_MINI_STAGE_COUNT, 'DPI stage count');
  if (value.active >= stages.length) throw new PrimeMiniCodecError('Current active DPI stage must remain enabled');
  for (let index = 0; index < stages.length; index++) {
    const stage = stages[index];
    if (!stage || typeof stage !== 'object' || Array.isArray(stage)) throw new PrimeMiniCodecError('Prime Mini requires linked DPI axes');
    const x = stage.x, y = stage.y;
    if (x !== y) throw new PrimeMiniCodecError('Prime Mini requires linked DPI axes');
    integer(x, PRIME_MINI_DPI_MIN, PRIME_MINI_DPI_MAX, 'DPI');
    if (x % PRIME_MINI_DPI_STEP !== 0) throw new PrimeMiniCodecError('DPI must use 50 DPI steps');
    value.units[index] = x / PRIME_MINI_DPI_STEP;
  }
  value.count = stages.length;
  return primeMiniEncodeDpi(value);
}

/** AA/2A native callbacks copy six physical and two wheel records, five bytes each. */
export function primeMiniDecodeButtons(data: PrimeMiniBytes): { frame: Uint8Array; records: Uint8Array[] } {
  const bytes = primeMiniReply(data, 'buttons');
  return { frame: bytes, records: Array.from({ length: 8 }, (_, index) => bytes.slice(1 + index * 5, 6 + index * 5)) };
}

export function primeMiniEditButton(data: PrimeMiniBytes, button: number, actionId: string): Uint8Array {
  const value = primeMiniDecodeButtons(data);
  integer(button, 1, 5, 'Editable physical button');
  const action = PRIME_MINI_BUTTON_ACTIONS.find(item => item.id === actionId);
  if (!action) throw new PrimeMiniCodecError('Unsupported Prime Mini button action');
  // Native 0x63ee reads only the opcode for mouse functions 1..8. Parameters
  // belong to other actions and must not be reset when editing this opcode.
  const bytes = value.frame.slice(); bytes[0] = 0x2a; bytes[1 + (button - 1) * 5] = action.code;
  if (![0, 1, 2, 3, 4].some(index => bytes[1 + index * 5] === 1)) throw new PrimeMiniCodecError('Keep at least one editable physical left-click binding');
  return bytes;
}

export function primeMiniEncodePolling(hz: number): Uint8Array {
  const selector = [...RATE_CODES].find(([, rate]) => rate === hz)?.[0];
  if (selector === undefined) throw new PrimeMiniCodecError('Polling rate must be 125, 250, 500, or 1000 Hz');
  return packet([0x2b, selector]);
}

export function primeMiniEncodeActive(index: number, count: number): Uint8Array {
  integer(count, 1, PRIME_MINI_STAGE_COUNT, 'DPI stage count');
  integer(index, 0, count - 1, 'Active DPI stage');
  return packet([0x2e, index]);
}

/** Only this wave's source-backed opcodes can be constructed. No firmware updates. */
export function primeMiniCommand(command: number, ...parameters: number[]): Uint8Array {
  integer(command, 0, 255, 'Command');
  if (parameters.length > PRIME_MINI_PAYLOAD_BYTES - 1) throw new PrimeMiniCodecError('Too many command bytes');
  for (const value of parameters) integer(value, 0, 255, 'Command argument');
  return primeMiniValidateRequest(packet([command, ...parameters]));
}

/** Independent native AC read cross-checks both disabled flag and stored units. */
export function primeMiniVerifySlot(data: PrimeMiniBytes, value: PrimeMiniDpiTable, index: number): void {
  table(value);
  integer(index, 0, PRIME_MINI_STAGE_COUNT - 1, 'DPI slot');
  const bytes = frame(data);
  const units = bytes[2] | (bytes[3] << 8);
  if (bytes[0] !== 0xac || bytes[1] !== Number(index < value.count) || units !== value.units[index]
    || bytes.subarray(4).some(byte => byte !== 0)) throw new PrimeMiniCodecError('Prime Mini independent DPI slot readback mismatch');
}

/** Structural framing only: unknown stored DPI units can be preserved unchanged. */
export function primeMiniValidateRequest(data: PrimeMiniBytes): Uint8Array {
  const bytes = frame(data);
  let used: number;
  if (bytes[0] === 0x90) {
    integer(bytes[1], 0, 1, 'Firmware hash selector');
    used = 2;
  } else if (Object.values(PRIME_MINI_READ_COMMAND).some(command => command === bytes[0]) || bytes[0] === 0x11) {
    used = 1;
  } else if (bytes[0] === 0xac) {
    integer(bytes[1], 0, PRIME_MINI_STAGE_COUNT - 1, 'DPI slot');
    used = 2;
  } else if (bytes[0] === 0x2b) {
    if (!RATE_CODES.has(bytes[1])) throw new PrimeMiniCodecError('Invalid polling selector');
    used = 2;
  } else if (bytes[0] === 0x2e) {
    integer(bytes[1], 0, PRIME_MINI_STAGE_COUNT - 1, 'Active DPI stage');
    used = 2;
  } else if (bytes[0] === 0x2a) {
    used = 41;
  } else if (bytes[0] === 0x2d) {
    const reply = bytes.slice(); reply[0] = PRIME_MINI_READ_COMMAND.dpi;
    primeMiniDecodeDpi(reply);
    used = 13;
  } else {
    throw new PrimeMiniCodecError('Unsupported Prime Mini request');
  }
  if (bytes.subarray(used).some(value => value !== 0)) throw new PrimeMiniCodecError('Unexpected Prime Mini request padding');
  return bytes;
}

/** Generic success-shaped reply is insufficient; every SET also needs a GET. */
export function primeMiniAcknowledgement(data: PrimeMiniBytes, request: PrimeMiniBytes): void {
  const command = primeMiniValidateRequest(request)[0];
  if (![0x2a, 0x2b, 0x2d, 0x2e, 0x11].includes(command)) throw new PrimeMiniCodecError('Expected a supported SET request');
  const bytes = frame(data);
  if (bytes[0] !== command || bytes.subarray(1).some(value => value !== 0)) throw new PrimeMiniCodecError('Mismatched or unsuccessful Prime Mini SET reply');
}
