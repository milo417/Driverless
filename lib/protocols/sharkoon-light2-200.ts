// OemDrv 210720. Native offsets are recorded in the Sharkoon R01 evidence.
export const LIGHT2_200_SOURCE = Object.freeze({
  packageVersion: '210720',
  executableSha256: '7d91f9a1ec7e29172a625dae7823c8d8d5b8560c54b6e6cc0cbc51101ebabd29',
  pluginSha256: 'e85fefec6c34f2249ddb87b98e7715baa483d8c1c2066edbaa09c5febd7266b1',
  firmwareCompatibility: 'unknown', liveRegistration: false, writesEnabled: false,
} as const);

export function copyLight2Bytes(value: Uint8Array, length: number): Uint8Array {
  if (!(value instanceof Uint8Array) || value.byteLength !== length ||
      Object.prototype.toString.call(value.buffer) !== '[object ArrayBuffer]') throw new Error('invalid-byte-buffer');
  return Uint8Array.from(value);
}

export function light2BytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

export function makeLight2ReadRequest(kind: 'configuration' | 'identity'): Uint8Array {
  if (kind !== 'configuration' && kind !== 'identity') throw new Error('unsupported-read-command');
  const frame = new Uint8Array(64);
  frame.set([4, 0xa0, 1, kind === 'configuration' ? 1 : 0]);
  return frame;
}

function readPrefix(input: Uint8Array, prefix: readonly number[]): Uint8Array {
  const raw = copyLight2Bytes(input, 64);
  if (raw[0] !== 4) throw new Error('wrong-report');
  if (!prefix.every((value, index) => raw[index] === value)) throw new Error('wrong-command-or-subcommand');
  return raw;
}

export function decodeLight2Identity(input: Uint8Array) {
  const raw = readPrefix(input, [4, 0xa0, 1, 0, 0]);
  if (light2BytesEqual(raw, makeLight2ReadRequest('identity'))) throw new Error('request-echo');
  return { raw, versionBytes: raw.slice(5, 7), firmwareCompatibility: 'unknown' as const };
}

export function decodeLight2Configuration(frames: readonly Uint8Array[]) {
  if (!Array.isArray(frames) || frames.length !== 2) throw new Error('incomplete-or-extra-configuration');
  const parts = new Map<number, Uint8Array>();
  for (const frame of frames) {
    const raw = readPrefix(frame, [4, 0xa0, 1, 1]);
    const part = raw[4];
    if (part !== 1 && part !== 2) throw new Error('wrong-part-index');
    if (parts.has(part)) throw new Error('duplicate-part');
    parts.set(part, raw);
  }
  const first = parts.get(1);
  const second = parts.get(2);
  if (!first || !second) throw new Error('missing-part');
  const settings = first.slice(6);
  const secondPayload = second.slice(6);
  const raw = new Uint8Array(128);
  raw.set(first); raw.set(second, 64);
  const dpiRecords = Array.from({ length: 8 }, (_, index) => {
    const record = settings.slice(3 + index * 3, 6 + index * 3);
    return {
      index, record, xCode: ((record[0] & 0xf0) << 4) | record[1],
      yLowByte: record[2], yAndColorHighNibble: record[0] & 0x0f,
      dpi: null,
    };
  });
  const sourceRateTags = ['0x125', '0x250', '0x500', '0x1000'];
  return {
    status: 'experimental-read-only' as const, raw, frames: [first, second] as const,
    settings, secondPayload,
    rawMarker: settings[0], rawActiveStage: settings[1], rawStageMask: settings[2], dpiRecords,
    polling: { rawCode: settings[27], sourceUiTag: sourceRateTags[settings[27]] ?? null, measuredHz: null },
    rawAngleAndLod: settings[28], rawLineRippleAndDebounce: settings[29],
    remainingSettings: settings.slice(30),
    association: 'opcode-subcommand-and-part-only' as const,
    // GET part 2 is preserved without assuming the SET matrix layout applies.
    buttonAssignmentsDecoded: false,
  };
}

export interface Light2Descriptor {
  vendorId: number;
  productId: number;
  usagePage: number;
  usage: number;
  inputReportBytes: number;
  outputReportBytes: number;
  collectionKey: string;
}

export function copyLight2Descriptor(value: Light2Descriptor): Readonly<Light2Descriptor> {
  if (!value || value.vendorId !== 0x2ea8 || value.productId !== 0x2203 || value.usagePage !== 0xff00 ||
      !Number.isInteger(value.usage) || value.usage < 0 || value.usage > 0xffff ||
      value.inputReportBytes !== 64 || value.outputReportBytes !== 64 ||
      typeof value.collectionKey !== 'string' || !value.collectionKey.trim()) throw new Error('wrong-identity-or-descriptor');
  return Object.freeze({
    vendorId: value.vendorId, productId: value.productId, usagePage: value.usagePage, usage: value.usage,
    inputReportBytes: value.inputReportBytes, outputReportBytes: value.outputReportBytes, collectionKey: value.collectionKey,
  });
}
