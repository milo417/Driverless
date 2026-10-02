import type { DeviceKeyboardBinding } from './settings-types';
import type { CompxButtonAssignment } from './compx-codec';

// Independently transcribed from the LAMZU and WLMOUSE classic main-button
// menus, dispatchers and exported enums. This is not a GW_056 action table.
export const COMPX_CLASSIC_BUTTON_ACTIONS: readonly {
  id: string;
  label: { zh: string; en: string };
  category: 'mouse' | 'dpi' | 'media';
  type: number;
  data: readonly number[];
}[] = [
  { id: 'mouse.left', label: { zh: '左键', en: 'Left click' }, category: 'mouse', type: 1, data: [1] },
  { id: 'mouse.right', label: { zh: '右键', en: 'Right click' }, category: 'mouse', type: 1, data: [2] },
  { id: 'mouse.middle', label: { zh: '中键', en: 'Middle click' }, category: 'mouse', type: 1, data: [3] },
  { id: 'mouse.back', label: { zh: '后退', en: 'Back' }, category: 'mouse', type: 1, data: [4] },
  { id: 'mouse.forward', label: { zh: '前进', en: 'Forward' }, category: 'mouse', type: 1, data: [5] },
  { id: 'mouse.disabled', label: { zh: '禁用', en: 'Disabled' }, category: 'mouse', type: 0, data: [] },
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
  }
];
// Keyboard options are the intersection of each official readonly dialog's
// keyCode decoder, modifier exclusions and SDK name encoder. Caps and SDK-only
// modifier usages are unreachable; LAMZU also mismatches semicolon to colon.
const CLASSIC_UI_KEYBOARD_USAGES: readonly { usage: number; label: { zh: string; en: string } }[] = [
  { usage: 0, label: { zh: '仅修饰键', en: 'Modifier only' } },
  { usage: 41, label: { zh: 'Esc', en: 'Esc' } },
  { usage: 58, label: { zh: 'F1', en: 'F1' } },
  { usage: 59, label: { zh: 'F2', en: 'F2' } },
  { usage: 60, label: { zh: 'F3', en: 'F3' } },
  { usage: 61, label: { zh: 'F4', en: 'F4' } },
  { usage: 62, label: { zh: 'F5', en: 'F5' } },
  { usage: 63, label: { zh: 'F6', en: 'F6' } },
  { usage: 64, label: { zh: 'F7', en: 'F7' } },
  { usage: 65, label: { zh: 'F8', en: 'F8' } },
  { usage: 66, label: { zh: 'F9', en: 'F9' } },
  { usage: 67, label: { zh: 'F10', en: 'F10' } },
  { usage: 68, label: { zh: 'F11', en: 'F11' } },
  { usage: 69, label: { zh: 'F12', en: 'F12' } },
  { usage: 70, label: { zh: 'Print', en: 'Print' } },
  { usage: 71, label: { zh: 'Scroll', en: 'Scroll' } },
  { usage: 72, label: { zh: 'Pause', en: 'Pause' } },
  { usage: 53, label: { zh: '`', en: '`' } },
  { usage: 30, label: { zh: '1', en: '1' } },
  { usage: 31, label: { zh: '2', en: '2' } },
  { usage: 32, label: { zh: '3', en: '3' } },
  { usage: 33, label: { zh: '4', en: '4' } },
  { usage: 34, label: { zh: '5', en: '5' } },
  { usage: 35, label: { zh: '6', en: '6' } },
  { usage: 36, label: { zh: '7', en: '7' } },
  { usage: 37, label: { zh: '8', en: '8' } },
  { usage: 38, label: { zh: '9', en: '9' } },
  { usage: 39, label: { zh: '0', en: '0' } },
  { usage: 45, label: { zh: '-', en: '-' } },
  { usage: 46, label: { zh: '=', en: '=' } },
  { usage: 42, label: { zh: 'BackSpace', en: 'BackSpace' } },
  { usage: 73, label: { zh: 'Insert', en: 'Insert' } },
  { usage: 74, label: { zh: 'Home', en: 'Home' } },
  { usage: 75, label: { zh: 'Page Up', en: 'Page Up' } },
  { usage: 83, label: { zh: 'Num Lock', en: 'Num Lock' } },
  { usage: 84, label: { zh: 'Pad /', en: 'Pad /' } },
  { usage: 85, label: { zh: 'Pad *', en: 'Pad *' } },
  { usage: 86, label: { zh: 'Pad -', en: 'Pad -' } },
  { usage: 43, label: { zh: 'Tab', en: 'Tab' } },
  { usage: 20, label: { zh: 'Q', en: 'Q' } },
  { usage: 26, label: { zh: 'W', en: 'W' } },
  { usage: 8, label: { zh: 'E', en: 'E' } },
  { usage: 21, label: { zh: 'R', en: 'R' } },
  { usage: 23, label: { zh: 'T', en: 'T' } },
  { usage: 28, label: { zh: 'Y', en: 'Y' } },
  { usage: 24, label: { zh: 'U', en: 'U' } },
  { usage: 12, label: { zh: 'I', en: 'I' } },
  { usage: 18, label: { zh: 'O', en: 'O' } },
  { usage: 19, label: { zh: 'P', en: 'P' } },
  { usage: 47, label: { zh: '[', en: '[' } },
  { usage: 48, label: { zh: ']', en: ']' } },
  { usage: 49, label: { zh: '\\', en: '\\' } },
  { usage: 76, label: { zh: 'Delete', en: 'Delete' } },
  { usage: 77, label: { zh: 'End', en: 'End' } },
  { usage: 78, label: { zh: 'Page Down', en: 'Page Down' } },
  { usage: 95, label: { zh: 'Pad 7', en: 'Pad 7' } },
  { usage: 96, label: { zh: 'Pad 8', en: 'Pad 8' } },
  { usage: 97, label: { zh: 'Pad 9', en: 'Pad 9' } },
  { usage: 87, label: { zh: 'Pad +', en: 'Pad +' } },
  { usage: 4, label: { zh: 'A', en: 'A' } },
  { usage: 22, label: { zh: 'S', en: 'S' } },
  { usage: 7, label: { zh: 'D', en: 'D' } },
  { usage: 9, label: { zh: 'F', en: 'F' } },
  { usage: 10, label: { zh: 'G', en: 'G' } },
  { usage: 11, label: { zh: 'H', en: 'H' } },
  { usage: 13, label: { zh: 'J', en: 'J' } },
  { usage: 14, label: { zh: 'K', en: 'K' } },
  { usage: 15, label: { zh: 'L', en: 'L' } },
  { usage: 51, label: { zh: ';', en: ';' } },
  { usage: 52, label: { zh: "'", en: "'" } },
  { usage: 40, label: { zh: 'Enter', en: 'Enter' } },
  { usage: 92, label: { zh: 'Pad 4', en: 'Pad 4' } },
  { usage: 93, label: { zh: 'Pad 5', en: 'Pad 5' } },
  { usage: 94, label: { zh: 'Pad 6', en: 'Pad 6' } },
  { usage: 29, label: { zh: 'Z', en: 'Z' } },
  { usage: 27, label: { zh: 'X', en: 'X' } },
  { usage: 6, label: { zh: 'C', en: 'C' } },
  { usage: 25, label: { zh: 'V', en: 'V' } },
  { usage: 5, label: { zh: 'B', en: 'B' } },
  { usage: 17, label: { zh: 'N', en: 'N' } },
  { usage: 16, label: { zh: 'M', en: 'M' } },
  { usage: 54, label: { zh: ',', en: ',' } },
  { usage: 55, label: { zh: '.', en: '.' } },
  { usage: 56, label: { zh: '/', en: '/' } },
  { usage: 82, label: { zh: 'Up', en: 'Up' } },
  { usage: 89, label: { zh: 'Pad 1', en: 'Pad 1' } },
  { usage: 90, label: { zh: 'Pad 2', en: 'Pad 2' } },
  { usage: 91, label: { zh: 'Pad 3', en: 'Pad 3' } },
  { usage: 88, label: { zh: 'Pad Enter', en: 'Pad Enter' } },
  { usage: 44, label: { zh: 'Space', en: 'Space' } },
  { usage: 80, label: { zh: 'Left', en: 'Left' } },
  { usage: 81, label: { zh: 'Down', en: 'Down' } },
  { usage: 79, label: { zh: 'Right', en: 'Right' } },
  { usage: 98, label: { zh: 'Pad 0', en: 'Pad 0' } },
  { usage: 99, label: { zh: 'Pad .', en: 'Pad .' } }
];
export function compxClassicKeyboardUsages(
  dialect: string
): { usage: number; label: { zh: string; en: string } }[] {
  return CLASSIC_UI_KEYBOARD_USAGES.filter(
    key => dialect === 'wlmouse' || (dialect === 'lamzu' && key.usage !== 51)
  ).map(key => ({ ...key, label: { ...key.label } }));
}
const usagesByDialect: Record<string, Set<number>> = {
  lamzu: new Set(compxClassicKeyboardUsages('lamzu').map(key => key.usage)),
  wlmouse: new Set(compxClassicKeyboardUsages('wlmouse').map(key => key.usage))
};
export function validCompxClassicKeyboard(binding: DeviceKeyboardBinding, dialect: string): boolean {
  return (
    !!binding &&
    typeof binding === 'object' &&
    !Array.isArray(binding) &&
    Object.keys(binding).length === 2 &&
    Object.hasOwn(binding, 'usage') &&
    Object.hasOwn(binding, 'modifiers') &&
    Number.isInteger(binding.usage) &&
    usagesByDialect[dialect]?.has(binding.usage) === true &&
    Number.isInteger(binding.modifiers) &&
    binding.modifiers >= 0 &&
    binding.modifiers <= 15 &&
    (binding.usage !== 0 || binding.modifiers !== 0)
  );
}
export function compxClassicKeyboard(
  row: CompxButtonAssignment,
  dialect: string
): DeviceKeyboardBinding | undefined {
  if (row.type !== 4 || row.data.length !== 2) return undefined;
  const binding = { usage: row.data[1], modifiers: row.data[0] };
  return validCompxClassicKeyboard(binding, dialect) ? binding : undefined;
}
export function validCompxClassicParameters(
  dialect: string,
  actionId: string,
  values: Record<string, number>,
  dpiMax: number
): boolean {
  if (
    !['lamzu', 'wlmouse'].includes(dialect) ||
    !values ||
    typeof values !== 'object' ||
    Array.isArray(values)
  )
    return false;
  if (actionId === 'dpi.lock')
    return (
      Object.keys(values).length === 1 &&
      Object.hasOwn(values, 'dpi') &&
      Number.isInteger(values.dpi) &&
      values.dpi >= 50 &&
      values.dpi <= dpiMax &&
      values.dpi % 50 === 0
    );
  if (actionId === 'mouse.repeat-click' && dialect === 'lamzu')
    return (
      Object.keys(values).length === 2 &&
      Object.hasOwn(values, 'count') &&
      Object.hasOwn(values, 'interval') &&
      Number.isInteger(values.count) &&
      values.count >= 1 &&
      values.count <= 255 &&
      Number.isInteger(values.interval) &&
      values.interval >= 10 &&
      values.interval <= 65535
    );
  return false;
}
export function compxClassicParameterRow(
  button: number,
  actionId: string,
  values: Record<string, number>
): CompxButtonAssignment {
  return actionId === 'dpi.lock'
    ? { id: button, type: 7, data: [5, values.dpi >> 8, values.dpi & 255, values.dpi >> 8, values.dpi & 255] }
    : { id: button, type: 2, data: [1, 1, values.count, values.interval >> 8, values.interval & 255] };
}
export function compxClassicParameters(
  row: CompxButtonAssignment,
  dialect: string,
  dpiMax: number
): { current: string; parameters: Record<string, number> } | undefined {
  let current: string, parameters: Record<string, number>;
  if (
    row.type === 7 &&
    row.data.length === 5 &&
    row.data[0] === 5 &&
    row.data[1] === row.data[3] &&
    row.data[2] === row.data[4]
  ) {
    current = 'dpi.lock';
    parameters = { dpi: row.data[1] * 256 + row.data[2] };
  } else if (row.type === 2 && row.data.length === 5 && row.data[0] === 1 && row.data[1] === 1) {
    current = 'mouse.repeat-click';
    parameters = { count: row.data[2], interval: row.data[3] * 256 + row.data[4] };
  } else return undefined;
  return validCompxClassicParameters(dialect, current, parameters, dpiMax)
    ? { current, parameters }
    : undefined;
}
export function compxClassicActionId(row: CompxButtonAssignment, dialect: string): string | undefined {
  if (compxClassicKeyboard(row, dialect)) return 'keyboard.combo';
  return COMPX_CLASSIC_BUTTON_ACTIONS.find(
    action =>
      action.type === row.type &&
      action.data.length === row.data.length &&
      action.data.every((value, index) => value === row.data[index])
  )?.id;
}
