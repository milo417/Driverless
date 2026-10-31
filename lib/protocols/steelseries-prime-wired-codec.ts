/** Original GG118 wired Prime 1038:182e, firmware 1.0.15+4244c08 only.
 * Static native contract: docs/reverse-engineering/steelseries-prime-wired-20261021.md.
 * USB report zero is unnumbered: all payloads exclude the host API placeholder.
 * Unlike Prime Mini, normal Prime replies DO NOT echo the command. No hardware capture.
 */
export const PRIME_WIRED = Object.freeze({ vendorId: 0x1038, productId: 0x182e, model: 'SteelSeries Prime', firmware: '1.0.15+4244c08', reportBytes: 64, source: 'https://engine.steelseriescdn.com/SteelSeriesGG118.0.0Setup.exe' });
export const PRIME_WIRED_REPORT_ID = 0;
export const PRIME_WIRED_POLLING_RATES = Object.freeze([125, 250, 500, 1000] as const);
export const PRIME_WIRED_READ_COMMAND = Object.freeze({ polling: 0xdd, dpi: 0xe1, active: 0xe6, firmware: 0x90 });
export type PrimeWiredReadKind = keyof typeof PRIME_WIRED_READ_COMMAND;
export type PrimeWiredBytes = Uint8Array | DataView;
export interface PrimeWiredDpiTable { count: number; active: number; units: number[] }
export interface PrimeWiredDpiSnapshot extends PrimeWiredDpiTable { frame: Uint8Array; dpi: (number | null)[] }
export class PrimeWiredCodecError extends Error {}
const RATES = new Map<number, 125 | 250 | 500 | 1000>([[1, 1000], [2, 500], [3, 250], [4, 125]]);
function integer(value: number, min: number, max: number, name: string): void {
  if (!Number.isInteger(value) || value < min || value > max) throw new PrimeWiredCodecError(`${name} must be an integer in ${min}..${max}`);
}
export function copyPrimeWiredBytes(data: PrimeWiredBytes): Uint8Array {
  if (!(data instanceof Uint8Array) && !(data instanceof DataView)) throw new PrimeWiredCodecError('Expected a byte view');
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice();
}
function frame(data: PrimeWiredBytes, used?: number): Uint8Array {
  const bytes = copyPrimeWiredBytes(data);
  if (bytes.length !== 64) throw new PrimeWiredCodecError('Prime requires exactly 64 payload bytes excluding report ID');
  if (used !== undefined && bytes.subarray(used).some(value => value !== 0)) throw new PrimeWiredCodecError('Unexpected Prime reply padding');
  return bytes;
}
function packet(prefix: readonly number[]): Uint8Array { const bytes = new Uint8Array(64); bytes.set(prefix); return bytes; }
function table(value: PrimeWiredDpiTable): void {
  integer(value.count, 1, 5, 'DPI stage count'); integer(value.active, 0, value.count - 1, 'Active DPI stage');
  if (!Array.isArray(value.units) || value.units.length !== 5) throw new PrimeWiredCodecError('All five raw DPI slots are required');
  for (let index = 0; index < 5; index++) integer(value.units[index], 0, 0xffff, 'Raw DPI units');
}
export function primeWiredRead(kind: PrimeWiredReadKind): Uint8Array {
  if (!Object.hasOwn(PRIME_WIRED_READ_COMMAND, kind)) throw new PrimeWiredCodecError('Unknown Prime GET');
  return packet([PRIME_WIRED_READ_COMMAND[kind]]);
}
/** Native 08006188 writes count at response[0], active at [1], five LE16 at [2..11]. */
export function primeWiredDecodeDpi(data: PrimeWiredBytes): PrimeWiredDpiSnapshot {
  const bytes = frame(data, 12), view = new DataView(bytes.buffer);
  const result = { frame: bytes, count: bytes[0], active: bytes[1], units: Array.from({ length: 5 }, (_, i) => view.getUint16(2 + i * 2, true)) };
  table(result);
  return { ...result, dpi: result.units.map(value => value >= 1 && value <= 360 ? value * 50 : null) };
}
export function primeWiredDecodePolling(data: PrimeWiredBytes): { frame: Uint8Array; selector: number; hz: 125 | 250 | 500 | 1000 | null } {
  const bytes = frame(data, 1); return { frame: bytes, selector: bytes[0], hz: RATES.get(bytes[0]) ?? null };
}
export function primeWiredDecodeActive(data: PrimeWiredBytes): { frame: Uint8Array; active: number } {
  const bytes = frame(data, 1); integer(bytes[0], 0, 4, 'Active DPI stage'); return { frame: bytes, active: bytes[0] };
}
export function primeWiredDecodeFirmware(data: PrimeWiredBytes): string {
  const bytes = frame(data), nul = bytes.indexOf(0);
  if (nul < 0 || bytes.subarray(nul).some(value => value !== 0) || !bytes.subarray(0, nul).every(value => value >= 32 && value <= 126)) throw new PrimeWiredCodecError('Invalid Prime firmware ASCII/padding');
  const value = String.fromCharCode(...bytes.subarray(0, nul));
  if (!/^\d+\.\d+\.\d+\+[a-f0-9]{7}$/.test(value)) throw new PrimeWiredCodecError('Invalid Prime firmware version');
  return value;
}
/** D3 independently reads a slot's enabled flag and stored units, without opcode echo. */
export function primeWiredVerifySlot(data: PrimeWiredBytes, value: PrimeWiredDpiTable, index: number): void {
  table(value); integer(index, 0, 4, 'DPI slot'); const bytes = frame(data, 3);
  if (bytes[0] !== Number(index < value.count) || (bytes[1] | bytes[2] << 8) !== value.units[index]) throw new PrimeWiredCodecError('Prime independent DPI slot readback mismatch');
}
export function primeWiredEncodeDpi(value: PrimeWiredDpiTable): Uint8Array {
  table(value); const bytes = packet([0x61, value.count, value.active]); const view = new DataView(bytes.buffer);
  value.units.forEach((units, index) => view.setUint16(3 + index * 2, units, true)); return bytes;
}
export function primeWiredEditDpi(data: PrimeWiredBytes, index: number, dpi: number): Uint8Array {
  const value = primeWiredDecodeDpi(data); integer(index, 0, value.count - 1, 'DPI stage'); integer(dpi, 50, 18000, 'DPI');
  if (dpi % 50) throw new PrimeWiredCodecError('DPI must use 50 DPI steps');
  value.units[index] = dpi / 50; return primeWiredEncodeDpi(value);
}
/** Full linked tables preserve the active index and all disabled native words. */
export function primeWiredEditDpiTable(data: PrimeWiredBytes, stages: readonly { x: number; y: number }[]): Uint8Array {
  const value = primeWiredDecodeDpi(data);
  if (!Array.isArray(stages) || stages.length < 1 || stages.length > 5 || value.active >= stages.length) {
    throw new PrimeWiredCodecError('DPI table must contain one to five stages and retain the active stage');
  }
  for (let index = 0; index < stages.length; index++) {
    const row = stages[index];
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new PrimeWiredCodecError('Each DPI stage requires linked X/Y axes');
    const x = row.x, y = row.y;
    if (x !== y) throw new PrimeWiredCodecError('Each DPI stage requires linked X/Y axes');
    integer(x, 50, 18000, 'DPI');
    if (x % 50 !== 0) throw new PrimeWiredCodecError('DPI must use 50 DPI steps');
    value.units[index] = x / 50;
  }
  value.count = stages.length;
  return primeWiredEncodeDpi(value);
}
export function primeWiredEncodePolling(hz: number): Uint8Array {
  const selector = [...RATES].find(([, rate]) => rate === hz)?.[0];
  if (selector === undefined) throw new PrimeWiredCodecError('Polling rate must be 125, 250, 500, or 1000 Hz'); return packet([0x5d, selector]);
}
export function primeWiredEncodeActive(index: number, count: number): Uint8Array {
  integer(count, 1, 5, 'DPI stage count'); integer(index, 0, count - 1, 'Active DPI stage'); return packet([0x66, index]);
}
/** Closed opcode boundary excludes firmware update/reset/filesystem commands. */
export function primeWiredCommand(command: number, ...parameters: number[]): Uint8Array {
  integer(command, 0, 255, 'Command'); parameters.forEach(value => integer(value, 0, 255, 'Argument'));
  if (parameters.length > 63) throw new PrimeWiredCodecError('Too many parameters');
  const bytes = packet([command, ...parameters]); let used: number;
  if (Object.values(PRIME_WIRED_READ_COMMAND).some(value => value === command)) used = 1;
  else if (command === 0xd3) { integer(bytes[1], 0, 4, 'DPI slot'); used = 2; }
  else if (command === 0x59) { if (bytes[1] !== 0) throw new PrimeWiredCodecError('Invalid save selector'); used = 2; }
  else throw new PrimeWiredCodecError('Unsupported Prime command');
  if (bytes.subarray(used).some(value => value !== 0)) throw new PrimeWiredCodecError('Unexpected Prime request padding'); return bytes;
}
/** Polling and save return a zeroed 64-byte response, with no success or echo field. */
export function primeWiredAcknowledgement(data: PrimeWiredBytes): void { frame(data, 0); }
