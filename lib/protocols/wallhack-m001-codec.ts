// Terminal bundle 9e35366b...; see expansion-wallhack-r01.md.
export const WALLHACK_REGISTERED = false;
export const WALLHACK_CANDIDATE = Object.freeze({ vendorId: 0x3879, productId: 0x1110, usagePage: 0xff1c, usage: 0x92 });
export type WallhackCommand = 0xa1 | 0xa2 | 0xa3 | 0xa4 | 0xa5 | 0xa7 | 0xa8 | 0xac | 0xbc;
export type WallhackPatch = Partial<{
  dpi: number; polling: number; sleepMinutes: number; lod: number;
  rippleControl: boolean; motionSync: boolean; sleepEnabled: boolean;
  angle: number; gameMode: boolean; dynamicEnabled: boolean;
  dynamicMode: number; speedReporting: boolean;
}>;
export const WALLHACK_POLLING = Object.freeze([125, 250, 500, 1000, 1500, 2000, 2500, 3000, 3500, 4000, 4500, 5000, 5500, 6000, 6500, 7000, 7500, 8000]);
const commands = new Set<number>([0xa1, 0xa2, 0xa3, 0xa4, 0xa5, 0xa7, 0xa8, 0xac, 0xbc]);

function int(value: number, min: number, max: number, step = 1) {
  if (!Number.isInteger(value) || value < min || value > max || value % step !== 0) throw new Error('WALLHACK: value outside confirmed range');
  return value;
}

export function wallhackFrame(command: WallhackCommand, address = 0, length = 0, payload?: Uint8Array) {
  if (!commands.has(command)) throw new Error('WALLHACK: excluded command');
  int(address, 0, 65535); int(length, 0, 56);
  if (command === 0xac && (payload !== undefined || length < 1 || length > 24
    || !((address >= 16 && address + length <= 24) || (address >= 32 && address + length <= 544)))) {
    throw new Error('WALLHACK: macro read outside confirmed range');
  }
  if (payload && payload.length !== length) throw new Error('WALLHACK: payload length');
  const bytes = new Uint8Array(63);
  bytes.set([0, 0, command, length, address & 255, address >>> 8, 0]);
  if (payload) bytes.set(payload, 7);
  return bytes;
}

export function wallhackResponse(reportId: number, bytes: Uint8Array, request: Uint8Array) {
  if (reportId !== 4 || bytes.length < 7 || bytes.length > 63 || bytes[0] !== 0 || bytes[1] !== 0 || bytes[2] !== request[2]) {
    throw new Error('WALLHACK: unrelated or truncated response');
  }
  if (bytes[6] !== 0) throw new Error(`WALLHACK: device status ${bytes[6]}`);
  if ([0xa4, 0xa5, 0xa7, 0xa8, 0xac].includes(request[2])) {
    if (bytes[3] !== request[3] || bytes[4] !== request[4] || bytes[5] !== request[5] || bytes.length < 7 + bytes[3]) {
      throw new Error('WALLHACK: wrong address or length');
    }
  }
  return bytes.slice(7);
}

export function decodeWallhackIdentity(basic: Uint8Array, version: Uint8Array) {
  if (basic.length !== 30 || version.length !== 6 || basic[0] !== 0xaa || basic[1] !== 0x55) throw new Error('WALLHACK: invalid basic identity');
  const v = new DataView(basic.buffer, basic.byteOffset, basic.byteLength);
  const mouse = version[0] * 256 + version[1], receiver = version[2] * 256 + version[3], nxp = version[4] * 256 + version[5];
  return {
    sequence: v.getUint16(2, true), matrixSize: basic[5], macroSpaceBytes: basic[6] * 128,
    deviceType: basic[8], sensor: v.getUint16(9, true), vendorId: v.getUint16(21, true), productId: v.getUint16(23, true),
    mouse, receiver, nxp,
    writeLayoutEligible: mouse === 57 && receiver === 40 && nxp === 53,
  };
}

export function decodeWallhackSettings(dpi: Uint8Array, settings: Uint8Array) {
  if (dpi.length !== 9 || settings.length !== 16) throw new Error('WALLHACK: incomplete settings');
  return {
    dpi: dpi[2] + dpi[3] * 256, polling: WALLHACK_POLLING[settings[0]] ?? null,
    sleepSeconds: settings[1] + settings[2] * 256, lod: settings[6] <= 2 ? settings[6] : null,
    rippleControl: !!settings[8], motionSync: !!settings[9], sleepEnabled: settings[10] === 0,
    angle: settings[11] <= 60 ? settings[11] - 30 : null, gameMode: !!settings[12],
    dynamicEnabled: !!settings[13], dynamicMode: settings[14] <= 3 ? settings[14] : null,
    speedReporting: !!settings[15],
  };
}

export function patchWallhackSettings(dpi: Uint8Array, settings: Uint8Array, patch: WallhackPatch) {
  decodeWallhackSettings(dpi, settings);
  const nextDpi = dpi.slice(), nextSettings = settings.slice();
  const writes: { address: number; bytes: Uint8Array }[] = [];
  const put = (offset: number, bytes: number[]) => {
    nextSettings.set(bytes, offset - 104);
    writes.push({ address: offset, bytes: Uint8Array.from(bytes) });
  };
  for (const [key, value] of Object.entries(patch)) {
    switch (key) {
      case 'dpi': {
        const n = int(value as number, 100, 30000, 50);
        nextDpi[2] = n & 255; nextDpi[3] = n >>> 8;
        writes.push({ address: 77, bytes: nextDpi.slice() }); break;
      }
      case 'polling': {
        const index = WALLHACK_POLLING.indexOf(value as number);
        if (index < 0) throw new Error('WALLHACK: polling rate');
        put(104, [index]); break;
      }
      case 'sleepMinutes': { const n = int(value as number, 1, 30) * 60; put(105, [n & 255, n >>> 8]); break; }
      case 'lod': put(110, [int(value as number, 0, 2)]); break;
      case 'angle': put(115, [int(value as number, -30, 30) + 30]); break;
      case 'dynamicMode': put(118, [int(value as number, 0, 3)]); break;
      case 'rippleControl': case 'motionSync': case 'sleepEnabled': case 'gameMode': case 'dynamicEnabled': case 'speedReporting': {
        if (typeof value !== 'boolean') throw new Error('WALLHACK: expected boolean');
        const offset = { rippleControl: 112, motionSync: 113, sleepEnabled: 114, gameMode: 116, dynamicEnabled: 117, speedReporting: 119 }[key];
        put(offset, [Number(key === 'sleepEnabled' ? !value : value)]); break;
      }
      default: throw new Error(`WALLHACK: unconfirmed field ${key}`);
    }
  }
  return { dpi: nextDpi, settings: nextSettings, writes };
}

export type WallhackButton = { kind: 'mouse'; button: 'left' | 'right' | 'middle' | 'back' | 'forward' }
  | { kind: 'key'; modifiers: number; usage: number } | { kind: 'disabled' };

export function patchWallhackButton(current: Uint8Array, slot: number, binding: WallhackButton) {
  if (current.length !== 24) throw new Error('WALLHACK: incomplete button matrix');
  int(slot, 0, 4);
  const next = current.slice(); let bytes: number[];
  if (binding.kind === 'mouse') {
    const bit = { left: 1, right: 2, middle: 4, back: 8, forward: 16 }[binding.button];
    if (typeof bit !== 'number') throw new Error('WALLHACK: mouse button');
    bytes = [16, bit, 0];
  } else if (binding.kind === 'key') {
    bytes = [32, int(binding.modifiers, 0, 255), int(binding.usage, 1, 255)];
  } else if (binding.kind === 'disabled') bytes = [0, 0, 0];
  else throw new Error('WALLHACK: unsupported binding');
  next.set(bytes, slot * 3);
  let hasLeft = false;
  for (let i = 0; i < 5; i++) {
    const type = next[i * 3];
    if ((type === 16 || type === 1) && next[i * 3 + 1] === 1 && next[i * 3 + 2] === 0) hasLeft = true;
  }
  if (!hasLeft) throw new Error('WALLHACK: keep a primary click');
  return { keys: next, payload: Uint8Array.from(bytes), address: slot * 3 };
}

export function encodeWallhackCustomCurve(points: readonly { speed: number; gain: number }[]) {
  if (points.length !== 5) throw new Error('WALLHACK: curve requires five points');
  const bytes = new Uint8Array(20), v = new DataView(bytes.buffer); let previous = -1;
  points.forEach((point, i) => {
    int(point.speed, 0, 280);
    const gain = Math.round(point.gain * 100);
    if (point.speed <= previous || !Number.isFinite(point.gain) || Math.abs(point.gain * 100 - gain) > 1e-6) throw new Error('WALLHACK: invalid curve');
    int(gain, 10, 600); previous = point.speed;
    v.setUint16(i * 4, point.speed, true); v.setUint16(i * 4 + 2, gain, true);
  });
  return bytes;
}

export function decodeWallhackCustomCurve(bytes: Uint8Array) {
  if (bytes.length !== 20) throw new Error('WALLHACK: incomplete custom curve');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const points = Array.from({ length: 5 }, (_, i) => ({ speed: v.getUint16(i * 4, true), gain: v.getUint16(i * 4 + 2, true) / 100 }));
  encodeWallhackCustomCurve(points);
  return points;
}
