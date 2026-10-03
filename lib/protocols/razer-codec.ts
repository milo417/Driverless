export type RazerRead =
  | 'standard-firmware'
  | 'overall-brightness'
  | 'scroll-smart-reel'
  | 'dpi-stages'
  | 'polling-rate'
  | 'battery'
  | 'charging'
  | 'proximity-state'
  | 'proximity-lift'
  | 'proximity-configuration'
  | 'sleep-timeout'
  | 'critical-level'
  | 'receiver-indicators'
  | 'mouse-firmware'
  | 'rotation';
export type RazerWrite =
  | { operation: 'set-overall-brightness'; transaction: number; level: number }
  | { operation: 'set-scroll-smart-reel'; transaction: number; enabled: number }
  | { operation: 'set-rotation'; transaction: number; enabled: number; degrees: number }
  | { operation: 'set-dpi-stages'; transaction: number; stages: RazerDpiStage[]; activeStage: number }
  | { operation: 'set-polling-rate'; transaction: number; value: number; selector?: 0 | 1 }
  | { operation: 'set-smart-height'; transaction: number; height: number }
  | { operation: 'set-sleep-timeout'; transaction: number; minutes: number }
  | { operation: 'set-critical-level'; transaction: number; percent: number }
  | { operation: 'set-receiver-indicators'; transaction: number; indicators: number[] };
export type RazerQuery = { operation: RazerRead; transaction: number } | RazerWrite;
export const isRazerWrite = (query: RazerQuery): query is RazerWrite => query.operation.startsWith('set-');
export const RAZER_POLLING_RATES = Object.freeze([125, 500, 1000, 2000, 4000, 8000] as const);
export interface RazerCodecProfile {
  format: 'captured-v4' | 'openrazer';
  polling: 'legacy' | 'extended';
  dpiMax: number;
  pollingRates: readonly number[];
}
export const RAZER_V4_PROFILE: Readonly<RazerCodecProfile> = Object.freeze({
  format: 'captured-v4',
  polling: 'extended',
  dpiMax: 50000,
  pollingRates: RAZER_POLLING_RATES
});
export class RazerUnsupportedRead extends Error {}
export interface RazerReply {
  status: 'ready' | 'busy';
  payload: Uint8Array;
}
export interface RazerDpiStage {
  x: number;
  y: number;
  reserved?: [number, number];
}

const READS: Record<RazerRead, readonly [number, number, number, number]> = {
  'standard-firmware': [0, 0x81, 2, 0],
  'overall-brightness': [0x0f, 0x84, 3, 1],
  'scroll-smart-reel': [2, 0x97, 2, 1],
  'dpi-stages': [4, 0x86, 80, 1],
  'polling-rate': [0, 0xc0, 2, 1],
  battery: [7, 0x80, 2, 0],
  charging: [7, 0x84, 2, 0],
  'proximity-state': [0x0b, 0x83, 3, 0],
  'proximity-lift': [0x0b, 0x8b, 4, 0],
  'proximity-configuration': [0x0b, 0x85, 10, 0],
  'mouse-firmware': [0, 0x87, 4, 0],
  rotation: [11, 0x94, 3, 1],
  'sleep-timeout': [7, 0x83, 2, 0],
  'critical-level': [7, 0x81, 1, 0],
  'receiver-indicators': [7, 0x95, 3, 0]
};

function specification(
  query: RazerQuery,
  profile: RazerCodecProfile
): readonly [number, number, number, number] {
  if (
    !query ||
    !Number.isInteger(query.transaction) ||
    query.transaction < 0 ||
    query.transaction > (profile.format === 'captured-v4' ? 31 : 255)
  )
    throw new Error('Unknown Razer read or transaction.');
  if (
    [
      'mouse-firmware',
      'rotation',
      'set-rotation',
      'sleep-timeout',
      'critical-level',
      'receiver-indicators',
      'set-sleep-timeout',
      'set-critical-level',
      'set-receiver-indicators'
    ].includes(query.operation) &&
    profile.format !== 'captured-v4'
  )
    throw new Error('These power and indicator commands are only reviewed for Viper V4.');
  if (
    query.operation === 'standard-firmware' &&
    (profile.format !== 'openrazer' || query.transaction !== 0x1f)
  )
    throw new Error('Standard firmware requires the classic family path and transaction 1f.');
  if (query.operation === 'overall-brightness' || query.operation === 'set-overall-brightness') {
    if (profile.format !== 'openrazer')
      throw new Error('Overall brightness is only reviewed for the classic family path.');
    if (query.operation === 'set-overall-brightness') {
      if (!Number.isInteger(query.level) || query.level < 0 || query.level > 255)
        throw new Error('Invalid Razer overall brightness.');
      return [0x0f, 0x04, 3, 1];
    }
  }
  if (query.operation === 'scroll-smart-reel' || query.operation === 'set-scroll-smart-reel') {
    if (profile.format !== 'openrazer' || query.transaction !== 0x1f)
      throw new Error('Smart Reel requires the classic family path and transaction 1f.');
    if (query.operation === 'set-scroll-smart-reel') {
      if (![0, 1].includes(query.enabled)) throw new Error('Invalid Razer Smart Reel preference.');
      return [2, 0x17, 2, 1];
    }
  }
  if (query.operation === 'set-rotation') {
    if (
      ![0, 1].includes(query.enabled) ||
      !Number.isInteger(query.degrees) ||
      query.degrees < -44 ||
      query.degrees > 44
    )
      throw new Error('Invalid Razer rotation.');
    return [11, 0x14, 3, 1];
  }
  if (query.operation === 'set-sleep-timeout') {
    if (!Number.isInteger(query.minutes) || query.minutes < 1 || query.minutes > 15)
      throw new Error('Invalid Razer sleep timeout.');
    return [7, 3, 2, 0];
  }
  if (query.operation === 'set-critical-level') {
    if (
      !Number.isInteger(query.percent) ||
      query.percent < 5 ||
      query.percent > 100 ||
      query.percent % 5 !== 0
    )
      throw new Error('Invalid Razer low power threshold.');
    return [7, 1, 1, 0];
  }
  if (query.operation === 'set-receiver-indicators') {
    if (
      !Array.isArray(query.indicators) ||
      query.indicators.length !== 3 ||
      Array.from(query.indicators).some(value => !Number.isInteger(value) || value < 0 || value > 4)
    )
      throw new Error('Invalid Razer receiver indicators.');
    return [7, 0x15, 3, 0];
  }
  if (query.operation.startsWith('proximity-') || query.operation === 'set-smart-height') {
    if (profile.format !== 'captured-v4') throw new Error('Smart tracking is only reviewed for Viper V4.');
    if (query.operation === 'set-smart-height') {
      if (!Number.isInteger(query.height) || query.height < 0 || query.height > 2)
        throw new Error('Invalid Razer smart height.');
      return [0x0b, 0x0b, 4, 0];
    }
  }
  if (query.operation === 'set-polling-rate') {
    if (!profile.pollingRates.includes(query.value)) throw new Error('Unsupported Razer polling rate.');
    if (query.selector !== undefined && query.selector !== 0 && query.selector !== 1)
      throw new Error('Invalid Razer polling selector.');
    return profile.polling === 'legacy' ? [0, 0x05, 1, 0] : [0, 0x40, 2, query.selector ?? 1];
  }
  if (query.operation === 'set-dpi-stages') {
    if (
      !Array.isArray(query.stages) ||
      query.stages.length < 1 ||
      query.stages.length > 5 ||
      !Number.isInteger(query.activeStage) ||
      query.activeStage < 1 ||
      query.activeStage > query.stages.length ||
      Array.from(query.stages).some(
        stage =>
          !stage ||
          ![stage.x, stage.y].every(value => Number.isInteger(value) && value >= 1 && value <= profile.dpiMax)
      )
    )
      throw new Error('Invalid Razer DPI write table.');
    if (
      query.stages.some(
        stage =>
          stage.reserved !== undefined &&
          (profile.format !== 'openrazer' ||
            !Array.isArray(stage.reserved) ||
            stage.reserved.length !== 2 ||
            Array.from(stage.reserved).some(byte => !Number.isInteger(byte) || byte < 0 || byte > 255))
      )
    )
      throw new Error('Invalid Razer DPI reserved fields.');
    return [4, 6, profile.format === 'openrazer' ? 38 : 3 + 7 * query.stages.length, 1];
  }
  if (!Object.hasOwn(READS, query.operation)) throw new Error('Unknown Razer operation.');
  if (profile.format === 'openrazer') {
    if (query.operation === 'dpi-stages') return [4, 0x86, 38, 1];
    if (query.operation === 'polling-rate')
      return profile.polling === 'legacy' ? [0, 0x85, 1, 0] : [0, 0xc0, 1, 0];
  }
  return READS[query.operation];
}

export function razerChecksum(frame: Uint8Array): number {
  if (!(frame instanceof Uint8Array) || frame.length !== 90)
    throw new Error('Razer reports must contain 90 bytes.');
  return frame.subarray(2, 88).reduce((checksum, byte) => checksum ^ byte, 0);
}

export function encodeRazerRead(
  query: RazerQuery,
  profile: RazerCodecProfile = RAZER_V4_PROFILE
): Uint8Array<ArrayBuffer> {
  if (!Object.hasOwn(READS, query.operation)) throw new Error('Not a Razer read command.');
  const [group, command, size, first] = specification(query, profile);
  const frame = new Uint8Array(90);
  frame.set([0, query.transaction, 0, 0, 0, size, group, command, first]);
  if (query.operation.startsWith('proximity-')) frame[9] = 4;
  frame[88] = razerChecksum(frame);
  return frame;
}

export function decodeRazerReply(
  view: DataView,
  query: RazerQuery,
  profile: RazerCodecProfile = RAZER_V4_PROFILE
): RazerReply {
  const [group, command, size] = specification(query, profile);
  if (!(view instanceof DataView) || view.byteLength !== 90)
    throw new Error('Razer feature replies must contain exactly 90 bytes.');
  const frame = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  if (razerChecksum(frame) !== frame[88]) throw new Error('Razer reply checksum mismatch.');
  if (
    frame[1] !== query.transaction ||
    frame[2] !== 0 ||
    frame[3] !== 0 ||
    frame[4] !== 0 ||
    frame[6] !== group ||
    frame[7] !== command ||
    frame[89] !== 0
  )
    throw new Error('Razer reply transaction or command mismatch.');
  // Unsupported optional reads have no usable payload; some firmware declares zero bytes.
  if (frame[0] === 5 && !isRazerWrite(query))
    throw new RazerUnsupportedRead('The Razer device does not support this read.');
  // Upstream extended GET declares one byte but reads the second argument.
  const extendedRead =
    profile.format === 'openrazer' && profile.polling === 'extended' && query.operation === 'polling-rate';
  if (frame[5] !== size && !(extendedRead && frame[5] === 2))
    throw new Error('Razer reply payload size mismatch.');
  const payloadSize = query.operation === 'mouse-firmware' ? 80 : extendedRead ? 2 : size;
  if (frame[0] === 4) throw new Error('The Razer mouse did not answer. The receiver may still be connected.');
  if (frame[0] === 5) throw new RazerUnsupportedRead('The Razer device does not support this read.');
  if (frame[0] !== 1 && frame[0] !== 2)
    throw new Error('The Razer device rejected the command or returned an unknown status.');
  if (profile.format === 'captured-v4' && frame.subarray(8 + payloadSize, 88).some(byte => byte !== 0))
    throw new Error('Unexpected Razer reply padding.');
  if (
    frame[0] === 2 &&
    (query.operation.startsWith('proximity-') || query.operation === 'set-smart-height')
  ) {
    if (frame[8] !== 0 || frame[9] !== 4) throw new Error('Razer proximity class or sensor echo mismatch.');
    if (query.operation === 'set-smart-height' && (frame[10] !== 1 || frame[11] !== query.height))
      throw new Error('Razer smart height SET echo mismatch.');
  }
  return { status: frame[0] === 2 ? 'ready' : 'busy', payload: frame.slice(8, 8 + payloadSize) };
}

/** A stage read but not decoded. Its stored bytes are preserved and never rewritten. */
export interface RazerDpiStagesReading {
  stages: (RazerDpiStage | null)[];
  activeStage: number;
  issues: string[];
}
/**
 * The razer-read-boundaries-v5 audit split the four conditions that shared one `if`.
 * The record-association check stays fatal: a stage numbered for a different slot is an
 * identity failure, and the audit is explicit that a fixed layout does not make a
 * misplaced echo ignorable. Table framing and the padding check also stay fatal.
 * The three value conditions degrade, each per its own finding.
 */
export function readRazerDpiStages(
  payload: Uint8Array,
  profile: RazerCodecProfile = RAZER_V4_PROFILE
): RazerDpiStagesReading {
  if (
    !(payload instanceof Uint8Array) ||
    payload.length !== (profile.format === 'openrazer' ? 38 : 80) ||
    payload[0] !== 1 ||
    payload[2] < 1 ||
    payload[2] > 5
  )
    throw new Error('Malformed Razer DPI stage table: length, report id or declared stage count.');
  // The count stays in the framing check on purpose: it sizes the stage loop and fixes where
  // the padding window at the end of this function begins, so a wrong count moves a later
  // byte boundary (the CompX C80 shape). The active stage is different: it is only ever
  // returned, never used as an offset, so it is a value.
  // Scoped source audit: research/artifacts/pro-review-resume-codecs-razer-active-stage.json.
  // Keep strict until both session paths can withhold the table and preserve raw stability.
  if (payload[1] < 1 || payload[1] > payload[2]) throw new Error('Invalid Razer active DPI stage.');
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const issues: string[] = [];
  const stages = Array.from({ length: payload[2] }, (_, index): RazerDpiStage | null => {
    const offset = 3 + index * 7;
    const x = view.getUint16(offset + 1);
    const y = view.getUint16(offset + 3);
    if (payload[offset] !== index + 1) throw new Error('Razer DPI stage record number echo mismatch.');
    const extra: [number, number] = [payload[offset + 5], payload[offset + 6]];
    const unread = (reason: string) => {
      issues.push(`DPI stage ${index + 1} of ${payload[2]}: ${reason}`);
      return null;
    };
    // STAGE-EXTRA-WORD: the vendor merges these two bytes into a third BE16 quantity and
    // never tests them for zero. openrazer already preserves them here; captured-v4
    // rejected instead, which was this build's inconsistency rather than the vendor's.
    if (profile.format === 'captured-v4' && (extra[0] || extra[1]))
      return unread(`reserved word ${extra[0]},${extra[1]} is non-zero and its meaning is not established`);
    // STAGE-ZERO and STAGE-CEILING: values only, at fixed BE16 offsets. The read ceiling
    // is deliberately not the write admission rule; writes keep their own bound.
    if (!x || !y)
      return unread(
        `${!x ? 'X' : ''}${!x && !y ? ' and ' : ''}${!y ? 'Y' : ''} reported zero, which is not established as a writable value on any model`
      );
    if (x > profile.dpiMax || y > profile.dpiMax)
      return unread(
        `${x},${y} exceeds this build's ${profile.dpiMax} ceiling for the model; the raw value is preserved and no higher ceiling is inferred`
      );
    return { x, y, ...(profile.format === 'openrazer' && (extra[0] || extra[1]) ? { reserved: extra } : {}) };
  });
  if (profile.format === 'captured-v4' && payload.subarray(3 + stages.length * 7).some(byte => byte !== 0))
    throw new Error('Unexpected Razer DPI table padding.');
  return { stages, activeStage: payload[1], issues };
}
export function decodeRazerDpiStages(
  payload: Uint8Array,
  profile: RazerCodecProfile = RAZER_V4_PROFILE
): { stages: RazerDpiStage[]; activeStage: number } {
  const reading = readRazerDpiStages(payload, profile);
  if (reading.issues.length) throw new Error('Invalid Razer DPI stage entry.');
  return { stages: reading.stages as RazerDpiStage[], activeStage: reading.activeStage };
}

export interface RazerPollingReading {
  rate: number | null;
  raw: number;
  issue?: string;
}
/**
 * Framing stays fatal. Both value conditions degrade, for different reasons:
 * POLLING-UNKNOWN-CODE, because the switch only selects an output frequency and never
 * moves a later field; and POLLING-PROFILE-LIST, because that list is this build's
 * endpoint whitelist applied after conversion, which the audit calls a layering of read
 * coverage against write restriction rather than one condition.
 *
 * The vendor's own GET substitutes 100 Hz for an unrecognised legacy/profile code and
 * 8000 Hz on extended. That fallback is deliberately NOT copied: reporting a substituted
 * frequency as a reading would state something the device never said.
 */
export function readRazerPolling(
  payload: Uint8Array,
  profile: RazerCodecProfile = RAZER_V4_PROFILE
): RazerPollingReading {
  const legacy = profile.polling === 'legacy';
  const rates: Record<number, number> = legacy
    ? { 8: 125, 2: 500, 1: 1000 }
    : { 0x40: 125, 0x10: 500, 8: 1000, 4: 2000, 2: 4000, 1: 8000 };
  if (
    !(payload instanceof Uint8Array) ||
    payload.length !== (legacy ? 1 : 2) ||
    (!legacy && (profile.format === 'captured-v4' ? payload[0] !== 1 : payload[0] > 1))
  )
    throw new Error('Invalid Razer polling reply.');
  const raw = payload[legacy ? 0 : 1];
  const value = rates[raw];
  if (!value)
    return {
      rate: null,
      raw,
      issue: `polling code ${raw} is not in the reviewed table; the raw code is preserved and no substituted frequency is reported`
    };
  if (!profile.pollingRates.includes(value))
    return {
      rate: null,
      raw,
      issue: `${value} Hz decoded from code ${raw} is outside this endpoint's reviewed option set; the raw code is preserved and the rate is not offered`
    };
  return { rate: value, raw };
}
export function decodeRazerPolling(
  payload: Uint8Array,
  profile: RazerCodecProfile = RAZER_V4_PROFILE
): number {
  const reading = readRazerPolling(payload, profile);
  if (reading.rate === null) throw new Error('Unknown or unsupported Razer polling rate for this endpoint.');
  return reading.rate;
}

export function decodeRazerBattery(payload: Uint8Array): number {
  if (!(payload instanceof Uint8Array) || payload.length !== 2 || payload[0] !== 0)
    throw new Error('Invalid Razer battery reply.');
  return Math.round((payload[1] * 100) / 255);
}

/**
 * The vendor's Protocol25 names seven charging states. A boolean cannot express them, so
 * the raw status and its vendor name are reported alongside, and values above 1 leave the
 * boolean unestablished instead of being flattened to "not charging". The audit is
 * explicit that this list is the protocol's enumeration, NOT a claim that every model
 * reports all seven.
 */
export const RAZER_CHARGING_STATES: Readonly<Record<number, string>> = Object.freeze({
  0: 'NoCharge_BatteryFull',
  1: 'Charging',
  2: 'ChargingFailed',
  3: 'ForeignObjectDetection',
  4: 'FastCharging',
  5: 'FullCharging',
  6: 'ReachChargingLimit'
});
export interface RazerChargingReading {
  charging: boolean | null;
  status: number;
  statusName: string | null;
  batteryId: number;
  issues: string[];
}
/**
 * Length stays fatal. The battery id is the vendor's own batteryId selector and is
 * isolated rather than silently dropped: an unbound id makes this field unavailable and
 * never asserts that the reply describes the same battery.
 */
export function readRazerCharging(payload: Uint8Array): RazerChargingReading {
  if (!(payload instanceof Uint8Array) || payload.length !== 2)
    throw new Error('Invalid Razer charging reply.');
  const issues: string[] = [];
  const status = payload[1];
  const statusName = RAZER_CHARGING_STATES[status] ?? null;
  if (payload[0] !== 0)
    issues.push(
      `battery id ${payload[0]} is not the bound id 0; this reply is not assumed to describe the same battery`
    );
  if (status > 1)
    issues.push(
      `charging status ${status}${statusName ? ` (${statusName})` : ''} has no boolean equivalent; the raw status is preserved and no charge state is asserted`
    );
  return {
    charging: payload[0] !== 0 || status > 1 ? null : status === 1,
    status,
    statusName,
    batteryId: payload[0],
    issues
  };
}
export function decodeRazerCharging(payload: Uint8Array): boolean {
  const reading = readRazerCharging(payload);
  if (reading.charging === null) throw new Error('Invalid Razer charging reply.');
  return reading.charging;
}

// Captured 04/06 writes use zero-based stage entry IDs, unlike 04/86 reads.
export function encodeRazerWrite(
  query: RazerWrite,
  profile: RazerCodecProfile = RAZER_V4_PROFILE
): Uint8Array<ArrayBuffer> {
  const [group, command, size, first] = specification(query, profile);
  if (!isRazerWrite(query)) throw new Error('Not a Razer write command.');
  const frame = new Uint8Array(90);
  frame.set([0, query.transaction, 0, 0, 0, size, group, command, first]);
  if (query.operation === 'set-polling-rate') {
    if (profile.polling === 'legacy') frame[8] = 1000 / query.value;
    else frame[9] = 8000 / query.value;
  } else if (query.operation === 'set-overall-brightness') frame[10] = query.level;
  else if (query.operation === 'set-scroll-smart-reel') frame[9] = query.enabled;
  else if (query.operation === 'set-rotation') frame.set([1, query.enabled, query.degrees & 255], 8);
  else if (query.operation === 'set-smart-height') frame.set([0, 4, 1, query.height], 8);
  else if (query.operation === 'set-sleep-timeout')
    new DataView(frame.buffer).setUint16(8, query.minutes * 60);
  else if (query.operation === 'set-critical-level') frame[8] = Math.ceil((query.percent / 100) * 255);
  else if (query.operation === 'set-receiver-indicators') frame.set(query.indicators, 8);
  else {
    frame[9] = query.activeStage;
    frame[10] = query.stages.length;
    const view = new DataView(frame.buffer);
    query.stages.forEach((stage, index) => {
      const offset = 11 + index * 7;
      frame[offset] = index;
      view.setUint16(offset + 1, stage.x);
      view.setUint16(offset + 3, stage.y);
      if (stage.reserved) frame.set(stage.reserved, offset + 5);
    });
  }
  frame[88] = razerChecksum(frame);
  return frame;
}

// OpenRazer consumes argument 2; storage/LED response echoes are not established.
export function decodeRazerOverallBrightness(payload: Uint8Array): number {
  if (!(payload instanceof Uint8Array) || payload.length !== 3)
    throw new Error('Invalid Razer overall brightness reply.');
  return payload[2];
}

// Preserve raw values even when the current firmware returns an uneditable setting.
export function decodeRazerSleepTimeout(payload: Uint8Array): number {
  if (!(payload instanceof Uint8Array) || payload.length !== 2) throw new Error('Invalid Razer sleep reply.');
  return new DataView(payload.buffer, payload.byteOffset, payload.byteLength).getUint16(0);
}
export function decodeRazerCriticalLevel(payload: Uint8Array): number {
  if (!(payload instanceof Uint8Array) || payload.length !== 1)
    throw new Error('Invalid Razer low power reply.');
  return payload[0];
}
export function decodeRazerReceiverIndicators(payload: Uint8Array): number[] {
  if (!(payload instanceof Uint8Array) || payload.length !== 3)
    throw new Error('Invalid Razer indicator reply.');
  return [...payload];
}

// Product 229 Web Protocol25 GET decoders, class 0 / proximity sensor 4.
// Unknown state/mode/height values remain readable but never authorize a mutation.
function proximityPayload(payload: Uint8Array, size: number): void {
  if (!(payload instanceof Uint8Array) || payload.length !== size || payload[0] !== 0 || payload[1] !== 4)
    throw new Error('Invalid Razer proximity sensor reply.');
}
export function decodeRazerProximityState(payload: Uint8Array): number {
  proximityPayload(payload, 3);
  return payload[2];
}
export function decodeRazerProximityLift(payload: Uint8Array): { liftMode: number; liftHeight: number } {
  proximityPayload(payload, 4);
  return { liftMode: payload[2], liftHeight: payload[3] };
}
export function decodeRazerProximityConfiguration(payload: Uint8Array): number[] {
  proximityPayload(payload, 10);
  return [...payload];
}

// Preserve all returned firmware IC bytes; the UI gate uses only the mouse's first four.
export function decodeRazerMouseFirmware(payload: Uint8Array): number[] {
  if (!(payload instanceof Uint8Array) || payload.length !== 80)
    throw new Error('Invalid Razer mouse firmware reply.');
  return [...payload];
}
export function razerRotationFirmwareSupported(raw: number[] | undefined): boolean {
  if (
    !raw ||
    raw.length !== 80 ||
    Array.from(raw.slice(0, 4)).some(byte => !Number.isInteger(byte) || byte < 0 || byte >= 255)
  )
    return false;
  const [major, minor, internal, reserved] = raw;
  // Native product229 UI U5 is strict, including its string fourth-component comparison.
  return major > 0 || minor > 0 || internal > 18 || (internal === 18 && String(reserved) > '8');
}
export function decodeRazerRotation(payload: Uint8Array): { state: number; rawAngle: number } {
  if (!(payload instanceof Uint8Array) || payload.length !== 3 || payload[0] !== 1)
    throw new Error('Invalid Razer rotation profile reply.');
  return { state: payload[1], rawAngle: payload[2] };
}

// The packet boundary has already established the two-byte payload.
export function decodeRazerStandardFirmware(payload: Uint8Array): string {
  return `${payload[0]}.${payload[1]}`;
}
