import type { DeviceKeyboardBinding } from './settings-types';
import { getDarmosharkCandidate } from './darmoshark-candidates';

// Official dms and dms_v2 use the same four-byte records. The model JSONs
// expose five click targets and two wheel directions, with three index layouts.
export interface DarmosharkButtonRecord {
  index: number;
  raw: Uint8Array;
}
export function darmosharkButtonLayout(
  productId: number
): { id: number; index: number; label: { zh: string; en: string } }[] {
  const candidate = getDarmosharkCandidate(0x1915, productId);
  if (!candidate) throw new Error('No verified Darmoshark button layout for this product.');
  const wheel = candidate.wheelIndices;
  return [
    { id: 1, index: 0, label: { zh: '左键', en: 'Left button' } },
    { id: 2, index: 1, label: { zh: '右键', en: 'Right button' } },
    { id: 3, index: 2, label: { zh: '中键', en: 'Middle button' } },
    { id: 4, index: 3, label: { zh: '侧后键', en: 'Rear side button' } },
    { id: 5, index: 4, label: { zh: '侧前键', en: 'Front side button' } },
    { id: 7, index: wheel[0], label: { zh: '滚轮向上', en: 'Wheel up' } },
    { id: 8, index: wheel[1], label: { zh: '滚轮向下', en: 'Wheel down' } }
  ];
}
export const DARMOSHARK_BUTTON_ACTIONS: readonly {
  id: string;
  label: { zh: string; en: string };
  category: 'mouse' | 'dpi' | 'media';
  value: number;
}[] = [
  { id: 'mouse.left', label: { zh: '左键', en: 'Left click' }, category: 'mouse', value: 0x0100f000 },
  { id: 'mouse.right', label: { zh: '右键', en: 'Right click' }, category: 'mouse', value: 0x0100f100 },
  { id: 'mouse.middle', label: { zh: '中键', en: 'Middle click' }, category: 'mouse', value: 0x0100f200 },
  { id: 'mouse.back', label: { zh: '后退', en: 'Back' }, category: 'mouse', value: 0x0100f400 },
  { id: 'mouse.forward', label: { zh: '前进', en: 'Forward' }, category: 'mouse', value: 0x0100f300 },
  {
    id: 'mouse.double-click',
    label: { zh: '双击', en: 'Double click' },
    category: 'mouse',
    value: 0x0100f900
  },
  { id: 'mouse.scroll-up', label: { zh: '向上滚动', en: 'Scroll up' }, category: 'mouse', value: 0x0100f801 },
  {
    id: 'mouse.scroll-down',
    label: { zh: '向下滚动', en: 'Scroll down' },
    category: 'mouse',
    value: 0x0100f8ff
  },
  {
    id: 'mouse.scroll-left',
    label: { zh: '向左滚动', en: 'Scroll left' },
    category: 'mouse',
    value: 0x0100f501
  },
  {
    id: 'mouse.scroll-right',
    label: { zh: '向右滚动', en: 'Scroll right' },
    category: 'mouse',
    value: 0x0100f6ff
  },
  { id: 'mouse.disabled', label: { zh: '禁用', en: 'Disabled' }, category: 'mouse', value: 0 },
  {
    id: 'dpi.cycle',
    label: { zh: '循环 DPI 档', en: 'Cycle DPI stage' },
    category: 'dpi',
    value: 0x07000300
  },
  { id: 'dpi.up', label: { zh: '提高 DPI 档', en: 'Next DPI stage' }, category: 'dpi', value: 0x07000100 },
  {
    id: 'dpi.down',
    label: { zh: '降低 DPI 档', en: 'Previous DPI stage' },
    category: 'dpi',
    value: 0x07000200
  },
  { id: 'media.volume-up', label: { zh: '提高音量', en: 'Volume up' }, category: 'media', value: 0x0300e900 },
  {
    id: 'media.volume-down',
    label: { zh: '降低音量', en: 'Volume down' },
    category: 'media',
    value: 0x0300ea00
  },
  { id: 'media.mute', label: { zh: '静音', en: 'Mute' }, category: 'media', value: 0x0300e200 },
  {
    id: 'media.play-pause',
    label: { zh: '播放 / 暂停', en: 'Play / pause' },
    category: 'media',
    value: 0x0300cd00
  },
  {
    id: 'media.previous',
    label: { zh: '上一首', en: 'Previous track' },
    category: 'media',
    value: 0x0300b600
  },
  { id: 'media.next', label: { zh: '下一首', en: 'Next track' }, category: 'media', value: 0x0300b500 },
  {
    id: 'media.player',
    label: { zh: '媒体播放器', en: 'Media player' },
    category: 'media',
    value: 0x03008301
  },
  { id: 'media.stop', label: { zh: '停止播放', en: 'Stop playback' }, category: 'media', value: 0x0300b700 }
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
  88: 'Numpad Enter',
  98: 'Numpad 0',
  99: 'Numpad .',
  101: 'Menu'
};
// Common, unambiguous entries in the official KU table. Modifier checkboxes
// are the four left modifiers; standalone modifier keys stay outside this UI.
export const DARMOSHARK_KEYBOARD_USAGES: readonly { usage: number; label: { zh: string; en: string } }[] = [
  ...Array.from({ length: 96 }, (_, i) => i + 4).filter(x => x !== 50),
  101,
  104,
  105,
  106,
  107
].map(usage => {
  const label =
    usage <= 29
      ? String.fromCharCode(65 + usage - 4)
      : usage <= 39
        ? String((usage - 29) % 10)
        : usage >= 58 && usage <= 69
          ? `F${usage - 57}`
          : usage >= 104
            ? `F${usage - 91}`
            : usage >= 89 && usage <= 97
              ? `Numpad ${usage - 88}`
              : keyLabels[usage];
  return { usage, label: { zh: label, en: label } };
});
export function darmosharkKeyboardRecord(binding: DeviceKeyboardBinding): Uint8Array {
  if (
    !binding ||
    !DARMOSHARK_KEYBOARD_USAGES.some(row => row.usage === binding.usage) ||
    !Number.isInteger(binding.modifiers) ||
    binding.modifiers < 0 ||
    binding.modifiers > 15
  )
    throw new Error('Unsupported Darmoshark keyboard binding.');
  return Uint8Array.of(0, binding.modifiers, binding.usage, 0);
}
export function darmosharkActionRecord(id: string): Uint8Array {
  const row = DARMOSHARK_BUTTON_ACTIONS.find(action => action.id === id);
  if (!row) throw new Error('Unsupported Darmoshark button action.');
  return Uint8Array.of(row.value >>> 24, (row.value >>> 16) & 255, (row.value >>> 8) & 255, row.value & 255);
}
export function darmosharkButtonCurrent(raw: Uint8Array): {
  current: string;
  keyboard?: DeviceKeyboardBinding;
} {
  const value = raw.reduce((a, b) => a * 256 + b, 0),
    action = DARMOSHARK_BUTTON_ACTIONS.find(row => row.value === value);
  if (action) return { current: action.id };
  if (
    raw[0] === 0 &&
    raw[1] <= 15 &&
    raw[3] === 0 &&
    DARMOSHARK_KEYBOARD_USAGES.some(row => row.usage === raw[2])
  )
    return { current: 'keyboard.combo', keyboard: { modifiers: raw[1], usage: raw[2] } };
  return {
    current: `custom-${Array.from(raw)
      .map(x => x.toString(16).padStart(2, '0'))
      .join('')}`
  };
}
export function darmosharkKeepsLeft(
  records: readonly DarmosharkButtonRecord[],
  target: number,
  next: Uint8Array
): boolean {
  // A wheel direction assigned Left click does not substitute for a click
  // target. Preserve at least one actual physical button with the left action.
  return records.some(row => {
    if (!row || !Number.isInteger(row.index) || row.index < 0 || row.index > 4) return false;
    const raw = row.index === target ? next : row.raw;
    return (
      raw instanceof Uint8Array &&
      raw.length === 4 &&
      raw.every((value, index) => value === [1, 0, 240, 0][index])
    );
  });
}
