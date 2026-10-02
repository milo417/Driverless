import type { DeviceRuntimeState } from './runtime';
import type { DeviceKeyboardBinding } from './settings-types';

type Action = {
  id: string;
  label: { zh: string; en: string };
  category: 'mouse' | 'dpi' | 'media' | 'keyboard';
  record: readonly number[];
};
const action = (
  id: string,
  zh: string,
  en: string,
  category: Action['category'],
  ...record: number[]
): Action => ({ id, label: { zh, en }, category, record });
/** NinjaForce 1.0.8 cus-DqH0daVn.js, seven four-byte records in physical order. */
export const NINJUTSO_BUTTON_ACTIONS: readonly Action[] = [
  action('mouse.left', '左键', 'Left click', 'mouse', 1, 1, 0, 0),
  action('mouse.right', '右键', 'Right click', 'mouse', 1, 2, 0, 0),
  action('mouse.middle', '中键', 'Middle click', 'mouse', 1, 3, 0, 0),
  action('mouse.back', '后退', 'Back', 'mouse', 1, 4, 0, 0),
  action('mouse.forward', '前进', 'Forward', 'mouse', 1, 5, 0, 0),
  action('mouse.scroll-up', '向上滚动', 'Scroll up', 'mouse', 1, 6, 0, 0),
  action('mouse.scroll-down', '向下滚动', 'Scroll down', 'mouse', 1, 7, 0, 0),
  action('mouse.disabled', '禁用', 'Disabled', 'mouse', 6, 0, 0, 0),
  action('dpi.up', '提高 DPI 档', 'Next DPI stage', 'dpi', 3, 1, 0, 0),
  action('dpi.down', '降低 DPI 档', 'Previous DPI stage', 'dpi', 3, 2, 0, 0),
  action('dpi.cycle', '循环 DPI 档', 'Cycle DPI stage', 'dpi', 3, 3, 0, 0),
  action('keyboard.copy', '复制', 'Copy', 'keyboard', 2, 1, 6, 0),
  action('keyboard.paste', '粘贴', 'Paste', 'keyboard', 2, 1, 25, 0),
  action('keyboard.cut', '剪切', 'Cut', 'keyboard', 2, 1, 27, 0),
  action('keyboard.undo', '撤销', 'Undo', 'keyboard', 2, 1, 29, 0),
  action('keyboard.zoom-in', '放大', 'Zoom in', 'keyboard', 2, 8, 46, 0),
  action('keyboard.zoom-out', '缩小', 'Zoom out', 'keyboard', 2, 8, 45, 0),
  action('keyboard.desktop', '显示桌面', 'Show desktop', 'keyboard', 2, 8, 7, 0),
  action('media.next', '下一首', 'Next track', 'media', 4, 181, 0, 0),
  action('media.previous', '上一首', 'Previous track', 'media', 4, 182, 0, 0),
  action('media.stop', '停止播放', 'Stop playback', 'media', 4, 183, 0, 0),
  action('media.play-pause', '播放 / 暂停', 'Play / pause', 'media', 4, 205, 0, 0),
  action('media.mute', '静音', 'Mute', 'media', 4, 226, 0, 0),
  action('media.volume-up', '提高音量', 'Volume up', 'media', 4, 233, 0, 0),
  action('media.volume-down', '降低音量', 'Volume down', 'media', 4, 234, 0, 0),
  action('media.player', '媒体播放器', 'Media player', 'media', 4, 131, 1, 0),
  action('media.computer', '我的电脑', 'My computer', 'media', 4, 148, 1, 0),
  action('media.mail', '邮件', 'Mail', 'media', 4, 138, 1, 0),
  action('media.calculator', '计算器', 'Calculator', 'media', 4, 146, 1, 0),
  action('media.search', '搜索', 'Search', 'media', 4, 33, 2, 0),
  action('media.home', '浏览器主页', 'Browser home', 'media', 4, 35, 2, 0)
];
const keyNames: Record<number, string> = {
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
  117: 'Help',
  118: 'Menu',
  120: 'Stop',
  121: 'Again',
  122: 'Undo',
  123: 'Cut',
  124: 'Copy',
  125: 'Paste',
  126: 'Find',
  127: 'Mute',
  128: 'Volume up',
  129: 'Volume down'
};
/** Exact normal-key entries in hidKeyCodes-BFIL-pyd.js; modifiers are separate. */
export const NINJUTSO_KEYBOARD_USAGES = [
  ...Array.from({ length: 96 }, (_, i) => i + 4).filter(i => i !== 50),
  101,
  ...Array.from({ length: 12 }, (_, i) => i + 104),
  117,
  118,
  ...Array.from({ length: 10 }, (_, i) => i + 120)
].map(usage => {
  const name =
    usage <= 29
      ? String.fromCharCode(usage + 61)
      : usage <= 39
        ? String((usage - 29) % 10)
        : usage >= 58 && usage <= 69
          ? `F${usage - 57}`
          : usage >= 89 && usage <= 97
            ? `Numpad ${usage - 88}`
            : usage >= 104 && usage <= 115
              ? `F${usage - 91}`
              : keyNames[usage];
  return { usage, label: { zh: name, en: name } };
});
export function encodeNinjutsoKeyboard(binding: DeviceKeyboardBinding): Uint8Array<ArrayBuffer> {
  if (
    !binding ||
    typeof binding !== 'object' ||
    Array.isArray(binding) ||
    Object.keys(binding).length !== 2 ||
    !NINJUTSO_KEYBOARD_USAGES.some(key => key.usage === binding.usage) ||
    !Number.isInteger(binding.modifiers) ||
    binding.modifiers < 0 ||
    binding.modifiers > 15
  )
    throw new Error('Invalid Ninjutso keyboard binding.');
  return Uint8Array.of(2, binding.modifiers, binding.usage, 0);
}
export function ninjutsoButtonOffset(mousePid: number): number {
  return mousePid >= 0xae14 ? 36 : 35;
}
export function ninjutsoButtonRecord(
  raw: Uint8Array,
  mousePid: number,
  button: number
): Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(button) || button < 1 || button > 7 || ![74, 704].includes(raw.length))
    throw new Error('Invalid Ninjutso button record.');
  const offset = ninjutsoButtonOffset(mousePid) + (button - 1) * 4;
  return raw.slice(offset, offset + 4);
}
export function ninjutsoButtonCurrent(
  record: Uint8Array,
  button: number
): { current: string; keyboard?: DeviceKeyboardBinding } {
  if (record.every(value => value === 0)) return { current: NINJUTSO_BUTTON_ACTIONS[button - 1].id };
  const fixed = NINJUTSO_BUTTON_ACTIONS.find(row => row.record.every((value, i) => value === record[i]));
  if (fixed) return { current: fixed.id };
  if (record[0] === 2 && record[3] === 0) {
    const keyboard = { modifiers: record[1], usage: record[2] };
    try {
      encodeNinjutsoKeyboard(keyboard);
      return { current: 'keyboard.combo', keyboard };
    } catch {
      /* Keep unsupported key combinations intact. */
    }
  }
  return {
    current: `custom-${Array.from(record)
      .map(value => value.toString(16).padStart(2, '0'))
      .join('')}`
  };
}
export function ninjutsoButtonCapabilities(
  raw: Uint8Array,
  mousePid: number
): Pick<DeviceRuntimeState, 'buttonActions' | 'buttonMappings'> {
  const records = Array.from({ length: 7 }, (_, i) => ninjutsoButtonRecord(raw, mousePid, i + 1));
  const current = records.map((record, i) => ninjutsoButtonCurrent(record, i + 1)),
    left = current.filter(row => row.current === 'mouse.left').length;
  const actions: NonNullable<DeviceRuntimeState['buttonActions']>['actions'] = NINJUTSO_BUTTON_ACTIONS.map(
    ({ id, label, category }) => ({ id, label: { ...label }, category })
  );
  actions.push({
    id: 'keyboard.combo',
    label: { zh: '键盘组合键', en: 'Key combination' },
    category: 'keyboard'
  });
  const options = actions.map(row => row.id);
  for (const row of current)
    if (row.current.startsWith('custom-') && !actions.some(action => action.id === row.current))
      actions.push({
        id: row.current,
        label: {
          zh: `设备配置 ${row.current.slice(7).toUpperCase()}`,
          en: `Device binding ${row.current.slice(7).toUpperCase()}`
        }
      });
  const buttons = current.map((row, i) => ({
    ...row,
    id: i + 1,
    ...(i === 5
      ? { label: { zh: '滚轮向上', en: 'Wheel up' } }
      : i === 6
        ? { label: { zh: '滚轮向下', en: 'Wheel down' } }
        : {}),
    options: row.current.startsWith('custom-')
      ? [row.current]
      : left === 0
        ? [...new Set([row.current, 'mouse.left'])]
        : row.current === 'mouse.left' && left === 1
          ? ['mouse.left']
          : [...options]
  }));
  return {
    buttonActions: {
      actions,
      keyboard: {
        actionId: 'keyboard.combo',
        usages: structuredClone(NINJUTSO_KEYBOARD_USAGES),
        modifierMask: 15
      },
      buttons
    },
    buttonMappings: {
      buttons: buttons.flatMap(row => {
        const value = NINJUTSO_BUTTON_ACTIONS.slice(0, 7).findIndex(action => action.id === row.current) + 1;
        return value
          ? [
              {
                id: row.id,
                current: value,
                options: row.options.flatMap(id => {
                  const action =
                    NINJUTSO_BUTTON_ACTIONS.slice(0, 7).findIndex(action => action.id === id) + 1;
                  return action ? [action] : [];
                })
              }
            ]
          : [];
      })
    }
  };
}
/** Source requires all three reports even though the final report is empty. */
export function encodeNinjutsoButtonWrites(profile: number, records: Uint8Array) {
  if (
    !Number.isInteger(profile) ||
    profile < 0 ||
    profile > 2 ||
    !(records instanceof Uint8Array) ||
    records.length !== 28
  )
    throw new Error('Invalid Ninjutso button table.');
  return Array.from({ length: 3 }, (_, index) => {
    const data = new Uint8Array(31);
    data.set([1, index, 0, 3, 0, profile, 22, 0]);
    data.set(records.slice(index * 22, (index + 1) * 22), 8);
    return { reportId: 5 as const, data };
  });
}
