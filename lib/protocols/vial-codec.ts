import { parseViaDefinition, VIA_REPORT_BYTES, type ViaDefinition } from './via-codec';

// vial-qmk dd43959ae5c08d8a28d38a1acf7b04e86b14a344, quantum/vial.{h,c}.
export const VIAL_PREFIX = 0xfe;
export const VIAL_SUPPORTED_VERSIONS = [0, 1, 2, 3, 4, 5, 6] as const;
export const VIAL_DEFINITION_MAX_BYTES = 64 * 1024;
export const VIAL_DEFINITION_MAX_JSON_BYTES = 1024 * 1024;

export const VIAL_COMMANDS = {
  keyboardId: 0x00,
  definitionSize: 0x01,
  definitionPage: 0x02,
  unlockStatus: 0x05
} as const;

export interface VialIdentity {
  protocolVersion: number;
  keyboardId: string;
}

export interface VialSecurity {
  unlocked: boolean;
  unlockInProgress: boolean;
  unlockKeys: { row: number; col: number }[];
}

export function encodeVialQuery(command: keyof typeof VIAL_COMMANDS, page = 0): Uint8Array {
  if (!Number.isInteger(page) || page < 0 || page > 0xffff) {
    throw new Error('Invalid Vial definition page.');
  }
  const report = new Uint8Array(VIA_REPORT_BYTES);
  report[0] = VIAL_PREFIX;
  report[1] = VIAL_COMMANDS[command];
  if (command === 'definitionPage') {
    report[2] = page & 0xff;
    report[3] = page >> 8;
  }
  return report;
}

export function decodeVialReply(data: DataView): Uint8Array {
  if (data.byteLength !== VIA_REPORT_BYTES) {
    throw new Error('Vial returned an unexpected report length.');
  }
  // Vial replaces the request with payload; there is no command or page echo.
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice();
}

function uint32LE(reply: Uint8Array): number {
  return new DataView(reply.buffer, reply.byteOffset, reply.byteLength).getUint32(0, true);
}

export function decodeVialIdentity(reply: Uint8Array): VialIdentity {
  const protocolVersion = uint32LE(reply);
  if (!(VIAL_SUPPORTED_VERSIONS as readonly number[]).includes(protocolVersion)) {
    throw new Error(
      `Vial protocol ${protocolVersion} has not been reviewed. Choose a supported Vial keyboard.`
    );
  }
  // Display the little-endian uint64 UID exactly, without Number precision loss.
  const keyboardId = Array.from(reply.slice(4, 12))
    .reverse()
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');
  return { protocolVersion, keyboardId };
}

export function decodeVialDefinitionSize(reply: Uint8Array): number {
  const size = uint32LE(reply);
  if (size < 24 || size > VIAL_DEFINITION_MAX_BYTES) {
    throw new Error('The Vial definition size is outside the supported bounds.');
  }
  return size;
}

export function decodeVialSecurity(reply: Uint8Array, matrix: ViaDefinition['matrix']): VialSecurity {
  if (reply[0] > 1 || reply[1] > 1) {
    throw new Error('Vial returned an invalid unlock status.');
  }
  const unlockKeys: VialSecurity['unlockKeys'] = [];
  let ended = false;
  for (let offset = 2; offset < VIA_REPORT_BYTES; offset += 2) {
    const row = reply[offset];
    const col = reply[offset + 1];
    if (row === 0xff && col === 0xff) {
      ended = true;
      continue;
    }
    if (
      ended ||
      row >= matrix.rows ||
      col >= matrix.cols ||
      unlockKeys.some(key => key.row === row && key.col === col)
    ) {
      throw new Error('Vial returned invalid physical unlock keys.');
    }
    unlockKeys.push({ row, col });
  }
  return { unlocked: reply[0] === 1, unlockInProgress: reply[1] === 1, unlockKeys };
}

export function parseVialDefinition(
  input: unknown,
  usb: { vendorId: number; productId: number }
): {
  definition: ViaDefinition;
  source: Record<string, unknown>;
} {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Vial did not provide a keyboard definition.');
  }
  const source = input as Record<string, unknown>;
  // The definition came from this device. USB IDs in Vial JSON are optional;
  // unlike a manually imported VIA file, they are not a device selector.
  const definition = parseViaDefinition({ ...source, vendorId: usb.vendorId, productId: usb.productId });
  if (
    !source.layouts ||
    typeof source.layouts !== 'object' ||
    Array.isArray(source.layouts) ||
    !Array.isArray((source.layouts as Record<string, unknown>).keymap)
  ) {
    throw new Error('The Vial definition has no physical key layout.');
  }
  return { definition, source: structuredClone(source) };
}

export function vialBootKeycode(protocolVersion: number): number {
  return protocolVersion >= 6 ? 0x7c00 : 0x5c00;
}
