import { STEELSERIES_POLLING } from './steelseries-candidates';
import { steelSeriesDpi, steelSeriesDpiCode } from './steelseries-codec';
import { STEELSERIES_DPI_CODES } from './steelseries-candidates';

export const AEROX3 = Object.freeze({
  vendorId: 0x1038, productId: 0x1836, model: 'Aerox 3',
  firmware: '1.0.22 +1922679c', reportBytes: 64,
  source: 'https://engine.steelseriescdn.com/SteelSeriesGG118.0.0Setup.exe',
});
export const AEROX3_BRIGHTNESS_GROUP = 'steelseries-aerox3-brightness';
export interface AeroxTable { count: number; active: number; codes: number[] }
/** A value in an already-framed 0xAD reply that this build cannot express. */
export interface AeroxReadIssue { field: 'stage-layout' | 'dpi-code'; offset: number; raw: number[]; reason: string }
export interface AeroxTableReading {
  /** null when any stage is unreadable: the table is withheld whole, never shortened. */
  table: AeroxTable | null;
  /** The seven payload bytes verbatim; the session compares these, so a withheld table still keys stability. */
  raw: number[];
  issues: AeroxReadIssue[];
}
export interface AeroxConfig {
  table: AeroxTable | null; tableRaw: number[]; tableIssues: AeroxReadIssue[];
  pollingCode: number; brightness: number; buttons: Uint8Array; reactive: Uint8Array;
}
export interface AeroxEdit { frame: Uint8Array<ArrayBuffer>; expected: AeroxConfig }

// GG's Aerox and Rival 3 maps agree; their frames and stage selectors differ.
export { steelSeriesDpi as aeroxDpi, steelSeriesDpiCode as aeroxDpiCode };
export const aeroxPolling = STEELSERIES_POLLING;

export function aeroxCommand(command: number, ...parameters: number[]): Uint8Array<ArrayBuffer> {
  const bytes = [command, ...parameters];
  if (bytes.length > AEROX3.reportBytes || bytes.some(v => !Number.isInteger(v) || v < 0 || v > 255)) throw new Error('Invalid Aerox command bytes.');
  const frame = new Uint8Array(AEROX3.reportBytes);
  frame.set(bytes);
  return frame;
}
export function aeroxInput(data: DataView): Uint8Array<ArrayBuffer> {
  if (!(data instanceof DataView) || data.byteLength !== AEROX3.reportBytes) throw new Error('Aerox requires a 64-byte input report.');
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice();
}
export function aeroxReply(bytes: Uint8Array, command: number, payloadBytes: number): Uint8Array<ArrayBuffer> {
  if (bytes.length !== 64 || bytes[0] !== command || bytes.slice(1 + payloadBytes).some(Boolean)) throw new Error('Invalid Aerox reply command, length or padding.');
  return bytes.slice(1, 1 + payloadBytes);
}
export function verifyAeroxFirmware(bytes: Uint8Array): void {
  const expected = new TextEncoder().encode(AEROX3.firmware);
  const actual = aeroxReply(bytes, 0x90, expected.length);
  if (actual.some((value, index) => value !== expected[index])) throw new Error('Unreviewed Aerox firmware. Only 1.0.22 +1922679c is implemented.');
}
/**
 * Tolerant read of the 0xAD table reply.
 *
 * Framing stays fatal: aeroxReply's command echo, length and padding are what say this is
 * the table. The two value conditions are collected instead, on SteelSeries' own handler.
 * GG's decrypted `aerox-3.scm` (pid 0x1836, the device this codec targets) parses the same
 * 0xAD payload in `translate_sync_data`:
 *
 *   ((0xAD) (let* ((activeLevel (extract-byte payload 3))
 *                  (cpi-resolution (extract-byte payload (+ 4 activeLevel)))) …
 *
 * It takes byte 3 as the active level and indexes the code with it, bounds neither, never
 * reads the count, and maps the code through an 84-entry `case` whose `else` is
 * `(* cpi-resolution 50)` -- a fallback, not a rejection, and one this build does not copy.
 * The 84 entries are byte-for-byte STEELSERIES_DPI_CODES (diffed, zero mismatches). So the
 * 1..5 count, the active<count bound and "unknown code is fatal" are all this build's.
 * The vendor's ranges live on the *write* struct (batch_resolution: level_max 1..5,
 * active_level 0..4, resolution 1..0xC5), which is exactly where the encoders keep them.
 * Evidence: audits/steelseries-aerox/AUDIT.json.
 *
 * A single unreadable slot withholds the table whole rather than shortening it, and an
 * unread active index is never used to index anything. Disabled slots beyond `count`
 * remain opaque and are preserved until explicitly replaced.
 */
export function readAeroxTable(bytes: Uint8Array): AeroxTableReading {
  const data = aeroxReply(bytes, 0xad, 7);
  const raw = Array.from(data);
  const table = { count: data[0], active: data[1], codes: Array.from(data.slice(2)) };
  const issues: AeroxReadIssue[] = [];
  if (table.count < 1 || table.count > 5 || table.active >= table.count) issues.push({ field: 'stage-layout', offset: 1, raw: [data[0], data[1]],
    reason: `stage count ${table.count} with active stage ${table.active} is outside the 1-5 and 0-${Math.max(table.count - 1, 0)} this build reads; the raw bytes are preserved and the table is withheld whole` });
  else for (let index = 0; index < table.count; index++) {
    if (!STEELSERIES_DPI_CODES.includes(table.codes[index])) issues.push({ field: 'dpi-code', offset: 3 + index, raw: [table.codes[index]],
      reason: `stage ${index + 1} code 0x${table.codes[index].toString(16)} is not one of the 84 codes this build reads; the raw code is preserved and the table is withheld whole` });
  }
  return { table: issues.length ? null : table, raw, issues };
}
/** Strict contract for the write path, expressed on the tolerant reader. Messages and their order are unchanged. */
export function decodeAeroxTable(bytes: Uint8Array): AeroxTable {
  const reading = readAeroxTable(bytes);
  const field: 'stage-layout' | 'dpi-code' | undefined = reading.issues[0]?.field;
  if (field === 'stage-layout') throw new Error('Invalid Aerox DPI count or active stage.');
  if (field === 'dpi-code') throw new Error('Unknown SteelSeries DPI code.');
  field satisfies undefined;
  return reading.table as AeroxTable;
}
export function verifyAeroxSlot(bytes: Uint8Array, table: AeroxTable, index: number): void {
  const data = aeroxReply(bytes, 0xac, 2);
  if (data[0] !== Number(index < table.count) || data[1] !== table.codes[index]) throw new Error('Aerox slot read disagrees with the complete DPI table.');
}
export function verifyAeroxAck(bytes: Uint8Array, command: number): void {
  if (aeroxReply(bytes, command, 1)[0] !== 0) throw new Error('Aerox returned a nonzero setting status.');
}
/** The seven 0xAD bytes a config was read from, so a withheld table still compares byte for byte. */
function tableBytes(config: AeroxConfig): number[] {
  return config.tableRaw ?? (config.table ? [config.table.count, config.table.active, ...config.table.codes] : []);
}
export function sameAeroxConfig(a: AeroxConfig, b: AeroxConfig): boolean {
  const ta = tableBytes(a), tb = tableBytes(b);
  return a.pollingCode === b.pollingCode && a.brightness === b.brightness && ta.length === tb.length && ta.every((value, index) => value === tb[index]) && a.buttons.length === b.buttons.length && a.buttons.every((value, index) => value === b.buttons[index]) && a.reactive.length === b.reactive.length && a.reactive.every((value, index) => value === b.reactive[index]);
}
/** Every table edit starts from a table this build could read; the session refuses earlier, this is the codec's own boundary. */
function readableTable(config: AeroxConfig): AeroxTable {
  if (!config.table) throw new Error('Aerox DPI table is unavailable.');
  return config.table;
}
function tableEdit(config: AeroxConfig, table: AeroxTable): AeroxEdit {
  return { frame: aeroxCommand(0x2d, table.count, table.active, ...table.codes), expected: { ...structuredClone(config), table, tableRaw: [table.count, table.active, ...table.codes], tableIssues: [] } };
}
export function encodeAeroxDpi(config: AeroxConfig, stage: number, value: number): AeroxEdit {
  const current = readableTable(config);
  if (!Number.isInteger(stage) || stage < 1 || stage > current.count) throw new Error('Invalid Aerox DPI stage.');
  const table = structuredClone(current);
  table.codes[stage - 1] = steelSeriesDpiCode(value);
  return tableEdit(config, table);
}
export function encodeAeroxActiveStage(config: AeroxConfig, stage: number): AeroxEdit {
  const current = readableTable(config);
  if (!Number.isInteger(stage) || stage < 1 || stage > current.count) throw new Error('Invalid Aerox active stage.');
  return tableEdit(config, { ...structuredClone(current), active: stage - 1 });
}
export function encodeAeroxTable(config: AeroxConfig, stages: {x: number; y: number}[]): AeroxEdit {
  const current = readableTable(config);
  if (!Array.isArray(stages) || stages.length < 1 || stages.length > 5 || stages.length <= current.active) throw new Error('Aerox requires 1 to 5 stages including the active stage.');
  const table = structuredClone(current);
  table.count = stages.length;
  for (let index = 0; index < stages.length; index++) {
    const stage = stages[index];
    if (!stage || stage.x !== stage.y) throw new Error('Aerox requires explicit linked X/Y DPI values.');
    table.codes[index] = steelSeriesDpiCode(stage.x);
  }
  return tableEdit(config, table);
}
export function encodeAeroxPolling(config: AeroxConfig, value: number): AeroxEdit {
  const pollingCode = STEELSERIES_POLLING.findIndex(rate => rate === value) + 1;
  if (!pollingCode || config.pollingCode < 1 || config.pollingCode > 4) throw new Error('Aerox polling rate is unavailable or invalid.');
  return { frame: aeroxCommand(0x2b, pollingCode), expected: { ...structuredClone(config), pollingCode } };
}
export function encodeAeroxBrightness(config: AeroxConfig, value: number): AeroxEdit {
  if (!Number.isInteger(value) || value < 0 || value > 100 || config.brightness > 100) throw new Error('Aerox brightness is unavailable or outside 0 to 100.');
  return { frame: aeroxCommand(0x23, value), expected: { ...structuredClone(config), brightness: value } };
}
