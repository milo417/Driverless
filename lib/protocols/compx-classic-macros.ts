import {
  compxClassicKeyboardUsages,
  compxClassicActionId,
  compxClassicParameters
} from './compx-classic-buttons';
import { decodeGwolvesMacroEvents, encodeGwolvesMacroEvents, GWOLVES_MACRO_MODIFIERS } from './compx-codec';
import type { DeviceMacroBinding, DeviceMacroEvent, DeviceMacroStore } from './settings-types';

// Both official classic SDKs use page 4, 51-byte uploads, 50-byte reads,
// big-endian slot/offset fields and the same event tags as the page protocol.
// These are editor limits, not claims about device storage capacity.
export const CLASSIC_MACRO_MAX_BYTES = 4090;
export type ClassicMacroDialect = 'lamzu' | 'wlmouse';
export type ClassicMacroOperation =
  | { operation: 'size' | 'delete'; slot: number }
  | { operation: 'allocate'; slot: number; size: number }
  | { operation: 'read'; slot: number; offset: number; count: number }
  | { operation: 'write'; slot: number; offset: number; data: number[] };
export interface ClassicMacroSlot {
  id: number;
  size?: number;
  data?: number[];
  issue?: string;
}
export interface ClassicMacroSnapshot {
  slots: ClassicMacroSlot[];
  bindings: { profile: number; id: number; type: number; data: number[] }[];
}
const integer = (v: number, min: number, max: number) => Number.isInteger(v) && v >= min && v <= max;
export const classicMacroSlots = (dialect: ClassicMacroDialect) => (dialect === 'wlmouse' ? 4 : 3);
export function classicMacroBinding(
  row: { type: number; data: number[] },
  dialect: ClassicMacroDialect
): DeviceMacroBinding | undefined {
  if (![16, 17, 18].includes(row.type) || row.data.length !== (row.type === 16 ? 3 : 2)) return undefined;
  const binding: DeviceMacroBinding = {
    slot: row.data[0] * 256 + row.data[1],
    mode: row.type === 16 ? 'repeat' : row.type === 17 ? 'hold' : 'toggle',
    repeat: row.type === 16 ? row.data[2] : 1
  };
  return validClassicMacroBinding(binding, dialect) ? binding : undefined;
}
export function validClassicMacroBinding(binding: DeviceMacroBinding, dialect: ClassicMacroDialect): boolean {
  return (
    !!binding &&
    typeof binding === 'object' &&
    !Array.isArray(binding) &&
    Object.keys(binding).length === 3 &&
    ['slot', 'mode', 'repeat'].every(k => Object.hasOwn(binding, k)) &&
    integer(binding.slot, 1, classicMacroSlots(dialect)) &&
    ['repeat', 'hold', 'toggle'].includes(binding.mode) &&
    integer(binding.repeat, 1, 255) &&
    (binding.mode === 'repeat' || binding.repeat === 1)
  );
}
export function encodeClassicMacroBinding(
  profile: number,
  button: number,
  binding: DeviceMacroBinding,
  dialect: ClassicMacroDialect
): Uint8Array<ArrayBuffer> {
  if (!integer(profile, 1, 3) || !integer(button, 1, 5) || !validClassicMacroBinding(binding, dialect))
    throw Error('Invalid classic macro binding.');
  const data = [0, binding.slot, ...(binding.mode === 'repeat' ? [binding.repeat] : [])],
    q = new Uint8Array(64);
  q.set([
    0,
    0,
    2,
    5 + data.length,
    3,
    0,
    profile,
    button,
    0,
    binding.mode === 'repeat' ? 16 : binding.mode === 'hold' ? 17 : 18,
    data.length,
    ...data
  ]);
  return q;
}
export function encodeClassicMacroOperation(
  op: ClassicMacroOperation,
  dialect: ClassicMacroDialect
): Uint8Array<ArrayBuffer> {
  if (!integer(op.slot, 1, classicMacroSlots(dialect))) throw Error('Invalid classic macro slot.');
  const q = new Uint8Array(64),
    v = new DataView(q.buffer);
  q.set([0, 0, 2, 6, 4, 129]);
  v.setUint16(6, op.slot);
  if (op.operation === 'delete') {
    q[3] = 2;
    q[5] = 2;
  } else if (op.operation === 'allocate') {
    if (!integer(op.size, 1, CLASSIC_MACRO_MAX_BYTES)) throw Error('Invalid macro size.');
    q[5] = 1;
    v.setUint32(8, op.size);
  } else if (op.operation === 'read' || op.operation === 'write') {
    const count = op.operation === 'read' ? op.count : op.data.length;
    if (
      !integer(op.offset, 0, CLASSIC_MACRO_MAX_BYTES - 1) ||
      !integer(count, 1, op.operation === 'read' ? 50 : 51) ||
      op.offset + count > CLASSIC_MACRO_MAX_BYTES ||
      (op.operation === 'write' && (!Array.isArray(op.data) || op.data.some(x => !integer(x, 0, 255))))
    )
      throw Error('Invalid macro chunk.');
    q[3] = 7 + count;
    q[5] = op.operation === 'read' ? 131 : 3;
    v.setUint32(8, op.offset);
    q[12] = count;
    if (op.operation === 'write') q.set(op.data, 13);
  } else if (op.operation !== 'size') throw Error('Unknown macro operation.');
  return q;
}
export function decodeClassicMacroReply(
  view: DataView,
  op: ClassicMacroOperation,
  dialect: ClassicMacroDialect
): { pending: boolean; payload: number[] } {
  const q = encodeClassicMacroOperation(op, dialect);
  if (!(view instanceof DataView) || view.byteLength !== 64)
    throw Error('Classic macro reply must be 64 bytes.');
  const p = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  if (p[0] === 0xa0) return { pending: true, payload: [] };
  if (p[0] !== 0xa1) throw Error(`Macro read status 0x${p[0].toString(16)}.`);
  // Classic setter ACKs are status-only. The caller must independently GET.
  if (!['size', 'read'].includes(op.operation)) return { pending: false, payload: [] };
  const length = op.operation === 'size' ? 6 : q[3],
    echoEnd = op.operation === 'size' ? 8 : 13;
  if (
    p[1] !== 0 ||
    p[2] !== 2 ||
    p[3] !== length ||
    p[4] !== 4 ||
    p[5] !== q[5] ||
    p.slice(6, echoEnd).some((b, i) => b !== q[6 + i])
  )
    throw Error('Macro read reply identity, length or selector mismatch.');
  return { pending: false, payload: [...p.slice(6, 6 + length)] };
}
export function encodeClassicMacroEvents(events: DeviceMacroEvent[], dialect: ClassicMacroDialect): number[] {
  const usages = new Set(
    compxClassicKeyboardUsages(dialect)
      .filter(x => x.usage > 0)
      .map(x => x.usage)
  );
  if (!Array.isArray(events) || events.some(e => e?.type === 'key' && !usages.has(e.usage)))
    throw Error('Unrecognized classic macro key.');
  return encodeGwolvesMacroEvents(events);
}
export function decodeClassicMacroEvents(
  data: number[],
  dialect: ClassicMacroDialect
): DeviceMacroEvent[] | undefined {
  if (!data.length) return [];
  const events = decodeGwolvesMacroEvents(data);
  if (!events) return undefined;
  try {
    encodeClassicMacroEvents(events, dialect);
    return events;
  } catch {
    return undefined;
  }
}
export function classicMacroReferencesKnown(
  store: ClassicMacroSnapshot,
  dialect: ClassicMacroDialect
): boolean {
  return (
    store.bindings.length === 15 &&
    store.bindings.every(
      row =>
        !!classicMacroBinding(row, dialect) ||
        !!compxClassicActionId(row, dialect) ||
        !!compxClassicParameters(row, dialect, 30000)
    )
  );
}
export function classicMacroCapabilities(
  store: ClassicMacroSnapshot,
  dialect: ClassicMacroDialect
): DeviceMacroStore {
  const allRead =
    store.slots.every(s => s.size !== undefined && s.data !== undefined && !s.issue) &&
    store.bindings.length === 15;
  const opaqueReference = !classicMacroReferencesKnown(store, dialect);
  return {
    slots: store.slots
      .filter(s => s.size !== undefined)
      .map(s => {
        const events = s.data === undefined ? undefined : decodeClassicMacroEvents(s.data, dialect),
          references = store.bindings.filter(b => classicMacroBinding(b, dialect)?.slot === s.id).length;
        const editable = allRead && !opaqueReference && events !== undefined;
        return {
          id: s.id,
          byteLength: s.size!,
          editable,
          deletable: editable && !references,
          events,
          references
        };
      }),
    maxBytes: CLASSIC_MACRO_MAX_BYTES,
    maxEvents: 2045,
    keyboardUsages: compxClassicKeyboardUsages(dialect).filter(k => k.usage > 0),
    modifierMasks: [...GWOLVES_MACRO_MODIFIERS],
    mouseButtons: [0, 1, 2, 4, 8, 16],
    delay: { min: 0, max: 0xffffffff },
    repeat: { min: 1, max: 255 },
    storageCost: {
      key: 2,
      modifier: 2,
      mouse: 2,
      wheel: 2,
      delay: [
        { max: 255, bytes: 2 },
        { max: 65535, bytes: 3 },
        { max: 16777215, bytes: 4 },
        { max: 4294967295, bytes: 5 }
      ]
    }
  };
}
