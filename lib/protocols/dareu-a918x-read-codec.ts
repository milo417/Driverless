// A918 desktop 3.0 request format. No transport or model admission.
export class DareuA918xReadError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'DareuA918xReadError';
  }
}

export interface DareuA918xReadRequest {
  readonly kind: 'offline-read-request';
  readonly reportId: 8;
  readonly command: 8;
  readonly address: number;
  readonly length: number;
  readonly nativeFrame: readonly number[];
  readonly featurePayload: readonly number[];
}

function integer(value: unknown, maximum: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= maximum;
}

function range(address: unknown, length: unknown): void {
  if (!integer(address, 0xffff)) throw new DareuA918xReadError('ADDRESS', 'A 16-bit byte address is required');
  if (!integer(length, 10) || length === 0) throw new DareuA918xReadError('READ_LENGTH', 'A read segment contains 1 to 10 bytes');
  if (address + length > 0x10000) throw new DareuA918xReadError('ADDRESS_WRAP', 'A segment cannot cross the 16-bit address boundary');
}

function frameBytes(value: unknown): number[] {
  if (!(Array.isArray(value) || value instanceof Uint8Array) || value.length !== 17) {
    throw new DareuA918xReadError('FRAME_LENGTH', 'Native request requires report ID plus 16 bytes');
  }
  const result: number[] = [];
  for (let index = 0; index < 17; index++) {
    const byte: unknown = value[index];
    if (!Object.hasOwn(value, index) || !integer(byte, 255)) {
      throw new DareuA918xReadError('FRAME_BYTE', 'Dense byte values required');
    }
    result.push(byte);
  }
  return result;
}

function request(frame: number[]): DareuA918xReadRequest {
  return Object.freeze({ kind: 'offline-read-request', reportId: 8, command: 8,
    address: (frame[3] << 8) | frame[4], length: frame[5],
    nativeFrame: Object.freeze(frame), featurePayload: Object.freeze(frame.slice(1)) });
}

export function buildDareuA918xReadRequest(address: number, length: number): DareuA918xReadRequest {
  range(address, length);
  const frame = Array<number>(17).fill(0);
  frame[0] = 8;
  frame[1] = 8;
  frame[3] = address >>> 8;
  frame[4] = address & 255;
  frame[5] = length;
  frame[16] = (0x55 - frame.slice(0, 16).reduce((sum, byte) => sum + byte, 0)) & 255;
  return request(frame);
}

export function parseDareuA918xReadRequest(value: unknown): DareuA918xReadRequest {
  const frame = frameBytes(value);
  if (frame[0] !== 8) throw new DareuA918xReadError('REPORT', 'Only outgoing feature report 8 is supported');
  if (frame[1] !== 8) throw new DareuA918xReadError('COMMAND', 'Only the source-backed read command is supported');
  if ((frame.reduce((sum, byte) => sum + byte, 0) & 255) !== 0x55) {
    throw new DareuA918xReadError('CHECKSUM', 'Request checksum mismatch');
  }
  if (frame[2] !== 0 || frame.slice(6, 16).some(byte => byte !== 0)) {
    throw new DareuA918xReadError('VARIANT', 'Unexplained request data is rejected without normalizing it');
  }
  range((frame[3] << 8) | frame[4], frame[5]);
  return request(frame);
}

export function dareuA918xHardwareAdmission(): never {
  throw new DareuA918xReadError('NOT_ADMITTED', 'Model binding, firmware range, input integrity and response correlation remain unverified');
}
