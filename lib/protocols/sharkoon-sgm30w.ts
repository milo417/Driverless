// DeviceHelper 1.0.0.10; source offsets are in the Sharkoon R01 evidence index.
export const SGM30W_SOURCE = Object.freeze({
  family: 'sharkoon-sgm30w-tm173',
  packageVersion: '1.0.0.10_250721',
  helperSha256: '592b2661df11bf78e0c1c5eaac77a7c8fb555f9ecaf696a4780082339a42a634',
  appSha256: 'fc442ec612755f89376430a52f0dc1f58ad4ac113df8e673b84f83cd88084d98',
  firmwareCompatibility: 'unknown',
  liveRegistration: false,
  writesEnabled: false,
} as const);

export const SGM30W_REPORT_ID = 8;
export const SGM30W_REPORT_BYTES = 17;
export const SGM30W_IMAGE_BYTES = 193;
export const SGM30W_VISIBLE_BUTTON_IDS: readonly number[] = Object.freeze([0, 1, 2, 4, 3, 9, 10]);

const DPI_CODES: readonly number[] = Object.freeze([
  4, 6, 8, 11, 13, 15, 18, 20, 22, 25, 27, 29, 32, 34, 36, 39, 41,
  43, 46, 48, 50, 52, 55, 57, 59, 62, 64, 66, 69, 71, 73, 76, 78, 80,
  83, 85, 87, 90, 92, 94, 97, 99, 101, 104, 106, 108, 111, 113, 115,
]);
const DPI_TABLE = new Map<number, number>(DPI_CODES.map((code, index) => [code, 200 + index * 100]));
for (const [code, dpi] of [[4411, 5200], [4414, 5400], [4416, 5600], [4418, 5800], [4421, 6000]]) {
  DPI_TABLE.set(code, dpi);
}
const RATE_TABLE = new Map<number, number>([[8, 125], [4, 250], [2, 500], [1, 1000]]);

export function copySgm30wBytes(value: Uint8Array, length: number): Uint8Array {
  if (!(value instanceof Uint8Array) || value.byteLength !== length ||
      Object.prototype.toString.call(value.buffer) !== '[object ArrayBuffer]') {
    throw new Error('invalid-byte-buffer');
  }
  return Uint8Array.from(value);
}

export function sgm30wBytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

export function sgm30wChecksum(prefix: Uint8Array): number {
  const bytes = copySgm30wBytes(prefix, prefix.length);
  return (0x55 - bytes.reduce((sum, value) => sum + value, 0)) & 0xff;
}

export type Sgm30wReadKind = 'device-info' | 'firmware' | 'profile' | 'active';

function finishRequest(bytes: Uint8Array): Uint8Array {
  bytes[16] = sgm30wChecksum(bytes.subarray(0, 16));
  return bytes;
}

export function makeSgm30wReadRequest(kind: Sgm30wReadKind): Uint8Array {
  const commands: Record<Sgm30wReadKind, number> = { 'device-info': 1, firmware: 0x12, profile: 0x0e, active: 3 };
  if (!Object.prototype.hasOwnProperty.call(commands, kind)) throw new Error('unsupported-read-command');
  const bytes = new Uint8Array(17);
  bytes[0] = 8;
  bytes[1] = commands[kind];
  if (kind === 'device-info') bytes[5] = 8;
  return finishRequest(bytes);
}

export function makeSgm30wMemoryGet(address: number, count: number): Uint8Array {
  if (!Number.isInteger(address) || !Number.isInteger(count) || address < 0 ||
      count < 1 || count > 10 || address + count > SGM30W_IMAGE_BYTES) {
    throw new Error('outside-ordinary-image');
  }
  const bytes = new Uint8Array(17);
  bytes[0] = 8;
  bytes[1] = 8;
  bytes[3] = address >>> 8;
  bytes[4] = address & 0xff;
  bytes[5] = count;
  return finishRequest(bytes);
}

export function makeSgm30wImageGets(): Uint8Array[] {
  const requests: Uint8Array[] = [];
  for (let address = 0; address < SGM30W_IMAGE_BYTES; address += 10) {
    requests.push(makeSgm30wMemoryGet(address, Math.min(10, SGM30W_IMAGE_BYTES - address)));
  }
  return requests;
}

export function validateSgm30wReadRequest(input: Uint8Array): Uint8Array {
  const bytes = copySgm30wBytes(input, 17);
  const kind = new Map<number, Sgm30wReadKind>([[1, 'device-info'], [0x12, 'firmware'], [0x0e, 'profile'], [3, 'active']]).get(bytes[1]);
  const expected = bytes[1] === 8
    ? makeSgm30wMemoryGet((bytes[3] << 8) | bytes[4], bytes[5])
    : kind ? makeSgm30wReadRequest(kind) : null;
  if (!expected || !sgm30wBytesEqual(bytes, expected)) throw new Error('not-canonical-read-request');
  return bytes;
}

export function decodeSgm30wReadFrame(request: Uint8Array, input: Uint8Array) {
  const sent = validateSgm30wReadRequest(request);
  const raw = copySgm30wBytes(input, 17);
  if (raw[0] !== 8) throw new Error('wrong-report');
  if (raw[1] !== sent[1]) throw new Error('wrong-command');
  if (sgm30wBytesEqual(sent, raw)) throw new Error('request-echo');
  // Response address, length, checksum and freshness are not established.
  return { raw, payload: raw.slice(6, 16), association: 'report-and-command-only' as const };
}

export function decodeSgm30wImage(input: Uint8Array) {
  const raw = copySgm30wBytes(input, SGM30W_IMAGE_BYTES);
  const displayHz = RATE_TABLE.get(raw[0]) ?? null;
  const stages = Array.from({ length: 8 }, (_, index) => {
    const record = raw.slice(12 + index * 4, 16 + index * 4);
    const rgbRecord = raw.slice(44 + index * 4, 48 + index * 4);
    const xCode = record[0] | (record[2] << 8);
    return {
      index, record, rawX: record[0], rawY: record[1], rawStep: record[2], xCode,
      displayDpi: DPI_TABLE.get(xCode) ?? null,
      matchesVendorWriteChecksum: sgm30wChecksum(record.subarray(0, 3)) === record[3],
      rgbRecord, rgb: rgbRecord.slice(0, 3), visibleInSourceUi: index < 6,
    };
  });
  const buttons = Array.from({ length: 16 }, (_, id) => {
    const record = raw.slice(96 + id * 4, 100 + id * 4);
    return {
      id, record, functionCode: record[0], dataUnsigned: record[1] | (record[2] << 8),
      visibleInSourceUi: SGM30W_VISIBLE_BUTTON_IDS.includes(id),
      matchesVendorWriteChecksum: sgm30wChecksum(record.subarray(0, 3)) === record[3],
    };
  });
  return {
    raw, status: 'experimental-read-only' as const,
    polling: { rawCode: raw[0], displayHz, sourceLabel: displayHz === null ? null : `${displayHz}Hz/ms`, record: raw.slice(0, 2) },
    rawDpiCount: raw[2], rawActiveStage: raw[4], stages, buttons,
    unknownHeader: raw.slice(6, 12), rawLighting: raw.slice(76, 96), unknownTail: raw.slice(160),
  };
}

export interface Sgm30wDescriptor {
  vendorId: number;
  productId: number;
  usagePage: number;
  usage: number;
  inputReportBytes: number;
  outputReportBytes: number;
  collectionKey: string;
}

export function copySgm30wDescriptor(value: Sgm30wDescriptor): Readonly<Sgm30wDescriptor> {
  if (!value || value.vendorId !== 0x260d || ![0x1190, 0x1191].includes(value.productId) ||
      value.usagePage !== 0xff02 || value.usage !== 2 || value.outputReportBytes !== 17 ||
      value.inputReportBytes !== 17 || typeof value.collectionKey !== 'string' || !value.collectionKey.trim()) {
    throw new Error('wrong-identity-or-descriptor');
  }
  return Object.freeze({
    vendorId: value.vendorId, productId: value.productId, usagePage: value.usagePage, usage: value.usage,
    inputReportBytes: value.inputReportBytes, outputReportBytes: value.outputReportBytes, collectionKey: value.collectionKey,
  });
}
