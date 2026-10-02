import { DARMOSHARK_KEYBOARD_USAGES } from './darmoshark-button-codec';
import type { DeviceMacroBinding, DeviceMacroEvent, DeviceMacroStore } from './settings-types';

// dms_v2: 59 bytes per page, one-byte page index, two-byte store prefix.
export const DARMOSHARK_MACRO_WIRE_BYTES = 256 * 59 - 2;
const modes = { repeat: 4, hold: 2, toggle: 3 } as const;
const usages = new Set(DARMOSHARK_KEYBOARD_USAGES.map(key => key.usage));
const u16 = (bytes: Uint8Array, offset: number) => bytes[offset] | (bytes[offset + 1] << 8);

export interface DarmosharkMacroRecord {
  index: number;
  loopCount: number;
  loopType: number;
  delay: number;
  identifier: Uint8Array;
  raw: Uint8Array;
  data: Uint8Array;
  events?: DeviceMacroEvent[];
}
export interface DarmosharkMacroTable {
  raw: Uint8Array;
  records: DarmosharkMacroRecord[];
}

function packet(header: number[]): Uint8Array {
  const bytes = new Uint8Array(64);
  bytes.set(header);
  bytes[63] = (0xa1 - bytes.slice(0, 63).reduce((sum, value) => sum + value, 0)) & 255;
  return bytes;
}
export function encodeDarmosharkMacroRead(sequence: number): Uint8Array {
  if (!Number.isInteger(sequence) || sequence < 0 || sequence > 255)
    throw new Error('Invalid Darmoshark macro page.');
  return packet([7, sequence, 0x83, 1]);
}

// A native keyboard record stores its following delay in the same four bytes.
export function encodeDarmosharkMacroEvents(events: DeviceMacroEvent[]): Uint8Array {
  if (
    !Array.isArray(events) ||
    !events.length ||
    events.length % 2 ||
    events.length > (DARMOSHARK_MACRO_WIRE_BYTES - 44) / 2
  )
    throw new Error('Invalid Darmoshark macro event count.');
  const bytes = new Uint8Array(events.length * 2),
    held = new Set<number>();
  for (let i = 0; i < events.length; i += 2) {
    const action = events[i],
      delay = events[i + 1];
    let usage: number;
    if (action?.type === 'key' && usages.has(action.usage)) usage = action.usage;
    else if (action?.type === 'modifier' && [1, 2, 4, 8, 16, 32, 64, 128].includes(action.mask))
      usage = 224 + Math.log2(action.mask);
    else throw new Error('This Darmoshark macro event is not supported for binding.');
    if (
      typeof action.pressed !== 'boolean' ||
      delay?.type !== 'delay' ||
      !Number.isInteger(delay.milliseconds) ||
      delay.milliseconds < 0 ||
      delay.milliseconds > 65535
    )
      throw new Error('Invalid Darmoshark macro timing.');
    if (action.pressed === held.has(usage)) throw new Error('Unbalanced Darmoshark macro key events.');
    if (action.pressed) held.add(usage);
    else held.delete(usage);
    bytes.set([action.pressed ? 1 : 129, usage, delay.milliseconds & 255, delay.milliseconds >>> 8], i * 2);
  }
  if (held.size) throw new Error('A Darmoshark macro leaves keys pressed.');
  return bytes;
}
function decodeEvents(data: Uint8Array): DeviceMacroEvent[] | undefined {
  const events: DeviceMacroEvent[] = [];
  for (let i = 0; i < data.length; i += 4) {
    const kind = data[i],
      usage = data[i + 1];
    if (kind !== 1 && kind !== 129) return;
    if (usages.has(usage)) events.push({ type: 'key', usage, pressed: kind === 1 });
    else if (usage >= 224 && usage <= 231)
      events.push({ type: 'modifier', mask: 1 << (usage - 224), pressed: kind === 1 });
    else return;
    events.push({ type: 'delay', milliseconds: u16(data, i + 2) });
  }
  try {
    encodeDarmosharkMacroEvents(events);
    return events;
  } catch {
    return;
  }
}
export function decodeDarmosharkMacroTable(bytes: Uint8Array): DarmosharkMacroTable {
  if (!(bytes instanceof Uint8Array) || bytes.length < 2)
    throw new Error('Truncated Darmoshark macro length prefix.');
  const total = u16(bytes, 0),
    raw = bytes.slice(),
    records: DarmosharkMacroRecord[] = [];
  if (total === 0 || total === 0xffff) {
    if (raw.length !== 2) throw new Error('Unexpected data after an empty Darmoshark macro store.');
    return { raw, records };
  }
  if (total > DARMOSHARK_MACRO_WIRE_BYTES || raw.length !== total + 2)
    throw new Error('Truncated or oversized Darmoshark macro store.');
  const indices = new Set<number>();
  for (let offset = 2; offset < raw.length;) {
    if (raw.length - offset < 44) throw new Error('Truncated Darmoshark macro record.');
    const length = u16(raw, offset),
      count = u16(raw, offset + 42),
      index = raw[offset + 4];
    if (length < 44 || length !== 44 + 4 * count || offset + length > raw.length || indices.has(index))
      throw new Error('Invalid Darmoshark macro record boundary or duplicate index.');
    indices.add(index);
    const record = raw.slice(offset, offset + length),
      data = record.slice(44),
      delay = u16(record, 40);
    const loopType = record[5],
      events = delay === 0 && [2, 3, 4].includes(loopType) ? decodeEvents(data) : undefined;
    records.push({
      index,
      loopCount: u16(record, 2),
      loopType,
      delay,
      identifier: record.slice(6, 40),
      raw: record,
      data,
      ...(events ? { events } : {})
    });
    offset += length;
  }
  return { raw, records };
}
export class DarmosharkMacroReader {
  private buffer?: Uint8Array;
  private received = 0;
  private sequence = 0;
  get nextPage(): number {
    return this.sequence;
  }
  get complete(): boolean {
    return !!this.buffer && this.received === this.buffer.length;
  }
  push(reply: Uint8Array): void {
    if (
      this.complete ||
      !(reply instanceof Uint8Array) ||
      reply.length !== 64 ||
      reply[0] !== 7 ||
      reply[3] !== 1 ||
      reply[1] !== this.sequence
    )
      throw new Error('Unexpected Darmoshark macro page.');
    if (!this.buffer) {
      const total = u16(reply, 4);
      if (total !== 0xffff && total > DARMOSHARK_MACRO_WIRE_BYTES)
        throw new Error('Darmoshark macro store exceeds its page address range.');
      this.buffer = new Uint8Array(total === 0xffff ? 2 : total + 2);
    }
    const length = Math.min(59, this.buffer.length - this.received);
    this.buffer.set(reply.subarray(4, 4 + length), this.received);
    this.received += length;
    this.sequence++;
  }
  finish(): DarmosharkMacroTable {
    if (!this.complete) throw new Error('Darmoshark macro store is incomplete.');
    return decodeDarmosharkMacroTable(this.buffer!);
  }
}
export function sameDarmosharkMacros(
  a: DarmosharkMacroTable | undefined,
  b: DarmosharkMacroTable | undefined
): boolean {
  return a === undefined || b === undefined
    ? a === b
    : a.raw.length === b.raw.length && a.raw.every((value, index) => value === b.raw[index]);
}
export function decodeDarmosharkMacroBinding(raw: Uint8Array): DeviceMacroBinding | undefined {
  if (raw.length !== 4 || raw[0] !== 9 || raw[1] === 0) return;
  const mode = raw[3] === 4 ? 'repeat' : raw[3] === 2 ? 'hold' : raw[3] === 3 ? 'toggle' : undefined;
  if (!mode || (mode !== 'repeat' && raw[1] !== 1)) return;
  return { slot: raw[2] + 1, mode, repeat: raw[1] };
}
export function darmosharkMacroBindingRecord(
  table: DarmosharkMacroTable | undefined,
  binding: DeviceMacroBinding
): Uint8Array {
  if (
    !table ||
    !binding ||
    Object.keys(binding).length !== 3 ||
    !['slot', 'mode', 'repeat'].every(key => Object.hasOwn(binding, key)) ||
    !Number.isInteger(binding.slot) ||
    binding.slot < 1 ||
    binding.slot > 256 ||
    !Object.hasOwn(modes, binding.mode) ||
    !Number.isInteger(binding.repeat) ||
    binding.repeat < 1 ||
    binding.repeat > 255 ||
    (binding.mode !== 'repeat' && binding.repeat !== 1)
  )
    throw new Error('Invalid or unavailable Darmoshark macro binding.');
  const record = table.records.find(row => row.index === binding.slot - 1);
  if (!record?.events?.length) throw new Error('Read a supported Darmoshark macro before assigning it.');
  return Uint8Array.of(9, binding.repeat, record.index, modes[binding.mode]);
}
export function encodeDarmosharkMacroBinding(buttonIndex: number, raw: Uint8Array): Uint8Array {
  if (
    !Number.isInteger(buttonIndex) ||
    buttonIndex < 0 ||
    buttonIndex > 8 ||
    !decodeDarmosharkMacroBinding(raw)
  )
    throw new Error('Invalid Darmoshark macro binding packet.');
  return packet([3, 0, 0x88, 4, buttonIndex, ...raw]);
}
export function darmosharkMacroStore(
  table: DarmosharkMacroTable,
  buttons: { index: number; raw: Uint8Array }[]
): DeviceMacroStore | undefined {
  if (!table.records.length) return;
  return {
    slots: table.records.map(record => ({
      id: record.index + 1,
      byteLength: record.data.length,
      editable: false,
      deletable: false,
      ...(record.events ? { events: structuredClone(record.events) } : {}),
      references: buttons.filter(button => button.raw[0] === 9 && button.raw[2] === record.index).length
    })),
    maxBytes: DARMOSHARK_MACRO_WIRE_BYTES - 44,
    maxEvents: Math.floor((DARMOSHARK_MACRO_WIRE_BYTES - 44) / 4) * 2,
    keyboardUsages: structuredClone([...DARMOSHARK_KEYBOARD_USAGES]),
    modifierMasks: [1, 2, 4, 8, 16, 32, 64, 128],
    mouseButtons: [],
    delay: { min: 0, max: 65535 },
    repeat: { min: 1, max: 255 },
    storageLayout: { kind: 'darmoshark' }
  };
}
