import { getPulsarCIdentity, type PulsarCIdentity } from './pulsar-cmouse-candidates';

export const PULSAR_C_REPORT = 8;
export const PULSAR_C_RATES = [125, 250, 500, 1000, 2000, 4000, 8000] as const;
const sum = (bytes: Uint8Array) => bytes.reduce((total, value) => total + value, 0) & 255;
const integer = (value: number, min: number, max: number) =>
  Number.isInteger(value) && value >= min && value <= max;
function packet(command: number, address = 0, count = 0, data: Uint8Array = new Uint8Array()): Uint8Array {
  if (!integer(address, 0, 65535) || !integer(count, 0, 10) || address + count > 65536 || data.length > 10)
    throw new Error('Invalid Pulsar cMouse packet.');
  const bytes = new Uint8Array(16);
  bytes.set([command, 0, address >> 8, address & 255, count]);
  bytes.set(data, 5);
  bytes[15] = (0x55 - PULSAR_C_REPORT - sum(bytes)) & 255;
  return bytes;
}
export function encodePulsarCHandshake(challenge: Uint8Array): Uint8Array {
  if (challenge.length !== 4) throw new Error('Pulsar challenge must contain four bytes.');
  const data = new Uint8Array(8);
  data.set(challenge);
  return packet(1, 0, 8, data);
}
export function encodePulsarCOnline(control: boolean): Uint8Array {
  return packet(3, 0, 0, Uint8Array.of(control ? 1 : 0));
}
export function encodePulsarCQuery(command: 'profile' | 'firmware' | 'battery'): Uint8Array {
  return packet(({ profile: 14, firmware: 18, battery: 4 } as const)[command]);
}
export function encodePulsarCRead(address: number, count: number): Uint8Array {
  if (count < 1) throw new Error('Empty Pulsar flash read.');
  return packet(8, address, count);
}
/** Only the reviewed scalar, DPI and stage-color locations may be written. */
export function encodePulsarCWrite(address: number, data: Uint8Array): Uint8Array {
  const scalar = [0, 4, 169, 171, 175].includes(address) && data.length === 2;
  const standard = address >= 12 && address <= 40 && (address - 12) % 4 === 0 && data.length === 4;
  const color = address >= 44 && address <= 72 && (address - 44) % 4 === 0 && data.length === 4;
  const extended = address >= 6912 && address <= 6954 && (address - 6912) % 6 === 0 && data.length === 6;
  if (!scalar && !standard && !color && !extended) throw new Error('Unreviewed Pulsar write location.');
  if (sum(data) !== 0x55) throw new Error('Invalid Pulsar setting checksum.');
  return packet(7, address, data.length, data);
}
/** Preserve the full simple-query reply: its count byte is not a payload length. */
export function decodePulsarCReply(view: DataView, request: Uint8Array, optional = false): Uint8Array | null {
  if (view.byteLength !== 16) throw new Error('Invalid Pulsar reply length.');
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength).slice();
  if (bytes[0] !== request[0]) throw new Error('Pulsar reply command mismatch.');
  if (((sum(bytes) + PULSAR_C_REPORT) & 255) !== 0x55) throw new Error('Invalid Pulsar reply checksum.');
  // The official exchange accepts status 1 before inspecting echoed address or
  // count. Older firmware may use a generic zero-address unsupported reply.
  if (bytes[1] === 1 && optional) return null;
  if (bytes[1] !== 0) throw new Error('Pulsar device rejected the command.');
  if (bytes[2] !== request[2]) throw new Error('Pulsar reply address mismatch.');
  // The official writer correlates command/status/address-high only; SET success
  // is established by a subsequent, complete GET snapshot, never by its ACK.
  if (request[0] === 8 && (bytes[3] !== request[3] || bytes[4] !== request[4]))
    throw new Error('Pulsar flash reply address/count mismatch.');
  return bytes;
}
/** Interpret an already validated optional reply; a full request echo is ambiguous. */
export function decodePulsarCBattery(reply: Uint8Array | null, request: Uint8Array): number | null {
  if (!reply || reply.every((byte, index) => byte === request[index])) return null;
  return reply[5] <= 100 ? reply[5] : null;
}
export interface PulsarCDeviceIdentity extends PulsarCIdentity {
  type: number;
  dongleType: number;
  connection: 'wired' | 'receiver';
  maxRate: number;
}
export function decodePulsarCIdentity(reply: Uint8Array): PulsarCDeviceIdentity {
  const known = getPulsarCIdentity(reply[9], reply[10]);
  const transports = [
    ['receiver', 1000],
    ['receiver', 4000],
    ['wired', 1000],
    ['wired', 8000],
    ['receiver', 2000],
    ['receiver', 8000]
  ] as const;
  const transport = transports[reply[11]];
  if (!known || !transport)
    throw new Error('Pulsar cMouse returned an unknown sensor or connection identity.');
  return {
    ...known,
    type: reply[11],
    dongleType: reply[12],
    connection: transport[0],
    maxRate: transport[1]
  };
}
export function encodePulsarCScalar(value: number): Uint8Array {
  if (!integer(value, 0, 255)) throw new Error('Invalid Pulsar scalar.');
  return Uint8Array.of(value, (0x55 - value) & 255);
}
export function decodePulsarCScalar(bytes: Uint8Array): number {
  if (bytes.length !== 2 || sum(bytes) !== 0x55) throw new Error('Invalid Pulsar scalar checksum.');
  return bytes[0];
}
export function encodePulsarCRate(value: number): Uint8Array {
  if (!(PULSAR_C_RATES as readonly number[]).includes(value))
    throw new Error('Unsupported Pulsar polling rate.');
  return encodePulsarCScalar(value <= 1000 ? 1000 / value : (value / 2000) * 16);
}
export interface PulsarCRateReading {
  /** The scalar as stored. Preserved whether or not this build can name its rate. */
  code: number;
  hz: number | null;
  issue?: string;
}
/**
 * The scalar's length and checksum stay fatal: they establish that these two bytes are a
 * scalar at all. Only the frequency the code maps to is graded as a value. The rate lives
 * at a fixed flash address and neither its code nor its Hz derives any other field's
 * offset, so an unnamed rate costs the rate alone.
 *
 * The vendor's own FlashData_To_ReportRate computes a frequency for every code and hands
 * it on. That substitution is not copied: a code such as 0x18 computes 3000 Hz, and
 * reporting it would state a rate no reviewed source says the firmware can be set to.
 */
export function readPulsarCRate(bytes: Uint8Array): PulsarCRateReading {
  const code = decodePulsarCScalar(bytes);
  const value = code >= 16 ? (code / 16) * 2000 : 1000 / code;
  if ((PULSAR_C_RATES as readonly number[]).includes(value)) return { code, hz: value };
  // Code 0 divides to infinity rather than a frequency. Say that, instead of printing it.
  const computed = Number.isFinite(value)
    ? `computes ${value} Hz, which is not`
    : 'divides to no frequency and is not';
  return {
    code,
    hz: null,
    issue: `report-rate code 0x${code.toString(16)} ${computed} one of the seven rates the reviewed vendor table names`
  };
}
export function pulsarCDpiValues(identity: PulsarCIdentity): number[] {
  const values: number[] = [];
  if (identity.sensor === 'pulsar x1') {
    for (let v = 10; v <= Math.min(10000, identity.dpiMax); v += 10) values.push(v);
    for (let v = 10050; v <= Math.min(30000, identity.dpiMax); v += 50) values.push(v);
    for (let v = 30100; v <= identity.dpiMax; v += 100) values.push(v);
  } else if (identity.sensor === '3950') {
    for (let v = 50; v <= Math.min(30000, identity.dpiMax); v += 50) values.push(v);
    for (let v = 30100; v <= identity.dpiMax; v += 100) values.push(v);
  } else for (let v = 50; v <= identity.dpiMax; v++) values.push(v);
  return values;
}
/** Which of the three value conditions rejected an axis. Never a framing condition. */
export type PulsarCAxisIssueCode = 'range' | 'gap' | 'step';
/**
 * The strict rejection for each of the three codes. `satisfies` closes the chain:
 * widening PulsarCAxisIssueCode without a branch here stops compiling.
 */
function rejectPulsarCAxis(code: PulsarCAxisIssueCode): never {
  if (code === 'range') throw new Error('Unsupported Pulsar DPI.');
  if (code === 'gap') throw new Error('Unsupported Pulsar DPI range.');
  code satisfies 'step';
  throw new Error('Unsupported Pulsar DPI step.');
}
/**
 * The three value conditions this build applies to one axis, returned rather than thrown.
 *
 * None of them selects an offset. The vendor assembles the raw from a record whose base
 * and stride come from the already-decoded sensor type: 12+4*i with the flags at +2 for
 * pulsar x1 and 3950, 6912+6*i with the flags at +4 for 3955. The mode bits change only
 * the arithmetic inside this function. So an axis this build cannot express leaves every
 * other field, the next stage and the stage colors at 44+4*i exactly where they were.
 *
 * 'range' and 'gap' come from the vendor's editor: the model maximum and the per-segment
 * steps constrain what its UI will normalise a value to before writing. Its read path
 * applies neither, which is why they are a write rule here and not a read rule. 'step' is
 * this build's own re-encode of the value it just computed; the vendor never feeds a
 * decoded DPI back through its encoder.
 */
function readAxis(
  value: number,
  identity: PulsarCIdentity
):
  | { raw: number; mode: number; issue?: undefined }
  | { raw?: undefined; mode?: undefined; issue: { code: PulsarCAxisIssueCode; reason: string } } {
  const floor = identity.sensor === 'pulsar x1' ? 10 : 50;
  if (!integer(value, floor, identity.dpiMax))
    return {
      issue: {
        code: 'range',
        reason: `${value} is not a whole DPI within this model's ${floor}-${identity.dpiMax} range`
      }
    };
  let raw: number,
    mode = 0;
  if (identity.sensor === 'pulsar x1') {
    if (value >= 30100) {
      raw = (value / 2 - 10050) / 50;
      mode = 3;
    } else if (value >= 10050 && value <= 30000) {
      raw = (value - 10050) / 50;
      mode = 2;
    } else if (value <= 10000) raw = value / 10 - 1;
    else return { issue: { code: 'gap', reason: `${value} falls between the x1 editor segments` } };
  } else if (identity.sensor === '3950') {
    if (value >= 30100) {
      raw = value / 100 - 1;
      mode = 1;
    } else if (value <= 30000) raw = value / 50 - 1;
    else return { issue: { code: 'gap', reason: `${value} falls between the 3950 editor segments` } };
  } else raw = value - 1;
  if (!Number.isInteger(raw) || raw < 0 || raw > (identity.sensor === '3955' ? 262143 : 1023))
    return {
      issue: { code: 'step', reason: `${value} does not re-encode to a whole ${identity.sensor} step` }
    };
  return { raw, mode };
}
function axis(value: number, identity: PulsarCIdentity): { raw: number; mode: number } {
  const reading = readAxis(value, identity);
  if (reading.issue) rejectPulsarCAxis(reading.issue.code);
  return { raw: reading.raw, mode: reading.mode };
}
export function encodePulsarCDpi(x: number, y: number, identity: PulsarCIdentity): Uint8Array {
  const a = axis(x, identity),
    b = axis(y, identity),
    extended = identity.sensor === '3955';
  const bytes = new Uint8Array(extended ? 6 : 4);
  if (extended) {
    bytes.set([a.raw & 255, (a.raw >> 8) & 255, b.raw & 255, (b.raw >> 8) & 255]);
    bytes[4] = ((a.raw >> 16) << 2) | ((b.raw >> 16) << 6) | a.mode | (b.mode << 4);
  } else {
    bytes.set([a.raw & 255, b.raw & 255]);
    bytes[2] = ((a.raw >> 8) << 2) | ((b.raw >> 8) << 6) | a.mode | (b.mode << 4);
  }
  bytes[bytes.length - 1] = (0x55 - sum(bytes)) & 255;
  return bytes;
}
export interface PulsarCDpiIssue {
  axis: 'x' | 'y';
  code: PulsarCAxisIssueCode;
  reason: string;
}
export interface PulsarCDpiReading {
  /** null where this build cannot express the axis the record actually holds. */
  x: number | null;
  y: number | null;
  issues: PulsarCDpiIssue[];
}
/**
 * Record length and checksum stay fatal, for two different reasons. The 4-vs-6-byte
 * length is chosen by the already-decoded sensor and fixes the record stride, so
 * degrading it would move every following offset. The checksum does not select an
 * offset: it is what establishes that these bytes are one intact DPI record at all,
 * and a record whose integrity cannot be confirmed is not a reading.
 *
 * Noncanonical aliases can be observed. An axis this build cannot express is reported
 * as unread with its reason; the raw bytes stay with the caller, which is what the
 * vendor's own read path does before its editor ever applies a range.
 */
export function readPulsarCDpi(bytes: Uint8Array, identity: PulsarCIdentity): PulsarCDpiReading {
  const extended = identity.sensor === '3955';
  if (bytes.length !== (extended ? 6 : 4) || sum(bytes) !== 0x55)
    throw new Error('Invalid Pulsar DPI record checksum.');
  const flags = bytes[extended ? 4 : 2];
  const issues: PulsarCDpiIssue[] = [];
  const read = (offset: number, nibble: number, name: 'x' | 'y') => {
    const raw =
      bytes[offset] + (extended ? (bytes[offset + 1] << 8) + ((nibble >> 2) << 16) : (nibble >> 2) << 8);
    let value = (raw + 1) * (identity.sensor === 'pulsar x1' ? 10 : identity.sensor === '3950' ? 50 : 1);
    if (nibble & 2) value = identity.sensor === 'pulsar x1' ? value * 5 + 10000 : value * 2;
    if (nibble & 1) value *= 2;
    const reading = readAxis(value, identity);
    if (reading.issue) {
      issues.push({ axis: name, code: reading.issue.code, reason: reading.issue.reason });
      return null;
    }
    return value;
  };
  const x = read(0, flags & 15, 'x');
  return { x, y: read(extended ? 2 : 1, flags >> 4, 'y'), issues };
}
export function decodePulsarCDpi(bytes: Uint8Array, identity: PulsarCIdentity): { x: number; y: number } {
  const reading = readPulsarCDpi(bytes, identity);
  if (reading.issues.length) rejectPulsarCAxis(reading.issues[0].code);
  return { x: reading.x as number, y: reading.y as number };
}
export function encodePulsarCColor(color: { r: number; g: number; b: number }): Uint8Array {
  if (![color.r, color.g, color.b].every(value => integer(value, 0, 255)))
    throw new Error('Invalid Pulsar DPI color.');
  const data = Uint8Array.of(color.r, color.g, color.b, 0);
  data[3] = (0x55 - sum(data)) & 255;
  return data;
}
export function decodePulsarCColor(data: Uint8Array): { r: number; g: number; b: number } | undefined {
  return data.length === 4 && sum(data) === 0x55 ? { r: data[0], g: data[1], b: data[2] } : undefined;
}
