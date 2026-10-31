// Sources and limits: docs/reverse-engineering/expansion-teevolution-controlhub.md.
export const REPORT_ID = 8;
export const REPORT_SIZE = 16;
export const CONFIG_SIZE = 0x1b00;
export const KEY_SLOTS = 16;

export class ControlhubError extends Error {
  readonly code: string;
  constructor(code: string, message = code) {
    super(message);
    this.name = 'ControlhubError';
    this.code = code;
  }
}

export function requireValue(condition: unknown, code: string): asserts condition {
  if (!condition) throw new ControlhubError(code);
}

export function integer(value: number, min: number, max: number): number {
  requireValue(Number.isInteger(value) && value >= min && value <= max, 'RANGE');
  return value;
}

export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

export function seal(bytes: Uint8Array): Uint8Array {
  requireValue(bytes.length > 0, 'EMPTY_BLOCK');
  const result = bytes.slice();
  result[result.length - 1] = (0x55 - result.subarray(0, -1).reduce((a, b) => a + b, 0)) & 255;
  return result;
}

export function validBlock(bytes: Uint8Array): boolean {
  return bytes.length > 0 && (bytes.reduce((a, b) => a + b, 0) & 255) === 0x55;
}

function finishRequest(request: Uint8Array): Uint8Array {
  const result = seal(request);
  result[15] = (result[15] - REPORT_ID) & 255;
  return result;
}

export function controlRequest(command: 1 | 3 | 4 | 14 | 18, nonce?: Uint8Array): Uint8Array {
  requireValue([1, 3, 4, 14, 18].includes(command), 'FORBIDDEN_COMMAND');
  const request = new Uint8Array(REPORT_SIZE);
  request[0] = command;
  if (command === 1) {
    requireValue(nonce?.length === 4, 'NONCE_LENGTH');
    request[4] = 8;
    request.set(nonce, 5);
  } else {
    requireValue(nonce === undefined, 'UNEXPECTED_NONCE');
  }
  return finishRequest(request);
}

export function memoryRequest(command: 7 | 8, address: number, length: number, data?: Uint8Array): Uint8Array {
  requireValue(command === 7 || command === 8, 'FORBIDDEN_COMMAND');
  integer(address, 0, CONFIG_SIZE - 1);
  integer(length, 1, 10);
  requireValue(address + length <= CONFIG_SIZE, 'CONFIG_BOUNDARY');
  requireValue(command === 7 ? data?.length === length : data === undefined, 'PAYLOAD_LENGTH');
  const request = new Uint8Array(REPORT_SIZE);
  request.set([command, 0, address >> 8, address & 255, length]);
  if (data) request.set(data, 5);
  return finishRequest(request);
}

export interface InputReport {
  readonly reportId: number;
  readonly data: DataView | Uint8Array;
}

export function responseBytes(request: Uint8Array, report: InputReport): Uint8Array {
  requireValue(request.length === REPORT_SIZE, 'REQUEST_LENGTH');
  requireValue(report.reportId === REPORT_ID, 'REPORT_ID');
  const view = report.data;
  requireValue(view instanceof Uint8Array || view instanceof DataView, 'REPORT_VIEW');
  requireValue(view.byteLength === REPORT_SIZE, 'REPORT_LENGTH');
  const response = new Uint8Array(view.buffer, view.byteOffset, view.byteLength).slice();
  requireValue(response[0] === request[0], 'RESPONSE_COMMAND');
  requireValue(response[1] === 0, `DEVICE_STATUS_${response[1]}`);
  if (request[0] === 7 || request[0] === 8) {
    requireValue(response[2] === request[2] && response[3] === request[3], 'RESPONSE_ADDRESS');
    requireValue(response[4] === request[4], 'RESPONSE_LENGTH');
  }
  // Original Terra/Fantech x86 hidusb DLL, UsbReaderWriterServer 0x1000ea1d:
  // checksum helper 0x1000c190 sums the first 16 Windows HID bytes (including
  // report ID 8) and compares byte 16. WebHID separates that ID from this body.
  // See docs/reverse-engineering/teevolution-info-admission-20261021.md.
  requireValue(((REPORT_ID + response.reduce((total, byte) => total + byte, 0)) & 255) === 0x55, 'RESPONSE_CHECKSUM');
  return response;
}

export interface SensorProfile {
  readonly sensor: '3395' | '3950';
  readonly maxDpi: number;
}

export const SCALARS = Object.freeze({
  reportRate: { address: 0x00, min: 0, max: 255 },
  dpiCount: { address: 0x02, min: 1, max: 8 },
  currentDpi: { address: 0x04, min: 0, max: 7 },
  lod: { address: 0x0a, min: 1, max: 3 },
  dpiEffectMode: { address: 0x4c, min: 1, max: 2 },
  dpiBrightnessCode: { address: 0x4e, min: 0, max: 255 },
  dpiSpeedCode: { address: 0x50, min: 0, max: 255 },
  dpiEffectEnabled: { address: 0x52, min: 0, max: 1 },
  debounceCode: { address: 0xa9, min: 0, max: 255 },
  motionSync: { address: 0xab, min: 0, max: 1 },
  sleepCode: { address: 0xad, min: 0, max: 255 },
  angleSnap: { address: 0xaf, min: 0, max: 1 },
  ripple: { address: 0xb1, min: 0, max: 1 },
  performanceEnabled: { address: 0xb5, min: 0, max: 1 },
  performanceTimeCode: { address: 0xb7, min: 0, max: 255 },
  sensorMode: { address: 0xb9, min: 0, max: 1 },
});
export type ScalarName = keyof typeof SCALARS;
Object.values(SCALARS).forEach(Object.freeze);
export const RATE_CODES = Object.freeze({ 125: 8, 250: 4, 500: 2, 1000: 1, 2000: 16, 4000: 32, 8000: 64 });
export const TYPE_MAX_RATE = Object.freeze([1000, 4000, 1000, 8000, 2000, 8000]);

export function rateFromCode(code: number): number | null {
  const entry = Object.entries(RATE_CODES).find(([, value]) => value === code);
  return entry ? Number(entry[0]) : null;
}

function encodeAxis(value: number, profile: SensorProfile): { value: number; extension: number } {
  requireValue(profile.sensor === '3395' || profile.sensor === '3950', 'SENSOR_DIALECT');
  const nativeMax = profile.sensor === '3395' ? 26000 : 30000;
  integer(value, 50, profile.maxDpi);
  const extension = value > nativeMax ? 1 : 0;
  const step = extension ? 100 : 50;
  requireValue(value % step === 0, 'DPI_STEP');
  return { value: integer(value / step - 1, 0, 1023), extension };
}

export function encodeDpi(x: number, y: number, profile: SensorProfile): Uint8Array {
  const a = encodeAxis(x, profile);
  const b = encodeAxis(y, profile);
  return seal(Uint8Array.of(a.value & 255, b.value & 255,
    ((a.value >> 8) << 2) | ((b.value >> 8) << 6) | a.extension | (b.extension << 4), 0));
}

export function decodeDpi(block: Uint8Array): { x: number; y: number } | null {
  if (block.length !== 4 || !validBlock(block)) return null;
  const axis = (low: number, extension: number) =>
    (low + ((extension >> 2) & 3) * 256 + 1) * 50 * ((extension & 1) ? 2 : 1) * ((extension & 2) ? 2 : 1);
  return { x: axis(block[0], block[2] & 15), y: axis(block[1], block[2] >> 4) };
}

export interface KeyStroke { readonly type: number; readonly value: number }
export interface MacroEvent extends KeyStroke { readonly down: boolean; readonly delay: number }
export interface MacroValue { readonly name: string; readonly events: readonly MacroEvent[] }

function stroke(key: KeyStroke, down: boolean): number[] {
  integer(key.type, 0, 15);
  integer(key.value, 0, 65535);
  return [key.type | (down ? 0x80 : 0x40), key.value & 255, key.value >> 8];
}

export function encodeShortcut(keys: readonly KeyStroke[]): Uint8Array {
  integer(keys.length, 1, 5);
  return seal(Uint8Array.from([keys.length * 2,
    ...keys.flatMap(key => stroke(key, true)),
    ...[...keys].reverse().flatMap(key => stroke(key, false)), 0]));
}

export function decodeShortcut(block: Uint8Array): readonly KeyStroke[] | null {
  if (block.length !== 32 || block[0] < 2 || block[0] > 10 || block[0] % 2) return null;
  const end = block[0] * 3 + 2;
  if (!validBlock(block.subarray(0, end))) return null;
  const count = block[0] / 2;
  const keys: KeyStroke[] = [];
  for (let i = 0; i < count; i++) {
    const p = 1 + i * 3;
    const q = 1 + (block[0] - i - 1) * 3;
    if ((block[p] & 0xf0) !== 0x80 || (block[q] & 0xf0) !== 0x40 ||
        (block[p] & 15) !== (block[q] & 15) || block[p + 1] !== block[q + 1] || block[p + 2] !== block[q + 2]) return null;
    keys.push({ type: block[p] & 15, value: block[p + 1] | (block[p + 2] << 8) });
  }
  return keys;
}

export function encodeMacro(value: MacroValue, previous: Uint8Array): Uint8Array {
  requireValue(previous.length === 0x180, 'MACRO_BLOCK_LENGTH');
  const name = new TextEncoder().encode(value.name);
  integer(name.length, 1, 30);
  requireValue(new TextDecoder('utf-8', { fatal: true }).decode(name) === value.name, 'MACRO_NAME_ENCODING');
  integer(value.events.length, 0, 70);
  const result = previous.slice(0, 33 + value.events.length * 5);
  result[0] = name.length;
  result.set(name, 1);
  const body = [value.events.length];
  for (const event of value.events) {
    requireValue(typeof event.down === 'boolean', 'MACRO_DIRECTION');
    integer(event.delay, 0, 65535);
    body.push(...stroke(event, event.down), event.delay >> 8, event.delay & 255);
  }
  result.set(seal(Uint8Array.from([...body, 0])), 31);
  return result;
}

export function decodeMacro(block: Uint8Array): MacroValue | null {
  if (block.length !== 0x180 || block[0] < 1 || block[0] > 30 || block[31] > 70) return null;
  if (!validBlock(block.subarray(31, 33 + block[31] * 5))) return null;
  let name: string;
  try { name = new TextDecoder('utf-8', { fatal: true }).decode(block.subarray(1, 1 + block[0])); }
  catch { return null; }
  const events: MacroEvent[] = [];
  for (let i = 0; i < block[31]; i++) {
    const p = 32 + i * 5;
    if ((block[p] & 0xf0) !== 0x80 && (block[p] & 0xf0) !== 0x40) return null;
    events.push({ down: (block[p] & 0x80) !== 0, type: block[p] & 15,
      value: block[p + 1] | (block[p + 2] << 8), delay: (block[p + 3] << 8) | block[p + 4] });
  }
  return { name, events };
}

export type ConfigEdit =
  | { readonly kind: 'scalar'; readonly name: ScalarName; readonly value: number }
  | { readonly kind: 'dpi'; readonly slot: number; readonly x: number; readonly y: number }
  | { readonly kind: 'dpiColor'; readonly slot: number; readonly rgb: readonly number[] }
  | { readonly kind: 'binding'; readonly slot: number; readonly type: number; readonly parameter: number }
  | { readonly kind: 'shortcut'; readonly slot: number; readonly keys: readonly KeyStroke[] }
  | { readonly kind: 'macro'; readonly slot: number; readonly macro: MacroValue };

export interface ConfigPatch { readonly address: number; readonly before: Uint8Array; readonly after: Uint8Array }
export interface ConfigPlan { readonly image: Uint8Array; readonly patches: readonly ConfigPatch[] }

export function planConfigEdits(image: Uint8Array, edits: readonly ConfigEdit[], profile: SensorProfile, connectionType: number): ConfigPlan {
  requireValue(image.length === CONFIG_SIZE, 'CONFIG_LENGTH');
  integer(connectionType, 0, 5);
  integer(edits.length, 0, 128);
  const next = image.slice();
  const patches: Array<ConfigPatch & { priority: number }> = [];
  const touched = new Set<number>();
  const change = (address: number, data: Uint8Array, priority = 1) => {
    for (let i = address; i < address + data.length; i++) {
      requireValue(!touched.has(i), 'OVERLAPPING_EDITS');
      touched.add(i);
    }
    const before = image.slice(address, address + data.length);
    if (bytesEqual(before, data)) return;
    next.set(data, address);
    patches.push({ address, before, after: data.slice(), priority });
  };
  const checked = (address: number, length: number) => {
    const block = image.slice(address, address + length);
    requireValue(validBlock(block), 'INVALID_BASELINE_CHECKSUM');
    return block;
  };
  for (const edit of edits) {
    switch (edit.kind) {
      case 'scalar': {
        requireValue(Object.hasOwn(SCALARS, edit.name), 'UNKNOWN_FIELD');
        const definition = SCALARS[edit.name];
        checked(definition.address, 2);
        let value = edit.value;
        if (edit.name === 'reportRate') {
          requireValue(Object.hasOwn(RATE_CODES, value), 'REPORT_RATE');
          requireValue(value <= TYPE_MAX_RATE[connectionType], 'CONNECTION_RATE_LIMIT');
          value = RATE_CODES[value as keyof typeof RATE_CODES];
        } else {
          integer(value, definition.min, definition.max);
        }
        if (edit.name === 'lod') requireValue(value <= (profile.sensor === '3395' ? 2 : 3), 'SENSOR_LOD');
        change(definition.address, seal(Uint8Array.of(value, 0)));
        break;
      }
      case 'dpi': {
        integer(edit.slot, 0, 7);
        const address = 0x0c + edit.slot * 4;
        checked(address, 4);
        change(address, encodeDpi(edit.x, edit.y, profile));
        break;
      }
      case 'dpiColor': {
        integer(edit.slot, 0, 7);
        requireValue(edit.rgb.length === 3, 'RGB_LENGTH');
        edit.rgb.forEach(value => integer(value, 0, 255));
        const address = 0x2c + edit.slot * 4;
        checked(address, 4);
        change(address, seal(Uint8Array.from([...edit.rgb, 0])));
        break;
      }
      case 'binding': {
        integer(edit.slot, 0, 15);
        integer(edit.type, 0, 11);
        requireValue(edit.type !== 10, 'DPI_LOCK_DIALECT_UNRESOLVED');
        integer(edit.parameter, 0, 65535);
        const address = 0x60 + edit.slot * 4;
        const before = checked(address, 4);
        requireValue(before[0] <= 11 && before[0] !== 10, 'UNKNOWN_BINDING');
        change(address, seal(Uint8Array.of(edit.type, edit.parameter >> 8, edit.parameter & 255, 0)), 2);
        break;
      }
      case 'shortcut': {
        integer(edit.slot, 0, 15);
        const address = 0x100 + edit.slot * 32;
        requireValue(decodeShortcut(image.slice(address, address + 32)), 'UNKNOWN_SHORTCUT');
        change(address, encodeShortcut(edit.keys), 0);
        break;
      }
      case 'macro': {
        integer(edit.slot, 0, 15);
        const address = 0x300 + edit.slot * 0x180;
        const previous = image.slice(address, address + 0x180);
        requireValue(decodeMacro(previous), 'UNKNOWN_MACRO');
        change(address, encodeMacro(edit.macro, previous), 0);
        break;
      }
      default: throw new ControlhubError('UNKNOWN_EDIT');
    }
  }
  requireValue(validBlock(next.subarray(2, 4)) && validBlock(next.subarray(4, 6)), 'INVALID_DPI_IDENTITY');
  integer(next[2], 1, 8);
  integer(next[4], 0, next[2] - 1);
  if (edits.some(edit => edit.kind === 'scalar' && edit.name === 'sensorMode')) {
    const rate = rateFromCode(next[0]);
    requireValue(connectionType !== 2 && connectionType !== 3 && rate !== null && rate <= 1000, 'SENSOR_MODE_CONTEXT');
  }
  for (const edit of edits) {
    if (edit.kind !== 'binding') continue;
    if (edit.type === 5) requireValue(decodeShortcut(next.slice(0x100 + edit.slot * 32, 0x120 + edit.slot * 32)), 'UNKNOWN_SHORTCUT');
    if (edit.type === 6) requireValue(decodeMacro(next.slice(0x300 + edit.slot * 0x180, 0x480 + edit.slot * 0x180)), 'UNKNOWN_MACRO');
  }
  patches.sort((a, b) => a.priority - b.priority || a.address - b.address);
  return { image: next, patches: patches.map(({ priority: _priority, ...patch }) => patch) };
}

export function decodeConfig(image: Uint8Array) {
  requireValue(image.length === CONFIG_SIZE, 'CONFIG_LENGTH');
  const scalars = Object.fromEntries(Object.entries(SCALARS).map(([name, { address }]) =>
    [name, validBlock(image.subarray(address, address + 2)) ? image[address] : null])) as Record<ScalarName, number | null>;
  const dpis = Array.from({ length: 8 }, (_, i) => decodeDpi(image.slice(0x0c + i * 4, 0x10 + i * 4)));
  const colors = Array.from({ length: 8 }, (_, i) => {
    const block = image.slice(0x2c + i * 4, 0x30 + i * 4);
    return validBlock(block) ? Array.from(block.subarray(0, 3)) : null;
  });
  const bindings = Array.from({ length: KEY_SLOTS }, (_, i) => {
    const block = image.slice(0x60 + i * 4, 0x64 + i * 4);
    return validBlock(block) && block[0] <= 11 && block[0] !== 10 ? { type: block[0], parameter: (block[1] << 8) | block[2], raw: block } : null;
  });
  return { scalars, reportRateHz: scalars.reportRate === null ? null : rateFromCode(scalars.reportRate), dpis, colors, bindings,
    shortcuts: Array.from({ length: KEY_SLOTS }, (_, i) => decodeShortcut(image.slice(0x100 + i * 32, 0x120 + i * 32))),
    macros: Array.from({ length: KEY_SLOTS }, (_, i) => decodeMacro(image.slice(0x300 + i * 0x180, 0x480 + i * 0x180))) };
}
