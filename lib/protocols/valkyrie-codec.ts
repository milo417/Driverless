import type { ValkyrieCandidate } from './valkyrie-candidates';

// Independent wire codec. Original source is recorded in valkyrie-candidates.
export const VALKYRIE_RATES = Object.freeze([125, 250, 500, 1000, 2000, 4000, 8000]);
const RATE_CODES = [8, 4, 2, 1, 132, 130, 129];
export interface ValkyrieIdentity {
  id: number;
  firmware: number;
}
export interface ValkyrieDpi {
  raw: Uint8Array<ArrayBuffer>;
  active: number;
  stages: { x: number; y: number; rgb: number }[];
}
export function valkyriePacket(command: number, args: readonly number[] = []): Uint8Array<ArrayBuffer> {
  if (
    !Number.isInteger(command) ||
    command < 0 ||
    command > 255 ||
    args.length > 6 ||
    Array.from(args).some(value => !Number.isInteger(value) || value < 0 || value > 255)
  )
    throw new Error('Invalid Valkyrie command.');
  const packet = new Uint8Array(64);
  packet.set([command, ...args]);
  packet[7] = 255 - (packet.slice(0, 7).reduce((sum, value) => sum + value, 0) & 255);
  return packet;
}
/** Report zero has no prefix. Respect the DataView bounds, not its backing buffer. */
export function valkyrieReply(view: DataView, command: number): Uint8Array<ArrayBuffer> | null {
  if (!(view instanceof DataView) || view.byteLength !== 64 || view.getUint8(0) !== command) return null;
  return Uint8Array.from(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
}
export function decodeValkyrieIdentity(raw: Uint8Array, candidate: ValkyrieCandidate): ValkyrieIdentity {
  if (raw.length !== 64 || raw[0] !== 0x8f) throw new Error('Invalid Valkyrie identity reply.');
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength),
    id = view.getUint32(1, true);
  if (!candidate.modelIds.includes(id))
    throw new Error('Valkyrie runtime model does not match the selected USB device.');
  return { id, firmware: view.getUint16(5, true) };
}
/** A value in an already-framed Valkyrie reply that this build cannot interpret. */
export interface ValkyrieReadIssue {
  field: 'active-stage' | 'dpi-table' | 'profile';
  offset: number;
  raw: number[];
  reason: string;
}
export interface ValkyrieDpiReading {
  dpi: ValkyrieDpi;
  issues: ValkyrieReadIssue[];
}
/**
 * Tolerant read of the 0x90 sensor-DPI reply.
 *
 * The 64-byte length and the 0x90 command echo stay fatal — they are what says this reply
 * is the one we asked for. The two value conditions are collected, because the vendor's own
 * getter applies neither: `const i=e[2], n=8, s=[]; for(let r=0;r<n;r++){…}` takes the active
 * stage raw and always reads eight stages at the constant offsets 8+2r, 24+2r and 40+3r,
 * then returns `{current:i, dpis:s}` with no bound on i and no "at least one enabled"
 * requirement. n=8 is a literal, so nothing here is sized by a value.
 * Vendor: vkhub.valkyrie.com.cn/js/54f33508.js. audits/valkyrie/AUDIT.json.
 */
export function readValkyrieDpi(raw: Uint8Array): ValkyrieDpiReading {
  if (raw.length !== 64 || raw[0] !== 0x90) throw new Error('Invalid Valkyrie DPI reply.');
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const stages = Array.from({ length: 8 }, (_, index) => ({
    x: view.getUint16(8 + index * 2, true),
    y: view.getUint16(24 + index * 2, true),
    rgb: (raw[40 + index * 3] << 16) | (raw[41 + index * 3] << 8) | raw[42 + index * 3]
  }));
  const issues: ValkyrieReadIssue[] = [];
  if (raw[2] > 7)
    issues.push({
      field: 'active-stage',
      offset: 2,
      raw: [raw[2]],
      reason: `active stage ${raw[2]} is outside the eight this reply carries; the raw byte is preserved and no stage is assumed current`
    });
  if (stages.every(stage => stage.x === 0))
    issues.push({
      field: 'dpi-table',
      offset: 8,
      raw: [...raw.slice(8, 24)],
      reason: 'every stage reports X as zero; the raw table is preserved and no stage is assumed enabled'
    });
  return { dpi: { raw: Uint8Array.from(raw), active: raw[2], stages }, issues };
}
export function decodeValkyrieDpi(raw: Uint8Array): ValkyrieDpi {
  const reading = readValkyrieDpi(raw);
  if (reading.issues.some(issue => issue.field === 'active-stage'))
    throw new Error('Invalid Valkyrie DPI reply.'); // value: the active-stage bound is a value; readValkyrieDpi degrades it and this strict layer guards the write boundary
  if (reading.issues.length) throw new Error('Valkyrie did not return any enabled DPI stage.'); // value: an all-zero stage table is a value, not a missing answer
  return reading.dpi;
}
export function valkyrieDpiKey(dpi: ValkyrieDpi): string {
  return `${dpi.active}:${Array.from(dpi.raw.slice(8)).join(',')}`;
}
export function validValkyrieDpi(value: number, candidate: ValkyrieCandidate): boolean {
  return Number.isInteger(value) && value >= 50 && value <= candidate.dpiMax && value % 50 === 0;
}
/** The official UI writes a six-slot count. Never collapse live slots 7 or 8. */
export function valkyrieDpiWritable(dpi: ValkyrieDpi, candidate: ValkyrieCandidate): boolean {
  return (
    dpi.active < 6 &&
    validValkyrieDpi(dpi.stages[dpi.active].x, candidate) &&
    dpi.stages.slice(6).every(stage => stage.x === 0 && stage.y === 0) &&
    dpi.stages.slice(0, 6).some(stage => stage.rgb !== 0)
  );
}
export function valkyrieDpiPacket(
  dpi: ValkyrieDpi,
  profile: number,
  candidate: ValkyrieCandidate
): Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(profile) || profile < 0 || profile > 7 || !valkyrieDpiWritable(dpi, candidate))
    throw new Error('Valkyrie DPI table is outside the confirmed six-stage write scope.');
  const packet = valkyriePacket(0x10, [profile, dpi.active, 6]);
  packet.set(dpi.raw.slice(8), 8);
  return packet;
}
export function patchValkyrieDpi(
  dpi: ValkyrieDpi,
  stage: number,
  value: number,
  candidate: ValkyrieCandidate
): ValkyrieDpi {
  if (
    !valkyrieDpiWritable(dpi, candidate) ||
    !Number.isInteger(stage) ||
    stage < 0 ||
    stage > 5 ||
    !validValkyrieDpi(value, candidate) ||
    !validValkyrieDpi(dpi.stages[stage].x, candidate)
  )
    throw new Error('Unsupported or disabled Valkyrie DPI stage.');
  const raw = Uint8Array.from(dpi.raw),
    view = new DataView(raw.buffer);
  view.setUint16(8 + stage * 2, value, true);
  if (dpi.stages[stage].x === dpi.stages[stage].y) view.setUint16(24 + stage * 2, value, true);
  return decodeValkyrieDpi(raw);
}
// Pinned app model -> sensor -> supportIndependentXyDpi. Lite is excluded.
export function valkyrieIndependentAxes(identity: ValkyrieIdentity, candidate: ValkyrieCandidate): boolean {
  return (
    candidate.vendorId === 0x374a &&
    candidate.modelIds.includes(identity.id) &&
    ((candidate.productId === 0xa321 && identity.id === 2914) ||
      (candidate.productId === 0xa328 && [3395, 3572].includes(identity.id)))
  );
}
/** Zero-based enabled slot; untouched words and RGB stay byte-identical. */
export function patchValkyrieDpiGroup(
  dpi: ValkyrieDpi,
  stage: number,
  kind: 'axes' | 'color',
  values: Readonly<Record<string, number>>,
  candidate: ValkyrieCandidate,
  identity: ValkyrieIdentity
): ValkyrieDpi {
  const known =
    valkyrieIndependentAxes(identity, candidate) ||
    (candidate.vendorId === 0x374a &&
      candidate.productId === 0xa318 &&
      identity.id === 3090 &&
      candidate.modelIds.includes(identity.id));
  if (!known || !['axes', 'color'].includes(kind))
    throw new Error('Unsupported Valkyrie stage group or model.');
  const keys = kind === 'axes' ? ['x', 'y'] : ['r', 'g', 'b'];
  if (
    !values ||
    Object.getPrototypeOf(values) !== Object.prototype ||
    Object.keys(values).length !== keys.length ||
    !keys.every(key => Object.hasOwn(values, key))
  )
    throw new Error('Invalid Valkyrie stage group fields.');
  const current = decodeValkyrieDpi(dpi.raw);
  if (
    !valkyrieDpiWritable(current, candidate) ||
    !Number.isInteger(stage) ||
    stage < 0 ||
    stage > 5 ||
    !validValkyrieDpi(current.stages[stage].x, candidate)
  )
    throw new Error('Valkyrie stage group is outside the enabled six-stage write scope.');
  const raw = Uint8Array.from(current.raw),
    view = new DataView(raw.buffer);
  if (kind === 'axes') {
    if (
      !valkyrieIndependentAxes(identity, candidate) ||
      !validValkyrieDpi(current.stages[stage].y, candidate) ||
      !keys.every(key => validValkyrieDpi(values[key], candidate))
    )
      throw new Error('Valkyrie independent axes are unavailable or invalid.');
    view.setUint16(8 + stage * 2, values.x, true);
    view.setUint16(24 + stage * 2, values.y, true);
  } else {
    if (!keys.every(key => Number.isInteger(values[key]) && values[key] >= 0 && values[key] <= 255))
      throw new Error('Invalid Valkyrie RGB bytes.');
    raw.set([values.r, values.g, values.b], 40 + stage * 3);
  }
  const next = decodeValkyrieDpi(raw);
  if (!valkyrieDpiWritable(next, candidate)) throw new Error('Valkyrie DPI colors cannot all be zero.');
  return next;
}
export function decodeValkyrieRate(code: number): number | undefined {
  const index = RATE_CODES.indexOf(code);
  return index < 0 ? undefined : VALKYRIE_RATES[index];
}
export function valkyrieRatePacket(rate: number, candidate: ValkyrieCandidate): Uint8Array<ArrayBuffer> {
  const index = VALKYRIE_RATES.indexOf(rate);
  if (index < 0 || rate > candidate.pollingMax) throw new Error('Unsupported Valkyrie USB polling rate.');
  return valkyriePacket(8, [RATE_CODES[index]]);
}
