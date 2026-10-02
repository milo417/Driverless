import { PwnageReadUnavailable } from './pwnage-codec';

export type PwnageDpiRead = 'table' | 'active' | 'colors' | 'maximum';
export interface PwnageDpiSnapshot {
  stages: { x: number; y: number }[];
  active: number;
  colors: { r: number; g: number; b: number }[];
  maximum?: number;
}
export type PwnageDpiChange =
  | { kind: 'value'; stage: number; value: number }
  | { kind: 'table'; stages: { x: number; y: number }[] }
  | { kind: 'active'; stage: number }
  | { kind: 'color'; stage: number; color: { r: number; g: number; b: number } };
const spec = {
  table: [26, 1, 0x81],
  active: [2, 1, 0x82],
  colors: [19, 2, 0x81],
  maximum: [2, 1, 0x8c]
} as const;
function frame(size: number, group: number, command: number, profile?: number): Uint8Array<ArrayBuffer> {
  if (
    ((command & 0x80) === 0 && profile === undefined) ||
    (profile !== undefined && (!Number.isInteger(profile) || profile < 0 || profile > 254))
  )
    throw new Error('Invalid Pwnage DPI profile.');
  const bytes = new Uint8Array(64);
  bytes.set([0, 0, 2, size, group, command]);
  if (profile !== undefined) bytes[6] = profile + 1;
  return bytes;
}
export function encodePwnageDpiRead(kind: PwnageDpiRead, profile?: number): Uint8Array<ArrayBuffer> {
  if (!Object.hasOwn(spec, kind) || (kind !== 'maximum' && profile === undefined))
    throw new Error('Invalid Pwnage DPI query.');
  const [size, group, command] = spec[kind],
    bytes = frame(size, group, command, kind === 'maximum' ? undefined : profile);
  if (kind === 'table') bytes[7] = 6;
  return bytes;
}
export function decodePwnageDpiReply(view: DataView, request: Uint8Array): Uint8Array<ArrayBuffer> {
  if (!(view instanceof DataView) || view.byteLength !== 64 || request.length !== 64)
    throw new PwnageReadUnavailable('Invalid Pwnage DPI report length.');
  const bytes = Uint8Array.from(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
  if (
    bytes[0] !== 0xa1 ||
    bytes[2] !== 2 ||
    bytes[4] !== request[4] ||
    bytes[5] !== request[5] ||
    bytes[3] > 26
  )
    throw new PwnageReadUnavailable('Pwnage DPI reply did not match the command.');
  if (request[6] && bytes[6] !== request[6])
    throw new PwnageReadUnavailable('Pwnage DPI reply targets a different profile.');
  if (request[5] & 0x80) {
    const size = bytes[3],
      table = request[4] === 1 && request[5] === 0x81,
      colors = request[4] === 2 && request[5] === 0x81;
    if (
      table
        ? size < 6 || (size - 2) % 4 !== 0
        : colors
          ? size < 4 || size > 19 || (size - 1) % 3 !== 0
          : size !== 2
    )
      throw new PwnageReadUnavailable('Invalid Pwnage DPI payload size.');
  }
  return bytes;
}
export function decodePwnageDpiTable(bytes: Uint8Array): { x: number; y: number }[] {
  const count = (bytes[3] - 2) / 4;
  if (bytes.length !== 64 || !Number.isInteger(count) || count < 1 || count > 6)
    throw new PwnageReadUnavailable('Invalid Pwnage DPI table size.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return Array.from({ length: count }, (_, i) => ({
    x: view.getUint16(8 + 4 * i),
    y: view.getUint16(10 + 4 * i)
  }));
}
export function decodePwnageDpiColors(bytes: Uint8Array): { r: number; g: number; b: number }[] {
  const count = (bytes[3] - 1) / 3;
  if (bytes.length !== 64 || !Number.isInteger(count) || count < 1 || count > 6)
    throw new PwnageReadUnavailable('Invalid Pwnage DPI color size.');
  return Array.from({ length: count }, (_, i) => ({
    r: bytes[7 + 3 * i],
    g: bytes[8 + 3 * i],
    b: bytes[9 + 3 * i]
  }));
}
export function decodePwnageDpiActive(bytes: Uint8Array): number {
  if (bytes.length !== 64 || bytes[3] !== 2 || bytes[7] < 1 || bytes[7] > 6)
    throw new PwnageReadUnavailable('Invalid Pwnage active DPI stage.');
  return bytes[7] - 1;
}
export function decodePwnageDpiMaximum(bytes: Uint8Array): number {
  if (bytes.length !== 64 || bytes[3] !== 2)
    throw new PwnageReadUnavailable('Invalid Pwnage maximum DPI reply.');
  const value = bytes[6] | (bytes[7] << 8);
  if (value < 50) throw new PwnageReadUnavailable('Pwnage maximum DPI is unavailable.');
  return value;
}
export function validPwnageDpiSnapshot(state: PwnageDpiSnapshot): boolean {
  return (
    !!state &&
    Array.isArray(state.stages) &&
    Array.isArray(state.colors) &&
    state.stages.length >= 1 &&
    state.stages.length <= 6 &&
    Number.isInteger(state.active) &&
    state.active >= 0 &&
    state.active < state.stages.length &&
    state.colors.length >= state.stages.length &&
    state.colors.length <= 6 &&
    Array.from(state.stages).every(
      s => !!s && [s.x, s.y].every(v => Number.isInteger(v) && v >= 50 && v <= 65535)
    ) &&
    Array.from(state.colors).every(
      c => !!c && [c.r, c.g, c.b].every(v => Number.isInteger(v) && v >= 0 && v <= 255)
    )
  );
}
export function samePwnageDpi(a: PwnageDpiSnapshot, b: PwnageDpiSnapshot): boolean {
  return (
    a.active === b.active &&
    a.stages.length === b.stages.length &&
    a.stages.every((s, i) => s.x === b.stages[i].x && s.y === b.stages[i].y) &&
    a.colors.length === b.colors.length &&
    a.colors.every((c, i) => c.r === b.colors[i].r && c.g === b.colors[i].g && c.b === b.colors[i].b) &&
    (a.maximum === undefined || b.maximum === undefined || a.maximum === b.maximum)
  );
}
export function encodePwnageDpiTable(
  profile: number,
  stages: { x: number; y: number }[],
  maximum: number
): Uint8Array<ArrayBuffer> {
  if (
    !Number.isInteger(maximum) ||
    maximum < 50 ||
    maximum > 65535 ||
    !Array.isArray(stages) ||
    !stages.length ||
    stages.length > 6 ||
    Array.from(stages).some(
      s =>
        !s ||
        Object.keys(s).length !== 2 ||
        !Object.hasOwn(s, 'x') ||
        !Object.hasOwn(s, 'y') ||
        ![s.x, s.y].every(v => Number.isInteger(v) && v >= 50 && v <= maximum)
    )
  )
    throw new Error('Invalid Pwnage DPI table.');
  const bytes = frame(2 + 4 * stages.length, 1, 1, profile),
    view = new DataView(bytes.buffer);
  bytes[7] = stages.length;
  stages.forEach((s, i) => {
    view.setUint16(8 + 4 * i, s.x);
    view.setUint16(10 + 4 * i, s.y);
  });
  return bytes;
}
export function encodePwnageDpiActive(
  profile: number,
  active: number,
  count: number
): Uint8Array<ArrayBuffer> {
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    count > 6 ||
    !Number.isInteger(active) ||
    active < 0 ||
    active >= count
  )
    throw new Error('Invalid Pwnage DPI stage selection.');
  const bytes = frame(2, 1, 2, profile);
  bytes[7] = active + 1;
  return bytes;
}
export function encodePwnageDpiColors(
  profile: number,
  colors: { r: number; g: number; b: number }[]
): Uint8Array<ArrayBuffer> {
  if (
    !Array.isArray(colors) ||
    !colors.length ||
    colors.length > 6 ||
    Array.from(colors).some(
      c =>
        !c ||
        Object.keys(c).length !== 3 ||
        !['r', 'g', 'b'].every(k => Object.hasOwn(c, k)) ||
        ![c.r, c.g, c.b].every(v => Number.isInteger(v) && v >= 0 && v <= 255)
    )
  )
    throw new Error('Invalid Pwnage DPI colors.');
  const bytes = frame(1 + 3 * colors.length, 2, 1, profile);
  colors.forEach((c, i) => bytes.set([c.r, c.g, c.b], 7 + 3 * i));
  return bytes;
}
export function planPwnageDpi(
  profile: number,
  before: PwnageDpiSnapshot,
  change: PwnageDpiChange
): { expected: PwnageDpiSnapshot; packets: Uint8Array<ArrayBuffer>[] } {
  if (!validPwnageDpiSnapshot(before)) throw new Error('Read the complete Pwnage DPI configuration first.');
  const expected = structuredClone(before);
  let packets: Uint8Array<ArrayBuffer>[];
  if (change.kind === 'value' || change.kind === 'table') {
    if (before.maximum === undefined) throw new Error('Read the Pwnage DPI range before editing values.');
    if (change.kind === 'value') {
      if (!Number.isInteger(change.stage) || change.stage < 1 || change.stage > expected.stages.length)
        throw new Error('Select an existing Pwnage DPI stage.');
      expected.stages[change.stage - 1] = { x: change.value, y: change.value };
    } else {
      if (!Array.isArray(change.stages) || change.stages.length !== before.stages.length)
        throw new Error('Keep the current Pwnage DPI stage count.');
      expected.stages = structuredClone(change.stages);
    }
    packets = [
      encodePwnageDpiTable(profile, expected.stages, before.maximum),
      encodePwnageDpiActive(profile, expected.active, expected.stages.length),
      encodePwnageDpiColors(profile, expected.colors)
    ];
  } else if (change.kind === 'active') {
    expected.active = change.stage - 1;
    packets = [encodePwnageDpiActive(profile, expected.active, expected.stages.length)];
  } else if (change.kind === 'color') {
    if (!Number.isInteger(change.stage) || change.stage < 1 || change.stage > expected.stages.length)
      throw new Error('Select an existing Pwnage DPI color.');
    expected.colors[change.stage - 1] = structuredClone(change.color);
    packets = [encodePwnageDpiColors(profile, expected.colors)];
  } else throw new Error('Unknown Pwnage DPI edit.');
  return { expected, packets: samePwnageDpi(before, expected) ? [] : packets };
}
