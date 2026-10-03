import type { AtkEepromSensor } from './atk-eeprom-candidates';
import {
  isNativeEepromSensor,
  nativeEepromTable,
  nativeEepromDpiValues,
  type NativeEepromSensor
} from './atk-native-eeprom-data';

export const EEPROM_REPORT_ID = 8;
export type EepromDpiFormat = 'vgn' | AtkEepromSensor | NativeEepromSensor;
export type EepromSimpleCommand = 'identity' | 'profile' | 'online' | 'battery' | 'firmware';
const commands = { identity: 16, profile: 14, online: 3, battery: 4, firmware: 18 } as const;
const rates: Readonly<Record<number, number>> = {
  125: 8,
  250: 4,
  500: 2,
  1000: 1,
  2000: 16,
  4000: 32,
  8000: 64
};

function checksum(bytes: Uint8Array): number {
  return (0x55 - EEPROM_REPORT_ID - bytes.subarray(0, 15).reduce((sum, byte) => sum + byte, 0)) & 255;
}
function finish(bytes: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  bytes[15] = checksum(bytes);
  return bytes;
}
function range(address: number, length: number): void {
  if (
    !Number.isInteger(address) ||
    address < 0 ||
    address > 65535 ||
    !Number.isInteger(length) ||
    length < 1 ||
    length > 10 ||
    address + length > 65536
  )
    throw new Error('Invalid EEPROM transfer range.');
}
export function encodeEepromSimple(command: EepromSimpleCommand): Uint8Array<ArrayBuffer> {
  if (!Object.hasOwn(commands, command)) throw new Error('Unknown EEPROM query.');
  const frame = new Uint8Array(16);
  frame[0] = commands[command];
  return finish(frame);
}
export function encodeEepromHandshake(challenge: Uint8Array): Uint8Array<ArrayBuffer> {
  if (!(challenge instanceof Uint8Array) || challenge.length !== 4)
    throw new Error('Handshake requires four challenge bytes.');
  const frame = new Uint8Array(16);
  frame[0] = 1;
  frame[4] = 8;
  frame.set(challenge, 5);
  return finish(frame);
}
export function encodeEepromRead(address: number, length: number): Uint8Array<ArrayBuffer> {
  range(address, length);
  const frame = new Uint8Array(16);
  frame.set([8, 0, address >> 8, address & 255, length]);
  return finish(frame);
}
export function encodeEepromConfigWrite(address: number, data: Uint8Array): Uint8Array<ArrayBuffer> {
  if (!(data instanceof Uint8Array)) throw new Error('EEPROM data must be bytes.');
  range(address, data.length);
  const system = address === 0 && data.length === 10;
  const dpiPair = [12, 20, 28, 36].includes(address) && data.length === 8;
  const control =
    ([10, 169, 171, 173, 175, 177].includes(address) && data.length === 2) ||
    (address === 169 && data.length === 10) ||
    (address === 181 && data.length === 6);
  if (!system && !dpiPair && !control) throw new Error('EEPROM write range is not implemented.');
  const frame = new Uint8Array(16);
  frame.set([7, 0, address >> 8, address & 255, data.length]);
  frame.set(data, 5);
  return finish(frame);
}
/** Separate entry points keep button, shortcut and macro writes bounded to their own records. */
export function encodeEepromButtonWrite(button: number, data: Uint8Array): Uint8Array<ArrayBuffer> {
  if (
    !Number.isInteger(button) ||
    button < 1 ||
    button > 6 ||
    !(data instanceof Uint8Array) ||
    data.length !== 4
  )
    throw Error('Invalid EEPROM button write.');
  return encodeBoundedWrite(96 + (button - 1) * 4, data);
}
export function encodeEepromShortcutWrite(
  button: number,
  offset: number,
  data: Uint8Array
): Uint8Array<ArrayBuffer> {
  if (
    !Number.isInteger(button) ||
    button < 1 ||
    button > 6 ||
    !Number.isInteger(offset) ||
    offset < 0 ||
    offset + data.length > 20
  )
    throw Error('Invalid EEPROM shortcut write.');
  return encodeBoundedWrite(256 + (button - 1) * 32 + offset, data);
}
export function encodeEepromMacroWrite(
  slot: number,
  offset: number,
  data: Uint8Array,
  family: 'atk' | 'vgn'
): Uint8Array<ArrayBuffer> {
  if (
    !['atk', 'vgn'].includes(family) ||
    !Number.isInteger(slot) ||
    slot < 1 ||
    slot > (family === 'atk' ? 12 : 6) ||
    !Number.isInteger(offset) ||
    offset < 0 ||
    offset + data.length > 384
  )
    throw Error('Invalid EEPROM macro write.');
  return encodeBoundedWrite(768 + (slot - 1) * 384 + offset, data);
}
function encodeBoundedWrite(address: number, data: Uint8Array): Uint8Array<ArrayBuffer> {
  if (!(data instanceof Uint8Array)) throw Error('EEPROM data must be bytes.');
  range(address, data.length);
  const frame = new Uint8Array(16);
  frame.set([7, 0, address >> 8, address & 255, data.length]);
  frame.set(data, 5);
  return finish(frame);
}
function responseFrame(view: DataView, request: Uint8Array): Uint8Array {
  if (!(view instanceof DataView) || view.byteLength !== 16 || request.length !== 16)
    throw new Error('EEPROM response must contain exactly 16 bytes.');
  const frame = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  if (frame[0] !== request[0]) throw new Error('EEPROM response command mismatch.');
  if (frame[4] > 10 || frame[15] !== checksum(frame))
    throw new Error('EEPROM response checksum or length is invalid.');
  if (request[0] === 8 && (frame[2] !== request[2] || frame[3] !== request[3] || frame[4] !== request[4]))
    throw new Error('EEPROM response address or byte count mismatch.');
  return frame;
}
export function decodeEepromResponse(view: DataView, request: Uint8Array): Uint8Array {
  const frame = responseFrame(view, request);
  if (frame[1] !== 0) throw new Error('EEPROM response status mismatch.');
  return frame.slice(5, 5 + frame[4]);
}
/** VGN explicitly treats profile status 1 as a fixed-profile device. */
export function decodeEepromProfileResponse(view: DataView, request: Uint8Array): number | null {
  const frame = responseFrame(view, request);
  if (request[0] !== 14) throw new Error('Expected the current-profile query.');
  if (frame[1] === 1) return null;
  if (frame[1] !== 0 || frame[4] < 1) throw new Error('Invalid current-profile response.');
  return frame[5];
}
export function decodeEepromScalar(bytes: Uint8Array, offset = 0): number {
  if (
    !Number.isInteger(offset) ||
    offset < 0 ||
    offset + 2 > bytes.length ||
    ((bytes[offset] + bytes[offset + 1]) & 255) !== 0x55
  )
    throw new Error('EEPROM scalar checksum is invalid.');
  return bytes[offset];
}
export function updateEepromScalar(bytes: Uint8Array, offset: number, value: number): Uint8Array {
  if (
    !Number.isInteger(value) ||
    value < 0 ||
    value > 255 ||
    !Number.isInteger(offset) ||
    offset < 0 ||
    offset + 2 > bytes.length
  )
    throw new Error('Invalid EEPROM scalar.');
  const result = bytes.slice();
  result[offset] = value;
  result[offset + 1] = (0x55 - value) & 255;
  return result;
}
export function encodeEepromRate(rate: number): number {
  if (!Number.isInteger(rate) || !Object.hasOwn(rates, rate))
    throw new Error('Unsupported EEPROM polling rate.');
  return rates[rate];
}
/**
 * Tolerant read. An unrecognised code returns null instead of failing the record.
 * Vendor behaviour, proven against ATK hub 3.2.25 and the VGN bundle in the
 * 05-other-required eeprom16-value-audit stage, finding RATE-90: a table miss
 * yields NaN without throwing, the vendor keeps reading DPI and the wheel, and the
 * raw byte is preserved. The code never enters an address, step or length
 * computation, so an unknown value cannot move any later field.
 */
export function readEepromRate(value: number): number | null {
  const rate = Object.keys(rates).find(key => rates[Number(key)] === value);
  return rate === undefined ? null : Number(rate);
}
export function decodeEepromRate(value: number): number {
  const rate = readEepromRate(value);
  if (rate === null) throw new Error('Unknown EEPROM polling rate code.');
  return rate;
}
export function encodeEepromRateScalarWrite(rate: number): Uint8Array<ArrayBuffer> {
  const value = encodeEepromRate(rate);
  return encodeBoundedWrite(0, Uint8Array.of(value, (85 - value) & 255));
}
/** Active-stage selection changes only the index/complement pair, never count or DPI records. */
export function encodeEepromActiveStageWrite(index: number): Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(index) || index < 0 || index > 7)
    throw new Error('Unsupported EEPROM active stage index.');
  return encodeBoundedWrite(4, Uint8Array.of(index, 85 - index));
}
export function encodeEepromSensorModeWrite(mode: number): Uint8Array<ArrayBuffer> {
  if (mode !== 0 && mode !== 1) throw new Error('Unsupported EEPROM sensor mode.');
  return encodeBoundedWrite(185, Uint8Array.of(mode, 85 - mode));
}
export function eepromDpiValues(format: EepromDpiFormat): number[] {
  if (isNativeEepromSensor(format)) return nativeEepromDpiValues(format);
  if (format === 'PAW3950Ultra')
    return [
      ...Array.from({ length: 1000 }, (_, i) => (i + 1) * 10),
      ...Array.from({ length: 400 }, (_, i) => 10050 + i * 50),
      ...Array.from({ length: 120 }, (_, i) => 30100 + i * 100)
    ];
  if (!['vgn', 'PAW3395', 'PAW3395Ultra', 'PAW3950', 'PAW3950DM'].includes(format))
    throw new Error('Unknown EEPROM sensor encoding.');
  // A common native range established in both vendor bundles. Higher sensor
  // modes remain readable but are not offered without a model-specific bound.
  return Array.from({ length: 520 }, (_, i) => (i + 1) * 50);
}
function encodeAxis(value: number, format: EepromDpiFormat): { low: number; high: number; mode: number } {
  if (!Number.isInteger(value) || !eepromDpiValues(format).includes(value))
    throw new Error('DPI is outside this sensor’s supported values.');
  if (isNativeEepromSensor(format)) {
    const doubled = value > 10000,
      row = nativeEepromTable(format).find(row => row[doubled ? 2 : 1] === value);
    if (!row) throw new Error('No native EEPROM DPI code represents this value.');
    return { low: row[0], high: 0, mode: doubled ? 2 : 0 };
  }
  let encoded: number;
  let mode = 0;
  if (format === 'PAW3950Ultra') {
    if (value <= 10000) encoded = value / 10 - 1;
    else {
      mode = value > 30000 ? 3 : 2;
      encoded = ((value > 30000 ? value / 2 : value) - 10050) / 50;
    }
  } else encoded = value / 50 - 1;
  return { low: encoded & 255, high: (encoded >> 8) & 3, mode };
}
export function encodeEepromDpi(x: number, y: number, format: EepromDpiFormat): Uint8Array {
  const ax = encodeAxis(x, format);
  const ay = encodeAxis(y, format);
  const flags = ax.mode | (ax.high << 2) | (ay.mode << 4) | (ay.high << 6);
  return Uint8Array.of(ax.low, ay.low, flags, (0x55 - ax.low - ay.low - flags) & 255);
}
/** One axis that was read but not decoded. Its stored bytes are preserved untouched. */
export interface EepromDpiReading {
  x: number | null;
  y: number | null;
  issues: string[];
}
/**
 * Tolerant read. The checksum stays fatal: it is framing, and a record that fails it
 * is not the record that was asked for. Every value condition below degrades instead,
 * because none of them moves a later field and the vendor rejects none of them.
 * Evidence: eeprom16-value-audit findings NATIVE-DPI-136, DPI-MODE-142, DPI-RANGE-144.
 */
export function readEepromDpi(bytes: Uint8Array, format: EepromDpiFormat): EepromDpiReading {
  if (
    !(bytes instanceof Uint8Array) ||
    bytes.length !== 4 ||
    (bytes.reduce((sum, b) => sum + b, 0) & 255) !== 0x55
  )
    throw new Error('EEPROM DPI checksum is invalid.');
  const issues: string[] = [];
  const axis = (label: 'X' | 'Y', low: number, nibble: number): number | null => {
    const unknown = (reason: string) => {
      issues.push(`${label}: ${reason}`);
      return null;
    };
    if (isNativeEepromSensor(format)) {
      const row = nativeEepromTable(format).find(row => row[0] === low),
        value = row?.[nibble & 2 ? 2 : 1];
      // The vendor keeps a preset (18000, or 16000 on PAW3315) when the table misses.
      // That preset is not the device's setting, so it is never reported as one.
      if ((nibble & ~2) !== 0 || !value)
        return unknown(
          `native DPI code ${low} with flags 0x${nibble.toString(16)} is not in the ${format} table`
        );
      return value;
    }
    const raw = low + ((nibble >> 2) & 3) * 256;
    let value: number;
    if (format === 'PAW3950Ultra') value = nibble & 2 ? 10050 + raw * 50 : (raw + 1) * 10;
    else {
      // Both vendors were read directly for this one; the reason is not that the bit is
      // a mystery, it is that the two families disagree about it.
      //
      // ATK (hub 3.2.25, SHA256 9e597801d933b595…) decodes PAW3950/3950DM/3395Ultra/3395
      // as `o=50*(1+(e|(12&n)>>2<<8)); 1&n && (o*=2)`. Bits 1 and 5 are never read, so on
      // ATK the bit carries nothing and the value is the same with it set or clear.
      //
      // VGN (index-LRMymwW9, SHA256 482cbdbd6066d752…) ends eepromValueToDpi with
      // `r && (type=="OM76" ? i*=10 : type=="3315" ? i=i : i*=2)`, where r is this bit.
      // On its generic branch the bit doubles the value.
      //
      // One codec serves both families, and a format label does not say which vendor's
      // app last wrote the record. Reading the bit as ATK does halves a VGN setting;
      // reading it as VGN does doubles an ATK one. Either way a real DPI would be
      // misreported, so the axis is reported unread instead.
      if (nibble & 2)
        return unknown(
          `mode bit set on ${format}: ATK never reads this bit, VGN doubles the value with it; one of the two readings would misreport a real setting`
        );
      value = (raw + 1) * 50;
    }
    if (nibble & 1) value *= 2;
    // No vendor rejection exists here. The ordinary formula is already bounded by its
    // byte domain; the one substantive limit is the PAW3950Ultra 42000 threshold.
    if (!Number.isInteger(value) || value < 1 || value > (format === 'PAW3950Ultra' ? 42000 : 102400))
      return unknown(`decoded DPI ${value} is outside the reviewed range for ${format}`);
    return value;
  };
  const x = axis('X', bytes[0], bytes[2] & 15),
    y = axis('Y', bytes[1], bytes[2] >> 4);
  return { x, y, issues };
}
export interface EepromSystemReading {
  count: number;
  active: number;
  rate: number | null;
  /** False when count/active cannot index the stage table. Callers must not use them. */
  stagesUsable: boolean;
  issues: string[];
}
/**
 * Tolerant read. Row length stays fatal because it is framing. Neither vendor
 * validates count or active: the ATK getter writes the raw bytes straight into
 * dpiTotal/dpiLevel and keeps going, and neither uses them to size a read. ATK always
 * reads the four fixed eight-byte blocks at 12/20/28/36, and VGN bounds its loop by
 * min(enableMaxDpi, dpis.length) rather than by this field, so a bad value cannot
 * change the record layout. Evidence: eeprom16-value-audit findings COUNT-ACTIVE-152
 * and RATE-90. They are reported as unusable rather than trusted, because the audit
 * is explicit that a bad index must never reach a consumer unchecked.
 */
export function readEepromSystem(system: Uint8Array): EepromSystemReading {
  if (system.length !== 10) throw new Error('EEPROM system row must contain exactly ten bytes.');
  const count = decodeEepromScalar(system, 2);
  const active = decodeEepromScalar(system, 4);
  const issues: string[] = [];
  const stagesUsable = count >= 1 && count <= 8 && active < count;
  if (!stagesUsable)
    issues.push(`stage count ${count} with active stage ${active} cannot index the eight-stage table`);
  const code = decodeEepromScalar(system);
  const rate = readEepromRate(code);
  if (rate === null) issues.push(`polling rate code ${code} is not in the reviewed table`);
  return { count, active, rate, stagesUsable, issues };
}
