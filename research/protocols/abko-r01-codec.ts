// Offline only. Source anchors: docs/reverse-engineering/abko-r01.md.
export const ABKO_R01_CONFIG_SIZE = 256;
export const ABKO_R01_PACKET_SIZE = 16;
export const ABKO_R01_INPUT_REPORT_ID = 8;
export const ABKO_R01_ADDRESS = Object.freeze({
  reportRate: 0, stageCount: 2, currentStage: 4, lod: 10,
  dpi: 12, dpiColor: 44, dpiLightMode: 76, dpiLightBrightness: 78,
  dpiLightSpeed: 80, dpiLightState: 82, buttons: 96, lighting: 160,
  debounce: 169, motionSync: 171, sleepTime: 173, angle: 175,
  ripple: 177, movingOffLight: 179, performanceState: 181,
  performanceTime: 183, sensorMode: 185, angleTune: 189,
  angleTuneState: 191, sensorFPS20K: 225,
});
export const ABKO_R01_BUTTONS = ['left', 'right', 'middle', 'back', 'forward', 'dpi'] as const;
export type AbkoR01Button = typeof ABKO_R01_BUTTONS[number];
export type AbkoR01BasicAction = Exclude<AbkoR01Button, 'dpi'> | 'disabled';
export type AbkoR01Bytes = Uint8Array | DataView;

export class AbkoR01Error extends Error {
  readonly code: string;
  readonly raw?: Uint8Array;
  constructor(code: string, message: string, raw?: Uint8Array) {
    super(message);
    this.name = 'AbkoR01Error';
    this.code = code;
    this.raw = raw === undefined ? undefined : Uint8Array.from(raw);
  }
}

export function abkoR01Integer(value: number, min: number, max: number, label: string): number {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new AbkoR01Error('range', `${label} must be an integer in ${min}..${max}`);
  }
  return value;
}

export function abkoR01CopyBytes(input: AbkoR01Bytes, length?: number): Uint8Array {
  let data: Uint8Array;
  if (input instanceof DataView) data = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  else if (input instanceof Uint8Array) data = input;
  else throw new AbkoR01Error('type', 'Expected Uint8Array or DataView');
  if (length !== undefined && data.byteLength !== length) {
    throw new AbkoR01Error('length', `Expected ${length} bytes, received ${data.byteLength}`);
  }
  return Uint8Array.from(data);
}

function sum(bytes: Uint8Array): number {
  let total = 0;
  for (const byte of bytes) total = (total + byte) & 255;
  return total;
}

export function abkoR01RecordChecksum(bytes: AbkoR01Bytes): number {
  return (0x55 - sum(abkoR01CopyBytes(bytes))) & 255;
}

export function abkoR01PacketChecksum(first15: AbkoR01Bytes): number {
  return (0x4d - sum(abkoR01CopyBytes(first15, 15))) & 255;
}

function configRange(address: number, length: number, maxLength = 10): void {
  abkoR01Integer(address, 0, 255, 'Address');
  abkoR01Integer(length, 1, maxLength, 'Length');
  if (address + length > 256) throw new AbkoR01Error('range', 'Operation exceeds the configuration image');
}

function packet(command: 7 | 8, address: number, length: number, data?: Uint8Array): Uint8Array {
  configRange(address, length);
  const out = new Uint8Array(16);
  out.set([command, 0, address >>> 8, address & 255, length]);
  if (data) out.set(data, 5);
  out[15] = abkoR01PacketChecksum(out.subarray(0, 15));
  return out;
}

export function abkoR01EncodeRead(address: number, length: number): Uint8Array {
  return packet(8, address, length);
}

export function abkoR01EncodeWrite(address: number, bytes: AbkoR01Bytes): Uint8Array {
  const data = abkoR01CopyBytes(bytes);
  return packet(7, address, data.length, data);
}

export function abkoR01EncodeConfigImport(input: AbkoR01Bytes): Uint8Array[] {
  const image = abkoR01CopyBytes(input, 256);
  const packets: Uint8Array[] = [];
  for (let address = 0; address < 256; address += 10) {
    packets.push(abkoR01EncodeWrite(address, image.subarray(address, Math.min(address + 10, 256))));
  }
  return packets;
}

export function abkoR01ConfigReadPlan(): { address: number; length: number; packet: Uint8Array }[] {
  const plan = [];
  for (let address = 0; address < 256; address += 10) {
    const length = Math.min(10, 256 - address);
    plan.push({ address, length, packet: abkoR01EncodeRead(address, length) });
  }
  return plan;
}

export function abkoR01DecodeReadResponse(input: AbkoR01Bytes, address: number, length: number) {
  configRange(address, length);
  const raw = abkoR01CopyBytes(input, 16);
  if (raw[0] !== 8) throw new AbkoR01Error('command', 'Unexpected read response command', raw);
  if (raw[1] !== 0) throw new AbkoR01Error('device-status', `Device status ${raw[1]}`, raw);
  if (((raw[2] << 8) | raw[3]) !== address) throw new AbkoR01Error('address', 'Response address mismatch', raw);
  if (raw[4] !== length) throw new AbkoR01Error('count', 'Response count mismatch', raw);
  return { address, data: raw.slice(5, 5 + length), raw, trailing: raw.slice(5 + length), checksumVerified: false as const };
}

function pair(value: number): Uint8Array {
  abkoR01Integer(value, 0, 255, 'Value');
  return Uint8Array.of(value, (0x55 - value) & 255);
}

function record3(a: number, b: number, c: number): Uint8Array {
  for (const value of [a, b, c]) abkoR01Integer(value, 0, 255, 'Record byte');
  return Uint8Array.of(a, b, c, (0x55 - a - b - c) & 255);
}

/**
 * The canonical byte form of a DPI value, or null when the source encoder
 * cannot represent it exactly. This is the single place that knows the rule.
 *
 * Both directions go through it, and neither duplicates it: the write path
 * wraps this and throws, the read path compares a received record against it
 * and leaves the record raw when it returns null. Decoding must never throw —
 * one unrecognised record used to abort the whole configuration parse.
 */
function tryDpiBytes(value: number, min: number): Uint8Array | null {
  if (!Number.isInteger(value) || value < min || value > 26000) return null;
  const scale = value >= 20000 ? 4 : value >= 10000 ? 2 : 1;
  if (value % (50 * scale) !== 0) return null;
  const val = value / scale / 50 - 1;
  const high = val >>> 8;
  const extension = (high << 2) | (high << 6) | (scale === 4 ? 0x33 : scale === 2 ? 0x22 : 0);
  return record3(val & 255, val & 255, extension);
}

function dpiBytes(value: number, min: number): Uint8Array {
  // Keeps reporting an out-of-range value as 'range' rather than 'quantization'.
  abkoR01Integer(value, min, 26000, 'DPI');
  const bytes = tryDpiBytes(value, min);
  if (!bytes) throw new AbkoR01Error('quantization', 'DPI is not exactly representable by the source encoder');
  return bytes;
}

export function abkoR01EncodeDpiRecord(value: number): Uint8Array {
  return dpiBytes(value, 400);
}

function sourceDpi(value: number, extension: number): number {
  return (value + 1) * 50 * ((extension & 1) ? 2 : 1) * ((extension & 2) ? 2 : 1);
}

export function abkoR01DecodeDpiRecord(input: AbkoR01Bytes) {
  const raw = abkoR01CopyBytes(input, 4);
  const checksumValid = sum(raw) === 0x55;
  const sourceStoreDpi = sourceDpi(raw[0], raw[2]);
  const sourceExporterDpi = sourceDpi(raw[0] | (raw[1] << 8), raw[2]);
  // Recognise a received record by rebuilding its canonical bytes and comparing.
  // tryDpiBytes returns null instead of throwing, so a record this encoder
  // cannot express stays raw and the rest of the configuration still parses.
  // The read floor is 50; the write floor of 400 is deliberately not applied
  // here, since the device may already hold a lower stored value.
  let canonicalDpi: number | null = null;
  const expected = tryDpiBytes(sourceStoreDpi, 50);
  if (checksumValid && expected && expected.every((value, i) => value === raw[i])) {
    canonicalDpi = sourceStoreDpi;
  }
  return { raw, checksumValid, sourceStoreDpi, sourceExporterDpi, canonicalDpi };
}

const RATE_TO_CODE: Readonly<Record<number, number>> = Object.freeze({ 125: 8, 250: 4, 500: 2, 1000: 1, 2000: 16, 4000: 32, 8000: 64 });
const BRIGHTNESS = [16, 30, 60, 90, 128, 150, 180, 210, 230, 255] as const;
const BASIC_ACTIONS: Readonly<Record<AbkoR01BasicAction, readonly [number, number, number]>> = Object.freeze({
  disabled: [0, 0, 0], left: [1, 1, 0], right: [1, 2, 0], middle: [1, 4, 0], back: [1, 8, 0], forward: [1, 16, 0],
});

export function abkoR01EncodeButtonRecord(action: AbkoR01BasicAction): Uint8Array {
  if (!Object.hasOwn(BASIC_ACTIONS, action)) throw new AbkoR01Error('enum', 'Unsupported basic button action');
  const [a, b, c] = BASIC_ACTIONS[action];
  return record3(a, b, c);
}

export interface AbkoR01Patch {
  reportRate?: number;
  stageCount?: number;
  currentStage?: number;
  lod?: 0 | 1 | 3;
  sleepSeconds?: number;
  motionSync?: boolean;
  sensorMode?: 0 | 1;
  angle?: number;
  ripple?: number;
  dpiLightMode?: 1 | 2;
  dpiLightBrightness?: number;
  dpiLightSpeed?: number;
  dpiLightState?: 0 | 1;
  dpi?: readonly { stage: number; value?: number; color?: readonly [number, number, number] }[];
  buttons?: readonly { button: AbkoR01Button; action: AbkoR01BasicAction }[];
}

export function abkoR01PatchConfig(input: AbkoR01Bytes, patch: AbkoR01Patch): Uint8Array {
  const image = abkoR01CopyBytes(input, 256);
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new AbkoR01Error('type', 'Expected a settings object');
  const allowed = ['reportRate', 'stageCount', 'currentStage', 'lod', 'sleepSeconds', 'motionSync', 'sensorMode', 'angle', 'ripple', 'dpiLightMode', 'dpiLightBrightness', 'dpiLightSpeed', 'dpiLightState', 'dpi', 'buttons'];
  for (const key of Object.keys(patch)) if (!allowed.includes(key)) throw new AbkoR01Error('field', `Unsupported setting ${key}`);
  const put = (address: number, value: number) => image.set(pair(value), address);
  const enumValue = (value: number, values: readonly number[], label: string): number => {
    if (!values.includes(value)) throw new AbkoR01Error('enum', `Unsupported ${label}`);
    return value;
  };
  if (patch.reportRate !== undefined) {
    if (!Object.hasOwn(RATE_TO_CODE, patch.reportRate) || !Number.isInteger(patch.reportRate)) throw new AbkoR01Error('enum', 'Unsupported report rate');
    put(0, RATE_TO_CODE[patch.reportRate]);
  }
  if (patch.stageCount !== undefined) put(2, abkoR01Integer(patch.stageCount, 1, 8, 'Stage count'));
  if (patch.currentStage !== undefined) put(4, abkoR01Integer(patch.currentStage, 0, 7, 'Stage index'));
  if (patch.stageCount !== undefined || patch.currentStage !== undefined) {
    if (image[2] < 1 || image[2] > 8 || image[4] >= image[2] || sum(image.slice(2, 4)) !== 0x55 || sum(image.slice(4, 6)) !== 0x55) {
      throw new AbkoR01Error('stage-state', 'Stage count and active stage must form a valid pair');
    }
  }
  if (patch.lod !== undefined) put(10, enumValue(patch.lod, [0, 1, 3], 'LOD'));
  if (patch.sleepSeconds !== undefined) {
    abkoR01Integer(patch.sleepSeconds, 0, 2550, 'Sleep seconds');
    if (patch.sleepSeconds % 10 !== 0) throw new AbkoR01Error('quantization', 'Sleep duration requires 10-second units');
    put(173, patch.sleepSeconds / 10);
  }
  if (patch.motionSync !== undefined) {
    if (typeof patch.motionSync !== 'boolean') throw new AbkoR01Error('type', 'Motion Sync must be boolean');
    put(171, Number(patch.motionSync));
  }
  if (patch.sensorMode !== undefined) put(185, enumValue(patch.sensorMode, [0, 1], 'sensor mode'));
  for (const [key, address] of [['angle', 175], ['ripple', 177]] as const) {
    if (patch[key] !== undefined) put(address, abkoR01Integer(patch[key], 0, 255, key));
  }
  if (patch.dpiLightMode !== undefined) put(76, enumValue(patch.dpiLightMode, [1, 2], 'DPI light mode'));
  if (patch.dpiLightBrightness !== undefined) put(78, BRIGHTNESS[abkoR01Integer(patch.dpiLightBrightness, 1, 10, 'Brightness') - 1]);
  if (patch.dpiLightSpeed !== undefined) put(80, abkoR01Integer(patch.dpiLightSpeed, 1, 5, 'Light speed'));
  if (patch.dpiLightState !== undefined) put(82, enumValue(patch.dpiLightState, [0, 1], 'DPI light state'));
  if (patch.dpi !== undefined) {
    if (!Array.isArray(patch.dpi) || patch.dpi.length > 8) throw new AbkoR01Error('length', 'At most eight DPI updates are allowed');
    const seen = new Set<number>();
    for (const update of patch.dpi) {
      if (!update || typeof update !== 'object' || Object.keys(update).some(key => !['stage', 'value', 'color'].includes(key))) throw new AbkoR01Error('field', 'Invalid DPI update');
      const stage = abkoR01Integer(update.stage, 0, 7, 'DPI stage');
      if (seen.has(stage)) throw new AbkoR01Error('duplicate', 'Duplicate DPI update');
      seen.add(stage);
      if (update.value === undefined && update.color === undefined) throw new AbkoR01Error('field', 'Empty DPI update');
      if (update.value !== undefined) image.set(abkoR01EncodeDpiRecord(update.value), 12 + stage * 4);
      if (update.color !== undefined) {
        if (!Array.isArray(update.color) || update.color.length !== 3) throw new AbkoR01Error('length', 'RGB requires three bytes');
        image.set(record3(update.color[0], update.color[1], update.color[2]), 44 + stage * 4);
      }
    }
  }
  if (patch.buttons !== undefined) {
    if (!Array.isArray(patch.buttons) || patch.buttons.length > 6) throw new AbkoR01Error('length', 'At most six button updates are allowed');
    const seen = new Set<AbkoR01Button>();
    for (const update of patch.buttons) {
      if (!update || typeof update !== 'object' || Object.keys(update).some(key => !['button', 'action'].includes(key))) throw new AbkoR01Error('field', 'Invalid button update');
      const index = ABKO_R01_BUTTONS.indexOf(update.button);
      if (index < 0) throw new AbkoR01Error('enum', 'Unknown physical button');
      if (seen.has(update.button)) throw new AbkoR01Error('duplicate', 'Duplicate button update');
      seen.add(update.button);
      image.set(abkoR01EncodeButtonRecord(update.action), 96 + index * 4);
    }
  }
  return image;
}

export function abkoR01ParseConfig(input: AbkoR01Bytes) {
  const raw = abkoR01CopyBytes(input, 256);
  const issues: { address: number; code: string }[] = [];
  const scalar = (address: number, values?: readonly number[]) => {
    const bytes = raw.slice(address, address + 2);
    const checksumValid = sum(bytes) === 0x55;
    const known = values === undefined || values.includes(bytes[0]);
    if (!checksumValid) issues.push({ address, code: 'record-checksum' });
    if (!known) issues.push({ address, code: 'unknown-enum' });
    return { raw: bytes, value: bytes[0], checksumValid, known };
  };
  const rate = scalar(0, Object.values(RATE_TO_CODE));
  const rateEntry = Object.entries(RATE_TO_CODE).find(([, code]) => code === rate.value);
  const stageCount = scalar(2, [1, 2, 3, 4, 5, 6, 7, 8]);
  const currentStage = scalar(4, [0, 1, 2, 3, 4, 5, 6, 7]);
  if (currentStage.value >= stageCount.value) issues.push({ address: 4, code: 'inactive-stage' });
  const dpi = Array.from({ length: 8 }, (_, stage) => {
    const address = 12 + stage * 4;
    const value = abkoR01DecodeDpiRecord(raw.slice(address, address + 4));
    if (!value.checksumValid) issues.push({ address, code: 'record-checksum' });
    if (value.canonicalDpi === null) issues.push({ address, code: 'noncanonical-dpi' });
    const colorAddress = 44 + stage * 4;
    const colorRaw = raw.slice(colorAddress, colorAddress + 4);
    const checksumValid = sum(colorRaw) === 0x55;
    if (!checksumValid) issues.push({ address: colorAddress, code: 'record-checksum' });
    return { stage, address, ...value, color: { raw: colorRaw, r: colorRaw[0], g: colorRaw[1], b: colorRaw[2], checksumValid } };
  });
  const buttons = ABKO_R01_BUTTONS.map((button, index) => {
    const address = 96 + index * 4;
    const bytes = raw.slice(address, address + 4);
    const checksumValid = sum(bytes) === 0x55;
    if (!checksumValid) issues.push({ address, code: 'record-checksum' });
    if (bytes[0] > 11) issues.push({ address, code: 'unknown-button-type' });
    const basic = Object.entries(BASIC_ACTIONS).find(([, value]) => value.every((byte, i) => bytes[i] === byte));
    return { button, address, raw: bytes, type: bytes[0], parameters: bytes.slice(1, 3), checksumValid, basicAction: checksumValid ? basic?.[0] ?? null : null };
  });
  const sleep = scalar(173);
  const settings = {
    reportRate: { ...rate, hz: rate.checksumValid && rateEntry ? Number(rateEntry[0]) : null },
    stageCount, currentStage, lod: scalar(10, [0, 1, 3]),
    sleep: { ...sleep, seconds: sleep.checksumValid ? sleep.value * 10 : null },
    debounce: scalar(169), motionSync: scalar(171, [0, 1]), angle: scalar(175), ripple: scalar(177),
    sensorMode: scalar(185, [0, 1]),
    dpiLight: { mode: scalar(76, [1, 2]), brightness: scalar(78, BRIGHTNESS), speed: scalar(80, [1, 2, 3, 4, 5]), state: scalar(82, [0, 1]) },
  };
  return { raw, settings, dpi, buttons, lightingRaw: raw.slice(160, 169), issues, hardwareVerified: false as const };
}
