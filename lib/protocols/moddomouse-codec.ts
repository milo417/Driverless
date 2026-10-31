// Pinned moddoHUB sources and scope: expansion-moddomouse-r01.md.
export const MODDOMOUSE_REGISTERED = false;
// Original moddoHUB constants.js assigns these HID Keyboard/Keypad usages.
// Deliberately omit system/consumer, F13+, language, and unknown fallback codes.
const moddoKey = (usage: number, en: string, zh = en) => ({ usage, label: { zh, en } });
export const MODDO_KEYBOARD_USAGES = Object.freeze([
  ...Array.from({ length: 26 }, (_, index) => moddoKey(0x04 + index, String.fromCharCode(65 + index))),
  ...Array.from({ length: 10 }, (_, index) => moddoKey(0x1e + index, String((index + 1) % 10))),
  ...([
    [0x28, 'Enter'], [0x29, 'Escape'], [0x2a, 'Backspace'], [0x2b, 'Tab'], [0x2c, 'Space'],
    [0x2d, '-'], [0x2e, '='], [0x2f, '['], [0x30, ']'], [0x31, '\\'], [0x32, 'Intl #'],
    [0x33, ';'], [0x34, "'"], [0x35, '`'], [0x36, ','], [0x37, '.'], [0x38, '/'], [0x39, 'Caps Lock'],
  ] as const).map(([usage, label]) => moddoKey(usage, label)),
  ...Array.from({ length: 12 }, (_, index) => moddoKey(0x3a + index, `F${index + 1}`)),
  ...([
    [0x49, 'Insert'], [0x4a, 'Home'], [0x4b, 'Page Up'], [0x4c, 'Delete'], [0x4d, 'End'], [0x4e, 'Page Down'],
    [0x4f, 'Right Arrow'], [0x50, 'Left Arrow'], [0x51, 'Down Arrow'], [0x52, 'Up Arrow'], [0x53, 'Num Lock'],
    [0x54, 'Numpad /'], [0x55, 'Numpad *'], [0x56, 'Numpad -'], [0x57, 'Numpad +'], [0x58, 'Numpad Enter'],
    [0x59, 'Numpad 1'], [0x5a, 'Numpad 2'], [0x5b, 'Numpad 3'], [0x5c, 'Numpad 4'], [0x5d, 'Numpad 5'],
    [0x5e, 'Numpad 6'], [0x5f, 'Numpad 7'], [0x60, 'Numpad 8'], [0x61, 'Numpad 9'], [0x62, 'Numpad 0'],
    [0x63, 'Numpad .'],
  ] as const).map(([usage, label]) => moddoKey(usage, label)),
]);
const MODDO_KEYBOARD_USAGE_SET = new Set(MODDO_KEYBOARD_USAGES.map(key => key.usage));
export const MODDO_KEYBOARD_ACTION_ID = 'keyboard.combo';
export const MODDO_MOUSE_ACTIONS = Object.freeze([
  { id: 'primary', label: { zh: '主键', en: 'Primary click' } },
  { id: 'secondary', label: { zh: '副键', en: 'Secondary click' } },
  { id: 'middle', label: { zh: '中键', en: 'Middle click' } },
  { id: 'backward', label: { zh: '后退', en: 'Backward' } },
  { id: 'forward', label: { zh: '前进', en: 'Forward' } },
]);
export const MODDO_BUTTON_LABELS = Object.freeze([
  { zh: '主键', en: 'Primary button' }, { zh: '副键', en: 'Secondary button' },
  { zh: '中键', en: 'Middle button' }, { zh: '后退侧键', en: 'Backward button' },
  { zh: '前进侧键', en: 'Forward button' },
]);
export const isModdoKeyboardUsage = (usage: number): boolean => Number.isInteger(usage) && MODDO_KEYBOARD_USAGE_SET.has(usage);
export type ModdoClickRecord = { kind: 'mouse'; actionId: string } | { kind: 'keyboard'; usage: number; modifiers: number } | { kind: 'raw'; bytes: [number, number, number] };
export function decodeModdoClickRecords(current: Uint8Array): ModdoClickRecord[] {
  if (!(current instanceof Uint8Array) || current.length !== 15) throw new Error('moddoMOUSE: clickmap layout');
  return Array.from({ length: 5 }, (_, slot) => {
    const option = current[slot], modifiers = current[5 + slot * 2], usage = current[6 + slot * 2];
    if (option < 5 && modifiers === 0 && usage === 0) return { kind: 'mouse', actionId: MODDO_MOUSE_ACTIONS[option].id };
    if (option === 5 && isModdoKeyboardUsage(usage)) return { kind: 'keyboard', usage, modifiers };
    return { kind: 'raw', bytes: [option, modifiers, usage] };
  });
}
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

/** Source-qualified three-byte edit; unknown current rows remain opaque. */
export function patchModdoCanonicalClick(current: Uint8Array, slot: number, binding: ModdoClickBinding): Uint8Array {
  integer(slot, 0, 4);
  const record = decodeModdoClickRecords(current)[slot];
  if (record.kind === 'raw') throw new Error('moddoMOUSE: unreviewed current button row');
  const kind = binding?.kind;
  if (kind === 'mouse') {
    const button = binding.button;
    if (!MODDO_MOUSE_ACTIONS.some(action => action.id === button)) throw new Error('moddoMOUSE: unknown mouse action');
    if (record.kind === 'mouse' && record.actionId === button) return current.slice();
    return patchModdoClick(current, slot, { kind: 'mouse', button });
  }
  if (kind === 'key') {
    const modifiers = binding.modifiers, usage = binding.usage;
    if (!Number.isInteger(modifiers) || modifiers < 0 || modifiers > 255 || !isModdoKeyboardUsage(usage))
      throw new Error('moddoMOUSE: unsupported keyboard binding');
    if (record.kind === 'keyboard' && record.modifiers === modifiers && record.usage === usage) return current.slice();
    return patchModdoClick(current, slot, { kind: 'key', modifiers, usage });
  }
  throw new Error('moddoMOUSE: unsupported button binding');
}

export function decodeModdoBattery(bytes: Uint8Array) {
  if (bytes.length !== 4) throw new Error('moddoMOUSE: battery layout');
  return { capacityRaw: bytes[0], capacityModeRaw: bytes[1], statusRaw: bytes[2], chargerRaw: bytes[3] };
}
