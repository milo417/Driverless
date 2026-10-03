import { sameBytes } from './bytes';
export const GWOLVES_REPORT_ID = 8;
export const GWOLVES_PACKET_BYTES = 16;
export const GWOLVES_PROFILE_BYTES = 44;
// Single-model limit: b49278c4f180.json in .mouselab-local/official-web-full-20260909/gwolves/
// lists DPIMax=32000 for HTXU 33e4:5618, MID=05, UIFolder=JM_056_3950.
// This adapter matches that wired model only; revisit the limit before adding MID=07 / PID=5619.
export const GWOLVES_DPI_LIMITS = { min: 50, max: 32000, step: 50 } as const;
export const GWOLVES_RATES = [125, 250, 500, 1000, 2000, 4000, 8000] as const;
// HTXU 5618 uses XVI=0: bc0525c09f6f.js in the same source directory, function lt,
// anchor "case 2e3:t={value:16". XVI=1 uses a different table and is not covered here.
const RATE_CODES = [8, 4, 2, 1, 16, 32, 64] as const;
/** A number edits X only; an explicit pair sets both axes independently. */
export type GWolvesDpiValue = number | { x: number; y: number };
export interface GWolvesProfile {
  bytes: Uint8Array;
  activeStage: number;
  stages: { x: number; y: number }[];
  pollingRateHz: number;
}

function finish(bytes: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  bytes[15] = (0x55 - GWOLVES_REPORT_ID - bytes.subarray(0, 15).reduce((sum, byte) => sum + byte, 0)) & 255;
  return bytes;
}
function request(command: 7 | 8, address: number, length: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(GWOLVES_PACKET_BYTES);
  bytes[0] = command;
  bytes[2] = address >> 8;
  bytes[3] = address & 255;
  bytes[4] = length;
  return bytes;
}
export function encodeGWolvesRead(address: number, length: number): Uint8Array<ArrayBuffer> {
  if (
    !Number.isInteger(address) ||
    !Number.isInteger(length) ||
    address < 0 ||
    length < 1 ||
    length > 10 ||
    address + length > GWOLVES_PROFILE_BYTES
  )
    throw new Error('Unreviewed G-Wolves read range.');
  return finish(request(8, address, length));
}

/** Exact input-report framing: WebHID inputreport data excludes the report ID. */
export function decodeGWolvesReply(view: DataView, sent: Uint8Array): Uint8Array | null {
  if (!(view instanceof DataView) || view.byteLength !== GWOLVES_PACKET_BYTES)
    throw new Error('Invalid G-Wolves response length.');
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  if (bytes[0] !== sent[0]) return null;
  if (sent[0] === 8 && (bytes[2] !== sent[2] || bytes[3] !== sent[3] || bytes[4] !== sent[4])) return null;
  if (((GWOLVES_REPORT_ID + bytes.reduce((sum, byte) => sum + byte, 0)) & 255) !== 0x55)
    throw new Error('Invalid G-Wolves packet checksum.');
  if (bytes[1] !== 0) throw new Error('G-Wolves device rejected the command.');
  // One captured DPI ACK echoes the full packet, but the official generic
  // SET path guarantees only a command response, not address/data echo.
  // Treat ACK as status only; independent full-profile reads confirm the write.
  if (sent[0] === 7) return new Uint8Array(0);
  return bytes.slice(5, 5 + sent[4]);
}
function scalar(bytes: Uint8Array, offset: number): number {
  if (((bytes[offset] + bytes[offset + 1]) & 255) !== 0x55)
    throw new Error('Invalid G-Wolves scalar checksum.');
  return bytes[offset];
}
export function validGWolvesDpi(value: number): boolean {
  return (
    Number.isInteger(value) &&
    value >= GWOLVES_DPI_LIMITS.min &&
    value <= GWOLVES_DPI_LIMITS.max &&
    value % GWOLVES_DPI_LIMITS.step === 0
  );
}
export function validGWolvesDpiValue(value: GWolvesDpiValue): boolean {
  return typeof value === 'number'
    ? validGWolvesDpi(value)
    : !!value && !Array.isArray(value) && validGWolvesDpi(value.x) && validGWolvesDpi(value.y);
}
/** One field this decoder could not read. The bytes behind it are preserved, never rewritten. */
export interface GWolvesProfileIssue {
  scope: 'polling-rate' | 'dpi';
  /** One-based stage number when the issue belongs to a single stage. */
  stage?: number;
  reason: string;
}
/** Read view: an unreadable field becomes null instead of discarding the whole record. */
export interface GWolvesProfileReading {
  bytes: Uint8Array;
  activeStage: number;
  stages: ({ x: number; y: number } | null)[];
  pollingRateHz: number | null;
  issues: GWolvesProfileIssue[];
}
/**
 * Tolerant read. Length and the stage-count/selection scalars stay fatal because
 * nothing else can be located without them; every other field degrades to null so
 * one unreviewed bit cannot make the whole device unreadable.
 */
export function readGWolvesProfile(bytes: Uint8Array): GWolvesProfileReading {
  if (!(bytes instanceof Uint8Array) || bytes.length !== GWOLVES_PROFILE_BYTES)
    throw new Error('Invalid G-Wolves profile length.');
  const count = scalar(bytes, 2);
  const activeStage = scalar(bytes, 4);
  if (count < 1 || count > 7 || activeStage >= count)
    throw new Error('Invalid G-Wolves DPI stage selection.');
  const issues: GWolvesProfileIssue[] = [];
  let pollingRateHz: number | null = null;
  // Checked before the stages so the strict contract below reports the same field
  // the previous single-pass decoder reported first.
  try {
    const rateCode = scalar(bytes, 0);
    const rateIndex = RATE_CODES.findIndex(code => code === rateCode);
    if (rateIndex < 0) throw new Error('Unknown G-Wolves polling rate.');
    pollingRateHz = GWOLVES_RATES[rateIndex];
  } catch (error) {
    issues.push({ scope: 'polling-rate', reason: error instanceof Error ? error.message : String(error) });
  }
  const stages = Array.from({ length: count }, (_, index): { x: number; y: number } | null => {
    const offset = 12 + index * 4;
    const [lowX, lowY, flags, checksum] = bytes.subarray(offset, offset + 4);
    try {
      if (((lowX + lowY + flags + checksum) & 255) !== 0x55)
        throw new Error('Invalid G-Wolves DPI stage checksum.');
      // Scaling/mode bits have not been fully reviewed. Never erase or guess them.
      if ((flags & 0x33) !== 0) throw new Error('Unreviewed G-Wolves DPI stage mode.');
      const x = (lowX + (((flags >> 2) & 3) << 8) + 1) * 50;
      const y = (lowY + (((flags >> 6) & 3) << 8) + 1) * 50;
      if (!validGWolvesDpi(x) || !validGWolvesDpi(y))
        throw new Error('G-Wolves DPI is outside the reviewed range.');
      return { x, y };
    } catch (error) {
      issues.push({
        scope: 'dpi',
        stage: index + 1,
        reason: error instanceof Error ? error.message : String(error)
      });
      return null;
    }
  });
  return { bytes: Uint8Array.from(bytes), activeStage, stages, pollingRateHz, issues };
}
/**
 * Strict contract, required by every write path: a record with any unreadable field
 * is refused outright. Every write checks the complete 44-byte expected image;
 * unrelated and opaque bytes must remain unchanged.
 * Expressed on the tolerant reader so the two can never disagree about a field.
 */
export function decodeGWolvesProfile(bytes: Uint8Array): GWolvesProfile {
  const reading = readGWolvesProfile(bytes);
  if (reading.issues.length) throw new Error(reading.issues[0].reason);
  return {
    bytes: reading.bytes,
    activeStage: reading.activeStage,
    stages: reading.stages as { x: number; y: number }[],
    pollingRateHz: reading.pollingRateHz as number
  };
}
export function encodeGWolvesDpi(
  profile: GWolvesProfile,
  value: GWolvesDpiValue,
  stage?: number
): { frame: Uint8Array<ArrayBuffer>; expected: Uint8Array } {
  if (!validGWolvesDpiValue(value))
    throw new Error(
      `G-Wolves DPI must be ${GWOLVES_DPI_LIMITS.min}–${GWOLVES_DPI_LIMITS.max} in steps of ${GWOLVES_DPI_LIMITS.step}.`
    );
  // The official per-record writer addresses any stored stage. Public stage
  // numbers are one-based; neither this edit nor its checksum changes selection.
  const current = decodeGWolvesProfile(profile.bytes);
  if (stage !== undefined && (!Number.isInteger(stage) || stage < 1 || stage > current.stages.length))
    throw new Error('G-Wolves DPI stage is not enabled.');
  const index = stage === undefined ? current.activeStage : stage - 1,
    offset = 12 + index * 4;
  const axes = typeof value === 'number' ? { x: value, y: current.stages[index].y } : value;
  // Official 1af622fa1fb4.js, Set_MS_DPIValue_XY: i[0]=l,i[1]=s;
  // i[2]=g<<2|v<<6. This is the four-byte branch, not the 3955 six-byte format.
  const encodedX = axes.x / 50 - 1,
    encodedY = axes.y / 50 - 1;
  const lowX = encodedX & 255,
    lowY = encodedY & 255;
  const flags = ((encodedX >> 8) << 2) | ((encodedY >> 8) << 6);
  const expected = Uint8Array.from(current.bytes);
  expected.set([lowX, lowY, flags, (0x55 - lowX - lowY - flags) & 255], offset);
  const frame = request(7, offset, 4);
  frame.set(expected.subarray(offset, offset + 4), 5);
  return { frame: finish(frame), expected };
}
export function encodeGWolvesPolling(
  profile: GWolvesProfile,
  value: number
): { frame: Uint8Array<ArrayBuffer>; expected: Uint8Array } {
  const index = GWOLVES_RATES.findIndex(rate => rate === value);
  if (index < 0) throw new Error('Unsupported G-Wolves polling rate.');
  const expected = Uint8Array.from(decodeGWolvesProfile(profile.bytes).bytes);
  expected[0] = RATE_CODES[index];
  expected[1] = (0x55 - expected[0]) & 255;
  const frame = request(7, 0, 2);
  frame.set(expected.subarray(0, 2), 5);
  return { frame: finish(frame), expected };
}
export function encodeGWolvesActiveStage(
  profile: GWolvesProfile,
  stage: number
): { frame: Uint8Array<ArrayBuffer>; expected: Uint8Array } {
  const current = decodeGWolvesProfile(profile.bytes);
  if (!Number.isInteger(stage) || stage < 1 || stage > current.stages.length)
    throw new Error('G-Wolves DPI stage is not enabled.');
  const expected = Uint8Array.from(current.bytes);
  expected[4] = stage - 1;
  expected[5] = 86 - stage;
  const frame = request(7, 4, 2);
  frame.set(expected.subarray(4, 6), 5);
  return { frame: finish(frame), expected };
}
export function sameGWolvesProfile(a: Uint8Array, b: Uint8Array): boolean {
  return sameBytes(a, b);
}
