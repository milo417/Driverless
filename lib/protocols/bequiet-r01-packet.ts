// IO Center source: web-packet, web-enums, web-crc excerpts.
export const BEQUIET_R01_PACKET_SIZE = 64;
export const BEQUIET_R01_REPORT_ID = 0;
export const BEQUIET_R01_MAX_PAYLOAD = 55;

export const BEQUIET_R01_STATUS = [
  'SUCCESS', 'INVALID_SESSION_ID', 'INVALID_FEATURE_ID', 'INVALID_COMMAND_ID',
  'INVALID_REQUEST_ID', 'INVALID_PARAMETER', 'TIMEOUT', 'BUSY', 'NOT_AUTHORIZED',
  'NOT_ACTIVE', 'INVALID_STATE', 'INVALID_SIZE', 'INSUFFICIENT_RESOURCES', 'NOT_SUPPORTED',
] as const;

export class BeQuietR01ProtocolError extends Error {
  readonly code: string;
  readonly status?: number;
  constructor(code: string, message: string, status?: number) {
    super(message);
    this.name = 'BeQuietR01ProtocolError';
    this.code = code;
    this.status = status;
  }
}

export function integer(value: number, min: number, max: number, name: string): number {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new BeQuietR01ProtocolError('range', `${name} must be an integer in ${min}..${max}`);
  }
  return value;
}

export function bytes(value: Uint8Array, min: number, max: number, name: string): Uint8Array {
  if (!(value instanceof Uint8Array) || value.length < min || value.length > max) {
    throw new BeQuietR01ProtocolError('length', `${name} must contain ${min}..${max} bytes`);
  }
  return Uint8Array.from(value);
}

export function crc16(data: Uint8Array): number {
  let crc = 0xffff;
  for (const octet of data) {
    crc ^= octet;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xa001 : 0);
  }
  return crc;
}

export interface PacketAddress {
  sessionId: number;
  requestId: number;
  feature: number;
  command: number;
}

export interface Packet extends PacketAddress {
  status: number;
  statusName: string | undefined;
  notification: boolean;
  payload: Uint8Array;
  padding: Uint8Array;
  raw: Uint8Array;
}

export function encodePacket(address: PacketAddress, payload: Uint8Array = new Uint8Array()): Uint8Array {
  const data = bytes(payload, 0, BEQUIET_R01_MAX_PAYLOAD, 'payload');
  const packet = new Uint8Array(BEQUIET_R01_PACKET_SIZE);
  packet[0] = data.length + 6;
  packet[2] = integer(address.sessionId, 0, 255, 'sessionId');
  packet[4] = integer(address.requestId, 0, 255, 'requestId');
  packet[5] = integer(address.feature, 0, 255, 'feature');
  packet[6] = integer(address.command, 0, 255, 'command');
  packet.set(data, 7);
  const crc = crc16(packet.subarray(0, 62));
  packet[62] = crc & 255;
  packet[63] = crc >>> 8;
  return packet;
}

export function parsePacket(input: Uint8Array): Packet {
  const raw = bytes(input, 64, 64, 'packet');
  if (crc16(raw.subarray(0, 62)) !== (raw[62] | (raw[63] << 8))) {
    throw new BeQuietR01ProtocolError('crc', 'Packet CRC mismatch');
  }
  if (raw[1] !== 0) {
    throw new BeQuietR01ProtocolError('fragment', 'Fragmented packets require an unimplemented transport');
  }
  if (raw[0] < 6 || raw[0] > 61) {
    throw new BeQuietR01ProtocolError('length', 'Invalid declared packet length');
  }
  return {
    sessionId: raw[2], requestId: raw[4], feature: raw[5], command: raw[6],
    status: raw[3], statusName: BEQUIET_R01_STATUS[raw[3]], notification: raw[4] === 0,
    payload: raw.slice(7, raw[0] + 1), padding: raw.slice(raw[0] + 1, 62), raw,
  };
}

export function parseResponse(input: Uint8Array, expected: PacketAddress): Packet {
  const packet = parsePacket(input);
  if (packet.notification || packet.sessionId !== expected.sessionId ||
      packet.requestId !== expected.requestId || packet.feature !== expected.feature ||
      packet.command !== expected.command) {
    throw new BeQuietR01ProtocolError('correlation', 'Response does not match the outstanding request');
  }
  if (packet.status !== 0) {
    throw new BeQuietR01ProtocolError('status', packet.statusName ?? `UNKNOWN_STATUS_${packet.status}`, packet.status);
  }
  return packet;
}
