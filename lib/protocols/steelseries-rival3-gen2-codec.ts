/** Experimental wired Rival 3 Gen 2 1038:1870, firmware 1.1.6 +e57ff6a1 only.
 * Original GG 118 host descriptor and native firmware independently checked.
 * Normal 64-byte Output/Input payloads exclude the host's report-ID-zero byte.
 * See docs/reverse-engineering/steelseries-rival3-gen2-20261021.md.
 * No hardware acceptance or other firmware/model compatibility is claimed. */
export const RIVAL3_GEN2_REPORT_ID = 0;
export const RIVAL3_GEN2 = Object.freeze({
  vendorId: 0x1038,
  productId: 0x1870,
  model: 'SteelSeries Rival 3 Gen 2',
  firmware: '1.1.6 +e57ff6a1',
  reportBytes: 64,
  source: 'https://engine.steelseriescdn.com/SteelSeriesGG118.0.0Setup.exe',
});
export const RIVAL3_GEN2_PAYLOAD_BYTES = 64;
export const RIVAL3_GEN2_DPI_MIN = 200;
export const RIVAL3_GEN2_DPI_MAX = 8500;
export const RIVAL3_GEN2_DPI_STEP = 100;
export const RIVAL3_GEN2_STAGE_COUNT = 5;
export const RIVAL3_GEN2_POLLING_RATES = Object.freeze([125, 250, 500, 1000] as const);
export const RIVAL3_GEN2_READ_COMMAND = Object.freeze({ mapping: 0xaa, polling: 0xab, dpi: 0xb4, active: 0xae, firmware: 0x90 });
export type Rival3Gen2ReadKind = keyof typeof RIVAL3_GEN2_READ_COMMAND;
export type Rival3Gen2Bytes = Uint8Array | DataView;
export type Rival3Gen2PollingRate = 125 | 250 | 500 | 1000;
export interface Rival3Gen2DpiTable {
  count: number;
  active: number;
  units: number[];
}
export interface Rival3Gen2DpiSnapshot extends Rival3Gen2DpiTable {
  frame: Uint8Array;
  /** Unknown/zero raw units remain readable and are never invented as DPI. */
  dpi: { x: number | null; y: number | null }[];
}
export class Rival3Gen2CodecError extends Error {}

// Original vendor convert_cpi_fw_to_driver table; disputed third-party entries are not substituted.
const DPI_TO_BYTE = new Map<number, number>([
  [200, 0x04],
  [300, 0x06],
  [400, 0x08],
  [500, 0x0b],
  [600, 0x0d],
  [700, 0x0f],
  [800, 0x12],
  [900, 0x14],
  [1000, 0x16],
  [1100, 0x19],
  [1200, 0x1b],
  [1300, 0x1d],
  [1400, 0x20],
  [1500, 0x22],
  [1600, 0x24],
  [1700, 0x27],
  [1800, 0x29],
  [1900, 0x2b],
  [2000, 0x2e],
  [2100, 0x30],
  [2200, 0x32],
  [2300, 0x34],
  [2400, 0x37],
  [2500, 0x39],
  [2600, 0x3b],
  [2700, 0x3e],
  [2800, 0x40],
  [2900, 0x42],
  [3000, 0x45],
  [3100, 0x47],
  [3200, 0x49],
  [3300, 0x4c],
  [3400, 0x4e],
  [3500, 0x50],
  [3600, 0x53],
  [3700, 0x55],
  [3800, 0x57],
  [3900, 0x5a],
  [4000, 0x5c],
  [4100, 0x5e],
  [4200, 0x61],
  [4300, 0x63],
  [4400, 0x65],
  [4500, 0x68],
  [4600, 0x6a],
  [4700, 0x6c],
  [4800, 0x6f],
  [4900, 0x71],
  [5000, 0x73],
  [5100, 0x76],
  [5200, 0x78],
  [5300, 0x7a],
  [5400, 0x7d],
  [5500, 0x7f],
  [5600, 0x81],
  [5700, 0x84],
  [5800, 0x86],
  [5900, 0x88],
  [6000, 0x8b],
  [6100, 0x8d],
  [6200, 0x8f],
  [6300, 0x92],
  [6400, 0x94],
  [6500, 0x96],
  [6600, 0x99],
  [6700, 0x9b],
  [6800, 0x9d],
  [6900, 0xa0],
  [7000, 0xa2],
  [7100, 0xa4],
  [7200, 0xa7],
  [7300, 0xa9],
  [7400, 0xab],
  [7500, 0xad],
  [7600, 0xb0],
  [7700, 0xb2],
  [7800, 0xb4],
  [7900, 0xb7],
  [8000, 0xb9],
  [8100, 0xbc],
  [8200, 0xbe],
  [8300, 0xc0],
  [8400, 0xc3],
  [8500, 0xc5],
]);
const BYTE_TO_DPI = new Map([...DPI_TO_BYTE].map(([dpi, byte]) => [byte, dpi]));
export function rival3Gen2DpiOptions(): number[] { return [...DPI_TO_BYTE.keys()]; }

const RATE_CODES = new Map<number, Rival3Gen2PollingRate>([[1, 1000], [2, 500], [3, 250], [4, 125]]);

function integer(value: number, min: number, max: number, name: string): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Rival3Gen2CodecError(`${name} must be an integer in ${min}..${max}`);
  }
}

export function copyRival3Gen2Bytes(data: Rival3Gen2Bytes): Uint8Array {
  if (!(data instanceof Uint8Array) && !(data instanceof DataView)) throw new Rival3Gen2CodecError('Expected a byte view');
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice();
}

function frame(data: Rival3Gen2Bytes): Uint8Array {
  const bytes = copyRival3Gen2Bytes(data);
  if (bytes.length !== RIVAL3_GEN2_PAYLOAD_BYTES) throw new Rival3Gen2CodecError('Rival 3 Gen 2 payload must contain exactly 64 bytes excluding report ID');
  return bytes;
}

function packet(prefix: readonly number[]): Uint8Array {
  const bytes = new Uint8Array(RIVAL3_GEN2_PAYLOAD_BYTES);
  bytes.set(prefix);
  return bytes;
}

function table(value: Rival3Gen2DpiTable): void {
  if (!value || typeof value !== 'object') throw new Rival3Gen2CodecError('Expected a complete DPI table');
  integer(value.count, 1, RIVAL3_GEN2_STAGE_COUNT, 'DPI stage count');
  integer(value.active, 0, value.count - 1, 'Active DPI stage');
  if (!Array.isArray(value.units) || value.units.length !== RIVAL3_GEN2_STAGE_COUNT * 2) throw new Rival3Gen2CodecError('All ten interleaved raw XY bytes are required');
  for (let index = 0; index < RIVAL3_GEN2_STAGE_COUNT * 2; index++) integer(value.units[index], 0, 0xff, 'Raw DPI units');
}

export function rival3Gen2Read(kind: Rival3Gen2ReadKind): Uint8Array {
  if (!Object.hasOwn(RIVAL3_GEN2_READ_COMMAND, kind)) throw new Rival3Gen2CodecError('Unknown Rival 3 Gen 2 GET');
  return packet([RIVAL3_GEN2_READ_COMMAND[kind]]);
}

export function rival3Gen2Reply(data: Rival3Gen2Bytes, kind: Rival3Gen2ReadKind): Uint8Array {
  const bytes = frame(data), request = rival3Gen2Read(kind);
  if (bytes[0] !== request[0]) throw new Rival3Gen2CodecError(`Mismatched Rival 3 Gen 2 ${kind} GET reply`);
  const used = kind === 'mapping' ? 41 : kind === 'dpi' ? 13 : kind === 'firmware' ? undefined : 2;
  if (used !== undefined && bytes.subarray(used).some(value => value !== 0)) throw new Rival3Gen2CodecError(`Unexpected Rival 3 Gen 2 ${kind} GET padding`);
  return bytes;
}

/** Native 0x4be8 copies all eight five-byte records (30 physical + 10 wheel bytes). */
export function rival3Gen2DecodeMapping(data: Rival3Gen2Bytes): Uint8Array {
  return rival3Gen2Reply(data, 'mapping');
}

/** Basic mouse actions ignore, but must preserve, the target's four opaque auxiliary bytes. */
export function rival3Gen2EditMapping(data: Rival3Gen2Bytes, button: number, action: number): Uint8Array {
  const bytes = rival3Gen2DecodeMapping(data);
  integer(button, 1, 5, 'Physical mouse button');
  integer(action, 1, 5, 'Basic mouse action');
  const offset = 1 + (button - 1) * 5;
  integer(bytes[offset], 1, 5, 'Current basic mouse action');
  if (action !== bytes[offset] && action !== 1 && !Array.from({ length: 5 }, (_, index) => bytes[1 + index * 5]).some((value, index) => index !== button - 1 && value === 1)) {
    throw new Rival3Gen2CodecError('Keep at least one primary mouse button.');
  }
  bytes[0] = 0x2a;
  bytes[offset] = action;
  return bytes;
}

/** Native 0x4e38 returns count, active and five interleaved raw X/Y byte pairs. */
export function rival3Gen2DecodeDpi(data: Rival3Gen2Bytes): Rival3Gen2DpiSnapshot {
  const bytes = rival3Gen2Reply(data, 'dpi');
  const result = { frame: bytes, count: bytes[1], active: bytes[2], units: [...bytes.slice(3, 13)] };
  table(result);
  return { ...result, dpi: Array.from({ length: 5 }, (_, index) => ({ x: BYTE_TO_DPI.get(result.units[index * 2]) ?? null, y: BYTE_TO_DPI.get(result.units[index * 2 + 1]) ?? null })) };
}

export function rival3Gen2DecodePolling(data: Rival3Gen2Bytes): { frame: Uint8Array; selector: number; hz: Rival3Gen2PollingRate | null } {
  const bytes = rival3Gen2Reply(data, 'polling');
  return { frame: bytes, selector: bytes[1], hz: RATE_CODES.get(bytes[1]) ?? null };
}

export function rival3Gen2DecodeActive(data: Rival3Gen2Bytes): { frame: Uint8Array; active: number } {
  const bytes = rival3Gen2Reply(data, 'active');
  integer(bytes[1], 0, RIVAL3_GEN2_STAGE_COUNT - 1, 'Active DPI stage');
  return { frame: bytes, active: bytes[1] };
}

/** Native 0x5284 always copies the complete ASCII version/build literal. */
export function rival3Gen2DecodeFirmware(data: Rival3Gen2Bytes): string {
  const raw = rival3Gen2Reply(data, 'firmware').slice(1);
  const nul = raw.indexOf(0);
  if (nul === -1 || raw.subarray(nul).some(value => value !== 0)) throw new Rival3Gen2CodecError('Invalid Rival 3 Gen 2 firmware padding');
  const bytes = raw.slice(0, nul);
  if (!bytes.every(value => value >= 0x20 && value <= 0x7e)) throw new Rival3Gen2CodecError('Invalid Rival 3 Gen 2 firmware ASCII');
  const value = String.fromCharCode(...bytes);
  if (!/^\d+\.\d+\.\d+(?: \+[a-f0-9]{8})?$/.test(value)) throw new Rival3Gen2CodecError('Invalid Rival 3 Gen 2 firmware version');
  return value;
}

/** Serialize only a complete GET-derived raw table; disabled/unknown bytes are preserved. */
export function rival3Gen2EncodeDpi(value: Rival3Gen2DpiTable): Uint8Array {
  table(value);
  return packet([0x34, value.count, value.active, ...value.units]);
}

/** Scalar edits preserve a distinct Y value; an observed equal X/Y pair remains coupled. */
export function rival3Gen2EditDpi(data: Rival3Gen2Bytes, index: number, dpi: number): Uint8Array {
  const value = rival3Gen2DecodeDpi(data);
  integer(index, 0, value.count - 1, 'DPI stage');
  const encoded = DPI_TO_BYTE.get(dpi);
  if (encoded === undefined) throw new Rival3Gen2CodecError('DPI must be 200..8500 in 100 DPI steps');
  const offset = index * 2;
  if (value.units[offset] === value.units[offset + 1]) value.units[offset + 1] = encoded;
  value.units[offset] = encoded;
  return rival3Gen2EncodeDpi(value);
}

/** Full independent-axis edit retains the active slot and every disabled raw pair. */
export function rival3Gen2EditDpiTable(data: Rival3Gen2Bytes, stages: readonly { x: number; y: number }[]): Uint8Array {
  const value = rival3Gen2DecodeDpi(data);
  if (!Array.isArray(stages) || stages.length < 1 || stages.length > RIVAL3_GEN2_STAGE_COUNT || value.active >= stages.length) {
    throw new Rival3Gen2CodecError('DPI table must contain one to five stages and retain the active stage');
  }
  for (let index = 0; index < stages.length; index++) {
    const row = stages[index];
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Rival3Gen2CodecError('Each DPI stage requires both axes');
    const x = DPI_TO_BYTE.get(row.x), y = DPI_TO_BYTE.get(row.y);
    if (x === undefined || y === undefined) throw new Rival3Gen2CodecError('Both DPI axes must be 200..8500 in 100 DPI steps');
    value.units[index * 2] = x;
    value.units[index * 2 + 1] = y;
  }
  value.count = stages.length;
  return rival3Gen2EncodeDpi(value);
}

export function rival3Gen2EncodePolling(hz: number): Uint8Array {
  const selector = [...RATE_CODES].find(([, rate]) => rate === hz)?.[0];
  if (selector === undefined) throw new Rival3Gen2CodecError('Polling rate must be 125, 250, 500, or 1000 Hz');
  return packet([0x2b, selector]);
}

export function rival3Gen2EncodeActive(index: number, count: number): Uint8Array {
  integer(count, 1, RIVAL3_GEN2_STAGE_COUNT, 'DPI stage count');
  integer(index, 0, count - 1, 'Active DPI stage');
  return packet([0x2e, index]);
}

/** Only this wave's source-backed opcodes can be constructed. No firmware updates. */
export function rival3Gen2Command(command: number, ...parameters: number[]): Uint8Array {
  integer(command, 0, 255, 'Command');
  if (parameters.length > RIVAL3_GEN2_PAYLOAD_BYTES - 1) throw new Rival3Gen2CodecError('Too many command bytes');
  for (const value of parameters) integer(value, 0, 255, 'Command argument');
  return rival3Gen2ValidateRequest(packet([command, ...parameters]));
}

/** Native B3 slot getter independently checks enabled flag, X and Y, including disabled slots. */
export function rival3Gen2VerifySlot(data: Rival3Gen2Bytes, value: Rival3Gen2DpiTable, index: number): void {
  table(value); integer(index, 0, 4, 'DPI slot'); const bytes = frame(data);
  if (bytes[0] !== 0xb3 || bytes[1] !== Number(index < value.count) || bytes[2] !== value.units[index * 2] || bytes[3] !== value.units[index * 2 + 1]
    || bytes.subarray(4).some(byte => byte !== 0)) throw new Rival3Gen2CodecError('Rival 3 Gen 2 independent XY slot readback mismatch');
}

/** AD independently returns count/active plus all five X bytes from the same live storage. */
export function rival3Gen2VerifyX(data: Rival3Gen2Bytes, value: Rival3Gen2DpiTable): void {
  table(value); const bytes = frame(data);
  if (bytes[0] !== 0xad || bytes[1] !== value.count || bytes[2] !== value.active || value.units.filter((_, index) => index % 2 === 0).some((byte, index) => byte !== bytes[3 + index])
    || bytes.subarray(8).some(byte => byte !== 0)) throw new Rival3Gen2CodecError('Rival 3 Gen 2 independent X table mismatch');
}

/** Structural framing only: unknown stored DPI units can be preserved unchanged. */
export function rival3Gen2ValidateRequest(data: Rival3Gen2Bytes): Uint8Array {
  const bytes = frame(data);
  let used: number;
  if (bytes[0] === 0x90) {
    used = 1;
  } else if (Object.values(RIVAL3_GEN2_READ_COMMAND).some(command => command === bytes[0]) || (bytes[0] === 0x11 || bytes[0] === 0xad)) {
    used = 1;
  } else if (bytes[0] === 0xb3) {
    integer(bytes[1], 0, RIVAL3_GEN2_STAGE_COUNT - 1, 'DPI slot');
    used = 2;
  } else if (bytes[0] === 0x2a) {
    used = 41;
  } else if (bytes[0] === 0x2b) {
    if (!RATE_CODES.has(bytes[1])) throw new Rival3Gen2CodecError('Invalid polling selector');
    used = 2;
  } else if (bytes[0] === 0x2e) {
    integer(bytes[1], 0, RIVAL3_GEN2_STAGE_COUNT - 1, 'Active DPI stage');
    used = 2;
  } else if (bytes[0] === 0x34) {
    const reply = bytes.slice(); reply[0] = RIVAL3_GEN2_READ_COMMAND.dpi;
    rival3Gen2DecodeDpi(reply);
    used = 13;
  } else {
    throw new Rival3Gen2CodecError('Unsupported Rival 3 Gen 2 request');
  }
  if (bytes.subarray(used).some(value => value !== 0)) throw new Rival3Gen2CodecError('Unexpected Rival 3 Gen 2 request padding');
  return bytes;
}

/** Generic success-shaped reply is insufficient; every SET also needs a GET. */
export function rival3Gen2Acknowledgement(data: Rival3Gen2Bytes, request: Rival3Gen2Bytes): void {
  const command = rival3Gen2ValidateRequest(request)[0];
  if (![0x2a, 0x2b, 0x34, 0x2e, 0x11].includes(command)) throw new Rival3Gen2CodecError('Expected a supported SET request');
  const bytes = frame(data);
  if (bytes[0] !== command || bytes.subarray(1).some(value => value !== 0)) throw new Rival3Gen2CodecError('Mismatched or unsuccessful Rival 3 Gen 2 SET reply');
}
