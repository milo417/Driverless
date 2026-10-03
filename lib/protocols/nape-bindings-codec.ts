import { decodeNapeReply, encodeNapeCommand } from './nape-codec';

export const NAPE_BINDING_COMMAND = {
  keysGet: 0x12,
  keySet: 0x05,
  encoderGet: 0x14,
  encoderSet: 0x15,
  gestureGet: 0x2a,
  gestureSet: 0x29
} as const;
export const NAPE_BUTTON_IDS = ['03', '04', '01', '02', 'm1', 'm2'] as const;

function index(value: number, maximum: number, label: string): void {
  if (!Number.isInteger(value) || value < 0 || value > maximum) throw new Error(`Invalid Nape ${label}.`);
}
function code(value: number): void {
  index(value, 0xffff, 'keycode');
}
function layer(value: number): void {
  if (!Number.isInteger(value) || value < 1 || value > 8) throw new Error('Invalid Nape layer.');
}

export function encodeNapeKeysRead(targetLayer: number): Uint8Array<ArrayBuffer> {
  layer(targetLayer);
  const offset = targetLayer * 14;
  return encodeNapeCommand(NAPE_BINDING_COMMAND.keysGet, offset >> 8, [offset & 0xff, 14]);
}

export function decodeNapeKeys(reply: DataView, targetLayer: number): number[] {
  layer(targetLayer);
  const data = decodeNapeReply(reply, NAPE_BINDING_COMMAND.keysGet);
  if (((data[1] << 8) | data[2]) !== targetLayer * 14 || data[3] !== 14)
    throw new Error('Nape keymap offset or size mismatch.');
  return Array.from({ length: 7 }, (_, column) => (data[4 + column * 2] << 8) | data[5 + column * 2]);
}

export function encodeNapeKey(targetLayer: number, column: number, value: number): Uint8Array<ArrayBuffer> {
  layer(targetLayer);
  index(column, NAPE_BUTTON_IDS.length - 1, 'button');
  code(value);
  return encodeNapeCommand(NAPE_BINDING_COMMAND.keySet, targetLayer, [0, column, value >> 8, value & 0xff]);
}

export function encodeNapeEncoderRead(targetLayer: number, direction: number): Uint8Array<ArrayBuffer> {
  layer(targetLayer);
  index(direction, 1, 'encoder direction');
  return encodeNapeCommand(NAPE_BINDING_COMMAND.encoderGet, targetLayer, [0, direction]);
}

export function decodeNapeEncoder(reply: DataView, targetLayer: number, direction: number): number {
  layer(targetLayer);
  index(direction, 1, 'encoder direction');
  const data = decodeNapeReply(reply, NAPE_BINDING_COMMAND.encoderGet);
  if (data[1] !== targetLayer || data[2] !== 0 || data[3] !== direction)
    throw new Error('Nape encoder address mismatch.');
  return (data[4] << 8) | data[5];
}

export function encodeNapeEncoder(
  targetLayer: number,
  direction: number,
  value: number
): Uint8Array<ArrayBuffer> {
  layer(targetLayer);
  index(direction, 1, 'encoder direction');
  code(value);
  return encodeNapeCommand(NAPE_BINDING_COMMAND.encoderSet, targetLayer, [
    0,
    direction,
    value >> 8,
    value & 0xff
  ]);
}

export function encodeNapeGesturesRead(): Uint8Array<ArrayBuffer> {
  return encodeNapeCommand(0xa7, NAPE_BINDING_COMMAND.gestureGet);
}

export function decodeNapeGestures(reply: DataView): number[] {
  const data = decodeNapeReply(reply, 0xa7, NAPE_BINDING_COMMAND.gestureGet);
  return Array.from(
    { length: 4 },
    (_, direction) => data[2 + direction * 2] | (data[3 + direction * 2] << 8)
  );
}

export function encodeNapeGestures(values: readonly number[]): Uint8Array<ArrayBuffer> {
  if (!Array.isArray(values) || values.length !== 4)
    throw new Error('Nape gestures require four directions.');
  for (const value of values) code(value);
  return encodeNapeCommand(
    0xa7,
    NAPE_BINDING_COMMAND.gestureSet,
    values.flatMap(value => [value & 0xff, value >> 8])
  );
}
