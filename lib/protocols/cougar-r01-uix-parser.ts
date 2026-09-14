export const COUGAR_R01_STATUS = Object.freeze({
  registered: false,
  hardwareValidated: false,
  transportImplemented: false,
  evidence: 'static-source-only',
});

export class CougarUixFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CougarUixFormatError';
  }
}

export interface CougarUixRecord {
  name: string;
  archivePath: string;
  version: string;
  sizeText: string;
  headerOffset: number;
  dataOffset: number;
  endOffset: number;
  data: Uint8Array;
}

const MAX_BYTES = 128 * 1024 * 1024;
const fail = (message: string): never => { throw new CougarUixFormatError(message); };

function range(data: Uint8Array, offset: number, length: number): void {
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) ||
      offset < 0 || length < 0 || offset > data.length - length) fail('Truncated or invalid range');
}

function u16(data: Uint8Array, offset: number): number {
  range(data, offset, 2);
  return data[offset] | (data[offset + 1] << 8);
}

function u32(data: Uint8Array, offset: number): number {
  range(data, offset, 4);
  return new DataView(data.buffer, data.byteOffset + offset, 4).getUint32(0, true);
}

function text(data: Uint8Array, offset: number): { value: string; next: number } {
  const start = offset;
  while (true) {
    if (offset - start > 2048) fail('UTF-16 field exceeds limit');
    if (u16(data, offset) === 0) break;
    offset += 2;
  }
  try {
    return {
      value: new TextDecoder('utf-16le', { fatal: true, ignoreBOM: true }).decode(data.subarray(start, offset)),
      next: offset + 2,
    };
  } catch {
    return fail('Malformed UTF-16 field');
  }
}

export function parseCougarUixRecord(data: Uint8Array, offset = 0): CougarUixRecord {
  if (!(data instanceof Uint8Array) || data.length > MAX_BYTES) fail('Invalid input size');
  range(data, offset, 0);
  const headerOffset = offset;
  const fields: string[] = [];
  for (let index = 0; index < 4; index++) {
    const field = text(data, offset);
    fields.push(field.value);
    offset = field.next;
  }
  const [name, archivePath, version, sizeText] = fields;
  if (!name || /[\\/:]/.test(name) || name === '.' || name === '..') fail('Invalid record name');
  const parts = archivePath.split(/[\\/]/);
  if (!archivePath || /:/.test(archivePath) || parts.some(part => !part || part === '.' || part === '..') ||
      parts.at(-1) !== name) fail('Invalid archive path');
  if (!/^[0-9]+$/.test(sizeText)) fail('Invalid decimal size');
  const size = Number(sizeText);
  if (!Number.isSafeInteger(size) || size > MAX_BYTES) fail('Record size exceeds limit');
  range(data, offset, size);
  return { name, archivePath, version, sizeText, headerOffset,
    dataOffset: offset, endOffset: offset + size, data: Uint8Array.from(data.subarray(offset, offset + size)) };
}

export function parseCougarUixInstaller(data: Uint8Array): {
  overlayOffset: number; records: CougarUixRecord[];
} {
  if (!(data instanceof Uint8Array) || data.length > MAX_BYTES) fail('Invalid input size');
  range(data, 0, 64);
  if (u16(data, 0) !== 0x5a4d) fail('Missing MZ signature');
  const pe = u32(data, 60);
  if (pe < 64 || u32(data, pe) !== 0x00004550) fail('Missing PE signature');
  range(data, pe, 24);
  const count = u16(data, pe + 6);
  const optionalSize = u16(data, pe + 20);
  if (count < 1 || count > 96 || optionalSize < 2) fail('Invalid PE section table');
  range(data, pe + 24, optionalSize);
  const magic = u16(data, pe + 24);
  if (magic !== 0x10b && magic !== 0x20b) fail('Unknown PE optional header');
  const table = pe + 24 + optionalSize;
  range(data, table, count * 40);
  let overlayOffset = table + count * 40;
  for (let i = 0; i < count; i++) {
    const length = u32(data, table + i * 40 + 16);
    const offset = u32(data, table + i * 40 + 20);
    if (!length) continue;
    if (offset < table + count * 40) fail('Section overlaps PE headers');
    range(data, offset, length);
    overlayOffset = Math.max(overlayOffset, offset + length);
  }
  const fileCount = u32(data, overlayOffset);
  if (fileCount < 1 || fileCount > 128) fail('Invalid overlay record count');
  const records: CougarUixRecord[] = [];
  const paths = new Set<string>();
  let offset = overlayOffset + 4;
  for (let i = 0; i < fileCount; i++) {
    const record = parseCougarUixRecord(data, offset);
    const key = record.archivePath.replaceAll('/', '\\').toLowerCase();
    if (paths.has(key)) fail('Duplicate archive path');
    paths.add(key);
    records.push(record);
    offset = record.endOffset;
  }
  if (offset !== data.length) fail('Unexpected trailing bytes');
  return { overlayOffset, records };
}
