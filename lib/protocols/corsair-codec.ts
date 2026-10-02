/** NXP mouse wire facts: ckb-next fields, corrected by the NIGHTSWORD capture. */
export const CORSAIR_NXP_SOURCE =
  'https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/captures/corsair-nightsword/PROTOCOL.md';
export const CORSAIR_NXP_CANDIDATES = Object.freeze([
  {
    vendorId: 0x1b1c,
    productId: 0x1b5c,
    model: 'Corsair NIGHTSWORD RGB',
    connection: 'wired' as const,
    dpiMax: 18000
  }
]);
export interface CorsairStage {
  x: number;
  y: number;
  rgb: [number, number, number];
}
export interface CorsairIdentity {
  firmware: number;
  bootloader: number;
  vendorId: number;
  productId: number;
  interval: number;
}
export class CorsairReplyMismatch extends Error {}
export function corsairPacket(
  write: boolean,
  field: number,
  subcommand = 0,
  payload: readonly number[] = []
): Uint8Array<ArrayBuffer> {
  if (
    typeof write !== 'boolean' ||
    ![field, subcommand, ...payload].every(v => Number.isInteger(v) && v >= 0 && v <= 255) ||
    payload.length > 60
  )
    throw new Error('Invalid Corsair packet.');
  const bytes = new Uint8Array(64);
  bytes.set([write ? 7 : 14, field, subcommand, 0, ...payload]);
  return bytes;
}
export function corsairReply(view: DataView, request: Uint8Array): Uint8Array<ArrayBuffer> {
  if (!(view instanceof DataView)) throw new CorsairReplyMismatch('Missing Corsair Feature reply.');
  let bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  if (bytes.length === 65 && bytes[0] === 0) bytes = bytes.subarray(1);
  if (
    bytes.length !== 64 ||
    request.length !== 64 ||
    !bytes.subarray(0, 4).every((value, index) => value === request[index])
  )
    throw new CorsairReplyMismatch('Corsair reply does not match the requested field.');
  return Uint8Array.from(bytes);
}
export function corsairIdentity(bytes: Uint8Array): CorsairIdentity {
  if (!(bytes instanceof Uint8Array) || bytes.length !== 64)
    throw new CorsairReplyMismatch('Invalid Corsair identity report length.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    firmware: view.getUint16(8, true),
    bootloader: view.getUint16(10, true),
    vendorId: view.getUint16(12, true),
    productId: view.getUint16(14, true),
    interval: bytes[16]
  };
}
export function corsairStage(bytes: Uint8Array): CorsairStage {
  if (!(bytes instanceof Uint8Array) || bytes.length !== 64)
    throw new CorsairReplyMismatch('Invalid Corsair DPI report length.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { x: view.getUint16(5), y: view.getUint16(7), rgb: [bytes[9], bytes[10], bytes[11]] };
}
export function validCorsairDpi(value: number): boolean {
  return Number.isInteger(value) && value >= 100 && value <= 18000;
}
export function corsairStageWrite(slot: number, entry: CorsairStage): Uint8Array<ArrayBuffer> {
  if (
    !Number.isInteger(slot) ||
    slot < 1 ||
    slot > 5 ||
    !validCorsairDpi(entry.x) ||
    !validCorsairDpi(entry.y) ||
    entry.rgb.length !== 3
  )
    throw new Error('Invalid Corsair numbered DPI stage.');
  return corsairPacket(true, 0x13, 0xd0 | slot, [
    Number(entry.x !== entry.y),
    entry.x & 255,
    entry.x >>> 8,
    entry.y & 255,
    entry.y >>> 8,
    ...entry.rgb
  ]);
}
