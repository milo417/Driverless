import type { NinjutsoV2Format } from './ninjutso-codec';
import type { DeviceMacroBinding, DeviceMacroEvent, DeviceMacroStore } from './settings-types';
import { NINJUTSO_KEYBOARD_USAGES, ninjutsoButtonRecord } from './ninjutso-buttons';

export interface NinjutsoMacroSlot {
  id: number;
  count?: number;
  data?: number[];
  opaque?: number[][];
}
const integer = (value: number, min: number, max: number) =>
  Number.isInteger(value) && value >= min && value <= max;
/** Native delay precedes its event. The shared representation is [delay,event]. */
export function encodeNinjutsoMacroEvents(events: readonly DeviceMacroEvent[]): Uint8Array<ArrayBuffer> {
  if (!Array.isArray(events) || events.length > 300 || events.length % 2)
    throw new Error('Ninjutso macros need delay/action pairs, up to 150 actions.');
  const bytes: number[] = [events.length / 2],
    held = new Set<number>();
  let mouse = 0;
  for (let i = 0; i < events.length; i += 2) {
    const delay = events[i],
      event = events[i + 1];
    if (
      !delay ||
      delay.type !== 'delay' ||
      Object.keys(delay).length !== 2 ||
      !integer(delay.milliseconds, 0, 65000) ||
      !event ||
      typeof event !== 'object' ||
      Array.isArray(event)
    )
      throw new Error('Invalid Ninjutso macro delay/action pair.');
    let usage: number, pressed: boolean;
    if (event.type === 'key') {
      if (
        Object.keys(event).length !== 3 ||
        !NINJUTSO_KEYBOARD_USAGES.some(key => key.usage === event.usage) ||
        typeof event.pressed !== 'boolean'
      )
        throw new Error('Invalid Ninjutso macro key.');
      usage = event.usage;
      pressed = event.pressed;
    } else if (event.type === 'modifier') {
      if (
        Object.keys(event).length !== 3 ||
        ![1, 2, 4, 8].includes(event.mask) ||
        typeof event.pressed !== 'boolean'
      )
        throw new Error('Invalid Ninjutso macro modifier.');
      usage = 224 + Math.log2(event.mask);
      pressed = event.pressed;
    } else if (event.type === 'mouse') {
      if (Object.keys(event).length !== 2 || ![0, 1, 2, 4, 8, 16].includes(event.buttons))
        throw new Error('Unsupported Ninjutso macro mouse state.');
      const changed = mouse ^ event.buttons;
      if (![1, 2, 4, 8, 16].includes(changed))
        throw new Error('A Ninjutso macro mouse event must change exactly one button.');
      usage = 240 + Math.log2(changed);
      pressed = !!(event.buttons & changed);
      mouse = event.buttons;
    } else if (event.type === 'wheel') {
      if (Object.keys(event).length !== 2 || ![-1, 1].includes(event.delta))
        throw new Error('Invalid Ninjutso macro wheel direction.');
      usage = event.delta === 1 ? 245 : 246;
      pressed = false;
    } else throw new Error('Unknown Ninjutso macro action.');
    if (usage < 245) {
      if (held.has(usage) === pressed)
        throw new Error('Ninjutso macro presses and releases must be ordered and balanced.');
      if (pressed) held.add(usage);
      else held.delete(usage);
    }
    bytes.push(pressed ? 128 : 0, delay.milliseconds & 255, delay.milliseconds >>> 8, usage);
  }
  if (held.size) throw new Error('Release every Ninjutso macro key and mouse button.');
  return Uint8Array.from(bytes);
}
export function decodeNinjutsoMacroEvents(data: readonly number[]): DeviceMacroEvent[] | undefined {
  if (
    !Array.isArray(data) ||
    !data.length ||
    data[0] > 150 ||
    data.length !== 1 + data[0] * 4 ||
    data.some(value => !integer(value, 0, 255))
  )
    return undefined;
  const events: DeviceMacroEvent[] = [];
  let mouse = 0;
  for (let i = 1; i < data.length; i += 4) {
    const [action, low, high, usage] = data.slice(i, i + 4);
    if (![0, 128].includes(action)) return undefined;
    events.push({ type: 'delay', milliseconds: low + high * 256 });
    const pressed = action === 128;
    if (NINJUTSO_KEYBOARD_USAGES.some(key => key.usage === usage))
      events.push({ type: 'key', usage, pressed });
    else if (usage >= 224 && usage <= 227)
      events.push({ type: 'modifier', mask: 1 << (usage - 224), pressed });
    else if (usage >= 240 && usage <= 244) {
      const mask = 1 << (usage - 240);
      if (Boolean(mouse & mask) === pressed) return undefined;
      mouse = pressed ? mouse | mask : mouse & ~mask;
      events.push({ type: 'mouse', buttons: mouse });
    } else if ((usage === 245 || usage === 246) && action === 0)
      events.push({ type: 'wheel', delta: usage === 245 ? 1 : -1 });
    else return undefined;
  }
  try {
    const roundtrip = encodeNinjutsoMacroEvents(events);
    return roundtrip.every((value, i) => value === data[i]) ? events : undefined;
  } catch {
    return undefined;
  }
}
export function ninjutsoMacroSelector(profile: number, slot: number): number {
  if (!integer(profile, 0, 2) || !integer(slot, 1, 6))
    throw new Error('Invalid Ninjutso macro profile or slot.');
  return ((slot - 1) << 3) | profile;
}
export function encodeNinjutsoMacroRead(
  format: NinjutsoV2Format,
  profile: number,
  slot: number,
  index = 0,
  total = 0
) {
  const selector = ninjutsoMacroSelector(profile, slot),
    long = format === 'long-703';
  if (
    !['long-703', 'short-73'].includes(format) ||
    !integer(index, 0, 15) ||
    !integer(total, 0, 16) ||
    (total && index >= total) ||
    (!total && index !== 0) ||
    (long && (index !== 0 || total !== 0))
  )
    throw new Error('Invalid Ninjutso macro read range.');
  const data = new Uint8Array(long ? 703 : 73);
  data.set([16, index, 0, long ? 1 : total, 0, selector, long ? 22 : 0, 0]);
  return { reportId: 4 as const, data };
}
export function encodeNinjutsoMacroWrites(
  format: NinjutsoV2Format,
  profile: number,
  slot: number,
  bytes: Uint8Array
) {
  const selector = ninjutsoMacroSelector(profile, slot);
  if (
    !['long-703', 'short-73'].includes(format) ||
    !(bytes instanceof Uint8Array) ||
    !bytes.length ||
    bytes[0] > 150 ||
    bytes.length !== 1 + bytes[0] * 4
  )
    throw new Error('Invalid Ninjutso macro payload.');
  if (format === 'long-703') {
    const data = new Uint8Array(703);
    data.set([7, 0, 0, 1, 0, selector, 92, 2]);
    data.set(bytes, 8);
    return [{ reportId: 4 as const, data }];
  }
  const total = Math.ceil(bytes.length / 64);
  return Array.from({ length: total }, (_, index) => {
    const data = new Uint8Array(73);
    data.set([7, index, 0, total, 0, selector, 64, 0]);
    data.set(bytes.slice(index * 64, (index + 1) * 64), 8);
    return { reportId: 4 as const, data };
  });
}
export function decodeNinjutsoMacroBinding(record: Uint8Array): DeviceMacroBinding | undefined {
  if (record.length !== 4 || record[0] !== 5 || record[1] > 5 || record[2] > 3) return undefined;
  if (record[2] === 1) {
    if (record[3] < 1) return undefined;
    return { slot: record[1] + 1, mode: 'repeat', repeat: record[3] };
  }
  if (record[3] !== 0) return undefined;
  return {
    slot: record[1] + 1,
    mode: record[2] === 0 ? 'repeat' : record[2] === 2 ? 'hold' : 'toggle',
    repeat: 1
  };
}
export function encodeNinjutsoMacroBinding(binding: DeviceMacroBinding): Uint8Array<ArrayBuffer> {
  if (
    !binding ||
    typeof binding !== 'object' ||
    Array.isArray(binding) ||
    Object.keys(binding).length !== 3 ||
    !integer(binding.slot, 1, 6) ||
    !['repeat', 'hold', 'toggle'].includes(binding.mode) ||
    !integer(binding.repeat, 1, 255) ||
    (binding.mode !== 'repeat' && binding.repeat !== 1)
  )
    throw new Error('Invalid Ninjutso macro binding.');
  return Uint8Array.of(
    5,
    binding.slot - 1,
    binding.mode === 'repeat' ? (binding.repeat === 1 ? 0 : 1) : binding.mode === 'hold' ? 2 : 3,
    binding.mode === 'repeat' && binding.repeat !== 1 ? binding.repeat : 0
  );
}
/** Unknown function types might reference storage. Only the source's six
 * non-macro types and fully decoded macro bindings establish reference safety. */
export function ninjutsoMacroReferences(
  raw: Uint8Array,
  mousePid: number
): { complete: boolean; bindings: { button: number; binding: DeviceMacroBinding }[] } {
  let complete = true;
  const bindings: { button: number; binding: DeviceMacroBinding }[] = [];
  for (let button = 1; button <= 7; button++) {
    const record = ninjutsoButtonRecord(raw, mousePid, button),
      binding = decodeNinjutsoMacroBinding(record);
    if (binding) bindings.push({ button, binding });
    else if (![0, 1, 2, 3, 4, 6].includes(record[0])) complete = false;
  }
  return { complete, bindings };
}
export function ninjutsoMacroStore(
  slots: NinjutsoMacroSlot[],
  raw: Uint8Array,
  mousePid: number
): DeviceMacroStore {
  const refs = ninjutsoMacroReferences(raw, mousePid);
  return {
    slots: slots.map(slot => {
      const events = slot.data ? decodeNinjutsoMacroEvents(slot.data) : undefined,
        references = refs.bindings.filter(row => row.binding.slot === slot.id).length;
      return {
        id: slot.id,
        byteLength: (slot.count ?? 0) * 4,
        ...(events ? { events } : {}),
        editable: refs.complete && events !== undefined,
        deletable: mousePid < 0xae14 || references === 0,
        references
      };
    }),
    maxBytes: 600,
    maxEvents: 300,
    keyboardUsages: structuredClone(NINJUTSO_KEYBOARD_USAGES),
    modifierMasks: [1, 2, 4, 8],
    mouseButtons: [0, 1, 2, 4, 8, 16],
    delay: { min: 0, max: 65000 },
    repeat: { min: 1, max: 255 },
    storageLayout: { kind: 'ninjutso' }
  };
}
/** 3395 directory is source body bytes54..60. The 3950 source overlaps this
 * range with its shifted seventh button, so do not infer a new layout there. */
export function updateNinjutsoMacroDirectory(raw: Uint8Array, mousePid: number): void {
  if (mousePid >= 0xae14) throw new Error('Ninjutso 3950 macro reference directory is not established.');
  const refs = ninjutsoMacroReferences(raw, mousePid);
  if (!refs.complete) throw new Error('Ninjutso macro references are not completely decoded.');
  const ids = [...new Set(refs.bindings.map(row => row.binding.slot - 1))];
  raw.set([ids.length, ...ids, ...Array(6 - ids.length).fill(0)], 63);
}
