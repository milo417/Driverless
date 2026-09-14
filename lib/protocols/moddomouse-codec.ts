// Pinned moddoHUB sources and scope: expansion-moddomouse-r01.md.
export const MODDOMOUSE_REGISTERED = false;
export type ModdoBytes = Uint8Array | DataView;
export type ModdoConfig = {
  polling: number; lift: number; dpiX: number; dpiY: number;
  invertX: boolean; invertY: boolean; swapXY: boolean;
  angle: number; deepSleepTimeout: number;
};
export type ModdoConfigPatch = Partial<ModdoConfig>;

export function moddoBytes(value: ModdoBytes): Uint8Array {
  return new Uint8Array(value.buffer, value.byteOffset, value.byteLength).slice();
}

export function moddoFeature(value: ModdoBytes, id: number, size?: number): Uint8Array {
  const bytes = moddoBytes(value);
  if (bytes[0] !== id || (size !== undefined && bytes.length !== size + 1)) {
    throw new Error(`moddoMOUSE: invalid report ${id}`);
  }
  return bytes.slice(1);
}

function integer(value: number, min: number, max: number, step = 1): number {
  if (!Number.isInteger(value) || value < min || value > max || value % step !== 0) {
    throw new Error('moddoMOUSE: value outside confirmed range');
  }
  return value;
}

function view(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

export function decodeModdoConfig(bytes: Uint8Array): ModdoConfig {
  if (bytes.length !== 11) throw new Error('moddoMOUSE: unknown config layout');
  const v = view(bytes);
  return {
    polling: v.getUint16(0, true), lift: bytes[2], dpiX: v.getUint16(3, true),
    dpiY: v.getUint16(5, true), invertX: !!(bytes[7] & 1),
    invertY: !!(bytes[7] & 2), swapXY: !!(bytes[7] & 4),
    angle: v.getInt16(8, true), deepSleepTimeout: bytes[10],
  };
}

export function patchModdoConfig(current: Uint8Array, patch: ModdoConfigPatch): Uint8Array {
  decodeModdoConfig(current);
  const next = current.slice(), v = view(next);
  for (const [key, value] of Object.entries(patch)) {
    switch (key) {
      case 'polling':
        if (![125, 250, 500, 1000].includes(value as number)) throw new Error('moddoMOUSE: polling rate');
        v.setUint16(0, value as number, true); break;
      case 'lift':
        next[2] = integer(value as number, 1, 2); break;
      case 'dpiX': case 'dpiY':
        v.setUint16(key === 'dpiX' ? 3 : 5, integer(value as number, 50, 26000, 50), true); break;
      case 'invertX': case 'invertY': case 'swapXY': {
        if (typeof value !== 'boolean') throw new Error('moddoMOUSE: expected boolean');
        const mask = { invertX: 1, invertY: 2, swapXY: 4 }[key];
        next[7] = value ? next[7] | mask : next[7] & ~mask; break;
      }
      case 'angle': v.setInt16(8, integer(value as number, -30, 30), true); break;
      case 'deepSleepTimeout': next[10] = integer(value as number, 0, 255); break;
      default: throw new Error(`moddoMOUSE: unconfirmed field ${key}`);
    }
  }
  return next;
}

export function decodeModdoIdentity(bytes: Uint8Array) {
  if (bytes.length < 16) throw new Error('moddoMOUSE: truncated identity');
  const v = view(bytes), rxVersion = Array.from(bytes.slice(0, 4));
  const mouseVersion = Array.from(bytes.slice(4, 8));
  const rxProduct = v.getUint32(8, true), mouseProduct = v.getUint32(12, true);
  const mousePresent = mouseVersion.some(Boolean), receiverPresent = rxVersion.some(Boolean);
  return {
    rxVersion, mouseVersion, rxProduct, mouseProduct,
    rxProductCode: rxProduct >>> 16, mouseProductCode: mouseProduct >>> 16,
    rxBoard: [(rxProduct >>> 8) & 255, rxProduct & 255],
    mouseBoard: [(mouseProduct >>> 8) & 255, mouseProduct & 255],
    pairId: bytes.length >= 22 ? v.getUint32(18, false) : null,
    minimumBoardMinor: bytes.length >= 18 ? [bytes[16], bytes[17]] : null,
    mousePresent, receiverPresent,
    connection: receiverPresent ? 'receiver' as const : 'direct-usb-candidate' as const,
    writeLayoutEligible: bytes.length === 23 && mousePresent && (mouseProduct >>> 16) === 0xa001
      && (!receiverPresent || (rxProduct >>> 16) === 0xa002)
      && mouseVersion[0] === 1 && (!receiverPresent || rxVersion[0] === 1),
  };
}

export function patchModdoExpansion(current: Uint8Array, board: 'front' | 'back', slot: number,
  modifiers: number, usage: number): Uint8Array {
  if (current.length !== 128 || !['front', 'back'].includes(board)) throw new Error('moddoMOUSE: expansion layout');
  integer(slot, 0, 31); integer(modifiers, 0, 255); integer(usage, 0, 255);
  const next = current.slice(), offset = (board === 'back' ? 64 : 0) + slot * 2;
  next[offset] = modifiers; next[offset + 1] = usage;
  return next;
}

export type ModdoClickBinding = { kind: 'mouse'; button: 'primary' | 'secondary' | 'middle' | 'backward' | 'forward' }
  | { kind: 'key'; modifiers: number; usage: number };

export function patchModdoClick(current: Uint8Array, slot: number, binding: ModdoClickBinding): Uint8Array {
  if (current.length !== 15) throw new Error('moddoMOUSE: clickmap layout');
  integer(slot, 0, 4);
  const next = current.slice();
  if (binding.kind === 'mouse') {
    const index = ['primary', 'secondary', 'middle', 'backward', 'forward'].indexOf(binding.button);
    if (index < 0) throw new Error('moddoMOUSE: unknown button');
    next[slot] = index; next[5 + slot * 2] = 0; next[6 + slot * 2] = 0;
  } else if (binding.kind === 'key') {
    next[slot] = 5; next[5 + slot * 2] = integer(binding.modifiers, 0, 255);
    next[6 + slot * 2] = integer(binding.usage, 1, 255);
  } else throw new Error('moddoMOUSE: unsupported binding');
  if (!next.slice(0, 5).includes(0)) throw new Error('moddoMOUSE: keep a primary click');
  return next;
}

export function decodeModdoBattery(bytes: Uint8Array) {
  if (bytes.length !== 4) throw new Error('moddoMOUSE: battery layout');
  return { capacityRaw: bytes[0], capacityModeRaw: bytes[1], statusRaw: bytes[2], chargerRaw: bytes[3] };
}
