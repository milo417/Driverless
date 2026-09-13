import { HavitV323Error, havitV323Equal } from './havit-gamingmouse-v323-codec.ts';
import type { HavitV323Bytes } from './havit-gamingmouse-v323-codec.ts';

export type HavitV323BindingObservation =
  | { raw: Uint8Array; kind: 'mouse'; button: 'left' | 'right' | 'middle' | 'back' | 'forward' }
  | { raw: Uint8Array; kind: 'keyboard-combo'; modifierRaw: number; keyRaw: number; secondKeyRaw: number }
  | { raw: Uint8Array; kind: 'zero-record'; meaning: 'empty-or-disabled-unqualified' }
  | { raw: Uint8Array; kind: 'opaque'; reason: 'vendor-special-marker' | 'unqualified-record' };

const MOUSE: Readonly<Record<number, 'left' | 'right' | 'middle' | 'back' | 'forward'>> = Object.freeze({
  240: 'left', 241: 'right', 242: 'middle', 243: 'back', 244: 'forward',
});

function copy(value: HavitV323Bytes, length: number): Uint8Array {
  if (!(value instanceof Uint8Array) && !(value instanceof DataView)) throw new HavitV323Error('INVALID_BYTES');
  if (value.byteLength !== length) throw new HavitV323Error('WRONG_LENGTH');
  return Uint8Array.from(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
}

export function inspectHavitV323Binding(value: HavitV323Bytes): HavitV323BindingObservation {
  const raw = copy(value, 4);
  if (raw.every(byte => byte === 0)) return { raw, kind: 'zero-record', meaning: 'empty-or-disabled-unqualified' };
  if (raw[0] === 0 && raw[1] === 0 && raw[3] === 0 && (raw[2] === 1 || raw[2] === 3))
    return { raw, kind: 'opaque', reason: 'vendor-special-marker' };
  const mouse = MOUSE[raw[2]];
  if (raw[0] === 1 && raw[1] === 0 && raw[3] === 0 && mouse)
    return { raw, kind: 'mouse', button: mouse };
  if (raw[0] === 0)
    return { raw, kind: 'keyboard-combo', modifierRaw: raw[1], keyRaw: raw[2], secondKeyRaw: raw[3] };
  return { raw, kind: 'opaque', reason: 'unqualified-record' };
}

// Reference defaults do not establish a physical button layout.
export function observeHavitV323KeyMatrix(reference: HavitV323Bytes, current: HavitV323Bytes) {
  const referenceRaw = copy(reference, 64);
  const currentRaw = copy(current, 64);
  const records = Array.from({ length: 16 }, (_, index) => {
    const original = referenceRaw.slice(index * 4, index * 4 + 4);
    const actual = currentRaw.slice(index * 4, index * 4 + 4);
    let referenceOccurrence = 0;
    for (let prior = 0; prior < index; prior++) {
      if (havitV323Equal(original, referenceRaw.slice(prior * 4, prior * 4 + 4))) referenceOccurrence++;
    }
    return { index, referenceOccurrence, matchesReference: havitV323Equal(original, actual),
      original: inspectHavitV323Binding(original), current: inspectHavitV323Binding(actual) };
  });
  return { referenceRaw, currentRaw, records, physicalLayout: 'unqualified' as const, writable: false as const };
}
