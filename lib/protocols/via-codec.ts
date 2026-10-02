export const VIA_USAGE_PAGE = 0xff60;
export const VIA_USAGE = 0x61;
export const VIA_REPORT_ID = 0;
export const VIA_REPORT_BYTES = 32;
export const VIA_SUPPORTED_VERSIONS = [9, 10, 11, 12, 13] as const;

export const VIA_COMMANDS = {
  protocolVersion: 0x01,
  getKeycode: 0x04,
  setKeycode: 0x05,
  layerCount: 0x11
} as const;

export interface ViaDefinition {
  name: string;
  vendorId: number;
  productId: number;
  matrix: { rows: number; cols: number };
}

function integer(value: unknown, min: number, max: number, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new Error(`Invalid VIA ${label}.`);
  }
  return value;
}

function usbId(value: unknown, label: string): number {
  const parsed =
    typeof value === 'string' && /^0x[0-9a-f]{1,4}$/i.test(value)
      ? Number.parseInt(value.slice(2), 16)
      : value;
  return integer(parsed, 0, 0xffff, label);
}

export function parseViaDefinition(input: unknown): ViaDefinition {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('A VIA keyboard definition is required.');
  }
  const value = input as Record<string, unknown>;
  if (typeof value.name !== 'string' || !value.name.trim() || value.name.length > 120) {
    throw new Error('The VIA definition needs a short keyboard name.');
  }
  if (!value.matrix || typeof value.matrix !== 'object' || Array.isArray(value.matrix)) {
    throw new Error('The VIA definition needs matrix rows and columns.');
  }
  const matrix = value.matrix as Record<string, unknown>;
  const rows = integer(matrix.rows, 1, 32, 'matrix rows');
  const cols = integer(matrix.cols, 1, 32, 'matrix columns');
  if (rows * cols > 256) {
    throw new Error('This VIA editor supports up to 256 matrix positions.');
  }
  return {
    name: value.name.trim(),
    vendorId: usbId(value.vendorId, 'vendor ID'),
    productId: usbId(value.productId, 'product ID'),
    matrix: { rows, cols }
  };
}

export function encodeViaQuery(command: 'protocolVersion' | 'layerCount'): Uint8Array {
  const report = new Uint8Array(VIA_REPORT_BYTES);
  report[0] = VIA_COMMANDS[command];
  return report;
}

export function encodeViaKeycode(layer: number, row: number, col: number, keycode?: number): Uint8Array {
  const report = new Uint8Array(VIA_REPORT_BYTES);
  report[0] = keycode === undefined ? VIA_COMMANDS.getKeycode : VIA_COMMANDS.setKeycode;
  report[1] = integer(layer, 0, 255, 'layer');
  report[2] = integer(row, 0, 255, 'row');
  report[3] = integer(col, 0, 255, 'column');
  if (keycode !== undefined) {
    integer(keycode, 0, 0xffff, 'keycode');
    report[4] = keycode >> 8;
    report[5] = keycode & 0xff;
  }
  return report;
}

export function decodeViaReply(data: DataView, request: Uint8Array): Uint8Array {
  if (data.byteLength !== VIA_REPORT_BYTES) {
    throw new Error('VIA returned an unexpected report length.');
  }
  const reply = new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice();
  if (reply[0] === 0xff) {
    throw new Error('The keyboard did not handle this VIA command.');
  }
  const echoLength =
    request[0] === VIA_COMMANDS.setKeycode ? 6 : request[0] === VIA_COMMANDS.getKeycode ? 4 : 1;
  for (let index = 0; index < echoLength; index++) {
    if (reply[index] !== request[index]) {
      throw new Error('VIA replied to a different command or key position.');
    }
  }
  return reply;
}

export function decodeViaVersion(reply: Uint8Array): number {
  const version = (reply[1] << 8) | reply[2];
  if (!(VIA_SUPPORTED_VERSIONS as readonly number[]).includes(version)) {
    throw new Error(`VIA protocol ${version} has not been reviewed. Reconnect with supported firmware.`);
  }
  return version;
}

export function decodeViaLayerCount(reply: Uint8Array): number {
  return integer(reply[1], 1, 16, 'layer count');
}

export function decodeViaKeycode(reply: Uint8Array): number {
  return (reply[4] << 8) | reply[5];
}
