// G HUB 2026.5.939708 native contract, lghub_agent.exe SHA-256 7a3813b9…31768ae2.
// Exact functions, byte spans and UI LOD labels: research/artifacts/ghub-round4-2202-native-20260909.json.
import { validDpi, type DpiLimits } from './hidpp-codec';

export const HIDPP_EXTENDED_MAX_PAGES = 64;
const MAX_VALUES = 4096;

export interface ExtendedDpiCapabilities {
  lodCount: number;
  flags: number;
  independentY: boolean;
  lod: boolean;
  tuning: boolean;
  /** Flag bits the vendor contract does not define. Present bits withhold writes, never reads. */
  unknownFlags: number;
}
export interface ExtendedDpiParameters {
  x: number;
  defaultX: number;
  y: number;
  defaultY: number;
  lod: number;
}
export interface ExtendedDpiSnapshot {
  count: number;
  capabilities: ExtendedDpiCapabilities;
  /** Fields read but not decoded. A non-empty list makes the snapshot read-only. */
  issues?: string[];
  x: DpiLimits;
  y?: DpiLimits;
  lodOptions: number[];
  parameters: ExtendedDpiParameters;
}

const hex = (data: Uint8Array) => [...data].map(byte => byte.toString(16).padStart(2, '0')).join(' ');
export function decodeExtendedCapabilities(data: Uint8Array, sensor = 0): ExtendedDpiCapabilities {
  // Name the byte that failed. Without it a field report of this error carries no
  // information at all, and the reply is the only evidence a user can supply.
  // Vendor contract, Fn1: byte0 echoes the sensor, byte1 is the LOD option count,
  // byte2 is a flag field in which G HUB defines bits 0-3 only.
  // Only the two conditions the native decoder itself enforces are fatal: without a
  // 3-byte reply and a matching sensor echo there is no record to read.
  // An unbounded count and undefined flag bits are NOT fatal. G HUB copies byte1 with
  // no upper bound, and no Fn2/Fn3/Fn4/Fn5 parser branches on a capability bit, so an
  // unknown bit cannot shift a later offset. Both facts are proven against
  // lghub_agent.exe 7a3813b9…31768ae2 in the 03-logitech-razer hidpp2202-boundaries-v3
  // stage, findings CAP-COUNT, CAP-LAYOUT and CAP-APPLICABILITY.
  const reason =
    data.length < 3
      ? `reply is ${data.length} bytes, expected at least 3`
      : data[0] !== sensor
        ? `sensor echo is ${data[0]}, expected ${sensor}`
        : '';
  if (reason) throw new Error(`Invalid extended DPI capabilities: ${reason}. Reply bytes: ${hex(data)}`);
  return {
    lodCount: data[1],
    flags: data[2],
    independentY: !!(data[2] & 1),
    lod: !!(data[2] & 2),
    tuning: !!(data[2] & 4),
    unknownFlags: data[2] & 0xf0
  };
}

/** A byte can finish on the following page: each long reply has 13 stream bytes. */
export class ExtendedDpiRangeDecoder {
  private bytes: number[] = [];
  private nextPage = 0;
  private finished = false;

  constructor(
    private axis: 0 | 1,
    private sensor = 0
  ) {}

  add(data: Uint8Array, page: number): DpiLimits | undefined {
    if (
      this.finished ||
      page !== this.nextPage ||
      page >= HIDPP_EXTENDED_MAX_PAGES ||
      data.length < 4 ||
      data.length > 16 ||
      data[0] !== this.sensor ||
      data[1] !== this.axis ||
      data[2] !== page
    )
      throw new Error('Invalid extended DPI range page.');
    this.nextPage++;
    this.bytes.push(...data.slice(3));
    for (let i = 0; i + 1 < this.bytes.length; i += 2) {
      if (this.bytes[i] === 0 && this.bytes[i + 1] === 0) {
        this.finished = true;
        return decodeExtendedRangeWords(this.bytes.slice(0, i));
      }
    }
    if (this.nextPage === HIDPP_EXTENDED_MAX_PAGES) throw new Error('Unterminated extended DPI ranges.');
    return undefined;
  }
}

function decodeExtendedRangeWords(bytes: readonly number[]): DpiLimits {
  const tokens: number[] = [];
  for (let i = 0; i < bytes.length; i += 2) tokens.push(bytes[i] * 256 + bytes[i + 1]);
  if (!tokens.length) throw new Error('Empty extended DPI ranges.');
  const marker = (word: number) => word >> 8 === 0xe0;
  const bounds = tokens.filter(word => !marker(word));
  if (!bounds.length || bounds.some((value, i) => value < 1 || (i > 0 && value <= bounds[i - 1])))
    throw new Error('Invalid extended DPI bounds.');
  if (!tokens.some(marker)) return { min: bounds[0], max: bounds.at(-1)!, step: 1, values: bounds };
  // Native constructs each range from two consecutive bounds and one E0xx step.
  if (tokens.length !== bounds.length * 2 - 1 || tokens.some((word, i) => marker(word) !== !!(i % 2)))
    throw new Error('Incomplete extended DPI range.');
  const ranges: { min: number; max: number; step: number }[] = [];
  for (let i = 0; i + 2 < tokens.length; i += 2) {
    const min = tokens[i],
      step = tokens[i + 1] & 255,
      max = tokens[i + 2];
    if (!step || (max - min) % step) throw new Error('Invalid extended DPI step.');
    ranges.push({ min, max, step });
  }
  if (ranges.length === 1) return ranges[0];
  const values: number[] = [];
  for (const range of ranges) {
    if (values.length + (range.max - range.min) / range.step + 1 > MAX_VALUES)
      throw new Error('Extended DPI option limit exceeded.');
    for (let value = range.min; value <= range.max; value += range.step)
      if (value !== values.at(-1)) values.push(value);
  }
  return { min: values[0], max: values.at(-1)!, step: 1, values };
}

/** Marks a failure the caller may treat as a local gap. Identity failures never carry it. */
export const EXTENDED_DPI_DEGRADABLE = Symbol.for('driverless.extendedDpiDegradable');
const degradable = (message: string) =>
  Object.assign(new Error(message), { [EXTENDED_DPI_DEGRADABLE]: true });
export function isExtendedDpiDegradable(error: unknown): boolean {
  return (
    !!error &&
    typeof error === 'object' &&
    (error as Record<symbol, unknown>)[EXTENDED_DPI_DEGRADABLE] === true
  );
}
export function decodeExtendedLodOptions(data: Uint8Array, count: number, sensor = 0): number[] {
  // A wrong sensor echo or a truncated reply is an identity/framing failure: this
  // reply is not the one that was asked for, so it stays fatal and is never degraded.
  if (data.length < 1 || data[0] !== sensor)
    throw new Error(`Invalid extended LOD list: sensor echo is ${data[0]}, expected ${sensor}.`);
  if (!Number.isInteger(count) || count < 1 || data.length < count + 1)
    throw new Error('Invalid extended LOD list: reply is shorter than the reported option count.');
  // The remaining two are value problems inside an optional feature. The vendor's Fn4
  // enforces neither, so refusing the whole device over them has no support; they make
  // LOD unavailable and withhold writes instead.
  if (count > 4)
    throw degradable(`Unsupported extended LOD option count ${count}: this build reads at most 4.`);
  const options = Array.from(data.slice(1, count + 1));
  if (options.some(value => value > 3) || new Set(options).size !== options.length)
    throw degradable('Invalid extended LOD options.');
  return options;
}

export function decodeExtendedParameters(data: Uint8Array, sensor = 0): ExtendedDpiParameters {
  if (data.length < 10 || data[0] !== sensor || data[9] > 3)
    throw new Error('Invalid extended DPI readback.');
  const word = (offset: number) => data[offset] * 256 + data[offset + 1];
  return { x: word(1), defaultX: word(3), y: word(5), defaultY: word(7), lod: data[9] };
}

export function validateExtendedParameters(snapshot: ExtendedDpiSnapshot): void {
  const { parameters: p, capabilities: c, x, y } = snapshot;
  // Zero is observable but its enabled-axis write semantics are not established.
  const reported = (value: number, limits: DpiLimits) => value === 0 || validDpi(value, limits);
  // The LOD membership test is skipped when the option list itself could not be read:
  // there is nothing to test against, and that gap already forces the snapshot read-only.
  const lodUnknown = !!snapshot.issues?.length && !snapshot.lodOptions.length;
  if (
    !reported(p.x, x) ||
    !reported(p.defaultX, x) ||
    (c.independentY && (!y || !reported(p.y, y) || !reported(p.defaultY, y))) ||
    (c.lod && !lodUnknown && p.lod !== 0 && !snapshot.lodOptions.includes(p.lod))
  )
    throw new Error('Extended DPI readback is outside the reported options.');
}

export function extendedDpiWritable(snapshot: ExtendedDpiSnapshot): boolean {
  const { parameters: p, capabilities: c } = snapshot;
  // A write re-sends the whole parameter group, so anything this build did not read
  // would be replaced by a guess. Undefined flag bits and undecoded fields both stop it.
  if (c.unknownFlags || snapshot.issues?.length) return false;
  return p.x !== 0 && (!c.independentY || p.y !== 0) && (!c.lod || p.lod !== 0);
}

export function encodeExtendedParameters(
  parameters: ExtendedDpiParameters,
  capabilities: ExtendedDpiCapabilities
): number[] {
  const { x, y, lod } = parameters;
  if (
    ![x, y, lod].every(Number.isInteger) ||
    x < 1 ||
    x > 0xffff ||
    y < 0 ||
    y > 0xffff ||
    lod < 0 ||
    lod > 3
  )
    throw new Error('Invalid extended DPI write parameters.');
  const targetY = capabilities.independentY ? y : 0;
  const targetLod = capabilities.lod ? lod : 0;
  return [0, x >> 8, x & 255, targetY >> 8, targetY & 255, targetLod];
}
