import type { DeviceKeyboardBinding } from './settings-types';

// Independently derived from Scyrox J5 / X5 / Z5 / p5 / Yu and all five
// CID62 model declarations. Unlike M HUB, these indices already match the UI:
// left, right, middle, back, forward, DPI. Slot 6/7 are not exposed by cfg.json.
export const SCYROX_BUTTONS = 6;
export const SCYROX_SHORTCUT_BASE = 256;
export const SCYROX_SHORTCUT_BYTES = 32;
export const SCYROX_BUTTON_ACTIONS: readonly {
  id: string;
  label: { zh: string; en: string };
  category: 'mouse' | 'dpi' | 'sensor';
  type: number;
  value: number;
}[] = [
  { id: 'mouse.left', label: { zh: '左键', en: 'Left click' }, category: 'mouse', type: 1, value: 0x0100 },
  { id: 'mouse.right', label: { zh: '右键', en: 'Right click' }, category: 'mouse', type: 1, value: 0x0200 },
  {
    id: 'mouse.middle',
    label: { zh: '中键', en: 'Middle click' },
    category: 'mouse',
    type: 1,
    value: 0x0400
  },
  { id: 'mouse.back', label: { zh: '后退', en: 'Back' }, category: 'mouse', type: 1, value: 0x0800 },
  { id: 'mouse.forward', label: { zh: '前进', en: 'Forward' }, category: 'mouse', type: 1, value: 0x1000 },
  { id: 'mouse.disabled', label: { zh: '禁用', en: 'Disabled' }, category: 'mouse', type: 0, value: 0 },
  {
    id: 'mouse.scroll-left',
    label: { zh: '向左滚动', en: 'Scroll left' },
    category: 'mouse',
    type: 3,
    value: 0x0100
  },
  {
    id: 'mouse.scroll-right',
    label: { zh: '向右滚动', en: 'Scroll right' },
    category: 'mouse',
    type: 3,
    value: 0x0200
  },
  {
    id: 'mouse.scroll-up',
    label: { zh: '向上滚动', en: 'Scroll up' },
    category: 'mouse',
    type: 11,
    value: 0x0100
  },
  {
    id: 'mouse.scroll-down',
    label: { zh: '向下滚动', en: 'Scroll down' },
    category: 'mouse',
    type: 11,
    value: 0x0200
  },
  {
    id: 'dpi.cycle',
    label: { zh: '循环 DPI 档', en: 'Cycle DPI stage' },
    category: 'dpi',
    type: 2,
    value: 0x0100
  },
  {
    id: 'dpi.up',
    label: { zh: '提高 DPI 档', en: 'Next DPI stage' },
    category: 'dpi',
    type: 2,
    value: 0x0200
  },
  {
    id: 'dpi.down',
    label: { zh: '降低 DPI 档', en: 'Previous DPI stage' },
    category: 'dpi',
    type: 2,
    value: 0x0300
  },
  {
    id: 'polling.cycle',
    label: { zh: '循环回报率', en: 'Cycle polling rate' },
    category: 'sensor',
    type: 7,
    value: 0
  }
];
export const SCYROX_MEDIA_ACTIONS: readonly {
  id: string;
  label: { zh: string; en: string };
  category: 'media';
  usage: number;
}[] = [
  { id: 'media.player', label: { zh: '媒体播放器', en: 'Media player' }, category: 'media', usage: 0x183 },
  {
    id: 'media.play-pause',
    label: { zh: '播放 / 暂停', en: 'Play / pause' },
    category: 'media',
    usage: 0xcd
  },
  { id: 'media.next', label: { zh: '下一首', en: 'Next track' }, category: 'media', usage: 0xb5 },
  { id: 'media.previous', label: { zh: '上一首', en: 'Previous track' }, category: 'media', usage: 0xb6 },
  { id: 'media.stop', label: { zh: '停止播放', en: 'Stop playback' }, category: 'media', usage: 0xb7 },
  { id: 'media.mute', label: { zh: '静音', en: 'Mute' }, category: 'media', usage: 0xe2 },
  { id: 'media.volume-up', label: { zh: '提高音量', en: 'Volume up' }, category: 'media', usage: 0xe9 },
  { id: 'media.volume-down', label: { zh: '降低音量', en: 'Volume down' }, category: 'media', usage: 0xea },
  { id: 'media.mail', label: { zh: '邮件', en: 'Mail' }, category: 'media', usage: 0x18a },
  { id: 'media.calculator', label: { zh: '计算器', en: 'Calculator' }, category: 'media', usage: 0x192 },
  { id: 'media.computer', label: { zh: '我的电脑', en: 'My computer' }, category: 'media', usage: 0x194 },
  { id: 'media.home', label: { zh: '浏览器主页', en: 'Browser home' }, category: 'media', usage: 0x223 },
  { id: 'media.search', label: { zh: '搜索', en: 'Search' }, category: 'media', usage: 0x221 },
  {
    id: 'media.browser-forward',
    label: { zh: '浏览器前进', en: 'Browser forward' },
    category: 'media',
    usage: 0x225
  },
  {
    id: 'media.browser-back',
    label: { zh: '浏览器后退', en: 'Browser back' },
    category: 'media',
    usage: 0x224
  },
  {
    id: 'media.browser-stop',
    label: { zh: '停止加载', en: 'Stop loading' },
    category: 'media',
    usage: 0x226
  },
  { id: 'media.refresh', label: { zh: '刷新页面', en: 'Refresh page' }, category: 'media', usage: 0x227 },
  { id: 'media.favorites', label: { zh: '收藏夹', en: 'Favorites' }, category: 'media', usage: 0x22a }
];

const keyLabels: Record<number, string> = {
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
  98: 'Numpad 0',
  99: 'Numpad .'
};
// Common normal-key entries surviving keyToHID -> textToHID. Numpad Enter's
// text aliases Enter in this source, so usage88 is deliberately not offered.
export const SCYROX_KEYBOARD_USAGES: readonly { usage: number; label: { zh: string; en: string } }[] =
  Array.from({ length: 96 }, (_, index) => index + 4)
    .filter(usage => ![50, 88].includes(usage))
    .map(usage => {
      const label =
        usage <= 29
          ? String.fromCharCode(65 + usage - 4)
          : usage <= 39
            ? String((usage - 29) % 10)
            : usage >= 58 && usage <= 69
              ? `F${usage - 57}`
              : usage >= 89 && usage <= 97
                ? `Numpad ${usage - 88}`
                : keyLabels[usage];
      return { usage, label: { zh: label, en: label } };
    });
// The official j() checkbox handler retains at most two left modifiers.
export const SCYROX_KEYBOARD_MODIFIERS: readonly number[] = [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 12];
export function validScyroxKeyboard(binding: DeviceKeyboardBinding): boolean {
  return (
    !!binding &&
    Number.isInteger(binding.usage) &&
    SCYROX_KEYBOARD_USAGES.some(row => row.usage === binding.usage) &&
    SCYROX_KEYBOARD_MODIFIERS.includes(binding.modifiers)
  );
}
function checksum(bytes: readonly number[] | Uint8Array): number {
  let sum = 0;
  for (const byte of bytes) sum += byte;
  return (0x55 - sum) & 255;
}
export function encodeScyroxButtonRecord(type: number, value: number): Uint8Array<ArrayBuffer> {
  if (
    !Number.isInteger(type) ||
    type < 0 ||
    type > 255 ||
    !Number.isInteger(value) ||
    value < 0 ||
    value > 65535
  )
    throw new Error('Invalid Scyrox button record.');
  const data = [type, value >>> 8, value & 255];
  return Uint8Array.from([...data, checksum(data)]);
}
export function scyroxButtonRecord(
  config: Uint8Array,
  button: number
): { type: number; value: number; valid: boolean; raw: Uint8Array } | undefined {
  if (!Number.isInteger(button) || button < 1 || button > SCYROX_BUTTONS || config.length !== 256)
    return undefined;
  const raw = config.slice(96 + (button - 1) * 4, 100 + (button - 1) * 4);
  return { type: raw[0], value: raw[1] * 256 + raw[2], valid: checksum(raw) === 0, raw };
}
export function scyroxButtonKeepsLeft(
  config: Uint8Array,
  button: number,
  type: number,
  value: number
): boolean {
  return Array.from({ length: SCYROX_BUTTONS }, (_, index) => {
    const row = scyroxButtonRecord(config, index + 1);
    return index + 1 === button
      ? type === 1 && value === 0x0100
      : row?.valid && row.type === 1 && row.value === 0x0100;
  }).some(Boolean);
}
export function encodeScyroxMedia(usage: number): Uint8Array<ArrayBuffer> {
  if (!SCYROX_MEDIA_ACTIONS.some(row => row.usage === usage))
    throw new Error('Unsupported Scyrox media action.');
  const data = [2, 0x82, usage & 255, usage >>> 8, 0x42, usage & 255, usage >>> 8];
  return Uint8Array.from([...data, checksum(data)]);
}
export function encodeScyroxKeyboard(binding: DeviceKeyboardBinding): Uint8Array<ArrayBuffer> {
  if (!validScyroxKeyboard(binding)) throw new Error('Unsupported Scyrox keyboard binding.');
  const events: [number, number][] = [
    ...[1, 2, 4, 8].filter(bit => !!(binding.modifiers & bit)).map(bit => [0, bit] as [number, number]),
    [1, binding.usage]
  ];
  const data = [
    events.length * 2,
    ...events.flatMap(([type, value]) => [0x80 | type, value, 0]),
    ...events
      .slice()
      .reverse()
      .flatMap(([type, value]) => [0x40 | type, value, 0])
  ];
  return Uint8Array.from([...data, checksum(data)]);
}
export function scyroxShortcut(
  shortcuts: Uint8Array,
  button: number
): { media?: string; keyboard?: DeviceKeyboardBinding } | undefined {
  if (
    shortcuts.length !== SCYROX_BUTTONS * SCYROX_SHORTCUT_BYTES ||
    !Number.isInteger(button) ||
    button < 1 ||
    button > SCYROX_BUTTONS
  )
    return undefined;
  const raw = shortcuts.slice((button - 1) * 32, button * 32),
    count = raw[0],
    length = count * 3 + 2;
  if (![2, 4, 6].includes(count) || length > 32 || checksum(raw.slice(0, length)) !== 0) return undefined;
  const media = SCYROX_MEDIA_ACTIONS.find(action => {
    const expected = encodeScyroxMedia(action.usage);
    return expected.length === length && expected.every((byte, index) => byte === raw[index]);
  });
  if (media) return { media: media.id };
  const half = count / 2,
    keyOffset = 1 + (half - 1) * 3;
  if (raw[keyOffset] !== 0x81 || raw[keyOffset + 2] !== 0) return undefined;
  let modifiers = 0;
  for (let i = 0; i < half - 1; i++) {
    const offset = 1 + i * 3,
      bit = raw[offset + 1];
    if (raw[offset] !== 0x80 || raw[offset + 2] !== 0 || ![1, 2, 4, 8].includes(bit) || modifiers & bit)
      return undefined;
    modifiers |= bit;
  }
  const keyboard = { usage: raw[keyOffset + 1], modifiers };
  if (!validScyroxKeyboard(keyboard)) return undefined;
  // Release sequence must reverse the actual press order. Accept either
  // modifier order, since the vendor preserves checkbox selection order.
  for (let i = 0; i < half; i++) {
    const a = 1 + i * 3,
      b = 1 + (count - 1 - i) * 3;
    if ((raw[a] ^ 0xc0) !== raw[b] || raw[a + 1] !== raw[b + 1] || raw[a + 2] !== raw[b + 2])
      return undefined;
  }
  return { keyboard };
}
export function scyroxButtonCurrent(
  config: Uint8Array,
  shortcuts: Uint8Array,
  button: number
): { current: string; keyboard?: DeviceKeyboardBinding } {
  const row = scyroxButtonRecord(config, button)!;
  if (row.valid) {
    const action = SCYROX_BUTTON_ACTIONS.find(
      action => action.type === row.type && action.value === row.value
    );
    if (action) return { current: action.id };
    if (row.type === 5 && row.value === 0) {
      const shortcut = scyroxShortcut(shortcuts, button);
      if (shortcut?.media) return { current: shortcut.media };
      if (shortcut?.keyboard) return { current: 'keyboard.combo', keyboard: shortcut.keyboard };
    }
  }
  return {
    current: `custom-${Array.from(row.raw)
      .map(value => value.toString(16).padStart(2, '0'))
      .join('')}`
  };
}
/** Separate from the scalar writer: bounded chunks of one 32-byte shortcut
 * slot. Prefix data includes its own whole-record checksum, not one per chunk. */
export function encodeScyroxShortcutWrite(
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
    data.length < 1 ||
    data.length > 10 ||
    offset + data.length > 32
  )
    throw new Error('Invalid Scyrox shortcut write range.');
  const address = SCYROX_SHORTCUT_BASE + (button - 1) * 32 + offset,
    frame = new Uint8Array(16);
  frame.set([7, 0, address >>> 8, address & 255, data.length]);
  frame.set(data, 5);
  frame[15] = (checksum(frame) - 8) & 255;
  return frame;
}
