import type { DeviceKeyboardBinding } from './settings-types';

// KO-ONE main KeyOptions → Ct → sv.SetButton, independently extracted from
// f635560f42de… / 0a01ddd146dc…. See koone-button-actions-source-20260909.json.
// The receiver menu and unreachable dispatcher cases are not mouse actions.
export const KOONE_BUTTON_ACTIONS: readonly {
  id: string;
  label: { zh: string; en: string };
  category: 'mouse' | 'dpi' | 'media';
  type: number;
  data: readonly number[];
}[] = [
  { id: 'mouse.left', label: { zh: '左键', en: 'Left click' }, category: 'mouse', type: 1, data: [1] },
  { id: 'mouse.right', label: { zh: '右键', en: 'Right click' }, category: 'mouse', type: 1, data: [2] },
  { id: 'mouse.middle', label: { zh: '中键', en: 'Middle click' }, category: 'mouse', type: 1, data: [3] },
  { id: 'mouse.forward', label: { zh: '前进', en: 'Forward' }, category: 'mouse', type: 1, data: [5] },
  { id: 'mouse.back', label: { zh: '后退', en: 'Back' }, category: 'mouse', type: 1, data: [4] },
  {
    id: 'mouse.scroll-up',
    label: { zh: '向上滚动', en: 'Scroll up' },
    category: 'mouse',
    type: 1,
    data: [16]
  },
  {
    id: 'mouse.scroll-down',
    label: { zh: '向下滚动', en: 'Scroll down' },
    category: 'mouse',
    type: 1,
    data: [17]
  },
  {
    id: 'mouse.double-click',
    label: { zh: '左键双击', en: 'Left double-click' },
    category: 'mouse',
    type: 2,
    data: [1, 1, 2, 0, 100]
  },
  {
    id: 'media.player',
    label: { zh: '媒体播放器', en: 'Media player' },
    category: 'media',
    type: 5,
    data: [1, 131]
  },
  {
    id: 'media.play-pause',
    label: { zh: '播放 / 暂停', en: 'Play / pause' },
    category: 'media',
    type: 5,
    data: [0, 205]
  },
  { id: 'media.next', label: { zh: '下一首', en: 'Next track' }, category: 'media', type: 5, data: [0, 181] },
  {
    id: 'media.previous',
    label: { zh: '上一首', en: 'Previous track' },
    category: 'media',
    type: 5,
    data: [0, 182]
  },
  {
    id: 'media.volume-up',
    label: { zh: '提高音量', en: 'Volume up' },
    category: 'media',
    type: 5,
    data: [0, 233]
  },
  {
    id: 'media.volume-down',
    label: { zh: '降低音量', en: 'Volume down' },
    category: 'media',
    type: 5,
    data: [0, 234]
  },
  { id: 'media.mute', label: { zh: '静音', en: 'Mute' }, category: 'media', type: 5, data: [0, 226] },
  {
    id: 'media.stop',
    label: { zh: '停止播放', en: 'Stop playback' },
    category: 'media',
    type: 5,
    data: [0, 183]
  },
  {
    id: 'media.calculator',
    label: { zh: '计算器', en: 'Calculator' },
    category: 'media',
    type: 5,
    data: [1, 146]
  },
  {
    id: 'media.computer',
    label: { zh: '我的电脑', en: 'My computer' },
    category: 'media',
    type: 5,
    data: [1, 148]
  },
  {
    id: 'media.home',
    label: { zh: '浏览器主页', en: 'Browser home' },
    category: 'media',
    type: 5,
    data: [2, 35]
  },
  { id: 'media.mail', label: { zh: '邮件', en: 'Mail' }, category: 'media', type: 5, data: [1, 138] },
  {
    id: 'media.brightness-up',
    label: { zh: '提高屏幕亮度', en: 'Display brightness up' },
    category: 'media',
    type: 5,
    data: [0, 111]
  },
  {
    id: 'media.brightness-down',
    label: { zh: '降低屏幕亮度', en: 'Display brightness down' },
    category: 'media',
    type: 5,
    data: [0, 112]
  },
  {
    id: 'dpi.cycle',
    label: { zh: '循环 DPI 档', en: 'Cycle DPI stage' },
    category: 'dpi',
    type: 7,
    data: [6]
  },
  { id: 'dpi.up', label: { zh: '提高 DPI 档', en: 'Next DPI stage' }, category: 'dpi', type: 7, data: [1] },
  {
    id: 'dpi.down',
    label: { zh: '降低 DPI 档', en: 'Previous DPI stage' },
    category: 'dpi',
    type: 7,
    data: [2]
  },
  { id: 'mouse.disabled', label: { zh: '禁用', en: 'Disabled' }, category: 'mouse', type: 0, data: [] }
];

export const KOONE_KEYBOARD_MODIFIERS: readonly number[] = [0, 1, 2, 4, 8];
// Pa excludes modifiers. Its readonly input is fed by jhe then encoded by Hhe.
// Usage 50 is absent, 51 has mismatching ':' / ';' labels, and 57 is not captured.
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
  52: "'",
  53: '`',
  54: ',',
  55: '.',
  56: '/',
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
  99: 'Numpad .'
};
export const KOONE_KEYBOARD_USAGES: readonly { usage: number; label: { zh: string; en: string } }[] =
  Array.from({ length: 96 }, (_, index) => index + 4)
    .filter(usage => ![50, 51, 57].includes(usage))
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

export function validKooneKeyboardBinding(binding: DeviceKeyboardBinding): boolean {
  return (
    !!binding &&
    Number.isInteger(binding.usage) &&
    KOONE_KEYBOARD_USAGES.some(row => row.usage === binding.usage) &&
    Number.isInteger(binding.modifiers) &&
    KOONE_KEYBOARD_MODIFIERS.includes(binding.modifiers)
  );
}
export function kooneKeyboardBinding(row: {
  type: number;
  data: readonly number[];
}): DeviceKeyboardBinding | undefined {
  if (row.type !== 4 || row.data.length !== 2) return undefined;
  const binding = { modifiers: row.data[0], usage: row.data[1] };
  return validKooneKeyboardBinding(binding) ? binding : undefined;
}
export function kooneButtonActionId(row: { type: number; data: readonly number[] }): string | undefined {
  if (kooneKeyboardBinding(row)) return 'keyboard.combo';
  return KOONE_BUTTON_ACTIONS.find(
    action =>
      action.type === row.type &&
      action.data.length === row.data.length &&
      action.data.every((value, index) => value === row.data[index])
  )?.id;
}
function encode(button: number, type: number, data: readonly number[]): Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(button) || button < 1 || button > 5) throw new Error('Invalid KO-ONE button.');
  const frame = new Uint8Array(64);
  frame.set([0, 0, 2, 5 + data.length, 3, 0, 1, button, 0, type, data.length, ...data]);
  return frame;
}
export function encodeKooneButtonAction(button: number, actionId: string): Uint8Array<ArrayBuffer> {
  const action = KOONE_BUTTON_ACTIONS.find(row => row.id === actionId);
  if (!action) throw new Error('Invalid KO-ONE button action.');
  return encode(button, action.type, action.data);
}
export function encodeKooneKeyboardBinding(
  button: number,
  binding: DeviceKeyboardBinding
): Uint8Array<ArrayBuffer> {
  if (!validKooneKeyboardBinding(binding)) throw new Error('Invalid KO-ONE keyboard binding.');
  return encode(button, 4, [binding.modifiers, binding.usage]);
}

// KO-ONE's own Ct DPIStageLock branch and yi dialog, not a classic/GW alias.
export function validKooneDpiLock(values: Record<string, number>): boolean {
  return (
    !!values &&
    typeof values === 'object' &&
    !Array.isArray(values) &&
    Object.keys(values).length === 1 &&
    Object.hasOwn(values, 'dpi') &&
    Number.isInteger(values.dpi) &&
    values.dpi >= 50 &&
    values.dpi <= 30000 &&
    values.dpi % 50 === 0
  );
}
export function kooneDpiLock(row: { type: number; data: readonly number[] }): { dpi: number } | undefined {
  if (
    row.type !== 7 ||
    row.data.length !== 5 ||
    row.data[0] !== 5 ||
    row.data[1] !== row.data[3] ||
    row.data[2] !== row.data[4]
  )
    return undefined;
  const values = { dpi: row.data[1] * 256 + row.data[2] };
  return validKooneDpiLock(values) ? values : undefined;
}
export function encodeKooneDpiLock(button: number, values: Record<string, number>): Uint8Array<ArrayBuffer> {
  if (!validKooneDpiLock(values)) throw new Error('Invalid KO-ONE DPI lock.');
  return encode(button, 7, [5, values.dpi >> 8, values.dpi & 255, values.dpi >> 8, values.dpi & 255]);
}
