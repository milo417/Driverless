import type { RapooCandidate } from './rapoo-candidates';

export const RAPOO_OUTPUT_REPORT_ID = 6;
export const RAPOO_FEATURE_REPORT_ID = 8;
export const RAPOO_PROFILE_ADDRESS = 0x010c;
export const RAPOO_PROFILE_BASES = Object.freeze([
  0x600, 0xa00, 0xe00, 0x1200, 0x1600, 0x1a00, 0x1e00, 0x2200
]);
export const RAPOO_POLLING_CODES = Object.freeze({
  125: 8,
  250: 4,
  500: 2,
  1000: 1,
  2000: 132,
  4000: 130,
  8000: 129
});
export const RAPOO_POLLING_RATES = Object.freeze(Object.keys(RAPOO_POLLING_CODES).map(Number));

function integer(value: number, min: number, max: number, label: string): void {
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`Invalid Rapoo ${label}.`);
}
export function rapooProfileBase(profile: number): number {
  integer(profile, 0, 7, 'profile');
  return RAPOO_PROFILE_BASES[profile];
}
export function encodeRapooRead(address: number, length: number): Uint8Array {
  integer(address, 0, 0xffff, 'read address');
  integer(length, 1, 24, 'read length');
  if (address + length > 0x10000) throw new Error('Rapoo read crosses the EEPROM address range.');
  return Uint8Array.of(0xff, 0xa4, length, address & 255, address >>> 8);
}
export function encodeRapooWrite(address: number, data: Uint8Array): Uint8Array {
  integer(address, 0, 0xffff, 'write address');
  if (!(data instanceof Uint8Array)) throw new Error('Invalid Rapoo write data.');
  const allowed = RAPOO_PROFILE_BASES.some(base => {
    const offset = address - base;
    return (
      (data.length === 1 && (offset === 640 || offset === 664 || (offset === 662 && data[0] <= 6))) ||
      (data.length === 2 &&
        [648, 712].some(start => offset >= start && offset < start + 14 && (offset - start) % 2 === 0))
    );
  });
  if (!allowed) throw new Error('Rapoo write is outside the implemented DPI table/polling fields.');
  // Reads use LE16 addresses; the official writer explicitly pads to LE32.
  return Uint8Array.of(0xff, 0xa5, data.length, address & 255, address >>> 8, 0, 0, ...data);
}
export function rapooReplyStatus(reply: DataView): number {
  if (!(reply instanceof DataView) || reply.byteLength < 1 || reply.byteLength > 4096)
    throw new Error('Malformed Rapoo feature reply.');
  return reply.getUint8(0);
}
export function decodeRapooAck(reply: DataView): void {
  if (rapooReplyStatus(reply) !== 1) throw new Error('Rapoo rejected the EEPROM request.');
}
export function decodeRapooRead(reply: DataView, length: number): Uint8Array {
  integer(length, 1, 24, 'read length');
  decodeRapooAck(reply);
  if (reply.byteLength < 4 + length) throw new Error('Truncated Rapoo EEPROM reply.');
  // receiveFeatureReport() is returned unchanged by the official wrapper:
  // byte 0 is status, bytes 1..3 are not interpreted, data starts at byte 4.
  return new Uint8Array(reply.buffer, reply.byteOffset + 4, length).slice();
}
export function validateRapooDpi(value: number, candidate: RapooCandidate): void {
  integer(value, candidate.dpiMin, candidate.dpiMax, 'DPI');
  if (value % candidate.dpiStep) throw new Error('Rapoo DPI must use the declared 50-DPI step.');
}
export function encodeRapooDpi(value: number, candidate: RapooCandidate): Uint8Array {
  validateRapooDpi(value, candidate);
  return Uint8Array.of(value & 255, value >>> 8);
}
export function encodeRapooPolling(value: number): number {
  if (!RAPOO_POLLING_RATES.includes(value)) throw new Error('Unsupported Rapoo polling rate.');
  return RAPOO_POLLING_CODES[value as keyof typeof RAPOO_POLLING_CODES];
}
export interface RapooSnapshot {
  profile: number;
  profileBytes: Uint8Array;
  /** Profile-relative bytes 640..664, including preserved neighboring fields. */
  settings: Uint8Array;
  /** All seven Y values, including disabled stages. */
  y: Uint8Array;
}
/** A value in an already-framed Rapoo snapshot that this build cannot interpret. */
export interface RapooReadIssue {
  field: 'stage-count' | 'active-stage' | 'polling-code' | 'dpi-stage';
  /** One-based stage number when the issue belongs to a single stage. */
  stage?: number;
  /** The bytes as received. Never replaced by a default. */
  raw: number[];
  reason: string;
}
export interface RapooSettings {
  profile: number;
  activeStage: number;
  stageCount: number;
  /** null when the stored code names no rate this build will state. */
  pollingRate: number | null;
  stages: { x: number; y: number }[];
  /** False when the stage table must be withheld whole rather than shown partly. */
  stagesUsable: boolean;
  /** Empty on a clean read. Non-empty means the device is published read-only. */
  issues: RapooReadIssue[];
}
/**
 * Tolerant read of the scoped settings snapshot.
 *
 * Snapshot lengths and the profile echo stay fatal: they are framing and identity. Every
 * value condition degrades, and the vendor's own DPI module settles all four.
 * useDPI-sKWMo2oA.js, SHA256 d934ec90011a6076d7d904c7cc399c94dbce807527ed917642f73a04c03
 * ace5a, is 2,021 bytes and contains the whole read path:
 *
 *   getGears        `for(let x=1;x<=o;x++){const L=a.getUint8(y),P=a.getUint8(y+1)<<8|L;
 *                    h.push(P);y+=2}`, then `{x:E[a],y:S[a],independentXY:E[a]!==S[a],
 *                    enable:!0}` - no range check, no step check, every stage enabled.
 *   getCurrentGear  `return n.getUint8(3+s)` - the active stage byte, raw.
 *   getEnableGear   `return n.getUint8(3+s)` - the enabled count byte, raw.
 *   setDeviceGears  writes `[e.length-1]` - which is where the count-1 storage and the
 *                   1..7 range actually live: on the write side.
 *
 * The seven polling codes are the same shape: in MousePerformanceUtil-DjjAGkM4.js they sit
 * in option lists next to display properties (`{index:4,label:"2000HZ",h:"5.75rem",
 * rateCode:132}`), which is an editor's menu, not a decode contract.
 * Evidence: audits/rapoo/AUDIT.json.
 */
export function readRapooSettings(snapshot: RapooSnapshot, candidate: RapooCandidate): RapooSettings {
  rapooProfileBase(snapshot.profile);
  if (
    snapshot.profileBytes.length !== 4 ||
    snapshot.profileBytes[0] !== snapshot.profile ||
    snapshot.settings.length !== 25 ||
    snapshot.y.length !== 14
  )
    throw new Error('Malformed Rapoo configuration snapshot.');
  const issues: RapooReadIssue[] = [];
  const stageCount = snapshot.settings[22] + 1,
    activeStage = snapshot.settings[24];
  if (!Number.isInteger(stageCount) || stageCount < 1 || stageCount > 7)
    issues.push({
      field: 'stage-count',
      raw: [snapshot.settings[22]],
      reason: `enabled stage count ${stageCount} is outside the 1-7 the vendor's own writer produces; the raw byte is preserved and no stage table is published`
    });
  else if (!Number.isInteger(activeStage) || activeStage < 0 || activeStage > stageCount - 1)
    issues.push({
      field: 'active-stage',
      raw: [snapshot.settings[24], snapshot.settings[22]],
      reason: `active stage ${activeStage} does not index the ${stageCount} enabled stages; the raw byte is preserved and is not used as an index`
    });
  // A reverse lookup over the table, not a call into the encoder: a decoder that reaches
  // for an encoder inherits its write-side rules.
  const pollingRate = RAPOO_POLLING_RATES.find(
    rate => RAPOO_POLLING_CODES[rate as keyof typeof RAPOO_POLLING_CODES] === snapshot.settings[0]
  );
  if (pollingRate === undefined)
    issues.push({
      field: 'polling-code',
      raw: [snapshot.settings[0]],
      reason: `polling code ${snapshot.settings[0]} is not in the reviewed table; the raw code is preserved and no rate is assumed`
    });
  const xView = new DataView(snapshot.settings.buffer, snapshot.settings.byteOffset + 8, 14);
  const yView = new DataView(snapshot.y.buffer, snapshot.y.byteOffset, 14);
  const stages = Array.from({ length: 7 }, (_, index) => ({
    x: xView.getUint16(index * 2, true),
    y: yView.getUint16(index * 2, true)
  }));
  const readable = issues.some(issue => issue.field === 'stage-count' || issue.field === 'active-stage')
    ? 0
    : stageCount;
  for (let index = 0; index < readable; index++) {
    const stage = stages[index];
    for (const axis of ['x', 'y'] as const) {
      const value = stage[axis];
      if (
        !Number.isInteger(value) ||
        value < candidate.dpiMin ||
        value > candidate.dpiMax ||
        value % candidate.dpiStep
      ) {
        issues.push({
          field: 'dpi-stage',
          stage: index + 1,
          raw: [value & 255, value >>> 8],
          reason: `stage ${index + 1} reports ${axis.toUpperCase()} as ${value}, outside this model's ${candidate.dpiMin}-${candidate.dpiMax} range or its ${candidate.dpiStep}-DPI step; the raw bytes are preserved and the stage is not rewritten`
        });
      }
    }
  }
  return {
    profile: snapshot.profile,
    activeStage,
    stageCount,
    pollingRate: pollingRate ?? null,
    stages,
    stagesUsable: !issues.some(issue => issue.field !== 'polling-code'),
    issues
  };
}
/** Strict contract for every write path, expressed on the tolerant reader. Messages unchanged. */
export function decodeRapooSettings(snapshot: RapooSnapshot, candidate: RapooCandidate): RapooSettings {
  const settings = readRapooSettings(snapshot, candidate);
  if (!settings.issues.length) return settings;
  // Re-applied through the same validators, in the same order, so every message and every
  // call site is byte-identical to what callers saw before the split.
  const { stageCount, activeStage, stages } = settings;
  integer(stageCount, 1, 7, 'enabled DPI stage count');
  integer(activeStage, 0, stageCount - 1, 'active DPI stage');
  if (settings.pollingRate === null) throw new Error('Unknown Rapoo polling code.');
  for (const stage of stages.slice(0, stageCount)) {
    validateRapooDpi(stage.x, candidate);
    validateRapooDpi(stage.y, candidate);
  }
  return settings;
}
export function sameRapooSnapshot(left: RapooSnapshot, right: RapooSnapshot): boolean {
  return (
    left.profile === right.profile &&
    (['profileBytes', 'settings', 'y'] as const).every(
      key =>
        left[key].length === right[key].length &&
        left[key].every((value, index) => value === right[key][index])
    )
  );
}
export type RapooChange =
  | { kind: 'dpi'; value: number; stage?: number }
  | { kind: 'polling'; value: number }
  | { kind: 'stage'; value: number }
  | { kind: 'table'; stages: { x: number; y: number }[] };
export interface RapooPatch {
  address: number;
  data: Uint8Array;
}
export function planRapooChange(
  snapshot: RapooSnapshot,
  candidate: RapooCandidate,
  change: RapooChange
): RapooPatch[] {
  const config = decodeRapooSettings(snapshot, candidate),
    base = rapooProfileBase(snapshot.profile);
  if (change.kind === 'table') {
    if (!Array.isArray(change.stages) || change.stages.length < 1 || change.stages.length > 7)
      throw new Error('Rapoo requires one to seven DPI stages.');
    if (change.stages.length <= config.activeStage)
      throw new Error('Select a retained Rapoo stage before removing the active stage.');
    for (const stage of change.stages) {
      if (
        !stage ||
        Object.getPrototypeOf(stage) !== Object.prototype ||
        Object.keys(stage).length !== 2 ||
        !Object.hasOwn(stage, 'x') ||
        !Object.hasOwn(stage, 'y')
      )
        throw new Error('Invalid Rapoo DPI stage.');
      validateRapooDpi(stage.x, candidate);
      validateRapooDpi(stage.y, candidate);
    }
    const patches: RapooPatch[] = [];
    // Initialize both axes before enabling new slots; retain unused slot bytes.
    for (const axis of ['x', 'y'] as const)
      change.stages.forEach((stage, index) => {
        if (stage[axis] !== config.stages[index][axis])
          patches.push({
            address: base + (axis === 'x' ? 648 : 712) + index * 2,
            data: encodeRapooDpi(stage[axis], candidate)
          });
      });
    if (change.stages.length !== config.stageCount)
      patches.push({ address: base + 662, data: Uint8Array.of(change.stages.length - 1) });
    return patches;
  }
  if (change.kind === 'polling') {
    const code = encodeRapooPolling(change.value);
    return code === snapshot.settings[0] ? [] : [{ address: base + 640, data: Uint8Array.of(code) }];
  }
  if (change.kind === 'stage') {
    integer(change.value, 1, config.stageCount, 'DPI stage');
    return change.value === config.activeStage + 1
      ? []
      : [{ address: base + 664, data: Uint8Array.of(change.value - 1) }];
  }
  validateRapooDpi(change.value, candidate);
  const stage = change.stage ?? config.activeStage + 1;
  integer(stage, 1, config.stageCount, 'DPI stage');
  const index = stage - 1,
    existing = config.stages[index],
    patches: RapooPatch[] = [];
  if (existing.x !== change.value)
    patches.push({ address: base + 648 + index * 2, data: encodeRapooDpi(change.value, candidate) });
  if (existing.x === existing.y && existing.y !== change.value)
    patches.push({ address: base + 712 + index * 2, data: encodeRapooDpi(change.value, candidate) });
  return patches;
}
export function applyRapooPatch(snapshot: RapooSnapshot, patch: RapooPatch): RapooSnapshot {
  encodeRapooWrite(patch.address, patch.data);
  const next = structuredClone(snapshot),
    offset = patch.address - rapooProfileBase(snapshot.profile);
  if (offset >= 640 && offset + patch.data.length <= 665) next.settings.set(patch.data, offset - 640);
  else if (offset >= 712 && offset + patch.data.length <= 726) next.y.set(patch.data, offset - 712);
  else throw new Error('Rapoo patch targets a different profile.');
  return next;
}
