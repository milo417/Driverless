import { STEELSERIES_POLLING } from './steelseries-candidates';
import { steelSeriesDpi, steelSeriesDpiCode } from './steelseries-codec';

export const AEROX3 = Object.freeze({
  vendorId: 0x1038, productId: 0x1836, model: 'Aerox 3',
  firmware: '1.0.22 +1922679c', reportBytes: 64,
  source: 'https://engine.steelseriescdn.com/SteelSeriesGG118.0.0Setup.exe',
});
export const AEROX3_BRIGHTNESS_GROUP = 'steelseries-aerox3-brightness';
export interface AeroxTable { count: number; active: number; codes: number[] }
export interface AeroxConfig { table: AeroxTable; pollingCode: number; brightness: number; buttons: Uint8Array; reactive: Uint8Array }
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
export function decodeAeroxTable(bytes: Uint8Array): AeroxTable {
  const data = aeroxReply(bytes, 0xad, 7);
  const table = { count: data[0], active: data[1], codes: Array.from(data.slice(2)) };
  if (table.count < 1 || table.count > 5 || table.active >= table.count) throw new Error('Invalid Aerox DPI count or active stage.');
  for (let index = 0; index < table.count; index++) steelSeriesDpi(table.codes[index]);
  // Disabled slots remain opaque and are preserved until explicitly replaced.
  return table;
}
export function verifyAeroxSlot(bytes: Uint8Array, table: AeroxTable, index: number): void {
  const data = aeroxReply(bytes, 0xac, 2);
  if (data[0] !== Number(index < table.count) || data[1] !== table.codes[index]) throw new Error('Aerox slot read disagrees with the complete DPI table.');
}
export function verifyAeroxAck(bytes: Uint8Array, command: number): void {
  if (aeroxReply(bytes, command, 1)[0] !== 0) throw new Error('Aerox returned a nonzero setting status.');
}
export function sameAeroxConfig(a: AeroxConfig, b: AeroxConfig): boolean {
  return a.pollingCode === b.pollingCode && a.brightness === b.brightness && a.table.count === b.table.count && a.table.active === b.table.active && a.table.codes.every((value, index) => value === b.table.codes[index]) && a.buttons.length === b.buttons.length && a.buttons.every((value, index) => value === b.buttons[index]) && a.reactive.length === b.reactive.length && a.reactive.every((value, index) => value === b.reactive[index]);
}
function tableEdit(config: AeroxConfig, table: AeroxTable): AeroxEdit {
  return { frame: aeroxCommand(0x2d, table.count, table.active, ...table.codes), expected: { ...structuredClone(config), table } };
}
export function encodeAeroxDpi(config: AeroxConfig, stage: number, value: number): AeroxEdit {
  if (!Number.isInteger(stage) || stage < 1 || stage > config.table.count) throw new Error('Invalid Aerox DPI stage.');
  const table = structuredClone(config.table);
  table.codes[stage - 1] = steelSeriesDpiCode(value);
  return tableEdit(config, table);
}
export function encodeAeroxActiveStage(config: AeroxConfig, stage: number): AeroxEdit {
  if (!Number.isInteger(stage) || stage < 1 || stage > config.table.count) throw new Error('Invalid Aerox active stage.');
  return tableEdit(config, { ...structuredClone(config.table), active: stage - 1 });
}
export function encodeAeroxTable(config: AeroxConfig, stages: {x: number; y: number}[]): AeroxEdit {
  if (!Array.isArray(stages) || stages.length < 1 || stages.length > 5 || stages.length <= config.table.active) throw new Error('Aerox requires 1 to 5 stages including the active stage.');
  const captured = Array.from(stages);
  if (captured.length < 1 || captured.length > 5 || captured.length <= config.table.active) throw new Error('Aerox requires 1 to 5 stages including the active stage.');
  const table = structuredClone(config.table);
  table.count = captured.length;
  for (let index = 0; index < captured.length; index++) {
    const stage = captured[index];
    if (!stage) throw new Error('Aerox requires explicit linked X/Y DPI values.');
    const { x, y } = stage;
    if (x !== y) throw new Error('Aerox requires explicit linked X/Y DPI values.');
    table.codes[index] = steelSeriesDpiCode(x);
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
