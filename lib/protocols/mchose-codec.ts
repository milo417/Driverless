import type { DeviceKeyboardBinding } from './settings-types';

/**
 * Independent MCHOSE M HUB wire codecs.
 *
 * The offsets come from the statically inspected official M HUB bundle.
 * The official read schema contradicts its writer for the link bytes. Public
 * A7 V2 hardware traces establish the writer's order: wired first, rate high.
 * A decoded body alone does not establish model or runtime eligibility.
 */
export const MCHOSE_IDENTITY_BODY_BYTES = 11;
export const MCHOSE_SETTINGS_BODY_BYTES = 63;

export interface MchoseIdentityBody {
  raw: Uint8Array;
  vid: number;
  pid: number;
  firmwareVersion: number;
  connectionMode: number;
  connectionStatus: number;
  connectionReserved: number;
  connectionByte: number;
  batteryLevel: number;
  chargeStatus: number;
  runtimeEligible: false;
}

export interface MchoseButtonRecord {
  raw: Uint8Array;
  type: number;
  index: number;
  value: Uint8Array;
}

export interface MchoseSettingsBody {
  raw: Uint8Array;
  profileIndex: number;
  wirelessDpiIndex: number;
  wirelessRateIndex: number;
  usbDpiIndex: number;
  usbRateIndex: number;
  indexBytes: Uint8Array;
  reserved: number;
  xDpi: readonly number[];
  enabledDpiCount: number;
  sensorFlags: number;
  keyDebounce: number;
  sleep: number;
  buttonRecords: readonly MchoseButtonRecord[];
  reservedBytes: Uint8Array;
  rotationValue: number;
  val: number;
  yDpi: readonly number[];
  runtimeEligible: false;
}

function exactBody(view: DataView, expectedBytes: number, label: string): Uint8Array {
  if (!(view instanceof DataView) || view.byteLength !== expectedBytes) {
    throw new Error(`Expected an explicit ${expectedBytes}-byte MCHOSE ${label} body.`);
  }
  return new Uint8Array(view.buffer, view.byteOffset, view.byteLength).slice();
}

/** Decode the body parsed by the source-derived GET06 parser (excluding framing). */
/**
 * A value in an already-framed MCHOSE reply that this build cannot interpret.
 *
 * audits/mchose/AUDIT.json graded four such conditions 已证实 degradable. None selects an
 * offset: the vendor's GET06 parser Fat and GET67 parser Zat are fixed schemas with no
 * field whose length or position depends on any of these, and decodeIdentity/decodeSettings
 * read every field at a constant offset too. Echo, length, checksum, the VID/PID identity
 * and the before/after identity comparison stay fatal and are not represented here.
 */
export interface MchoseReadIssue {
  field: 'link-mode' | 'link-status' | 'dpi-count' | 'dpi-stage';
  /** One-based stage number when the issue belongs to a single stage. */
  stage?: number;
  /** Byte offset in the reply body, for the report the user sees. */
  offset: number;
  /** The bytes as received. They are never replaced by a default or a vendor fallback. */
  raw: number[];
  reason: string;
}
const hex = (bytes: readonly number[]) => bytes.map(byte => byte.toString(16).padStart(2, '0')).join(' ');
/**
 * GET06 byte 8 carries the link mode in bits 5..7 and the link status in bit 4.
 *
 * The vendor keeps both and never rejects either: init I stores Fat's result with only a
 * pid!==0 gate, and its rate page treats any non-zero mode as wireless. That fallback is
 * not copied — 2..7 is neither wired nor a receiver here, so no link is chosen at all.
 * connectStatus is parsed by the vendor and then never read; refusing on it is this
 * build's own rule, so it gates writes rather than losing the device.
 */
export function mchoseIdentityIssues(identity: MchoseIdentityBody): MchoseReadIssue[] {
  const issues: MchoseReadIssue[] = [];
  const byte = identity.raw[8];
  if (identity.connectionMode > 1)
    issues.push({
      field: 'link-mode',
      offset: 8,
      raw: [byte],
      reason: `link mode ${identity.connectionMode} is not one of the two this build has evidence for (0 wired, 1 receiver); byte 8 is ${hex([byte])} and no link is assumed`
    });
  if (identity.connectionStatus !== 1)
    issues.push({
      field: 'link-status',
      offset: 8,
      raw: [byte],
      reason: `link status ${identity.connectionStatus} is not the connected value this build edits against; byte 8 is ${hex([byte])} and the link is not assumed connected`
    });
  return issues;
}
/**
 * GET67 byte 16 is the enabled stage count and bytes 4..15 are the six X values.
 *
 * Zat declares dpi0..dpi5 as six uint16 at fixed offsets 4..15 and dpiSum as a plain uint8
 * at 16; nothing downstream is positioned by either. The vendor's DPI page copies all six
 * slots into a fixed six-row list without truncating to dpiSum and without a minimum, so
 * both limits are this build's editor rules rather than the device's.
 */
export function mchoseSettingsIssues(settings: MchoseSettingsBody): MchoseReadIssue[] {
  const count = settings.enabledDpiCount;
  if (count < 1 || count > 6)
    return [
      {
        field: 'dpi-count',
        offset: 16,
        raw: [count],
        reason: `enabled stage count ${count} is outside the 1-6 the vendor's editor offers; the six stored X values are ${hex([...settings.raw.slice(4, 16)])} and no stage table is published`
      }
    ];
  return settings.xDpi.slice(0, count).flatMap((value, index) =>
    value !== 0
      ? []
      : [
          {
            field: 'dpi-stage' as const,
            stage: index + 1,
            offset: 4 + index * 2,
            raw: [...settings.raw.slice(4 + index * 2, 6 + index * 2)],
            reason: `stage ${index + 1} of ${count} reports X as zero at bytes ${4 + index * 2}..${5 + index * 2} (${hex([...settings.raw.slice(4 + index * 2, 6 + index * 2)])}); the stage is not assumed disabled and the table is withheld whole`
          }
        ]
  );
}
export function decodeIdentity(view: DataView): MchoseIdentityBody {
  const raw = exactBody(view, MCHOSE_IDENTITY_BODY_BYTES, 'GET06 identity');
  const body = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const connectionByte = body.getUint8(8);

  return {
    raw,
    vid: body.getUint16(0, true),
    pid: body.getUint16(2, true),
    firmwareVersion: body.getUint32(4, true),
    connectionMode: connectionByte >>> 5,
    connectionStatus: (connectionByte >>> 4) & 0x01,
    connectionReserved: connectionByte & 0x0f,
    connectionByte,
    batteryLevel: body.getUint8(9),
    chargeStatus: body.getUint8(10),
    runtimeEligible: false
  };
}

/** Decode the body parsed by the source-derived GET67 parser (excluding framing). */
export function decodeSettings(view: DataView): MchoseSettingsBody {
  const raw = exactBody(view, MCHOSE_SETTINGS_BODY_BYTES, 'GET67 settings');
  const body = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const usbIndexes = body.getUint8(1);
  const wirelessIndexes = body.getUint8(2);
  const xDpi = Array.from({ length: 6 }, (_, index) => body.getUint16(4 + index * 2, true));
  const yDpi = Array.from({ length: 6 }, (_, index) => body.getUint16(51 + index * 2, true));
  const buttonRecords = Array.from({ length: 6 }, (_, index): MchoseButtonRecord => {
    const offset = 20 + index * 4;
    const recordRaw = raw.slice(offset, offset + 4);
    return {
      raw: recordRaw,
      type: recordRaw[0] & 0x0f,
      index: recordRaw[0] >>> 4,
      value: recordRaw.slice(1)
    };
  });

  return {
    raw,
    profileIndex: body.getUint8(0),
    wirelessDpiIndex: wirelessIndexes & 0x0f,
    wirelessRateIndex: wirelessIndexes >>> 4,
    usbDpiIndex: usbIndexes & 0x0f,
    usbRateIndex: usbIndexes >>> 4,
    indexBytes: raw.slice(1, 3),
    reserved: body.getUint8(3),
    xDpi,
    enabledDpiCount: body.getUint8(16),
    sensorFlags: body.getUint8(17),
    keyDebounce: body.getUint8(18),
    sleep: body.getUint8(19),
    buttonRecords,
    reservedBytes: raw.slice(44, 49),
    rotationValue: body.getUint8(49),
    val: body.getUint8(50),
    yDpi,
    runtimeEligible: false
  };
}

export const MCHOSE_COMMAND = {
  identity: 0x06,
  settings: 0x67,
  writeSettings: 0x57,
  button: 0x52,
  performance: 0x42,
  sleep: 0x0a
} as const;

/** UI order is left, right, middle, back, forward, DPI. M HUB's wire order
 * differs: left, middle, right, forward, back, DPI (official Vst / GET67). */
export const MCHOSE_BUTTON_WIRE_INDEX: readonly number[] = [0, 2, 1, 4, 3, 5];
export const MCHOSE_BUTTON_ACTIONS: readonly {
  id: string;
  label: { zh: string; en: string };
  category: 'mouse' | 'dpi' | 'media';
  type: number;
  value: number;
}[] = [
  {
    id: 'mouse.default',
    label: { zh: '恢复此键默认动作', en: 'Restore button default' },
    category: 'mouse',
    type: 0,
    value: 0
  },
  { id: 'mouse.left', label: { zh: '左键', en: 'Left click' }, category: 'mouse', type: 1, value: 0x010000 },
  {
    id: 'mouse.right',
    label: { zh: '右键', en: 'Right click' },
    category: 'mouse',
    type: 1,
    value: 0x020000
  },
  {
    id: 'mouse.middle',
    label: { zh: '中键', en: 'Middle click' },
    category: 'mouse',
    type: 1,
    value: 0x040000
  },
  { id: 'mouse.back', label: { zh: '后退', en: 'Back' }, category: 'mouse', type: 1, value: 0x080000 },
  { id: 'mouse.forward', label: { zh: '前进', en: 'Forward' }, category: 'mouse', type: 1, value: 0x100000 },
  {
    id: 'mouse.scroll-up',
    label: { zh: '向上滚动', en: 'Scroll up' },
    category: 'mouse',
    type: 1,
    value: 0x000200
  },
  {
    id: 'mouse.scroll-down',
    label: { zh: '向下滚动', en: 'Scroll down' },
    category: 'mouse',
    type: 1,
    value: 0x00fe00
  },
  {
    id: 'media.play-pause',
    label: { zh: '播放 / 暂停', en: 'Play / pause' },
    category: 'media',
    type: 3,
    value: 0xcd0000
  },
  {
    id: 'media.next',
    label: { zh: '下一首', en: 'Next track' },
    category: 'media',
    type: 3,
    value: 0xb50000
  },
  {
    id: 'media.previous',
    label: { zh: '上一首', en: 'Previous track' },
    category: 'media',
    type: 3,
    value: 0xb60000
  },
  {
    id: 'media.volume-up',
    label: { zh: '提高音量', en: 'Volume up' },
    category: 'media',
    type: 3,
    value: 0xe90000
  },
  {
    id: 'media.volume-down',
    label: { zh: '降低音量', en: 'Volume down' },
    category: 'media',
    type: 3,
    value: 0xea0000
  },
  { id: 'media.mute', label: { zh: '静音', en: 'Mute' }, category: 'media', type: 3, value: 0xe20000 },
  {
    id: 'media.stop',
    label: { zh: '停止播放', en: 'Stop playback' },
    category: 'media',
    type: 3,
    value: 0xb70000
  },
  {
    id: 'dpi.cycle',
    label: { zh: '循环 DPI 档', en: 'Cycle DPI stage' },
    category: 'dpi',
    type: 5,
    value: 0x010000
  },
  {
    id: 'dpi.up',
    label: { zh: '提高 DPI 档', en: 'Next DPI stage' },
    category: 'dpi',
    type: 5,
    value: 0x020000
  },
  {
    id: 'dpi.down',
    label: { zh: '降低 DPI 档', en: 'Previous DPI stage' },
    category: 'dpi',
    type: 5,
    value: 0x030000
  },
  { id: 'mouse.disabled', label: { zh: '禁用', en: 'Disabled' }, category: 'mouse', type: 9, value: 0xffffff }
];

// The official Jj table supplies these HID usages. Its chord values use the
// high byte as Ctrl/Shift/Alt/Win bits; 0x03 and 0x09 prove combined modifiers.
const mchoseKeyLabels: Record<number, string> = {
  40: 'Enter',
  41: 'Esc',
  42: 'Backspace',
  43: 'Tab',
  44: 'Space',
  45: '-',
  46: '=',
  47: '[',
  48: ']',
  49: '\\',
  51: ';',
  52: "'",
  53: '`',
  54: ',',
  55: '.',
  56: '/',
  57: 'Caps Lock',
  70: 'Print Screen',
  71: 'Scroll Lock',
  72: 'Pause',
  73: 'Insert',
  74: 'Home',
  75: 'Page Up',
  76: 'Delete',
  77: 'End',
  78: 'Page Down',
  79: 'Right',
  80: 'Left',
  81: 'Down',
  82: 'Up',
  83: 'Num Lock',
  84: 'Numpad /',
  85: 'Numpad *',
  86: 'Numpad -',
  87: 'Numpad +',
  88: 'Numpad Enter',
  98: 'Numpad 0',
  99: 'Numpad .',
  101: 'Menu',
  224: 'Left Ctrl',
  225: 'Left Shift',
  226: 'Left Alt',
  227: 'Left Win / ⌘',
  228: 'Right Ctrl',
  229: 'Right Shift',
  230: 'Right Alt',
  231: 'Right Win / ⌘'
};
export const MCHOSE_KEYBOARD_USAGES: readonly { usage: number; label: { zh: string; en: string } }[] = [
  ...Array.from({ length: 96 }, (_, index) => index + 4).filter(usage => usage !== 50),
  101,
  ...Array.from({ length: 8 }, (_, index) => 224 + index)
].map(usage => {
  const label =
    usage <= 29
      ? String.fromCharCode(65 + usage - 4)
      : usage <= 39
        ? String((usage - 29) % 10)
        : usage >= 58 && usage <= 69
          ? `F${usage - 57}`
          : usage >= 89 && usage <= 97
            ? `Numpad ${usage - 88}`
            : mchoseKeyLabels[usage];
  return { usage, label: { zh: label, en: label } };
});
export function validMchoseKeyboardBinding(binding: DeviceKeyboardBinding): boolean {
  return (
    !!binding &&
    Number.isInteger(binding.usage) &&
    MCHOSE_KEYBOARD_USAGES.some(row => row.usage === binding.usage) &&
    Number.isInteger(binding.modifiers) &&
    binding.modifiers >= 0 &&
    binding.modifiers <= 15
  );
}
export function mchoseKeyboardBinding(record: MchoseButtonRecord): DeviceKeyboardBinding | undefined {
  if (record.type !== 2 || record.value[2] !== 0) return undefined;
  const binding = { modifiers: record.value[0], usage: record.value[1] };
  return validMchoseKeyboardBinding(binding) ? binding : undefined;
}
export function mchoseButtonValue(record: MchoseButtonRecord): number {
  return record.value[0] * 65536 + record.value[1] * 256 + record.value[2];
}
export function mchoseButtonActionId(record: MchoseButtonRecord): string {
  if (mchoseKeyboardBinding(record)) return 'keyboard.combo';
  return (
    MCHOSE_BUTTON_ACTIONS.find(
      action => action.type === record.type && action.value === mchoseButtonValue(record)
    )?.id ?? `custom-${record.type}-${mchoseButtonValue(record).toString(16).padStart(6, '0')}`
  );
}
export function mchoseButtonsHaveKnownLayout(settings: MchoseSettingsBody): boolean {
  return (
    settings.buttonRecords.length === 6 &&
    settings.buttonRecords.every((record, index) => record.index === index)
  );
}
export function mchoseButtonEditKeepsLeftClick(
  settings: MchoseSettingsBody,
  button: number,
  type: number,
  value: number
): boolean {
  if (!Number.isInteger(button) || button < 1 || button > 6 || !mchoseButtonsHaveKnownLayout(settings))
    return false;
  const target = MCHOSE_BUTTON_WIRE_INDEX[button - 1];
  return settings.buttonRecords.some((record, index) => {
    const nextType = index === target ? type : record.type,
      nextValue = index === target ? value : mchoseButtonValue(record);
    return (nextType === 1 && nextValue === 0x010000) || (index === 0 && nextType === 0 && nextValue === 0);
  });
}
/** SET52's reserved byte is zero; value is u24 big-endian. The dedicated
 * write changes one GET67 record, preserving opaque macro and custom records. */
export function encodeMchoseButton(button: number, type: number, value: number): Uint8Array<ArrayBuffer> {
  if (
    !Number.isInteger(button) ||
    button < 1 ||
    button > 6 ||
    !Number.isInteger(type) ||
    type < 0 ||
    type > 15 ||
    !Number.isInteger(value) ||
    value < 0 ||
    value > 0xffffff
  )
    throw new Error('Invalid MCHOSE button assignment.');
  return Uint8Array.from([
    MCHOSE_BUTTON_WIRE_INDEX[button - 1],
    0,
    type,
    value >>> 16,
    (value >>> 8) & 255,
    value & 255
  ]);
}
export function patchMchoseButton(
  settings: MchoseSettingsBody,
  button: number,
  type: number,
  value: number
): MchoseSettingsBody {
  const args = encodeMchoseButton(button, type, value);
  if (!mchoseButtonsHaveKnownLayout(settings)) throw new Error('Unrecognized MCHOSE button record order.');
  const raw = Uint8Array.from(settings.raw);
  raw.set([(args[0] << 4) | type, ...args.slice(3)], 20 + args[0] * 4);
  return decodeSettings(new DataView(raw.buffer));
}

/** Short GETs use 20 inverted bytes. The remaining descriptor bytes are zero. */
export function encodeMchoseFrame(
  command: number,
  args: Uint8Array,
  reportBytes: number,
  read = false
): Uint8Array<ArrayBuffer> {
  if (
    !Number.isInteger(command) ||
    command < 0 ||
    command > 255 ||
    !Number.isInteger(reportBytes) ||
    reportBytes < 20 ||
    reportBytes > 64 ||
    args.length + 1 > reportBytes
  )
    throw new Error('Invalid MCHOSE command frame.');
  const frame = new Uint8Array(reportBytes);
  frame.fill(0xff, 0, read && command === MCHOSE_COMMAND.identity ? 20 : reportBytes);
  frame[0] = command ^ 0xff;
  args.forEach((value, index) => {
    frame[index + 1] = value ^ 0xff;
  });
  return frame;
}

/** Normalize native (leading report ID) and payload-only WebHID views by the
 * descriptor length, never by guessing whether the first data byte is an ID. */
export function decodeMchoseReply(
  view: DataView,
  reportId: number,
  reportBytes: number,
  command: number,
  bodyBytes: number
): Uint8Array<ArrayBuffer> | null {
  if (!(view instanceof DataView) || bodyBytes + 1 > reportBytes) return null;
  const source = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  const offset =
    source.length === reportBytes ? 0 : source.length === reportBytes + 1 && source[0] === reportId ? 1 : -1;
  if (offset < 0 || (source[offset] ^ 0xff) !== command) return null;
  return Uint8Array.from(source.slice(offset + 1, offset + 1 + bodyBytes), value => value ^ 0xff);
}

export function mchoseSettingsKey(settings: MchoseSettingsBody): string {
  return Array.from(settings.raw).join(',');
}

/** Patch a fresh, complete GET67 body; untouched fields and disabled slots are
 * echoed byte for byte, including Y DPI and existing macro/button records. */
export function patchMchoseSettings(
  current: MchoseSettingsBody,
  changes: {
    dpi?: { stage: number; value: number };
    activeStage?: number;
    rateIndex?: number;
    wired?: boolean;
    debounce?: number;
  }
): MchoseSettingsBody {
  const raw = Uint8Array.from(current.raw),
    data = new DataView(raw.buffer);
  const byte = changes.wired ? 1 : 2;
  if (changes.dpi) {
    const { stage, value } = changes.dpi;
    if (
      !Number.isInteger(stage) ||
      stage < 0 ||
      stage >= 6 ||
      !Number.isInteger(value) ||
      value < 1 ||
      value > 65535
    )
      throw new Error('Invalid MCHOSE DPI edit.');
    data.setUint16(4 + stage * 2, value, true);
  }
  for (const value of [changes.activeStage, changes.rateIndex])
    if (value !== undefined && (!Number.isInteger(value) || value < 0 || value > 15))
      throw new Error('Invalid MCHOSE link index.');
  if (changes.activeStage !== undefined) raw[byte] = (raw[byte] & 0xf0) | changes.activeStage;
  if (changes.rateIndex !== undefined) raw[byte] = (raw[byte] & 0x0f) | (changes.rateIndex << 4);
  if (changes.debounce !== undefined) {
    if (!Number.isInteger(changes.debounce) || changes.debounce < 0 || changes.debounce > 20)
      throw new Error('Invalid MCHOSE debounce.');
    raw[18] = changes.debounce;
  }
  return decodeSettings(new DataView(raw.buffer));
}

export const MCHOSE_ADVANCED_SOURCE = 'https://www.mchose.com.cn/assets/purify.es-DezlYTby.js';

export interface MchosePerformanceChange {
  lodIndex?: number;
  rippleControl?: boolean;
  motionSync?: boolean;
  angleSnapping?: boolean;
  angleTuning?: number;
}

export function decodeMchoseAngle(value: number): number | undefined {
  if (!Number.isInteger(value) || value < 0 || value > 255) return undefined;
  const angle = value < 128 ? value : value - 256;
  return angle >= -30 && angle <= 30 ? angle : undefined;
}

export function encodeMchosePerformance(
  sensorFlags: number,
  change: MchosePerformanceChange
): Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(sensorFlags) || sensorFlags < 0 || sensorFlags > 255)
    throw new Error('Invalid MCHOSE sensor flags.');
  const lod = change.lodIndex ?? sensorFlags & 3;
  if (!Number.isInteger(lod) || lod < 0 || lod > 2) throw new Error('Unsupported MCHOSE lift-off index.');
  for (const value of [change.rippleControl, change.motionSync, change.angleSnapping]) {
    if (value !== undefined && typeof value !== 'boolean')
      throw new Error('Expected a MCHOSE processing boolean.');
  }
  const angle = change.angleTuning;
  if (angle !== undefined && (!Number.isInteger(angle) || angle < -30 || angle > 30))
    throw new Error('MCHOSE angle must be an integer from -30 to 30.');
  const toggle = (value: boolean | undefined) => (value === undefined ? 0 : value ? 1 : 2);
  // Zero leaves the other settings unchanged; rotation uses a separate update flag.
  return Uint8Array.from([
    lod,
    toggle(change.rippleControl),
    toggle(change.angleSnapping),
    toggle(change.motionSync),
    0,
    0,
    0,
    angle === undefined ? 0 : 1,
    angle === undefined ? 0 : angle & 255
  ]);
}
