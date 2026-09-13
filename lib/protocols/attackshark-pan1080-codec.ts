/** Offline GET decoders for Attack Shark X3 Pro internal ID 1660 only. */
export const ATTACKSHARK_PAN1080_BODY_BYTES = 64;
export const ATTACKSHARK_PAN1080_INTERNAL_ID = 1660;
export const ATTACKSHARK_CH585_INTERNAL_ID = 3015;
export const ATTACKSHARK_PAN1080_STATIC_STAGE_COUNT = 6;

export const ATTACKSHARK_PAN1080_REQUEST_COMMAND = {
  identity: 0x8f,
  option0: 0xd3,
  option1: 0xd4,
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

function copyExplicitBody(body: Uint8Array): Uint8Array {
  if (!(body instanceof Uint8Array)) throw new TypeError('Expected a Uint8Array report body.');
  if (body.byteLength !== ATTACKSHARK_PAN1080_BODY_BYTES) {
    throw new Error('Expected an explicit 64-byte Pan1080 report body.');
  }
  return Uint8Array.from(body);
}

/** The shared identity reader explicitly checks response byte 0 before reading the ID. */
export function decodeAttackSharkPan1080IdentityBody(body: Uint8Array) {
  const bytes = copyExplicitBody(body);
  if (bytes[0] !== ATTACKSHARK_PAN1080_REQUEST_COMMAND.identity) {
    throw new Error(`Unexpected Pan1080 identity command 0x${bytes[0].toString(16)}.`);
  }
  const internalId = new DataView(bytes.buffer).getUint32(1, true);
  if (internalId === ATTACKSHARK_CH585_INTERNAL_ID) {
    throw new Error('Internal ID 3015 is the distinct CH585/RY6608 X3 Pro family.');
  }
  if (internalId !== ATTACKSHARK_PAN1080_INTERNAL_ID) {
    throw new Error(`Unexpected Attack Shark internal ID ${internalId}.`);
  }
  return {
    internalId,
    family: 'Pan1080-8K' as const,
    staticIdentityMatch: true as const,
    hardwareVerified: false as const,
    bytes,
  };
}

/**
 * Decodes the fields consumed by getMouseOption1. Response bytes 0 and 1 are
 * retained but not interpreted because that GET reader does not inspect them.
 */
export function decodeAttackSharkPan1080DpiBody(body: Uint8Array) {
  const bytes = copyExplicitBody(body);
  const rawCurrentStage = bytes[2];
  const sourceCurrentStage = rawCurrentStage > 8 ? 0 : rawCurrentStage;
  const reportedStageCount = bytes[3];
  if (reportedStageCount > 8) throw new Error('Pan1080 stage count exceeds the eight-slot response layout.');

  const stages = Array.from({length:reportedStageCount}, (_, stageIndex) => {
    const xOffset = 8 + stageIndex * 2;
    const yOffset = 24 + stageIndex * 2;
    const colorOffset = 40 + stageIndex * 3;
    const rgb = [bytes[colorOffset], bytes[colorOffset + 1], bytes[colorOffset + 2]] as const;
    return {
      stageIndex,
      xDpi:bytes[xOffset] | (bytes[xOffset + 1] << 8),
      yDpi:bytes[yOffset] | (bytes[yOffset + 1] << 8),
      color:(rgb[0] << 16) | (rgb[1] << 8) | rgb[2],
      rgb,
    };
  });

  return {
    requestCommand:ATTACKSHARK_PAN1080_REQUEST_COMMAND.option1,
    uninterpretedHeader:bytes.slice(0, 2),
    rawCurrentStage,
    sourceCurrentStage,
    reportedStageCount,
    staticConfiguredStageCount:ATTACKSHARK_PAN1080_STATIC_STAGE_COUNT,
    stages,
    bytes,
    hardwareVerified:false as const,
  };
}

/**
 * Decodes only the option0 report-rate field. The GET reader does not inspect
 * response byte 0, so requestCommand describes the request rather than an echo.
 */
export function decodeAttackSharkPan1080ReportRateBody(body: Uint8Array) {
  const bytes = copyExplicitBody(body);
  const code = bytes[9];
  const hz = RATE_BY_CODE.get(code);
  if (hz === undefined) throw new Error(`Unsupported Pan1080 report-rate code 0x${code.toString(16)}.`);
  return {
    requestCommand:ATTACKSHARK_PAN1080_REQUEST_COMMAND.option0,
    code,
    hz,
    bytes,
    hardwareVerified:false as const,
  };
}
