import type { DeviceMacroBinding, DeviceMacroEvent, DeviceMacroStore } from './settings-types';
import { decodeEepromMacro, encodeEepromMacroEvents, EEPROM_MODIFIERS } from './eeprom16-buttons-macros';
import {
  SCYROX_BUTTON_ACTIONS,
  SCYROX_KEYBOARD_USAGES,
  encodeScyroxButtonRecord,
  scyroxButtonRecord
} from './scyrox-button-codec';

// Independently verified against Scyrox n6/oy/u6/ay and the Macro UI. Its
// five-byte action/delay records match the VGN serializer, but binding limits
// and the six physical-button slots are Scyrox-specific.
const integer = (value: number, min: number, max: number) =>
  Number.isInteger(value) && value >= min && value <= max;
const knownUsages = new Set(SCYROX_KEYBOARD_USAGES.map(row => row.usage));
export function scyroxMacroSnapshot(raw: Uint8Array): Uint8Array {
  if (raw.length < 32) throw Error('Incomplete Scyrox macro header.');
  return raw.slice(0, raw[31] <= 70 && raw[31] > 0 ? 33 + raw[31] * 5 : 32);
}
export function encodeScyroxMacroEvents(events: DeviceMacroEvent[]): Uint8Array {
  if (!Array.isArray(events) || events.some(event => event?.type === 'key' && !knownUsages.has(event.usage)))
    throw Error('Unsupported Scyrox macro key.');
  return encodeEepromMacroEvents(events, 'vgn');
}
export function decodeScyroxMacro(raw: Uint8Array): DeviceMacroEvent[] | undefined {
  const events = decodeEepromMacro(raw, 'vgn');
  return events?.some(event => event.type === 'key' && !knownUsages.has(event.usage)) ? undefined : events;
}
export function scyroxMacroBinding(config: Uint8Array, button: number): DeviceMacroBinding | undefined {
  const row = scyroxButtonRecord(config, button);
  if (!row?.valid || row.type !== 6 || row.raw[1] !== button - 1) return undefined;
  const code = row.raw[2],
    mode = code === 254 ? 'hold' : code === 253 ? 'toggle' : 'repeat';
  if (mode === 'repeat' && !integer(code, 1, 250)) return undefined;
  return { slot: button, mode, repeat: mode === 'repeat' ? code : 1 };
}
export function encodeScyroxMacroBinding(
  button: number,
  binding: DeviceMacroBinding
): Uint8Array<ArrayBuffer> {
  if (
    !integer(button, 1, 6) ||
    !binding ||
    typeof binding !== 'object' ||
    Object.keys(binding).length !== 3 ||
    binding.slot !== button ||
    !['repeat', 'hold', 'toggle'].includes(binding.mode) ||
    !integer(binding.repeat, 1, binding.mode === 'repeat' ? 250 : 1)
  )
    throw Error('Invalid Scyrox macro binding.');
  return encodeScyroxButtonRecord(
    6,
    (button - 1) * 256 + (binding.mode === 'hold' ? 254 : binding.mode === 'toggle' ? 253 : binding.repeat)
  );
}
export function scyroxMacroCapabilities(slots: Uint8Array[], config: Uint8Array): DeviceMacroStore {
  const bindings = Array.from({ length: 6 }, (_, index) => scyroxMacroBinding(config, index + 1));
  const opaqueBinding = Array.from({ length: 6 }, (_, index) => scyroxButtonRecord(config, index + 1)).some(
    (row, index) =>
      !row?.valid ||
      (row.type === 6
        ? !bindings[index]
        : row.type !== 5 && !SCYROX_BUTTON_ACTIONS.some(action => action.type === row.type))
  );
  return {
    slots: slots.map((raw, index) => {
      const events = decodeScyroxMacro(raw);
      return {
        id: index + 1,
        events,
        byteLength: raw[31] === 0 ? 0 : Math.min(raw[31], 70) * 5,
        editable: events !== undefined && !opaqueBinding,
        references: bindings.filter(binding => binding?.slot === index + 1).length
      };
    }),
    maxBytes: 350,
    maxEvents: 140,
    keyboardUsages: structuredClone([...SCYROX_KEYBOARD_USAGES]),
    modifierMasks: [...EEPROM_MODIFIERS],
    mouseButtons: [0, 1, 2, 4, 8, 16],
    delay: { min: 0, max: 65535 },
    repeat: { min: 1, max: 250 },
    storageLayout: { kind: 'eeprom16', wheel: 'none', minDelayMs: 0 }
  };
}
export function encodeScyroxMacroWrite(
  slot: number,
  offset: number,
  data: Uint8Array
): Uint8Array<ArrayBuffer> {
  if (
    !integer(slot, 1, 6) ||
    !integer(offset, 0, 383) ||
    data.length < 1 ||
    data.length > 10 ||
    offset + data.length > 384
  )
    throw Error('Invalid Scyrox macro write range.');
  const address = 768 + (slot - 1) * 384 + offset,
    frame = new Uint8Array(16);
  frame.set([7, 0, address >> 8, address & 255, data.length]);
  frame.set(data, 5);
  frame[15] = (85 - 8 - frame.reduce((sum, byte) => sum + byte, 0)) & 255;
  return frame;
}
