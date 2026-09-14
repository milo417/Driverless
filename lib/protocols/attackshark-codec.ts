/**
 * Offline decoder for the CH585/RY6608 Attack Shark X3 Pro branch only.
 *
 * Inputs are already-normalized Feature report bodies: exactly 64 bytes with
 * no separately prepended HID report ID. This file
 * does not normalize WebHID/native responses and does not construct SET packets.
 */
export const ATTACKSHARK_CH585_BODY_BYTES = 64;
export const ATTACKSHARK_CH585_INTERNAL_ID = 3015;
export const ATTACKSHARK_PAN1080_INTERNAL_ID = 1660;
export const ATTACKSHARK_CH585_CONFIGURED_STAGES = 6;

export const ATTACKSHARK_CH585_COMMAND = {
  identity: 0x8f,
  dpi: 0x90,
  reportRate: 0x88,
} as const;

const RATE_BY_CODE = new Map<number, number>([
  [0x08, 125],
  [0x04, 250],
  [0x02, 500],
  [0x01, 1000],
  [0x84, 2000],
  [0x82, 4000],
  [0x81, 8000],
]);

export type AttackSharkCh585DpiStage = {
  stageIndex: number;
  configured: boolean;
  xDpi: number;
  yDpi: number;
  color: number;
  rgb: readonly [number, number, number];
};

export type AttackSharkCh585DpiPatch = {
  stageIndex: number;
  xDpi?: number;
  yDpi?: number;
  color?: number;
};

function copyExplicitBody(body: Uint8Array): Uint8Array {
  if (!(body instanceof Uint8Array)) throw new TypeError('Expected a Uint8Array report body.');
  if (body.byteLength !== ATTACKSHARK_CH585_BODY_BYTES) throw new Error('Expected an explicit 64-byte CH585 report body.');
  return Uint8Array.from(body);
}

function uint32le(body: Uint8Array, offset: number): number {
  return new DataView(body.buffer).getUint32(offset, true);
}

function requireDpi(value: number): void {
  if (!Number.isInteger(value) || value < 50 || value > 26000 || value % 50 !== 0) {
    throw new Error('X3 Pro CH585 DPI must be 50..26000 in steps of 50.');
  }
}

/**
 * Parses the static model ID returned by command 8F. A match proves only that
 * the supplied bytes contain the official package's CH585 ID value.
 */
export function decodeAttackSharkCh585IdentityBody(body: Uint8Array) {
  const bytes = copyExplicitBody(body);
  if (bytes[0] !== ATTACKSHARK_CH585_COMMAND.identity) {
    throw new Error(`Unexpected CH585 identity command 0x${bytes[0].toString(16)}.`);
  }
  const internalId = uint32le(bytes, 1);
  if (internalId === ATTACKSHARK_PAN1080_INTERNAL_ID) {
    throw new Error('Internal ID 1660 is the distinct Pan1080 X3 Pro family.');
  }
  if (internalId !== ATTACKSHARK_CH585_INTERNAL_ID) {
    throw new Error(`Unexpected Attack Shark internal ID ${internalId}.`);
  }
  return {
    command: ATTACKSHARK_CH585_COMMAND.identity,
    internalId,
    family: 'CH585/RY6608' as const,
    staticIdentityMatch: true as const,
    hardwareVerified: false as const,
    bytes,
  };
}

/** Decodes all eight protocol slots, including the two unused by this model. */
export function decodeAttackSharkCh585DpiBody(body: Uint8Array) {
  const bytes = copyExplicitBody(body);
  const currentStage = bytes[2];

  const stages: AttackSharkCh585DpiStage[] = [];
  for (let stageIndex = 0; stageIndex < 8; stageIndex += 1) {
    const xOffset = 8 + stageIndex * 2;
    const yOffset = 24 + stageIndex * 2;
    const colorOffset = 40 + stageIndex * 3;
    const xDpi = bytes[xOffset] | (bytes[xOffset + 1] << 8);
    const yDpi = bytes[yOffset] | (bytes[yOffset + 1] << 8);
    const rgb = [bytes[colorOffset], bytes[colorOffset + 1], bytes[colorOffset + 2]] as const;
    stages.push({
      stageIndex,
      configured: stageIndex < ATTACKSHARK_CH585_CONFIGURED_STAGES,
      xDpi,
      yDpi,
      color: (rgb[0] << 16) | (rgb[1] << 8) | rgb[2],
      rgb,
    });
  }

  return {
    requestCommand: ATTACKSHARK_CH585_COMMAND.dpi,
    currentStage,
    uninterpretedHeader: {byte0:bytes[0], byte1:bytes[1], byte3:bytes[3]},
    configuredStageCount: ATTACKSHARK_CH585_CONFIGURED_STAGES,
    stages,
    bytes: bytes.slice(),
    hardwareVerified: false as const,
  };
}

/**
 * Patches a copied decoded body while preserving every unrelated byte. The
 * result is still a research body, not a proven-safe SET command or HID packet.
 */
export function patchAttackSharkCh585DpiBody(
  body: Uint8Array,
  patch: AttackSharkCh585DpiPatch,
): Uint8Array {
  const decoded = decodeAttackSharkCh585DpiBody(body);
  if (!patch || !Number.isInteger(patch.stageIndex) || patch.stageIndex < 0 || patch.stageIndex >= 8) {
    throw new Error('Invalid CH585 stage index.');
  }
  if (patch.stageIndex >= ATTACKSHARK_CH585_CONFIGURED_STAGES) throw new Error('Cannot patch an unused CH585 stage.');
  if (patch.xDpi === undefined && patch.yDpi === undefined && patch.color === undefined) {
    throw new Error('CH585 DPI patch does not contain a change.');
  }

  const output = decoded.bytes;
  if (patch.xDpi !== undefined) {
    requireDpi(patch.xDpi);
    const offset = 8 + patch.stageIndex * 2;
    output[offset] = patch.xDpi & 0xff;
    output[offset + 1] = patch.xDpi >>> 8;
  }
  if (patch.yDpi !== undefined) {
    requireDpi(patch.yDpi);
    const offset = 24 + patch.stageIndex * 2;
    output[offset] = patch.yDpi & 0xff;
    output[offset + 1] = patch.yDpi >>> 8;
  }
  if (patch.color !== undefined) {
    if (!Number.isInteger(patch.color) || patch.color < 0 || patch.color > 0xffffff) {
      throw new Error('CH585 stage color must be a 24-bit integer.');
    }
    const offset = 40 + patch.stageIndex * 3;
    output[offset] = patch.color >>> 16;
    output[offset + 1] = (patch.color >>> 8) & 0xff;
    output[offset + 2] = patch.color & 0xff;
  }
  return output;
}

export function decodeAttackSharkCh585ReportRateBody(body: Uint8Array) {
  const bytes = copyExplicitBody(body);
  const code = bytes[1];
  const hz = RATE_BY_CODE.get(code);
  if (hz === undefined) throw new Error(`Unsupported CH585 report-rate code 0x${code.toString(16)}.`);
  return {
    requestCommand: ATTACKSHARK_CH585_COMMAND.reportRate,
    responseByte0:bytes[0],
    code,
    hz,
    hardwareVerified: false as const,
  };
}
