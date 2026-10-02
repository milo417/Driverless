import type { DeviceMacroBinding, DeviceMacroEvent } from './settings-types';
import { KOONE_KEYBOARD_USAGES } from './koone-button-codec';

// KO-ONE's own sv page-4 methods and TD013 Bi/Ct paths. These application
// bounds do not assert the firmware's total allocation capacity.
export const KOONE_MACRO_MAX_BYTES = 1024;
export const KOONE_MACRO_MAX_EVENTS = 512;
export const KOONE_MACRO_MODIFIERS = [1, 2, 4, 8, 16, 32, 64, 128] as const;
export type KooneMacroOperation =
  | { operation: 'size' | 'delete'; slot: number }
  | { operation: 'allocate'; slot: number; size: number }
  | { operation: 'read'; slot: number; offset: number; count: number }
  | { operation: 'write'; slot: number; offset: number; data: readonly number[] };
const integer = (value: number, min: number, max: number) =>
  Number.isInteger(value) && value >= min && value <= max;

export function encodeKooneMacroEvents(events: readonly DeviceMacroEvent[]): number[] {
  if (!Array.isArray(events) || events.length < 1 || events.length > KOONE_MACRO_MAX_EVENTS)
    throw new Error('A KO-ONE macro needs 1–512 events.');
  const bytes: number[] = [];
  for (const event of Array.from(events)) {
    if (!event || typeof event !== 'object' || Array.isArray(event))
      throw new Error('Invalid KO-ONE macro event.');
    const exact = (keys: string[]) =>
      Object.keys(event).length === keys.length && keys.every(key => Object.hasOwn(event, key));
    switch (event.type) {
      case 'key':
        if (
          !exact(['type', 'usage', 'pressed']) ||
          typeof event.pressed !== 'boolean' ||
          !KOONE_KEYBOARD_USAGES.some(row => row.usage === event.usage)
        )
          throw new Error('Invalid KO-ONE macro key.');
        bytes.push(event.pressed ? 2 : 3, event.usage);
        break;
      case 'modifier':
        if (
          !exact(['type', 'mask', 'pressed']) ||
          typeof event.pressed !== 'boolean' ||
          !KOONE_MACRO_MODIFIERS.includes(event.mask as 1)
        )
          throw new Error('Invalid KO-ONE macro modifier.');
        bytes.push(event.pressed ? 9 : 10, event.mask);
        break;
      case 'mouse':
        if (!exact(['type', 'buttons']) || ![0, 1, 2, 4, 8, 16].includes(event.buttons))
          throw new Error('Invalid KO-ONE macro mouse button.');
        bytes.push(1, event.buttons);
        break;
      case 'wheel':
        if (!exact(['type', 'delta']) || ![1, -1].includes(event.delta))
          throw new Error('Invalid KO-ONE macro wheel direction.');
        bytes.push(16, event.delta === 1 ? 1 : 255);
        break;
      case 'delay': {
        if (!exact(['type', 'milliseconds']) || !integer(event.milliseconds, 0, 0xffffffff))
          throw new Error('Invalid KO-ONE macro delay.');
        const count =
          event.milliseconds <= 255
            ? 1
            : event.milliseconds <= 65535
              ? 2
              : event.milliseconds <= 0xffffff
                ? 3
                : 4;
        bytes.push(
          31 + count,
          ...Array.from(
            { length: count },
            (_, index) => Math.floor(event.milliseconds / 256 ** (count - index - 1)) % 256
          )
        );
        break;
      }
      default:
        throw new Error('Unknown KO-ONE macro event.');
    }
    if (bytes.length > KOONE_MACRO_MAX_BYTES)
      throw new Error('KO-ONE macro exceeds the 1024-byte editor limit.');
  }
  return bytes;
}
export function decodeKooneMacroEvents(bytes: readonly number[]): DeviceMacroEvent[] | undefined {
  if (
    !Array.isArray(bytes) ||
    bytes.length > KOONE_MACRO_MAX_BYTES ||
    bytes.some(byte => !integer(byte, 0, 255))
  )
    return undefined;
  if (bytes.length === 0) return [];
  try {
    const events: DeviceMacroEvent[] = [];
    for (let offset = 0; offset < bytes.length;) {
      const tag = bytes[offset++],
        value = bytes[offset++];
      if (value === undefined) return undefined;
      if (tag === 2 || tag === 3) events.push({ type: 'key', usage: value, pressed: tag === 2 });
      else if (tag === 9 || tag === 10) events.push({ type: 'modifier', mask: value, pressed: tag === 9 });
      else if (tag === 1) events.push({ type: 'mouse', buttons: value });
      else if (tag === 16) {
        if (![1, 255].includes(value)) return undefined;
        events.push({ type: 'wheel', delta: value === 1 ? 1 : -1 });
      } else if (tag >= 32 && tag <= 35) {
        let milliseconds = value;
        for (let n = 0; n < tag - 32; n++) {
          if (bytes[offset] === undefined) return undefined;
          milliseconds = milliseconds * 256 + bytes[offset++];
        }
        events.push({ type: 'delay', milliseconds });
      } else return undefined;
    }
    encodeKooneMacroEvents(events);
    return events;
  } catch {
    return undefined;
  }
}
export function validKooneMacroBinding(binding: DeviceMacroBinding): boolean {
  return (
    !!binding &&
    typeof binding === 'object' &&
    !Array.isArray(binding) &&
    Object.keys(binding).length === 3 &&
    ['slot', 'mode', 'repeat'].every(key => Object.hasOwn(binding, key)) &&
    integer(binding.slot, 1, 3) &&
    ['repeat', 'hold', 'toggle'].includes(binding.mode) &&
    integer(binding.repeat, 1, 255) &&
    (binding.mode === 'repeat' || binding.repeat === 1)
  );
}
export function kooneMacroBinding(row: {
  type: number;
  data: readonly number[];
}): DeviceMacroBinding | undefined {
  if (![16, 17, 18].includes(row.type) || row.data.length !== (row.type === 16 ? 3 : 2)) return undefined;
  const binding: DeviceMacroBinding = {
    slot: row.data[0] * 256 + row.data[1],
    mode: row.type === 16 ? 'repeat' : row.type === 17 ? 'hold' : 'toggle',
    repeat: row.type === 16 ? row.data[2] : 1
  };
  return validKooneMacroBinding(binding) ? binding : undefined;
}
export function encodeKooneMacroBinding(
  button: number,
  binding: DeviceMacroBinding
): Uint8Array<ArrayBuffer> {
  if (!integer(button, 1, 5) || !validKooneMacroBinding(binding))
    throw new Error('Invalid KO-ONE macro binding.');
  const data = [0, binding.slot, ...(binding.mode === 'repeat' ? [binding.repeat] : [])],
    frame = new Uint8Array(64);
  frame.set([
    0,
    0,
    2,
    5 + data.length,
    3,
    0,
    1,
    button,
    0,
    binding.mode === 'repeat' ? 16 : binding.mode === 'hold' ? 17 : 18,
    data.length,
    ...data
  ]);
  return frame;
}
export function encodeKooneMacroOperation(operation: KooneMacroOperation): Uint8Array<ArrayBuffer> {
  if (!integer(operation.slot, 1, 3)) throw new Error('Invalid KO-ONE macro slot.');
  const frame = new Uint8Array(64),
    view = new DataView(frame.buffer);
  frame.set([0, 0, 2, 6, 4, 129]);
  view.setUint16(6, operation.slot);
  if (operation.operation === 'delete') {
    frame[3] = 2;
    frame[5] = 2;
  } else if (operation.operation === 'allocate') {
    if (!integer(operation.size, 1, KOONE_MACRO_MAX_BYTES))
      throw new Error('Invalid KO-ONE macro allocation.');
    frame[5] = 1;
    view.setUint32(8, operation.size);
  } else if (operation.operation === 'read' || operation.operation === 'write') {
    const count = operation.operation === 'read' ? operation.count : operation.data.length;
    if (
      !integer(operation.offset, 0, KOONE_MACRO_MAX_BYTES - 1) ||
      !integer(count, 1, operation.operation === 'read' ? 50 : 51) ||
      operation.offset + count > KOONE_MACRO_MAX_BYTES ||
      (operation.operation === 'write' &&
        (!Array.isArray(operation.data) || Array.from(operation.data).some(byte => !integer(byte, 0, 255))))
    )
      throw new Error('Invalid KO-ONE macro chunk.');
    frame[3] = 7 + count;
    frame[5] = operation.operation === 'read' ? 131 : 3;
    view.setUint32(8, operation.offset);
    frame[12] = count;
    if (operation.operation === 'write') frame.set(operation.data, 13);
  } else if (operation.operation !== 'size') throw new Error('Unknown KO-ONE macro operation.');
  return frame;
}
