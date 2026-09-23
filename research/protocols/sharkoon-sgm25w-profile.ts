export const SGM25W_PROFILE_SOURCE = Object.freeze({
  packageVersion: '1.01.26.06',
  member: 'app/DefaultProfile.bin',
  memberSha256: 'c3bf1a64c3738c1c6943b2c02fa2c60cfe95330f62232e563e4343454be27c15',
  evidenceKind: 'software-file-only',
  deviceReported: false,
  firmwareCompatibilityKnown: false,
  liveRegistration: false,
  writesEnabled: false,
} as const);

export interface Sgm25wProfileRecord {
  readonly line: number;
  readonly byteOffset: number;
  readonly byteLength: number;
  readonly kind: 'blank' | 'comment' | 'section' | 'entry' | 'opaque';
  readonly section: string | null;
  readonly key: string | null;
  readonly valueByteOffset: number | null;
  readonly valueByteLength: number;
}

export interface Sgm25wProfileField {
  readonly status: 'missing' | 'unique' | 'ambiguous';
  readonly recordIndexes: readonly number[];
  readonly asciiValue: string | null;
  readonly integerValue: number | null;
}

export interface Sgm25wSoftwareProfile {
  readonly evidenceKind: 'software-file-only';
  readonly deviceReported: false;
  readonly raw: Uint8Array;
  readonly records: readonly Sgm25wProfileRecord[];
  readonly declaredModel: 'SKILLER SGM25W' | 'other' | 'unresolved';
  readonly identityFields: Readonly<Record<string, Sgm25wProfileField>>;
  readonly polling: Readonly<{ raw: Sgm25wProfileField; hertz: null }>;
  readonly activeDpi: Sgm25wProfileField;
  readonly dpiUnit: null;
  readonly dpiRecords: readonly Readonly<Record<string, Sgm25wProfileField>>[];
  readonly buttons: readonly Readonly<Record<string, Sgm25wProfileField>>[];
}

const MAX_BYTES = 1024 * 1024;
const MAX_RECORDS = 32768;
const sources = new WeakMap<Sgm25wSoftwareProfile, Uint8Array>();
const recordSources = new WeakMap<Sgm25wSoftwareProfile, readonly Sgm25wProfileRecord[]>();

function ascii(bytes: Uint8Array, start: number, end: number): string | null {
  let result = '';
  for (let i = start; i < end; i++) {
    if (bytes[i] > 126 || (bytes[i] < 32 && bytes[i] !== 9)) return null;
    result += String.fromCharCode(bytes[i]);
  }
  return result;
}

function field(bytes: Uint8Array, records: readonly Sgm25wProfileRecord[], section: string, key: string): Sgm25wProfileField {
  const indexes: number[] = [];
  for (let i = 0; i < records.length; i++) {
    const row = records[i];
    if (row.kind === 'entry' && row.section === section && row.key === key) indexes.push(i);
  }
  const row = indexes.length === 1 ? records[indexes[0]] : undefined;
  const text = row && row.valueByteOffset !== null
    ? ascii(bytes, row.valueByteOffset, row.valueByteOffset + row.valueByteLength)?.trim() ?? null : null;
  const numeric = text !== null && /^[+-]?[0-9]+$/.test(text) ? Number(text) : NaN;
  return Object.freeze({
    status: indexes.length === 0 ? 'missing' : indexes.length === 1 ? 'unique' : 'ambiguous',
    recordIndexes: Object.freeze(indexes), asciiValue: text,
    integerValue: Number.isSafeInteger(numeric) ? numeric : null,
  });
}

export function decodeSgm25wSoftwareProfile(input: Uint8Array): Sgm25wSoftwareProfile {
  if (!(input instanceof Uint8Array) || !(input.buffer instanceof ArrayBuffer) ||
      input.byteLength === 0 || input.byteLength > MAX_BYTES) throw new Error('sgm25w-profile-bytes');
  const bytes = Uint8Array.from(input);
  const records: Sgm25wProfileRecord[] = [];
  let cursor = 0;
  let section: string | null = null;
  while (cursor < bytes.length) {
    if (records.length >= MAX_RECORDS) throw new Error('sgm25w-profile-record-limit');
    const start = cursor;
    while (cursor < bytes.length && bytes[cursor] !== 10 && bytes[cursor] !== 13) cursor++;
    const end = cursor;
    if (bytes[cursor] === 13 && bytes[cursor + 1] === 10) cursor += 2;
    else if (cursor < bytes.length) cursor++;
    let left = start === 0 && bytes[0] === 239 && bytes[1] === 187 && bytes[2] === 191 ? 3 : start;
    let right = end;
    while (left < right && (bytes[left] === 32 || bytes[left] === 9)) left++;
    while (right > left && (bytes[right - 1] === 32 || bytes[right - 1] === 9)) right--;
    let kind: Sgm25wProfileRecord['kind'] = 'opaque';
    let key: string | null = null;
    let valueByteOffset: number | null = null;
    let valueByteLength = 0;
    if (left === right) kind = 'blank';
    else if (bytes[left] === 59 || bytes[left] === 35) kind = 'comment';
    else if (bytes[left] === 91) {
      section = bytes[right - 1] === 93 ? ascii(bytes, left + 1, right - 1)?.trim() || null : null;
      if (section !== null) kind = 'section';
    } else {
      let equal = left;
      while (equal < right && bytes[equal] !== 61) equal++;
      if (equal < right) {
        key = ascii(bytes, left, equal)?.trim() || null;
        if (key !== null) {
          kind = 'entry';
          valueByteOffset = equal + 1;
          valueByteLength = end - valueByteOffset;
        }
      }
    }
    records.push(Object.freeze({ line: records.length + 1, byteOffset: start, byteLength: cursor - start,
      kind, section, key, valueByteOffset, valueByteLength }));
  }
  const get = (key: string) => field(bytes, records, 'PROFILE', key);
  const group = (prefix: string, keys: readonly string[]) => Object.freeze(Object.fromEntries(keys.map(key => [key, get(prefix + key)])));
  const product = get('ProductName');
  const profile: Sgm25wSoftwareProfile = Object.freeze({
    evidenceKind: 'software-file-only', deviceReported: false, raw: bytes.slice(), records: Object.freeze(records),
    declaredModel: product.status !== 'unique' || product.asciiValue === null ? 'unresolved'
      : product.asciiValue === 'SKILLER SGM25W' ? 'SKILLER SGM25W' : 'other',
    identityFields: group('', ['ProductName', 'Version', 'vid1', 'pid1', 'vid2', 'pid2', 'MouseDpi', 'ButtonCount', 'DPICount']),
    polling: Object.freeze({ raw: get('pollrate'), hertz: null }), activeDpi: get('dpi'), dpiUnit: null,
    dpiRecords: Object.freeze(Array.from({ length: 8 }, (_, i) => group(`DPI_INFO_${i}_`, ['used', 'link', 'xy', 'x', 'y']))),
    buttons: Object.freeze(Array.from({ length: 16 }, (_, i) => group(`BUTTON_INFO_${i}_`,
      ['ID', 'Fun', 'LoopNumber', 'KeyNumber', 'Res1', 'Res2', 'Res3', 'Res4', 'Matrix', 'Matrix2']))),
  });
  sources.set(profile, bytes);
  recordSources.set(profile, records);
  return profile;
}

export function copySgm25wProfileSource(profile: Sgm25wSoftwareProfile): Uint8Array {
  const bytes = sources.get(profile);
  if (!bytes) throw new Error('sgm25w-profile-unknown-snapshot');
  return bytes.slice();
}

export function readSgm25wProfileField(profile: Sgm25wSoftwareProfile, section: string, key: string): Sgm25wProfileField {
  const bytes = sources.get(profile);
  const records = recordSources.get(profile);
  if (!bytes || !records) throw new Error('sgm25w-profile-unknown-snapshot');
  if (typeof section !== 'string' || typeof key !== 'string') throw new Error('sgm25w-profile-field-key');
  return field(bytes, records, section, key);
}
