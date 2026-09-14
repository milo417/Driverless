import { decodeWallhackIdentity } from './wallhack-m001-codec.ts';

export const WALLHACK_MACRO_LAYOUT = Object.freeze({
  indexAddress: 16, indexBytes: 8, slots: 4, arenaAddress: 32, arenaEnd: 544,
  maxActions: 30, headerBytes: 4, actionBytes: 4, chunkBytes: 24,
});
export type WallhackMacroEvent =
  | { type: 'keyDown' | 'keyUp'; usage: number }
  | { type: 'buttonDown' | 'buttonUp'; button: 'left' | 'right' | 'middle' | 'back' | 'forward' }
  | { type: 'wheel' | 'wheelReset'; direction: 'up' | 'down' }
  | { type: 'move'; axis: 'x' | 'y'; delta: number };
export type WallhackMacroStep = { readonly delayMs: number; readonly event: Readonly<WallhackMacroEvent> };
type Bytes = Uint8Array | readonly number[];
export type WallhackMacroInput = {
  basic: Bytes; version: Bytes; profile: Bytes; keys: Bytes; index: Bytes; arena: Bytes;
};
type RawImage = { readonly [K in keyof WallhackMacroInput]: readonly number[] };
export type WallhackMacroIssue = Readonly<{ code: string; slot?: number; keySlot?: number }>;
export type WallhackMacroSlot = Readonly<{
  slot: number; pointer: number; kind: 'empty' | 'known' | 'opaque'; length: number;
  aliases: readonly number[]; steps: readonly WallhackMacroStep[] | null; problem: string | null;
}>;
export type WallhackMacroImage = Readonly<{
  raw: RawImage;
  identity: Readonly<ReturnType<typeof decodeWallhackIdentity>>;
  slots: readonly WallhackMacroSlot[];
  references: readonly Readonly<{ keySlot: number; macroSlot: number }>[];
  issues: readonly WallhackMacroIssue[];
  semanticStatus: 'decoded' | 'opaque';
  capacity: Readonly<{ reportedBytes: number; capturedArenaBytes: number; allocatedBytes: number; unclassifiedBytes: number; provenFreeBytes: 0 }>;
  macroWritesEnabled: false;
}>;
const images = new WeakSet<object>();
const buttonBits = { left: 1, right: 2, middle: 4, back: 8, forward: 16 } as const;
const sameBytes = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((v, i) => v === b[i]);
const word = (b: readonly number[], offset: number) => b[offset] + b[offset + 1] * 256;

function integer(n: number, min: number, max: number) {
  if (!Number.isInteger(n) || n < min || n > max) throw new Error('WALLHACK macro: value outside confirmed range');
  return n;
}
function copyBytes(bytes: Bytes, length?: number): readonly number[] {
  if (!(bytes instanceof Uint8Array) && !Array.isArray(bytes)) throw new Error('WALLHACK macro: byte array required');
  const copy = Array.from(bytes);
  if (length !== undefined && copy.length !== length) throw new Error('WALLHACK macro: incomplete image');
  for (const byte of copy) integer(byte, 0, 255);
  return Object.freeze(copy);
}
function requireImage(image: WallhackMacroImage) {
  if (!images.has(image)) throw new Error('WALLHACK macro: validated immutable image required');
}

export function encodeWallhackMacro(steps: readonly WallhackMacroStep[]): Uint8Array {
  if (!Array.isArray(steps)) throw new Error('WALLHACK macro: action array required');
  integer(steps.length, 0, 30);
  const bytes = new Uint8Array(4 + steps.length * 4);
  bytes[0] = steps.length;
  for (let index = 0; index < steps.length; index++) {
    const step: WallhackMacroStep = steps[index];
    if (!step) throw new Error('WALLHACK macro: missing action');
    const delay = integer(step.delayMs, 0, 65535), offset = 4 + index * 4, event = step.event;
    bytes[offset] = delay & 255; bytes[offset + 1] = delay >>> 8;
    let type: number, code: number;
    switch (event?.type) {
      case 'keyDown': case 'keyUp': {
        const usage = integer(event.usage, 1, 255), modifier = usage >= 224 && usage <= 231;
        type = (modifier ? 9 : 10) | (event.type === 'keyDown' ? 128 : 0);
        code = modifier ? 1 << (usage - 224) : usage;
        break;
      }
      case 'buttonDown': case 'buttonUp':
        type = 1 | (event.type === 'buttonDown' ? 128 : 0);
        if (!Object.hasOwn(buttonBits, event.button)) throw new Error('WALLHACK macro: unknown button');
        code = buttonBits[event.button];
        break;
      case 'wheel': case 'wheelReset':
        if (event.direction !== 'up' && event.direction !== 'down') throw new Error('WALLHACK macro: unknown wheel direction');
        type = 3 | (event.type === 'wheel' ? 128 : 0); code = event.direction === 'up' ? 1 : 255;
        break;
      case 'move':
        if (event.axis !== 'x' && event.axis !== 'y') throw new Error('WALLHACK macro: unknown movement axis');
        integer(event.delta, -255, 255);
        if (event.delta === 0) throw new Error('WALLHACK macro: zero movement');
        type = (event.axis === 'x' ? 4 : 5) | (event.delta < 0 ? 128 : 0); code = Math.abs(event.delta);
        break;
      default: throw new Error('WALLHACK macro: unknown action encoding');
    }
    bytes[offset + 2] = type; bytes[offset + 3] = code;
  }
  return bytes;
}

export function decodeWallhackMacro(input: Bytes): readonly WallhackMacroStep[] {
  const bytes = copyBytes(input);
  if (bytes.length < 4) throw new Error('WALLHACK macro: truncated header');
  const count = word(bytes, 0);
  if (count > 30 || bytes.length !== 4 + count * 4) throw new Error('WALLHACK macro: action count or length mismatch');
  if (bytes[2] !== 0 || bytes[3] !== 0) throw new Error('WALLHACK macro: unknown header encoding');
  const steps: WallhackMacroStep[] = [];
  for (let i = 0; i < count; i++) {
    const offset = 4 + i * 4, type = bytes[offset + 2] & 127, flag = !!(bytes[offset + 2] & 128), code = bytes[offset + 3];
    let event: WallhackMacroEvent;
    if (type === 9) {
      if (!code || (code & (code - 1))) throw new Error('WALLHACK macro: unknown modifier encoding');
      event = { type: flag ? 'keyDown' : 'keyUp', usage: 224 + Math.log2(code) };
    } else if (type === 10) {
      if (!code || (code >= 224 && code <= 231)) throw new Error('WALLHACK macro: unknown key encoding');
      event = { type: flag ? 'keyDown' : 'keyUp', usage: code };
    } else if (type === 1) {
      const button = (Object.keys(buttonBits) as (keyof typeof buttonBits)[]).find(key => buttonBits[key] === code);
      if (!button) throw new Error('WALLHACK macro: unknown button encoding');
      event = { type: flag ? 'buttonDown' : 'buttonUp', button };
    } else if (type === 3) {
      if (code !== 1 && code !== 255) throw new Error('WALLHACK macro: unknown wheel encoding');
      event = { type: flag ? 'wheel' : 'wheelReset', direction: code === 1 ? 'up' : 'down' };
    } else if (type === 4 || type === 5) {
      if (!code) throw new Error('WALLHACK macro: zero movement');
      event = { type: 'move', axis: type === 4 ? 'x' : 'y', delta: flag ? -code : code };
    } else throw new Error('WALLHACK macro: unknown action encoding');
    steps.push(Object.freeze({ delayMs: word(bytes, offset), event: Object.freeze(event) }));
  }
  return Object.freeze(steps);
}

export function createWallhackMacroImage(input: WallhackMacroInput): WallhackMacroImage {
  const raw: RawImage = Object.freeze({
    basic: copyBytes(input.basic, 30), version: copyBytes(input.version, 6), profile: copyBytes(input.profile, 1),
    keys: copyBytes(input.keys, 24), index: copyBytes(input.index, 8), arena: copyBytes(input.arena, 512),
  });
  const identity = Object.freeze(decodeWallhackIdentity(Uint8Array.from(raw.basic), Uint8Array.from(raw.version)));
  if (identity.vendorId !== 0x3879 || identity.productId !== 0x1110 || identity.matrixSize !== 8 || !identity.writeLayoutEligible) {
    throw new Error('WALLHACK macro: unconfirmed identity or firmware layout');
  }
  if (identity.macroSpaceBytes < 544) throw new Error('WALLHACK macro: reported capacity below managed range');
  const pointers = Array.from({ length: 4 }, (_, slot) => word(raw.index, slot * 2));
  const blocks = new Map<number, { length: number; steps: readonly WallhackMacroStep[] | null; problem: string | null }>();
  for (const pointer of pointers) {
    if (pointer === 0 || pointer === 65535 || blocks.has(pointer)) continue;
    if (pointer < 32 || pointer + 4 > 544) throw new Error('WALLHACK macro: pointer outside managed arena');
    const count = word(raw.arena, pointer - 32), length = 4 + count * 4;
    if (pointer + length > 544) throw new Error('WALLHACK macro: allocation exceeds managed arena');
    let steps: readonly WallhackMacroStep[] | null = null, problem: string | null = null;
    try {
      if (count === 0) throw new Error('WALLHACK macro: zero-count allocation is not an empty index');
      steps = decodeWallhackMacro(raw.arena.slice(pointer - 32, pointer - 32 + length));
    } catch (error) { problem = error instanceof Error ? error.message : 'WALLHACK macro: opaque allocation'; }
    blocks.set(pointer, { length, steps, problem });
  }
  const ordered = [...blocks].sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < ordered.length; i++) {
    if (ordered[i - 1][0] + ordered[i - 1][1].length > ordered[i][0]) throw new Error('WALLHACK macro: conflicting overlapping allocations');
  }
  const issues: WallhackMacroIssue[] = [];
  const slots: WallhackMacroSlot[] = pointers.map((pointer, slot) => {
    const block = blocks.get(pointer);
    if (!block) return Object.freeze({ slot, pointer, kind: 'empty', length: 0, aliases: Object.freeze([]), steps: null, problem: null });
    if (block.problem) issues.push(Object.freeze({ code: 'opaque-macro-block', slot }));
    return Object.freeze({ slot, pointer, kind: block.problem ? 'opaque' : 'known', ...block,
      aliases: Object.freeze(pointers.flatMap((p, i) => p === pointer ? [i] : [])),
    });
  });
  const references: Readonly<{ keySlot: number; macroSlot: number }>[] = [];
  for (let keySlot = 0; keySlot < 8; keySlot++) {
    const [type, lo, hi] = raw.keys.slice(keySlot * 3, keySlot * 3 + 3);
    if (type === 112 || type === 11) {
      if (lo > 3 || hi > (type === 112 ? 3 : 2)) issues.push(Object.freeze({ code: 'unresolved-key-reference', keySlot }));
      else {
        references.push(Object.freeze({ keySlot, macroSlot: lo }));
        if (slots[lo].kind === 'empty') issues.push(Object.freeze({ code: 'dangling-key-reference', keySlot, slot: lo }));
      }
      continue;
    }
    const known = (type === 0 && lo === 0 && hi === 0)
      || (type === 16 && [1, 2, 4, 8, 16].includes(lo) && hi === 0)
      || (type === 1 && lo >= 1 && lo <= 5 && hi === 0)
      || type === 32 || type === 7
      || ([19, 4].includes(type) && [1, 2, 3].includes(lo) && hi === 0)
      || (type === 64 && [1, 2, 4].includes(lo) && hi === 0)
      || (type === 48 && [181, 182, 183, 205, 226, 233, 234].includes(lo) && hi === 0)
      || (type === 20 && hi > 0);
    if (!known) issues.push(Object.freeze({ code: 'unresolved-key-reference', keySlot }));
  }
  const allocatedBytes = ordered.reduce((sum, [, block]) => sum + block.length, 0);
  const image: WallhackMacroImage = Object.freeze({
    raw, identity, slots: Object.freeze(slots), references: Object.freeze(references), issues: Object.freeze(issues),
    semanticStatus: issues.length ? 'opaque' : 'decoded', macroWritesEnabled: false,
    capacity: Object.freeze({ reportedBytes: identity.macroSpaceBytes, capturedArenaBytes: 512,
      allocatedBytes, unclassifiedBytes: 512 - allocatedBytes, provenFreeBytes: 0 }),
  });
  images.add(image);
  return image;
}

export function wallhackMacroSlot(image: WallhackMacroImage, slot: number) {
  requireImage(image); integer(slot, 0, 3);
  const entry = image.slots[slot];
  if (entry.kind === 'opaque') throw new Error(entry.problem ?? 'WALLHACK macro: opaque allocation');
  return entry.steps;
}

export function sameWallhackMacroImage(a: WallhackMacroImage, b: WallhackMacroImage) {
  requireImage(a); requireImage(b);
  return (Object.keys(a.raw) as (keyof RawImage)[]).every(key => sameBytes(a.raw[key], b.raw[key]));
}

export function planWallhackMacroPatch(image: WallhackMacroImage, slot: number, steps: readonly WallhackMacroStep[]) {
  requireImage(image); integer(slot, 0, 3);
  const bytes = Array.from(encodeWallhackMacro(steps)), entry = image.slots[slot];
  const index = Array.from(image.raw.index), arena = Array.from(image.raw.arena);
  let kind: 'unchanged' | 'in-place' | 'delete-index' = 'unchanged';
  const unchanged = (entry.kind === 'empty' && steps.length === 0)
    || (entry.kind === 'known' && sameBytes(bytes, image.raw.arena.slice(entry.pointer - 32, entry.pointer - 32 + entry.length)));
  if (!unchanged) {
    if (image.issues.length) throw new Error(`WALLHACK macro: planning blocked by ${image.issues[0].code}`);
    if (entry.kind === 'empty') throw new Error('WALLHACK macro: no proven free allocation for a new macro');
    if (entry.aliases.length > 1) throw new Error('WALLHACK macro: shared allocation cannot be changed');
    if (steps.length === 0) {
      if (image.references.some(ref => ref.macroSlot === slot)) throw new Error('WALLHACK macro: referenced macro cannot be deleted');
      index[slot * 2] = 0; index[slot * 2 + 1] = 0; kind = 'delete-index';
    } else {
      if (bytes.length > entry.length) throw new Error('WALLHACK macro: growth requires proven free space');
      arena.splice(entry.pointer - 32, bytes.length, ...bytes); kind = 'in-place';
    }
  }
  const after = kind === 'unchanged' ? image : createWallhackMacroImage({ ...image.raw, index, arena });
  const patches: Readonly<{ kind: 'index' | 'content'; address: number; before: readonly number[]; after: readonly number[] }>[] = [];
  const diff = (name: 'index' | 'content', address: number, before: readonly number[], next: readonly number[]) => {
    for (let i = 0; i < before.length;) {
      if (before[i] === next[i]) { i++; continue; }
      const start = i++;
      while (i < before.length && i - start < 24 && before[i] !== next[i]) i++;
      patches.push(Object.freeze({ kind: name, address: address + start,
        before: Object.freeze(before.slice(start, i)), after: Object.freeze(next.slice(start, i)) }));
    }
  };
  diff('content', 32, image.raw.arena, after.raw.arena);
  diff('index', 16, image.raw.index, after.raw.index);
  return Object.freeze({ kind, slot, before: image, after, patches: Object.freeze(patches),
    verification: 'pure-memory-preview' as const, macroWritesEnabled: false as const, releasedBytes: 0 as const,
  });
}
