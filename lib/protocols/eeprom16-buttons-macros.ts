import type { DeviceRuntimeState } from './runtime';
import type {
  DeviceKeyboardBinding,
  DeviceMacroBinding,
  DeviceMacroEvent,
  DeviceMacroStore
} from './settings-types';
import { eepromMacroRecords, type EepromMacroLayout } from './eeprom16-events';
import { isMacroEvent } from './macro-actions';

export type EepromFamily = 'atk' | 'vgn';
export const eepromMacroSlotCount = (family: EepromFamily) => (family === 'atk' ? 12 : 6);
export const eepromMacroLayout = (family: EepromFamily): EepromMacroLayout => ({
  kind: 'eeprom16',
  wheel: family === 'atk' ? 'paired' : 'none',
  minDelayMs: family === 'atk' ? 1 : 0
});
const integer = (value: number, min: number, max: number) =>
  Number.isInteger(value) && value >= min && value <= max;
const sum = (bytes: Uint8Array) => bytes.reduce((total, byte) => total + byte, 0) & 255;
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
export const EEPROM_BUTTON_ACTIONS = [
  ['mouse.left', '左键', 'Left click', 1, 1],
  ['mouse.right', '右键', 'Right click', 1, 2],
  ['mouse.middle', '中键', 'Middle click', 1, 4],
  ['mouse.back', '后退', 'Back', 1, 8],
  ['mouse.forward', '前进', 'Forward', 1, 16],
  ['mouse.disabled', '禁用', 'Disabled', 0, 0],
  ['dpi.cycle', '循环 DPI 档', 'Cycle DPI stage', 2, 1],
  ['dpi.up', '提高 DPI 档', 'Next DPI stage', 2, 2],
  ['dpi.down', '降低 DPI 档', 'Previous DPI stage', 2, 3],
  ['mouse.scroll-left', '向左滚动', 'Scroll left', 3, 1],
  ['mouse.scroll-right', '向右滚动', 'Scroll right', 3, 2],
  ['mouse.scroll-up', '向上滚动', 'Scroll up', 11, 1],
  ['mouse.scroll-down', '向下滚动', 'Scroll down', 11, 2]
].map(([id, zh, en, type, value]) => ({
  id: String(id),
  label: { zh: String(zh), en: String(en) },
  category: (String(id).startsWith('dpi.') ? 'dpi' : 'mouse') as 'dpi' | 'mouse',
  type: Number(type),
  value: Number(value)
}));
export const EEPROM_MODIFIERS = [1, 2, 4, 8, 16, 32, 64, 128];
const keyNames: Record<number, string> = {
  40: 'Enter',
  41: 'Esc',
  42: 'Backspace',
  43: 'Tab',
  44: 'Space',
  45: '−',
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
  79: '→',
  80: '←',
  81: '↓',
  82: '↑',
  83: 'Num Lock',
  84: 'Keypad /',
  85: 'Keypad *',
  86: 'Keypad −',
  87: 'Keypad +',
  88: 'Keypad Enter',
  98: 'Keypad 0',
  99: 'Keypad .'
};
for (let i = 0; i < 26; i++) keyNames[4 + i] = String.fromCharCode(65 + i);
for (let i = 0; i < 10; i++) keyNames[30 + i] = String((i + 1) % 10);
for (let i = 0; i < 12; i++) keyNames[58 + i] = `F${i + 1}`;
for (let i = 0; i < 9; i++) keyNames[89 + i] = `Keypad ${i + 1}`;
export const EEPROM_KEYBOARD_USAGES = Object.entries(keyNames).map(([usage, name]) => ({
  usage: Number(usage),
  label: { zh: name, en: name }
}));
const usages = new Set(EEPROM_KEYBOARD_USAGES.map(key => key.usage));
export function eepromButtonRecord(type: number, value1: number, value2 = 0): Uint8Array {
  if (![type, value1, value2].every(v => integer(v, 0, 255))) throw Error('Invalid EEPROM button record.');
  return Uint8Array.of(type, value1, value2, (85 - type - value1 - value2) & 255);
}
export function validEepromButtonRecord(raw: Uint8Array): boolean {
  return raw.length === 4 && sum(raw) === 85;
}
export function eepromButtonAction(raw: Uint8Array): string | undefined {
  return validEepromButtonRecord(raw) && raw[2] === 0
    ? EEPROM_BUTTON_ACTIONS.find(action => action.type === raw[0] && action.value === raw[1])?.id
    : undefined;
}
export function eepromMacroBinding(
  raw: Uint8Array,
  button: number,
  family: EepromFamily
): DeviceMacroBinding | undefined {
  if (
    !validEepromButtonRecord(raw) ||
    raw[0] !== 6 ||
    !integer(raw[1], 0, eepromMacroSlotCount(family) - 1) ||
    (family === 'vgn' && raw[1] !== button - 1)
  )
    return undefined;
  const mode = raw[2] === 254 ? 'hold' : raw[2] === 253 ? 'toggle' : 'repeat';
  if (mode === 'repeat' && !integer(raw[2], 1, 249)) return undefined;
  return { slot: raw[1] + 1, mode, repeat: mode === 'repeat' ? raw[2] : 1 };
}
export function encodeEepromMacroBinding(
  button: number,
  binding: DeviceMacroBinding,
  family: EepromFamily
): Uint8Array {
  if (
    !integer(button, 1, 6) ||
    !binding ||
    typeof binding !== 'object' ||
    Object.keys(binding).length !== 3 ||
    !integer(binding.slot, 1, eepromMacroSlotCount(family)) ||
    !['repeat', 'hold', 'toggle'].includes(binding.mode) ||
    !integer(binding.repeat, 1, binding.mode === 'repeat' ? 249 : 1) ||
    (family === 'vgn' && binding.slot !== button)
  )
    throw Error('Invalid EEPROM macro binding.');
  return eepromButtonRecord(
    6,
    binding.slot - 1,
    binding.mode === 'repeat' ? binding.repeat : binding.mode === 'hold' ? 254 : 253
  );
}
export function validEepromKeyboard(binding: DeviceKeyboardBinding): boolean {
  return (
    !!binding &&
    typeof binding === 'object' &&
    Object.keys(binding).length === 2 &&
    usages.has(binding.usage) &&
    integer(binding.modifiers, 0, 255) &&
    EEPROM_MODIFIERS.filter(bit => binding.modifiers & bit).length <= 2
  );
}
export function encodeEepromShortcut(binding: DeviceKeyboardBinding): Uint8Array {
  if (!validEepromKeyboard(binding)) throw Error('Unsupported EEPROM keyboard shortcut.');
  const downs = EEPROM_MODIFIERS.filter(bit => binding.modifiers & bit).map(bit => [0x80, bit, 0]);
  downs.push([0x81, binding.usage, 0]);
  const bytes = Uint8Array.from([
    downs.length * 2,
    ...downs.flat(),
    ...downs
      .slice()
      .reverse()
      .flatMap(([tag, value, high]) => [tag - 64, value, high]),
    0
  ]);
  bytes[bytes.length - 1] = (85 - sum(bytes)) & 255;
  return bytes;
}
export function decodeEepromShortcut(raw: Uint8Array): DeviceKeyboardBinding | undefined {
  const count = raw[0];
  if (![2, 4, 6].includes(count) || raw.length < count * 3 + 2) return undefined;
  const data = raw.slice(0, count * 3 + 2);
  if (sum(data) !== 85) return undefined;
  let modifiers = 0;
  for (let i = 0; i < count / 2 - 1; i++) {
    if (
      data[1 + i * 3] !== 0x80 ||
      data[3 + i * 3] !== 0 ||
      !EEPROM_MODIFIERS.includes(data[2 + i * 3]) ||
      modifiers & data[2 + i * 3]
    )
      return undefined;
    modifiers |= data[2 + i * 3];
  }
  const key = 1 + (count / 2 - 1) * 3;
  if (data[key] !== 0x81 || data[key + 2] !== 0) return undefined;
  const binding = { usage: data[key + 1], modifiers };
  return validEepromKeyboard(binding) && same(data, encodeEepromShortcut(binding)) ? binding : undefined;
}
export function encodeEepromMacroEvents(events: DeviceMacroEvent[], family: EepromFamily): Uint8Array {
  if (
    !Array.isArray(events) ||
    events.length > 140 ||
    events.some(
      event =>
        !isMacroEvent(event) ||
        (event.type === 'key' && !usages.has(event.usage)) ||
        (event.type === 'modifier' && !EEPROM_MODIFIERS.includes(event.mask))
    )
  )
    throw Error('Invalid EEPROM macro events.');
  const records = eepromMacroRecords(events, eepromMacroLayout(family));
  if (!records) throw Error('Each macro action needs a following delay within the supported range.');
  const data = Uint8Array.from([
    records.length,
    ...records.flatMap(row => [row.tag, row.value & 255, row.value >> 8, row.delay >> 8, row.delay & 255]),
    0
  ]);
  data[data.length - 1] = (85 - sum(data)) & 255;
  return data;
}
export function decodeEepromMacro(raw: Uint8Array, family: EepromFamily): DeviceMacroEvent[] | undefined {
  if (raw.length < 32) return undefined;
  const count = raw[31];
  if (count === 0) return [];
  if (count > 70 || raw[0] < 1 || raw[0] > 30 || raw.length !== 33 + count * 5) return undefined;
  const data = raw.slice(31);
  if (sum(data) !== 85) return undefined;
  const events: DeviceMacroEvent[] = [];
  let mouse = 0;
  for (let i = 0; i < count; i++) {
    const offset = 32 + i * 5,
      tag = raw[offset],
      value = raw[offset + 1] + raw[offset + 2] * 256,
      delay = raw[offset + 3] * 256 + raw[offset + 4];
    let event: DeviceMacroEvent;
    if (tag === 0x81 || tag === 0x41) event = { type: 'key', usage: value, pressed: tag === 0x81 };
    else if (tag === 0x80 || tag === 0x40) event = { type: 'modifier', mask: value, pressed: tag === 0x80 };
    else if (tag === 0x84 || tag === 0x44) {
      if (
        ![1, 2, 4, 8, 16].includes(value) ||
        (tag === 0x84 && mouse !== 0) ||
        (tag === 0x44 && mouse !== value)
      )
        return undefined;
      mouse = tag === 0x84 ? value : 0;
      event = { type: 'mouse', buttons: mouse };
    } else if (tag === 6 && family === 'atk' && [1, 255].includes(value)) {
      const next = offset + 5;
      if (
        i + 1 >= count ||
        raw[next] !== 6 ||
        raw[next + 1] !== 0 ||
        raw[next + 2] !== 0 ||
        raw[next + 3] !== raw[offset + 3] ||
        raw[next + 4] !== raw[offset + 4]
      )
        return undefined;
      event = { type: 'wheel', delta: value === 1 ? 1 : -1 };
      i++;
    } else return undefined;
    events.push(event, { type: 'delay', milliseconds: delay });
  }
  try {
    return same(data, encodeEepromMacroEvents(events, family)) ? events : undefined;
  } catch {
    return undefined;
  }
}
export function eepromMacroCapabilities(
  rawSlots: Uint8Array[],
  buttons: Uint8Array,
  family: EepromFamily
): DeviceMacroStore {
  const opaqueBinding = Array.from({ length: 6 }, (_, i) => buttons.slice(i * 4, i * 4 + 4)).some(
    (raw, i) =>
      !validEepromButtonRecord(raw) ||
      (raw[0] === 6
        ? !eepromMacroBinding(raw, i + 1, family)
        : raw[0] !== 5 && !EEPROM_BUTTON_ACTIONS.some(action => action.type === raw[0]))
  );
  return {
    slots: rawSlots.map((raw, i) => {
      const events = decodeEepromMacro(raw, family);
      const references = Array.from({ length: 6 }, (_, button) =>
        eepromMacroBinding(buttons.slice(button * 4, button * 4 + 4), button + 1, family)
      ).filter(binding => binding?.slot === i + 1).length;
      return {
        id: i + 1,
        events,
        byteLength: raw[31] === 0 ? 0 : Math.min(raw[31], 70) * 5,
        editable: events !== undefined && !opaqueBinding,
        references
      };
    }),
    maxBytes: 350,
    maxEvents: 140,
    keyboardUsages: EEPROM_KEYBOARD_USAGES,
    modifierMasks: EEPROM_MODIFIERS,
    mouseButtons: [0, 1, 2, 4, 8, 16],
    delay: { min: family === 'atk' ? 1 : 0, max: 65535 },
    repeat: { min: 1, max: 249 },
    storageLayout: eepromMacroLayout(family)
  };
}
export function eepromButtonCapabilities(
  buttons: Uint8Array,
  shortcuts: Uint8Array[],
  family: EepromFamily
): DeviceRuntimeState['buttonActions'] {
  const actions = [
    ...EEPROM_BUTTON_ACTIONS.map(({ id, label, category }) => ({ id, label, category })),
    {
      id: 'keyboard.combo',
      label: { zh: '键盘快捷键', en: 'Keyboard shortcut' },
      category: 'keyboard' as const
    },
    { id: 'macro.binding', label: { zh: '宏', en: 'Macro' }, category: 'macro' as const }
  ];
  const rows = Array.from({ length: 6 }, (_, i) => {
    const raw = buttons.slice(i * 4, i * 4 + 4),
      keyboard =
        validEepromButtonRecord(raw) && raw[0] === 5 && raw[1] === 0 && raw[2] === 0
          ? decodeEepromShortcut(shortcuts[i])
          : undefined,
      macro = eepromMacroBinding(raw, i + 1, family);
    return {
      id: i + 1,
      current:
        eepromButtonAction(raw) ??
        (keyboard ? 'keyboard.combo' : macro ? 'macro.binding' : `unknown.${[...raw].join('.')}`),
      options: validEepromButtonRecord(raw) ? actions.map(a => a.id) : [],
      keyboard,
      macro,
      ...(family === 'vgn'
        ? {
            macroSlots: [i + 1],
            ...([3, 4].includes(i) ? { label: { zh: `侧键 ${i - 2}`, en: `Side button ${i - 2}` } } : {})
          }
        : {})
    };
  });
  const primary = rows.filter(row => row.current === 'mouse.left');
  if (primary.length < 2)
    for (const row of rows) if (row.current === 'mouse.left') row.options = ['mouse.left'];
  return {
    actions,
    keyboard: {
      actionId: 'keyboard.combo',
      usages: EEPROM_KEYBOARD_USAGES,
      modifierMask: 255,
      modifierOptions: Array.from({ length: 256 }, (_, i) => i).filter(
        mask => EEPROM_MODIFIERS.filter(bit => mask & bit).length <= 2
      )
    },
    macro: { actionId: 'macro.binding', modes: ['repeat', 'hold', 'toggle'] },
    buttons: rows
  };
}
