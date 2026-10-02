/**
 * Pure source-derived encoding and inspection. This module has no transport.
 * Runtime lifecycle and readback checks live in ninjutso-session.ts.
 * A parsed report does not establish its target, profile, status or freshness.
 * See docs/reverse-engineering/ninjutso-protocol-audit.md and its source byte anchors.
 */
export type NinjutsoV2Format = 'short-73' | 'long-703';
export type NinjutsoV2ControlQuery =
  | { operation: 'profile' | 'status' | 'paired-mouse-pid' }
  | { operation: 'firmware'; target: 'device' | 'paired-mouse' };
export type NinjutsoV2Query =
  | NinjutsoV2ControlQuery
  | {
      operation: 'configuration';
      format: NinjutsoV2Format;
      profile: number;
    };

const OFFLINE = {
  offlineOnly: true,
  runtimeEligible: false,
  hardwareVerified: false,
  correlationVerified: false
} as const;

function payloadSize(format: NinjutsoV2Format): number {
  if (format === 'short-73') return 73;
  if (format === 'long-703') return 703;
  throw new Error('Unknown Ninjutso offline report format.');
}

function specification(query: NinjutsoV2Query): {
  reportId: 4 | 5;
  size: number;
  opcode: number;
  profile: number;
  parameter: number;
} {
  if (!query || typeof query !== 'object' || Array.isArray(query)) {
    throw new Error('Invalid Ninjutso offline read query.');
  }
  let opcode: number;
  let parameter = 0;
  let profile = 0;
  let reportId: 4 | 5 = 5;
  let size = 31;
  let keys = ['operation'];
  switch (query.operation) {
    case 'profile':
      opcode = 13;
      parameter = 22;
      break;
    case 'status':
      opcode = 21;
      parameter = 0;
      break;
    case 'paired-mouse-pid':
      opcode = 40;
      parameter = 2;
      break;
    case 'firmware':
      opcode = 9;
      keys = ['operation', 'target'];
      if (query.target !== 'device' && query.target !== 'paired-mouse') {
        throw new Error('Unknown Ninjutso firmware query target.');
      }
      parameter = query.target === 'device' ? 4 : 0;
      break;
    case 'configuration':
      opcode = 38;
      reportId = 4;
      keys = ['operation', 'format', 'profile'];
      size = payloadSize(query.format);
      if (!Number.isInteger(query.profile) || query.profile < 0 || query.profile > 2) {
        throw new Error('Ninjutso profile index must be 0, 1 or 2.');
      }
      profile = query.profile;
      break;
    default:
      throw new Error('Unknown Ninjutso offline read operation.');
  }
  if (Object.keys(query).some(key => !keys.includes(key))) {
    throw new Error('Unexpected Ninjutso offline read parameter.');
  }
  return { reportId, size, opcode, profile, parameter };
}

/** Constructs inert source-derived read vectors. It never opens or sends to HID. */
export function encodeNinjutsoV2Read(query: NinjutsoV2Query) {
  const spec = specification(query);
  const data = new Uint8Array(spec.size);
  data.set([spec.opcode, 0, 0, 1, 0, spec.profile, spec.parameter, 0]);
  return { ...OFFLINE, reportId: spec.reportId, data };
}

function rawReport(view: DataView, reportId: number, length: number): Uint8Array {
  if (!(view instanceof DataView) || view.byteLength !== length) {
    throw new Error(`Ninjutso offline report must contain exactly ${length} bytes including its report ID.`);
  }
  // Respect DataView boundaries; the official client instead reads the whole buffer.
  const raw = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  if (raw[0] !== reportId) {
    throw new Error('Ninjutso offline report ID mismatch.');
  }
  return raw;
}

function profileIndex(value: number): number {
  if (value > 2) throw new Error('Ninjutso profile index is outside the reviewed UI range.');
  return value;
}

function batteryPercent(value: number): number {
  if (value > 100) throw new Error('Ninjutso battery byte is outside the percentage range.');
  return value;
}

function charging(value: number): boolean {
  if (value > 1) throw new Error('Unknown Ninjutso charging byte.');
  return value === 1;
}

/**
 * Extracts observations from a manually selected control report. Except for the
 * firmware opcode check, response correlation/status semantics remain unknown.
 */
export function inspectNinjutsoV2ControlReply(view: DataView, query: NinjutsoV2ControlQuery) {
  const spec = specification(query);
  if (spec.reportId !== 5) throw new Error('Use the configuration inspector for report 4.');
  const raw = rawReport(view, 5, 32);
  const base = { ...OFFLINE, rawHeader: raw.slice(1, 9) };
  switch (query.operation) {
    case 'profile':
      return { ...base, operation: 'profile' as const, profile: profileIndex(raw[9]) };
    case 'status':
      return {
        ...base,
        operation: 'status' as const,
        batteryPercent: batteryPercent(raw[9]),
        charging: charging(raw[10]),
        onlineRaw: raw[12],
        online: raw[12] !== 0
      };
    case 'paired-mouse-pid':
      // The official readPaired checks R[1] === 0x28 before trusting R[9..10] (I06 in the
      // Ninjutso comparison). A reply that answers another opcode is not this answer, even
      // when it happens to carry a legal PID. The other seven header bytes stay unchecked:
      // no reviewed source describes their echo rule.
      if (raw[1] !== 40) throw new Error('Unexpected Ninjutso paired-mouse reply command.');
      return { ...base, operation: 'paired-mouse-pid' as const, productId: raw[9] | (raw[10] << 8) };
    case 'firmware':
      // Both checks are explicit in the official firmware getter. They still do
      // not prove whether the reply came from the mouse or receiver target.
      if (raw[1] !== 9 || raw[12] !== 0xae) {
        throw new Error('Invalid Ninjutso firmware opcode or version prefix.');
      }
      return {
        ...base,
        operation: 'firmware' as const,
        requestedTarget: query.target,
        firmwareHex: Array.from(raw.slice(9, 13))
          .reverse()
          .map(byte => byte.toString(16).padStart(2, '0'))
          .join('')
      };
  }
}

/**
 * Reproduces the source checksum comparison exactly, including its uncovered byte
 * and unmasked sum. This is an offline observation, never a correlated HID reply.
 */
/** A value in an already-framed Ninjutso reply that this build cannot interpret. */
export interface NinjutsoReadIssue {
  field: 'battery' | 'charging' | 'dpi-stages' | 'polling-rate';
  offset: number;
  raw: number[];
  reason: string;
  strictMessage: string;
}
/**
 * Runs one strict helper and turns its throw into an issue, so the tolerant and the strict
 * path can never disagree about what a field means.
 */
function tolerant<T extends object>(
  issues: NinjutsoReadIssue[],
  field: NinjutsoReadIssue['field'],
  offset: number,
  value: number,
  read: () => T
): Partial<T> {
  try {
    return read();
  } catch (error) {
    const strictMessage = error instanceof Error ? error.message : String(error);
    issues.push({
      field,
      offset,
      raw: [value],
      strictMessage,
      reason: `byte ${offset} is ${value}: ${strictMessage}`
    });
    return {};
  }
}
/**
 * Tolerant read. Report ID, length, the header and the source checksum stay fatal; the
 * value conditions audits/ninjutso/AUDIT.json cleared are collected instead.
 *
 * Vendor evidence, createSoraV2-DL6g5ddD.js: init() takes battery res[7], stages res[11],
 * stage res[20] and rate res[24] straight out of the reply and rejects none of them, and
 * its DPI table is the constant res.slice(12, 20) — the stage count sizes nothing. Its
 * three fallbacks are deliberately not copied: battery 0 -> 100, "any non-zero is
 * charging" with wired always true, and rate 0 for every non-8K device.
 */
export function readNinjutsoV2Configuration(view: DataView, format: NinjutsoV2Format) {
  const raw = rawReport(view, 4, payloadSize(format) + 1);
  const endExclusive = raw.length - 3;
  const sum = raw.subarray(0, endExclusive).reduce((total, byte) => total + byte, 0);
  const stored = raw[raw.length - 2] | (raw[raw.length - 1] << 8);
  if (sum !== stored) throw new Error('Ninjutso source checksum comparison failed.');
  const issues: NinjutsoReadIssue[] = [];
  const count = raw[20];
  const active = raw[29];
  const stagesUsable = count >= 1 && count <= 4 && active < count;
  if (!stagesUsable)
    issues.push({
      field: 'dpi-stages',
      offset: 20,
      raw: [count, active],
      strictMessage: 'Invalid Ninjutso DPI stage count or selected stage.',
      reason: `stage count ${count} with selected stage ${active} is outside the 1-4 and 0-${count - 1} this build reads; the raw bytes are preserved and the table is withheld whole`
    });
  const dpiStages = stagesUsable
    ? Array.from({ length: count }, (_, index) => {
        const offset = 21 + index * 2;
        return ((raw[offset] | (raw[offset + 1] << 8)) + 1) * 50;
      })
    : [];
  const rateCode = raw[33];
  if (rateCode > 3)
    issues.push({
      field: 'polling-rate',
      offset: 33,
      raw: [rateCode],
      strictMessage: 'Unknown Ninjutso polling rate code.',
      reason: `polling code ${rateCode} is not in this build's table; the raw code is preserved and no rate is assumed`
    });
  return {
    ...OFFLINE,
    format,
    rawHeader: raw.slice(1, 9),
    sourceChecksumMatches: true as const,
    checksum: {
      sum,
      stored,
      coveredStart: 0,
      coveredEndExclusive: endExclusive,
      uncoveredOffset: endExclusive,
      uncoveredValue: raw[endExclusive]
    },
    observations: {
      ...tolerant(issues, 'battery', 16, raw[16], () => ({ batteryPercent: batteryPercent(raw[16]) })),
      ...tolerant(issues, 'charging', 17, raw[17], () => ({ charging: charging(raw[17]) })),
      fullChargeRaw: raw[18],
      onlineRaw: raw[19],
      online: raw[19] !== 0,
      dpiStageCount: count,
      activeDpiStage: active,
      dpiStages,
      activeDpi: stagesUsable ? dpiStages[active] : undefined,
      systemModeRaw: raw[30],
      lodRaw: raw[31],
      motionSyncRaw: raw[32],
      pollingRateCode: rateCode,
      // This decodes the table only. The source uses the field only for AE8C/AE8A.
      pollingRateFromCodeHz: [1000, 2000, 4000, 8000][rateCode],
      buttonDelayRaw: raw[34]
    },
    issues
  };
}
/**
 * Strict entry built on the tolerant reader: throws on the first issue, one message per
 * field. The annotation on `field` is the exhaustiveness check: widen
 * NinjutsoReadIssue['field'] without adding a branch here and this assignment stops compiling.
 */
export function inspectNinjutsoV2Configuration(view: DataView, format: NinjutsoV2Format) {
  const reading = readNinjutsoV2Configuration(view, format);
  const field: 'battery' | 'charging' | 'dpi-stages' | 'polling-rate' | undefined = reading.issues[0]?.field;
  if (field === 'dpi-stages') throw new Error('Invalid Ninjutso DPI stage count or selected stage.');
  if (field === 'polling-rate') throw new Error('Unknown Ninjutso polling rate code.');
  if (field === 'battery') throw new Error('Ninjutso battery byte is outside the percentage range.');
  if (field === 'charging') throw new Error('Unknown Ninjutso charging byte.');
  field satisfies undefined; // every branch above is required: deleting one stops compiling here
  return reading;
}

/** Source-derived setting vectors; transport success is not a device ACK. */
export function encodeNinjutsoV2DpiWrite(profile: number, stages: readonly number[], maximum: 26000 | 30000) {
  if (
    !Number.isInteger(profile) ||
    profile < 0 ||
    profile > 2 ||
    ![26000, 30000].includes(maximum) ||
    !Array.isArray(stages) ||
    stages.length < 1 ||
    stages.length > 4 ||
    Array.from(stages).some(
      value => !Number.isInteger(value) || value < 50 || value > maximum || value % 50 !== 0
    )
  )
    throw new Error('Invalid Ninjutso DPI table.');
  const data = new Uint8Array(31);
  data.set([5, 0, 0, 1, 0, profile, 22, 0, stages.length]);
  stages.forEach((value, index) => {
    const word = value / 50 - 1;
    data[9 + index * 2] = word & 255;
    data[10 + index * 2] = word >> 8;
  });
  return { reportId: 5 as const, data };
}

export function encodeNinjutsoV2PollingWrite(profile: number, rate: number) {
  const index = [1000, 2000, 4000, 8000].indexOf(rate);
  if (!Number.isInteger(profile) || profile < 0 || profile > 2 || index < 0)
    throw new Error('Invalid Ninjutso polling setting.');
  const data = new Uint8Array(31);
  data.set([6, 0, 0, 1, 0, profile, 22, 0, index]);
  return { reportId: 5 as const, data };
}

/** The official performance UI passes a zero-based enabled-stage index. */
export function encodeNinjutsoV2ActiveStageWrite(profile: number, stage: number) {
  if (
    !Number.isInteger(profile) ||
    profile < 0 ||
    profile > 2 ||
    !Number.isInteger(stage) ||
    stage < 0 ||
    stage > 3
  )
    throw new Error('Invalid Ninjutso active DPI stage.');
  const data = new Uint8Array(31);
  data.set([14, 0, 0, 1, 0, profile, 22, 0, stage]);
  return { reportId: 5 as const, data };
}

/** Official BiYPX5p0 P()/UI he() writes a strict boolean, preserving profile. */
export function encodeNinjutsoV2MotionSyncWrite(profile: number, enabled: boolean) {
  if (!Number.isInteger(profile) || profile < 0 || profile > 2 || typeof enabled !== 'boolean')
    throw new Error('Invalid Ninjutso MotionSync setting.');
  const data = new Uint8Array(31);
  data.set([23, 0, 0, 1, 0, profile, 22, 0, Number(enabled)]);
  return { reportId: 5 as const, data };
}

/** WebHID implementations may include or omit the report-ID prefix. */
export function normalizeNinjutsoV2Reply(view: DataView, reportId: 4 | 5, payloadBytes: number): DataView {
  if (
    (reportId === 5 ? payloadBytes !== 31 : reportId !== 4 || ![73, 703].includes(payloadBytes)) ||
    !(view instanceof DataView) ||
    ![payloadBytes, payloadBytes + 1].includes(view.byteLength)
  )
    throw new Error('Invalid Ninjutso feature response length.');
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  const raw = new Uint8Array(payloadBytes + 1);
  if (bytes.length === payloadBytes) {
    raw[0] = reportId;
    raw.set(bytes, 1);
  } else {
    if (bytes[0] !== reportId) throw new Error('Ninjutso feature report ID mismatch.');
    raw.set(bytes);
  }
  return new DataView(raw.buffer);
}

/** Firmware LOD levels are qualitative, never interpreted as millimeters. */
export function encodeNinjutsoV2LodWrite(profile: number, level: number, ultraLow: boolean) {
  if (
    !Number.isInteger(profile) ||
    profile < 0 ||
    profile > 2 ||
    typeof ultraLow !== 'boolean' ||
    !(ultraLow ? [0, 1, 2] : [1, 2]).includes(level)
  )
    throw new Error('Unsupported Ninjutso LOD level.');
  const data = new Uint8Array(31);
  data.set([10, 0, 0, 1, 0, profile, 22, 0, level]);
  return { reportId: 5 as const, data };
}

/** Slam-Click is an ordinal anti-mistrigger level, not a delay in milliseconds. */
export function encodeNinjutsoV2ButtonDelayWrite(profile: number, level: number) {
  if (!Number.isInteger(profile) || profile < 0 || profile > 2 || ![0, 1, 2].includes(level))
    throw new Error('Invalid Ninjutso Slam-Click level.');
  const data = new Uint8Array(31);
  data.set([36, 0, 0, 1, 0, profile, 1, 0, level]);
  return { reportId: 5 as const, data };
}

/** NinjaForce 1.0.8 desktop 3950 getter explicitly sign-extends body byte 26. */
export function decodeNinjutsoV2Angle(raw: number): number | undefined {
  if (!Number.isInteger(raw) || raw < 0 || raw > 255) return undefined;
  const degrees = raw >= 128 ? raw - 256 : raw;
  return degrees >= -30 && degrees <= 30 ? degrees : undefined;
}
export function encodeNinjutsoV2AngleWrite(profile: number, degrees: number) {
  if (
    !Number.isInteger(profile) ||
    profile < 0 ||
    profile > 2 ||
    !Number.isInteger(degrees) ||
    degrees < -30 ||
    degrees > 30
  )
    throw new Error('Invalid Ninjutso angle tuning value.');
  const data = new Uint8Array(31);
  data.set([45, 0, 0, 1, 0, profile, 22, 0, degrees & 255]);
  return { reportId: 5 as const, data };
}
