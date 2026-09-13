import { BeQuietR01ProtocolError, bytes, integer } from './bequiet-r01-packet.ts';

export type MouseBinding =
  | { kind: 'button'; key: number; layer: 0 | 128; button: number; mode: 'single' | 'double' | 'held' | 'auto'; autoFire?: number }
  | { kind: 'scroll'; key: number; layer: 0 | 128; direction: 1 | 2 | 3 | 4 };

export function encodeMouseBinding(binding: MouseBinding): Uint8Array {
  integer(binding.key, 0, 7, 'physical mouse key');
  if (binding.layer !== 0 && binding.layer !== 128) throw new BeQuietR01ProtocolError('enum', 'Unknown binding layer');
  const header = [binding.key, binding.layer, 3];
  if (binding.kind === 'scroll') {
    return new Uint8Array([...header, 2, integer(binding.direction, 1, 4, 'scroll direction') - 1]);
  }
  if (binding.kind !== 'button' || !['single', 'double', 'held', 'auto'].includes(binding.mode)) {
    throw new BeQuietR01ProtocolError('enum', 'Unknown mouse binding kind or mode');
  }
  const button = integer(binding.button, 1, 5, 'mouse button') - 1;
  const repeat = binding.mode === 'auto' ? integer(binding.autoFire as number, 1, 255, 'autoFire') : 0;
  if (binding.mode !== 'auto' && binding.autoFire !== undefined && binding.autoFire !== 0) {
    throw new BeQuietR01ProtocolError('state', 'autoFire is only valid in auto mode');
  }
  return new Uint8Array([...header, 1, button | (binding.mode === 'held' ? 64 : binding.mode === 'double' ? 128 : 0), repeat]);
}

export interface DecodedBinding {
  raw: Uint8Array;
  key: number;
  layerByte: number;
  type: number;
  kind: 'button' | 'scroll' | 'standard-key' | 'disabled' | 'opaque';
  button?: number;
  direction?: number;
  mode?: string;
  autoFire?: number;
  unknownFlags?: number;
  issues: string[];
}

export function parseBindingRecord(input: Uint8Array): DecodedBinding {
  const raw = bytes(input, 3, 55, 'binding record');
  const result: DecodedBinding = { raw, key: raw[0], layerByte: raw[1], type: raw[2], kind: 'opaque', issues: [] };
  if (raw[0] > 7) result.issues.push('unknown-mouse-key');
  if (raw[1] !== 0 && raw[1] !== 128) result.issues.push('unknown-layer');
  if ((raw[2] === 0 || raw[2] === 12) && raw.length === 3) result.kind = 'disabled';
  else if (raw[2] === 1 && raw.length === 5) result.kind = 'standard-key';
  else if (raw[2] === 3 && raw[3] === 1 && raw.length === 6) {
    result.kind = 'button';
    result.button = (raw[4] & 31) + 1;
    result.autoFire = raw[5];
    result.unknownFlags = raw[4] & 32;
    result.mode = raw[4] & 128 ? 'double' : raw[4] & 64 ? 'held' : raw[5] ? 'auto' : 'single';
    if (result.button > 5) result.issues.push('unknown-button');
    if ((raw[4] & 192) === 192 || ((raw[4] & 192) !== 0 && raw[5] !== 0)) result.issues.push('conflicting-mode-bits');
  } else if (raw[2] === 3 && raw[3] === 2 && raw.length === 5) {
    result.kind = 'scroll';
    result.direction = raw[4] + 1;
    if (result.direction > 4) result.issues.push('unknown-scroll-direction');
  } else result.issues.push('unknown-layout');
  return result;
}

export interface BindingsPrefix {
  raw: Uint8Array;
  countBytes: Uint8Array;
  total: number | null;
  records: DecodedBinding[];
  opaqueRemainder: Uint8Array;
  stopReason: 'complete' | 'page-end' | 'unknown-record' | 'ambiguous-count';
}

export function parseBindingsPrefix(input: Uint8Array): BindingsPrefix {
  const raw = bytes(input, 2, 65535, 'bindings page');
  const records: DecodedBinding[] = [];
  // The vendor adds both count bytes without a shift.
  if (raw[1] !== 0) return { raw, countBytes: raw.slice(0, 2), total: null, records, opaqueRemainder: raw.slice(2), stopReason: 'ambiguous-count' };
  const total = raw[0];
  let offset = 2;
  while (offset < raw.length && records.length < total) {
    if (offset + 3 > raw.length) throw new BeQuietR01ProtocolError('length', 'Truncated binding header');
    const type = raw[offset + 2];
    let length: number;
    if (type === 0 || type === 12) length = 3;
    else if (type === 1) length = 5;
    else if (type === 3) {
      if (offset + 4 > raw.length) throw new BeQuietR01ProtocolError('length', 'Truncated mouse binding subtype');
      if (raw[offset + 3] === 1) length = 6;
      else if (raw[offset + 3] === 2) length = 5;
      else break;
    } else break;
    if (offset + length > raw.length) throw new BeQuietR01ProtocolError('length', 'Truncated binding record');
    records.push(parseBindingRecord(raw.slice(offset, offset + length)));
    offset += length;
  }
  return {
    raw, countBytes: raw.slice(0, 2), total, records, opaqueRemainder: raw.slice(offset),
    stopReason: records.length === total ? 'complete' : offset === raw.length ? 'page-end' : 'unknown-record',
  };
}
