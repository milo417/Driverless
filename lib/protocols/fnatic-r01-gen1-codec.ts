// Static Gen1 evidence only. No device transport or registration.
export type FnaticGen1Family = 'clutch-gen1' | 'flick-gen1';
export type FnaticGen1Rate = 125 | 250 | 500 | 1000;
export type FnaticGen1ErrorCode =
  | 'family' | 'length' | 'enum' | 'checksum' | 'report-id'
  | 'transport' | 'disconnected' | 'timeout' | 'incomplete' | 'state' | 'overflow';

export class FnaticGen1Error extends Error {
  readonly code: FnaticGen1ErrorCode;
  constructor(code: FnaticGen1ErrorCode, message: string) {
    super(message);
    this.name = 'FnaticGen1Error';
    this.code = code;
  }
}

export const FNATIC_GEN1_LAYOUT = Object.freeze({
  controlBytes: 9, profileBytes: 128, nativeWriteChunkBytes: 64,
  profileCount: 3, cpiStageCount: 3, cpiStep: 50,
  cpiMin: 50, cpiMax: 5000, cpiXOffset: 0x54, cpiYOffset: 0x5c,
});

function fail(code: FnaticGen1ErrorCode, message: string): never {
  throw new FnaticGen1Error(code, message);
}

export function assertFnaticGen1Family(value: unknown): asserts value is FnaticGen1Family {
  if (value !== 'clutch-gen1' && value !== 'flick-gen1') fail('family', 'Unsupported software family');
}

function integer(value: unknown, min: number, max: number, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    fail('enum', `${label} must be an integer in ${min}..${max}`);
  }
  return value;
}

function bytes(value: unknown, size: number): Uint8Array {
  if (!(value instanceof Uint8Array) || value.byteLength !== size) {
    fail('length', `Expected exactly ${size} bytes`);
  }
  return new Uint8Array(value);
}

function profileIndex(value: unknown): number {
  return integer(value, 0, 2, 'Profile index');
}

function stageIndex(value: unknown): number {
  return integer(value, 0, 2, 'CPI stage index');
}

export function encodeFnaticGen1Rate(hz: FnaticGen1Rate): number {
  switch (hz) {
    case 125: return 8;
    case 250: return 4;
    case 500: return 2;
    case 1000: return 1;
    default: return fail('enum', 'Unsupported polling rate');
  }
}

export function decodeFnaticGen1Rate(code: number): FnaticGen1Rate {
  switch (code) {
    case 8: return 125;
    case 4: return 250;
    case 2: return 500;
    case 1: return 1000;
    default: return fail('enum', 'Unknown polling-rate byte');
  }
}

export type FnaticGen1Request =
  | { kind: 'query-current-profile' }
  | { kind: 'set-current-profile'; profileIndex: number }
  | { kind: 'query-cpi-stage' | 'query-report-rate' | 'query-profile'; profileIndex: number }
  | { kind: 'set-cpi-stage'; profileIndex: number; stageIndex: number }
  | { kind: 'set-report-rate'; profileIndex: number; hz: FnaticGen1Rate }
  | { kind: 'begin-profile-write'; profileIndex: number };

const OPCODES: Readonly<Record<FnaticGen1Request['kind'], number>> = Object.freeze({
  'query-current-profile': 0x82,
  'set-current-profile': 0x02,
  'query-cpi-stage': 0x84,
  'set-cpi-stage': 0x04,
  'query-report-rate': 0x83,
  'set-report-rate': 0x03,
  'query-profile': 0x8c,
  'begin-profile-write': 0x0c,
});

function checksum(data: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < 8; i++) sum += data[i];
  return (0xff - sum) & 0xff;
}

export function encodeFnaticGen1Request(family: FnaticGen1Family, request: FnaticGen1Request): Uint8Array {
  assertFnaticGen1Family(family);
  if (!request || typeof request !== 'object' || !Object.hasOwn(OPCODES, request.kind)) {
    fail('enum', 'Unknown request kind');
  }
  const data = new Uint8Array(9);
  data[1] = OPCODES[request.kind];
  if (request.kind !== 'query-current-profile') data[2] = profileIndex(request.profileIndex) + 1;
  switch (request.kind) {
    case 'set-cpi-stage': data[3] = stageIndex(request.stageIndex) + 1; break;
    case 'set-report-rate': data[3] = encodeFnaticGen1Rate(request.hz); break;
    case 'begin-profile-write': data[3] = 128; break;
  }
  data[8] = checksum(data);
  return data;
}

export interface FnaticGen1RequestInspection {
  family: FnaticGen1Family;
  raw: Uint8Array;
  opcode: number;
  request: FnaticGen1Request | null;
  reserved: Uint8Array;
  runtimeEligible: false;
}

export function inspectFnaticGen1Request(family: FnaticGen1Family, input: Uint8Array): FnaticGen1RequestInspection {
  assertFnaticGen1Family(family);
  const raw = bytes(input, 9);
  if (raw[0] !== 0) fail('report-id', 'Native feature buffer starts with report ID zero');
  if (checksum(raw) !== raw[8]) fail('checksum', 'Control request checksum mismatch');
  let request: FnaticGen1Request | null = null;
  const index = () => profileIndex(raw[2] - 1);
  switch (raw[1]) {
    case 0x82: request = { kind: 'query-current-profile' }; break;
    case 0x02: request = { kind: 'set-current-profile', profileIndex: index() }; break;
    case 0x84: request = { kind: 'query-cpi-stage', profileIndex: index() }; break;
    case 0x04: request = { kind: 'set-cpi-stage', profileIndex: index(), stageIndex: stageIndex(raw[3] - 1) }; break;
    case 0x83: request = { kind: 'query-report-rate', profileIndex: index() }; break;
    case 0x03: request = { kind: 'set-report-rate', profileIndex: index(), hz: decodeFnaticGen1Rate(raw[3]) }; break;
    case 0x8c: request = { kind: 'query-profile', profileIndex: index() }; break;
    case 0x0c:
      if (raw[3] !== 128) fail('length', 'Profile write declares 128 bytes');
      request = { kind: 'begin-profile-write', profileIndex: index() };
      break;
  }
  return { family, raw, opcode: raw[1], request, reserved: raw.slice(4, 8), runtimeEligible: false };
}

export function copyFnaticGen1InspectedRequest(packet: FnaticGen1RequestInspection): Uint8Array {
  return inspectFnaticGen1Request(packet.family, packet.raw).raw;
}

export interface FnaticGen1CpiStage {
  stageIndex: number;
  xCode: number;
  yCode: number;
  xCpi: number | null;
  yCpi: number | null;
}

export interface FnaticGen1ProfileImage {
  family: FnaticGen1Family;
  raw: Uint8Array;
  cpiStages: readonly FnaticGen1CpiStage[];
  rawFields: {
    profilesEnabled: number;
    pollingEnabled: number;
    cpiMaxStage: number;
    ledEffect: number;
    cpiEnabled: number;
  };
  issues: readonly string[];
  runtimeEligible: false;
}

function cpiFromCode(code: number): number | null {
  return code >= 1 && code <= 100 ? code * 50 : null;
}

function cpiCode(value: unknown): number {
  const cpi = integer(value, 50, 5000, 'CPI');
  if (cpi % 50 !== 0) fail('enum', 'CPI must be a multiple of 50');
  return cpi / 50;
}

export function parseFnaticGen1Profile(family: FnaticGen1Family, input: Uint8Array): FnaticGen1ProfileImage {
  assertFnaticGen1Family(family);
  const raw = bytes(input, 128);
  const issues: string[] = [];
  const cpiStages = Array.from({ length: 3 }, (_, stageIndex) => {
    const xCode = raw[0x54 + stageIndex];
    const yCode = raw[0x5c + stageIndex];
    const xCpi = cpiFromCode(xCode);
    const yCpi = cpiFromCode(yCode);
    if (xCpi === null) issues.push(`Unknown X CPI code at stage ${stageIndex}: ${xCode}`);
    if (yCpi === null) issues.push(`Unknown Y CPI code at stage ${stageIndex}: ${yCode}`);
    return { stageIndex, xCode, yCode, xCpi, yCpi };
  });
  return {
    family, raw, cpiStages, issues,
    rawFields: {
      profilesEnabled: raw[2], pollingEnabled: raw[0x40], cpiMaxStage: raw[0x46],
      ledEffect: raw[0x47], cpiEnabled: raw[0x64],
    },
    runtimeEligible: false,
  };
}

export interface FnaticGen1CpiPatch {
  stageIndex: number;
  xCpi?: number;
  yCpi?: number;
}

export function patchFnaticGen1Cpi(
  family: FnaticGen1Family, original: Uint8Array, patches: readonly FnaticGen1CpiPatch[],
): Uint8Array {
  assertFnaticGen1Family(family);
  const output = bytes(original, 128);
  if (!Array.isArray(patches) || patches.length < 1 || patches.length > 3) {
    fail('enum', 'Provide one to three distinct CPI stage patches');
  }
  const seen = new Set<number>();
  for (const patch of patches) {
    if (!patch || typeof patch !== 'object') fail('enum', 'Invalid CPI patch');
    const stage = stageIndex(patch.stageIndex);
    if (seen.has(stage)) fail('enum', 'Duplicate CPI stage patch');
    seen.add(stage);
    if (Object.keys(patch).some(key => !['stageIndex', 'xCpi', 'yCpi'].includes(key))) {
      fail('enum', 'Unknown CPI patch field');
    }
    if (patch.xCpi === undefined && patch.yCpi === undefined) fail('enum', 'Empty CPI patch');
    if (patch.xCpi !== undefined) output[0x54 + stage] = cpiCode(patch.xCpi);
    if (patch.yCpi !== undefined) output[0x5c + stage] = cpiCode(patch.yCpi);
  }
  return output;
}

export function planFnaticGen1ProfileWrite(
  family: FnaticGen1Family, index: number, original: Uint8Array, patches: readonly FnaticGen1CpiPatch[],
) {
  const command = encodeFnaticGen1Request(family, { kind: 'begin-profile-write', profileIndex: index });
  const image = patchFnaticGen1Cpi(family, original, patches);
  return {
    family, mode: 'offline-native-argument-plan' as const, command,
    nativeWriteArguments: [image.slice(0, 64), image.slice(64, 128)] as const,
    runtimeEligible: false as const,
    independentReadbackVerified: false as const,
    persistenceVerified: false as const,
  };
}

export function inspectFnaticGen1KeyMatrix(family: FnaticGen1Family, input: Uint8Array) {
  assertFnaticGen1Family(family);
  const raw = bytes(input, 128);
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const slots = Array.from({ length: 16 }, (_, index) => ({ index, opaqueWord: view.getUint32(index * 4, true) }));
  return { family, raw, slots, unparsedTail: raw.slice(64), mappingVerified: false as const, runtimeEligible: false as const };
}

export type FnaticGen1TransferOutcome =
  | { ok: true }
  | { ok: false; reason: 'transport' | 'disconnected' | 'timeout' };

function checkOutcome(outcome: FnaticGen1TransferOutcome): void {
  if (outcome?.ok === true) return;
  const reason = outcome?.ok === false ? outcome.reason : 'transport';
  if (reason !== 'transport' && reason !== 'disconnected' && reason !== 'timeout') fail('transport', 'Unknown transfer failure');
  fail(reason, `Feature transfer failed: ${reason}`);
}

// The native code reads byte 3 but does not establish a semantic ACK.
export function inspectFnaticGen1ScalarResponse(
  family: FnaticGen1Family, kind: 'cpi-stage' | 'report-rate', input: Uint8Array,
  outcome: FnaticGen1TransferOutcome,
) {
  assertFnaticGen1Family(family);
  checkOutcome(outcome);
  const raw = bytes(input, 9);
  if (raw[0] !== 0) fail('report-id', 'Unexpected native feature report ID');
  let value: number;
  if (kind === 'cpi-stage') value = stageIndex(raw[3] - 1);
  else if (kind === 'report-rate') value = decodeFnaticGen1Rate(raw[3]);
  else return fail('enum', 'Unknown scalar response interpretation');
  return {
    family, kind, raw, value, confidence: 'field-only-unverified-response' as const,
    semanticAckVerified: false as const, runtimeEligible: false as const,
  };
}
