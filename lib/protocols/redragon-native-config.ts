// Saved desktop packages only. No registry or hardware transport.
export type RedragonNativeFamily = 'm814-pro' | 'm816-std';

const FAMILIES = {
  'm814-pro': {
    softwareVersion: '1.0.0.4', mid: 7, mousePid: 0xf55e, receiverPids: [0xf55d, 0xf55f],
    sourceSha256: '74ee2f0f97cf552c63714253e06b6244bb14cb10acce67854308c7327169080d',
  },
  'm816-std': {
    softwareVersion: '1.0.0.43', mid: 26, mousePid: 0xf511, receiverPids: [0xf5d5],
    sourceSha256: '11b424f5343bb55eda692f7a52ab516f9ad1b821f69a519e09b3a986c7703e5c',
  },
} as const;

export class RedragonNativeError extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.name = 'RedragonNativeError'; this.code = code; }
}

export function nativeFamily(family: RedragonNativeFamily) {
  if (!Object.hasOwn(FAMILIES, family)) throw new RedragonNativeError('unknown-family');
  const definition = FAMILIES[family];
  return { ...definition, receiverPids: [...definition.receiverPids] };
}

export interface NativePackageConfig {
  family: RedragonNativeFamily;
  softwareVersion: string;
  referencePackageSha256: string;
  vendorId: number;
  mousePids: number[];
  receiverPids: number[];
  cid: number;
  mid: number;
  interfaceId: number;
  collectionId: number;
  sensorLabel: string;
  mouseChipLabel: string;
  receiverChipLabel: string;
  dpiRangeLabel: string;
}

function asciiBase64(text: string): string {
  const normalized = text.replace(/\s/g, '');
  let decoded: string;
  try { decoded = atob(normalized); }
  catch { throw new RedragonNativeError('invalid-base64'); }
  if (!normalized || btoa(decoded) !== normalized || [...decoded].some(c => c.charCodeAt(0) > 127)) {
    throw new RedragonNativeError('invalid-base64');
  }
  return decoded;
}

export function parseNativePackageConfig(family: RedragonNativeFamily, text: string): NativePackageConfig {
  const definition = nativeFamily(family);
  const values = new Map<string, string>();
  let section = '';
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const clean = line.trim();
    if (!clean || clean.startsWith(';') || clean.startsWith('#')) continue;
    if (/^\[[^\]]+\]$/.test(clean)) { section = clean.slice(1, -1); continue; }
    const separator = line.indexOf('=');
    if (!section || separator < 1) throw new RedragonNativeError('invalid-ini');
    const key = `${section}.${line.slice(0, separator).trim()}`;
    if (values.has(key)) throw new RedragonNativeError('duplicate-ini-key');
    values.set(key, line.slice(separator + 1).trim());
  }
  const get = (key: string) => {
    const value = values.get(key);
    if (!value) throw new RedragonNativeError(`missing-${key}`);
    return value;
  };
  const decimal = (value: string) => {
    if (!/^\d+$/.test(value)) throw new RedragonNativeError('invalid-decimal-id');
    const number = Number(value);
    if (!Number.isSafeInteger(number)) throw new RedragonNativeError('invalid-decimal-id');
    return number;
  };
  const company = get('Option.Company');
  if (company !== 'Redragon') throw new RedragonNativeError('wrong-company');
  const ids = (key: string) => asciiBase64(get(key)).replaceAll(company, '').split(',').map(token => {
    if (!/^[\da-fA-F]{1,4}$/.test(token)) throw new RedragonNativeError('invalid-hex-id');
    return Number.parseInt(token, 16);
  });
  const vid = ids('Option.VID'), mouse = ids('Option.M_PID'), receivers = ids('Option.D_PID');
  const cid = decimal(asciiBase64(get('Option.CID')).replaceAll(get('Option.DriveName'), ''));
  const mid = decimal(get('Device1.MID'));
  if (get('Option.Version') !== definition.softwareVersion || mid !== definition.mid || cid !== 23
      || vid.length !== 1 || vid[0] !== 0x3554 || mouse.length !== 1 || mouse[0] !== definition.mousePid
      || receivers.length !== definition.receiverPids.length
      || receivers.some((pid, i) => pid !== definition.receiverPids[i])
      || decimal(get('Option.DeviceTotal')) !== 1 || decimal(get('Option.Interfaceid')) !== 1
      || decimal(get('Option.Deviceid')) !== 5 || decimal(get('Device1.DPIMaxGrade')) !== 6) {
    throw new RedragonNativeError('package-family-mismatch');
  }
  return {
    family, softwareVersion: definition.softwareVersion, referencePackageSha256: definition.sourceSha256,
    vendorId: vid[0], mousePids: mouse, receiverPids: receivers, cid, mid, interfaceId: 1, collectionId: 5,
    sensorLabel: asciiBase64(get('Device1.Sensor')), mouseChipLabel: asciiBase64(get('Device1.MM')),
    receiverChipLabel: asciiBase64(get('Device1.DM')), dpiRangeLabel: get('Device1.DPIRange'),
  };
}

const SCALARS = {
  reportRate: 0, maxDpi: 2, activeDpi: 4, xSpindown: 6, ySpindown: 8, lodRaw: 10,
  debounceRaw: 0xa9, motionSyncRaw: 0xab, allLedOffRaw: 0xad, lineCorrectionRaw: 0xaf,
  rippleControlRaw: 0xb1, moveOffLedRaw: 0xb3, customSleepRaw: 0xb5, sleepRaw: 0xb7,
  powerSavingRaw: 0xb9,
} as const;
export type NativeScalars = Record<keyof typeof SCALARS, number>;
export interface NativeImage {
  family: RedragonNativeFamily;
  raw: Uint8Array;
  scalars: NativeScalars;
}
export type NativeScalarChange =
  | { field: 'reportRate'; value: 1 | 2 | 4 | 8 }
  | { field: 'activeDpi' | 'debounceRaw'; value: number };

export function nativeChecksum(bytes: Uint8Array): number {
  return (0x55 - bytes.reduce((sum, value) => sum + value, 0)) & 255;
}
function integer(value: number, min: number, max: number): void {
  if (!Number.isInteger(value) || value < min || value > max) throw new RedragonNativeError('invalid-integer');
}
export function decodeNativeImage(family: RedragonNativeFamily, bytes: Uint8Array): NativeImage {
  nativeFamily(family);
  if (!(bytes instanceof Uint8Array) || bytes.length !== 192) throw new RedragonNativeError('incomplete-image');
  const raw = bytes.slice();
  const scalars = {} as NativeScalars;
  for (const [field, address] of Object.entries(SCALARS)) {
    if (((raw[address] + raw[address + 1]) & 255) !== 0x55) {
      throw new RedragonNativeError(`invalid-scalar-checksum-${field}`);
    }
    scalars[field as keyof NativeScalars] = raw[address];
  }
  if (scalars.maxDpi < 1 || scalars.maxDpi > 6 || scalars.activeDpi >= scalars.maxDpi) {
    throw new RedragonNativeError('invalid-dpi-identity');
  }
  return { family, raw, scalars };
}

// Windows report buffer includes report ID 8. WebHID would exclude byte 0.
function frame(command: 7 | 8, address: number, size: number, body?: Uint8Array): Uint8Array {
  integer(address, 0, 191); integer(size, 1, 10);
  if (address + size > 192) throw new RedragonNativeError('outside-config-image');
  const data = new Uint8Array(17);
  data.set([8, command, 0, address >>> 8, address & 255, size]);
  if (body) data.set(body, 6);
  data[16] = nativeChecksum(data.subarray(0, 16));
  return data;
}
export function nativeReadFrame(address: number, length: number): Uint8Array {
  return frame(8, address, length);
}
export interface NativeProfile {
  index: number;
  raw: Uint8Array;
}
export function nativeProfileFrame(): Uint8Array {
  const request = new Uint8Array(17);
  request.set([8, 14]);
  request[16] = nativeChecksum(request.subarray(0, 16));
  return request;
}
export function decodeNativeProfileFrame(response: Uint8Array): NativeProfile {
  if (!(response instanceof Uint8Array) || response.length !== 17 || response[0] !== 8
      || response[1] !== 14 || response[2] !== 0 || response[3] !== 0 || response[4] !== 0
      || response[5] < 1 || response[5] > 10 || response[6] > 3
      || nativeChecksum(response.subarray(0, 16)) !== response[16]) {
    throw new RedragonNativeError('invalid-profile-read');
  }
  return { index: response[6], raw: response.slice(6, 6 + response[5]) };
}
export function decodeNativeReadFrame(request: Uint8Array, response: Uint8Array): Uint8Array {
  for (const data of [request, response]) {
    if (!(data instanceof Uint8Array) || data.length !== 17 || data[0] !== 8 || data[1] !== 8
        || nativeChecksum(data.subarray(0, 16)) !== data[16]) throw new RedragonNativeError('invalid-read-frame');
  }
  for (let i = 0; i < 6; i++) {
    if (request[i] !== response[i]) throw new RedragonNativeError('read-header-mismatch');
  }
  const address = (request[3] << 8) | request[4], size = request[5];
  integer(size, 1, 10);
  if (request[2] !== 0 || address + size > 192) throw new RedragonNativeError('invalid-read-address');
  return response.slice(6, 6 + size);
}
export function validateNativeWriteAck(request: Uint8Array, ack: Uint8Array): void {
  if (!(ack instanceof Uint8Array) || ack.length !== 17 || request.length !== 17
      || request[0] !== 8 || request[1] !== 7 || nativeChecksum(request.subarray(0, 16)) !== request[16]
      || !request.every((v, i) => v === ack[i])) throw new RedragonNativeError('invalid-write-ack');
}
export function planNativeScalar(image: NativeImage, change: NativeScalarChange) {
  const clean = decodeNativeImage(image.family, image.raw);
  if (!change || Object.keys(change).some(k => k !== 'field' && k !== 'value')) {
    throw new RedragonNativeError('invalid-change');
  }
  // Sensor feature gates remain unproven for these exact models.
  const fields = { reportRate: 0, activeDpi: 4, debounceRaw: 0xa9 } as const;
  if (!Object.hasOwn(fields, change.field)) throw new RedragonNativeError('unsupported-field');
  if (typeof change.value !== 'number') throw new RedragonNativeError('invalid-integer');
  const value = change.value;
  integer(value, 0, 255);
  if (change.field === 'reportRate' && ![1, 2, 4, 8].includes(value)) throw new RedragonNativeError('unsupported-rate-code');
  if (change.field === 'activeDpi' && value >= clean.scalars.maxDpi) throw new RedragonNativeError('inactive-dpi-slot');
  const address = fields[change.field];
  const body = Uint8Array.of(value, (0x55 - value) & 255);
  const changed = clean.raw[address] !== value;
  clean.raw.set(body, address);
  return { changed, address, request: frame(7, address, 2, body), expected: decodeNativeImage(image.family, clean.raw) };
}
