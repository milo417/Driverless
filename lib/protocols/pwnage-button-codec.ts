import type { DeviceRuntimeState } from './runtime';
import type { DeviceKeyboardBinding } from './settings-types';
import { PwnageReadUnavailable } from './pwnage-codec';

type Value = { kind: number; data: number[] };
export interface PwnageButtonRecord extends Value {
  id: number;
  raw: Uint8Array;
}
const definitions: [string, string, string, number, number[]][] = [
  ['disabled', '禁用', 'Disabled', 0, []],
  ['left-click', '左键', 'Left click', 1, [1]],
  ['right-click', '右键', 'Right click', 1, [2]],
  ['middle-click', '中键', 'Middle click', 1, [3]],
  ['back', '后退', 'Back', 1, [4]],
  ['forward', '前进', 'Forward', 1, [5]],
  ['dpi-up', '提高 DPI 档位', 'DPI stage up', 7, [1]],
  ['dpi-down', '降低 DPI 档位', 'DPI stage down', 7, [2]],
  ['dpi-cycle-up', '向上循环 DPI', 'DPI cycle up', 7, [6]],
  ['dpi-cycle-down', '向下循环 DPI', 'DPI cycle down', 7, [7]],
  ['play-pause', '播放或暂停', 'Play or pause', 5, [0, 205]],
  ['volume-up', '增大音量', 'Volume up', 5, [0, 233]],
  ['volume-down', '降低音量', 'Volume down', 5, [0, 234]],
  ['mute', '静音', 'Mute', 5, [0, 226]],
  ['next-track', '下一首', 'Next track', 5, [0, 181]],
  ['previous-track', '上一首', 'Previous track', 5, [0, 182]],
  ['stop-media', '停止播放', 'Stop media', 5, [0, 183]]
];
export const PWNAGE_KEYBOARD_USAGES = Array.from({ length: 41 }, (_, i) => {
  const usage = i + 4,
    label =
      usage <= 29
        ? String.fromCharCode(65 + i)
        : usage <= 39
          ? String((usage - 29) % 10)
          : ['Enter', 'Escape', 'Backspace', 'Tab', 'Space'][usage - 40];
  return { usage, label: { zh: label, en: label } };
});
const equal = (a: readonly number[] | Uint8Array, b: readonly number[] | Uint8Array) =>
  a.length === b.length && a.every((v, i) => v === b[i]);
function target(profile: number, button: number): void {
  if (
    !Number.isInteger(profile) ||
    profile < 0 ||
    profile > 254 ||
    !Number.isInteger(button) ||
    button < 1 ||
    button > 5
  )
    throw new Error('Invalid Pwnage button target.');
}
export function encodePwnageButtonRead(profile: number, button: number): Uint8Array<ArrayBuffer> {
  target(profile, button);
  const bytes = new Uint8Array(64);
  bytes.set([0, 0, 2, 10, 3, 0x80, profile + 1, button]);
  return bytes;
}
export function decodePwnageButtonReply(view: DataView, request: Uint8Array): Uint8Array<ArrayBuffer> {
  if (!(view instanceof DataView) || view.byteLength !== 64 || request.length !== 64)
    throw new PwnageReadUnavailable('Invalid Pwnage button report length.');
  const bytes = Uint8Array.from(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
  if (
    bytes[0] !== 0xa1 ||
    bytes[2] !== 2 ||
    bytes[4] !== 3 ||
    bytes[5] !== request[5] ||
    bytes[6] !== request[6] ||
    bytes[7] !== request[7] ||
    bytes[3] < 5 ||
    bytes[3] > 58 ||
    bytes[10] > 53 ||
    bytes[3] < 5 + bytes[10]
  )
    throw new PwnageReadUnavailable('Pwnage button reply did not match its target or record bounds.');
  return bytes;
}
export function decodePwnageButtonRecord(bytes: Uint8Array): PwnageButtonRecord {
  if (bytes.length !== 64 || bytes[7] < 1 || bytes[7] > 5 || bytes[10] > 53 || bytes[3] < 5 + bytes[10])
    throw new PwnageReadUnavailable('Invalid Pwnage button record.');
  return { id: bytes[7], kind: bytes[9], data: [...bytes.slice(11, 11 + bytes[10])], raw: bytes.slice(8) };
}
export function pwnageKeyboardValue(binding: DeviceKeyboardBinding): Value {
  if (
    !binding ||
    Object.keys(binding).length !== 2 ||
    !Object.hasOwn(binding, 'usage') ||
    !Object.hasOwn(binding, 'modifiers') ||
    !Number.isInteger(binding.usage) ||
    binding.usage < 4 ||
    binding.usage > 44 ||
    !Number.isInteger(binding.modifiers) ||
    binding.modifiers < 0 ||
    binding.modifiers > 15
  )
    throw new Error('Invalid Pwnage keyboard binding.');
  return { kind: 4, data: [binding.modifiers, binding.usage] };
}
export function pwnageButtonActionValue(id: string): Value {
  const row = definitions.find(row => row[0] === id);
  if (!row) throw new Error('Unsupported Pwnage button action.');
  return { kind: row[3], data: [...row[4]] };
}
export function encodePwnageButtonWrite(
  profile: number,
  button: number,
  value: Value
): Uint8Array<ArrayBuffer> {
  target(profile, button);
  const known = definitions.some(row => row[3] === value.kind && equal(row[4], value.data));
  if (!known) {
    if (value.kind !== 4 || value.data.length !== 2) throw new Error('Unreviewed Pwnage button write.');
    pwnageKeyboardValue({ modifiers: value.data[0], usage: value.data[1] });
  }
  const bytes = new Uint8Array(64);
  bytes.set([
    0,
    0,
    2,
    5 + value.data.length,
    3,
    0,
    profile + 1,
    button,
    0,
    value.kind,
    value.data.length,
    ...value.data
  ]);
  return bytes;
}
export function samePwnageButtons(a: PwnageButtonRecord[], b: PwnageButtonRecord[]): boolean {
  return a.length === b.length && a.every((row, i) => row.id === b[i].id && equal(row.raw, b[i].raw));
}
function current(row: PwnageButtonRecord): { id: string; keyboard?: DeviceKeyboardBinding } {
  if (row.raw[0] === 0) {
    const action = definitions.find(v => v[3] === row.kind && equal(v[4], row.data));
    if (action) return { id: action[0] };
    if (row.kind === 4 && row.data.length === 2)
      try {
        const keyboard = { modifiers: row.data[0], usage: row.data[1] };
        pwnageKeyboardValue(keyboard);
        return { id: 'keyboard', keyboard };
      } catch {}
  }
  return { id: `unrecognized-${row.kind}` };
}
export function pwnageKeepsLeft(buttons: PwnageButtonRecord[], button: number, value: Value): boolean {
  return buttons.some(row =>
    row.id === button ? value.kind === 1 && equal(value.data, [1]) : current(row).id === 'left-click'
  );
}
export function pwnageButtonState(
  buttons: PwnageButtonRecord[]
): NonNullable<DeviceRuntimeState['buttonActions']> {
  const actions = definitions.map(([id, zh, en, kind]) => ({
    id,
    label: { zh, en },
    category: kind === 7 ? ('dpi' as const) : kind === 5 ? ('media' as const) : ('mouse' as const)
  }));
  const choices = [...actions.map(a => a.id), 'keyboard'],
    labels = [
      ['左键', 'Left button'],
      ['右键', 'Right button'],
      ['中键', 'Middle button'],
      ['侧后键', 'Rear side button'],
      ['侧前键', 'Front side button']
    ];
  return {
    actions: [
      ...actions,
      { id: 'keyboard', label: { zh: '键盘组合', en: 'Keyboard combination' }, category: 'keyboard' }
    ],
    keyboard: { actionId: 'keyboard', usages: structuredClone(PWNAGE_KEYBOARD_USAGES), modifierMask: 15 },
    buttons: buttons.map(row => {
      const v = current(row);
      return {
        id: row.id,
        label: { zh: labels[row.id - 1][0], en: labels[row.id - 1][1] },
        current: v.id,
        ...(v.keyboard ? { keyboard: v.keyboard } : {}),
        options: choices.filter(id =>
          id === 'keyboard'
            ? pwnageKeepsLeft(buttons, row.id, { kind: 4, data: [0, 4] })
            : pwnageKeepsLeft(buttons, row.id, pwnageButtonActionValue(id))
        )
      };
    })
  };
}
