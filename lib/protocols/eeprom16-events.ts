import type { DeviceMacroEvent } from './settings-types';

export interface EepromMacroLayout {
  kind: 'eeprom16';
  wheel: 'none' | 'paired';
  minDelayMs: 0 | 1;
}
export interface EepromMacroRecord {
  tag: number;
  value: number;
  delay: number;
}

/** Each native action carries its following delay. Explicit pairs prevent timing coercion. */
export function eepromMacroRecords(
  events: DeviceMacroEvent[],
  layout: EepromMacroLayout
): EepromMacroRecord[] | null {
  if (events.length % 2 !== 0) return null;
  const records: EepromMacroRecord[] = [];
  let mouse = 0;
  for (let i = 0; i < events.length; i += 2) {
    const event = events[i],
      delay = events[i + 1];
    if (
      !event ||
      delay?.type !== 'delay' ||
      !Number.isInteger(delay.milliseconds) ||
      delay.milliseconds < layout.minDelayMs ||
      delay.milliseconds > 65535
    )
      return null;
    const ms = delay.milliseconds;
    if (event.type === 'key')
      records.push({ tag: event.pressed ? 0x81 : 0x41, value: event.usage, delay: ms });
    else if (event.type === 'modifier')
      records.push({ tag: event.pressed ? 0x80 : 0x40, value: event.mask, delay: ms });
    else if (event.type === 'mouse') {
      if (
        ![0, 1, 2, 4, 8, 16].includes(event.buttons) ||
        event.buttons === mouse ||
        (mouse !== 0 && event.buttons !== 0)
      )
        return null;
      records.push({ tag: event.buttons ? 0x84 : 0x44, value: event.buttons || mouse, delay: ms });
      mouse = event.buttons;
    } else if (event.type === 'wheel' && layout.wheel === 'paired') {
      records.push(
        { tag: 6, value: event.delta === 1 ? 1 : 255, delay: ms },
        { tag: 6, value: 0, delay: ms }
      );
    } else return null;
  }
  return records.length <= 70 ? records : null;
}
