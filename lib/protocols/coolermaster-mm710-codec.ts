// Experimental payload codec. No HID descriptor or firmware admission is implied.
export const MM710_PAYLOAD_BYTES = 64;
export const MM710_COMMAND = Object.freeze({
  profile: 0x00,
  performance: 0x40,
  order: 0x9b,
  polling: 0xf0,
  buttons: 0x10,
});

export type Mm710Block = keyof typeof MM710_COMMAND;
export type Mm710Frames = Record<Mm710Block, Uint8Array>;
export type Mm710Rate = 125 | 250 | 500 | 1000;
export type Mm710Bytes = Uint8Array | DataView;

export interface Mm710Stage {
  index: number;
  enabled: boolean;
  x: number;
  y: number;
  canonical: boolean;
  rawX: number;
  rawY: number;
  rawScale: number;
}

export interface Mm710Dpi {
  stages: Mm710Stage[];
  order: number[];
  activeStage: number;
  enabledCount: number;
  legacyOrder: boolean;
}

export interface Mm710Snapshot {
  frames: Mm710Frames;
  profile: number;
  dpi: Mm710Dpi | null;
  dpiIssue: string | null;
  pollingHz: Mm710Rate | null;
  buttonResponseCode: number;
}

export interface Mm710StageEdit {
  index: number;
  x?: number;
  y?: number;
  enabled?: boolean;
}

export type Mm710Edit =
  | { kind: 'dpi'; stages?: readonly Mm710StageEdit[]; activeStage?: number }
  | { kind: 'polling'; hz: Mm710Rate }
  | { kind: 'button-response'; code: number }
  | { kind: 'profile'; profile: number };

export interface Mm710Write {
  block: Mm710Block;
  request: Uint8Array;
}

export interface Mm710Plan {
  kind: Mm710Edit['kind'];
  writes: Mm710Write[];
}

export class Mm710CodecError extends Error {}

const RATE_TO_CODE = new Map<number, number>([[125, 8], [250, 4], [500, 2], [1000, 1]]);
const CODE_TO_RATE = new Map<number, Mm710Rate>([[8, 125], [4, 250], [2, 500], [1, 1000]]);
const BLOCKS = Object.keys(MM710_COMMAND) as Mm710Block[];

function integer(value: number, min: number, max: number, name: string): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Mm710CodecError(`${name} must be an integer in ${min}..${max}`);
  }
}

function fields(value: object, allowed: readonly string[]): void {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).some(key => !allowed.includes(key))) {
    throw new Mm710CodecError('Unexpected edit fields');
  }
}

export function copyMm710Bytes(data: Mm710Bytes): Uint8Array {
  if (!(data instanceof Uint8Array) && !(data instanceof DataView)) {
    throw new Mm710CodecError('Expected a byte view');
  }
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice();
}

export function sameMm710Bytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
}

export function mm710Prelude(): Uint8Array {
  const data = new Uint8Array(MM710_PAYLOAD_BYTES);
  data.set([0x41, 0x80]);
  return data;
}

export function mm710Read(block: Mm710Block): Uint8Array {
  if (!Object.hasOwn(MM710_COMMAND, block)) throw new Mm710CodecError('Unknown block');
  const data = new Uint8Array(MM710_PAYLOAD_BYTES);
  data.set([0x52, MM710_COMMAND[block]]);
  return data;
}

export function mm710Reply(data: Mm710Bytes, block: Mm710Block): Uint8Array {
  const bytes = copyMm710Bytes(data);
  const request = mm710Read(block);
  if (bytes.length !== MM710_PAYLOAD_BYTES || bytes[0] !== request[0] || bytes[1] !== request[1]) {
    throw new Mm710CodecError(`Incomplete or mismatched ${block} GET reply`);
  }
  return bytes;
}

export function mm710Acknowledgement(data: Mm710Bytes, request: Uint8Array): void {
  const bytes = copyMm710Bytes(data);
  if (bytes.length < 2 || bytes.length > MM710_PAYLOAD_BYTES
    || bytes[0] !== request[0] || bytes[1] !== request[1]) {
    throw new Mm710CodecError('Mismatched acknowledgement');
  }
}

export function validMm710Dpi(value: number): boolean {
  return Number.isInteger(value) && value >= 200 && value <= 32000
    && value % (value > 16000 ? 200 : 100) === 0;
}

export function encodeMm710Axis(value: number): { code: number; doubled: boolean } {
  if (!validMm710Dpi(value)) throw new Mm710CodecError('DPI is outside the exact native UI grid');
  const doubled = value > 16000;
  return { code: value / (doubled ? 200 : 100) - 1, doubled };
}

export function decodeMm710Dpi(performance: Mm710Bytes, stageOrder: Mm710Bytes): Mm710Dpi {
  const p = mm710Reply(performance, 'performance');
  const o = mm710Reply(stageOrder, 'order');
  integer(p[4], 0, 6, 'Active packed stage');
  const legacyOrder = o[4] === 0xff;
  const order = legacyOrder ? [0, 1, 2, 3, 4, 5, 6] : Array.from(o.slice(4, 11));
  if (new Set(order).size !== 7 || order.some(index => index > 6)) {
    throw new Mm710CodecError('Stage order must be a permutation of 0..6');
  }
  const enabledCount = legacyOrder ? 7 : p[5];
  integer(enabledCount, 1, 7, 'Enabled stage count');
  if (p[4] >= enabledCount) throw new Mm710CodecError('Active stage is disabled');
  const stages: Mm710Stage[] = new Array(7);
  order.forEach((index, packed) => {
    const rawX = p[13 + packed];
    const rawY = p[6 + packed];
    const rawScale = p[20 + packed];
    const scale = (rawScale + 0x11) & 0xff;
    const x = ((rawX + 1) * 100 * (scale & 0x0f)) & 0xffff;
    const y = ((rawY + 1) * 100 * (scale >>> 4)) & 0xffff;
    const canonical = (rawScale & ~0x11) === 0 && validMm710Dpi(x) && validMm710Dpi(y);
    stages[index] = { index, enabled: packed < enabledCount, x, y, canonical, rawX, rawY, rawScale };
  });
  return { stages, order, activeStage: order[p[4]], enabledCount, legacyOrder };
}

export function decodeMm710Snapshot(input: Mm710Frames): Mm710Snapshot {
  const frames = {} as Mm710Frames;
  for (const block of BLOCKS) frames[block] = mm710Reply(input[block], block);
  integer(frames.profile[4], 0, 4, 'Profile');
  let dpi: Mm710Dpi | null = null;
  let dpiIssue: string | null = null;
  try {
    dpi = decodeMm710Dpi(frames.performance, frames.order);
  } catch (error) {
    if (!(error instanceof Mm710CodecError)) throw error;
    dpiIssue = error.message;
  }
  return {
    frames, profile: frames.profile[4], dpi, dpiIssue,
    pollingHz: CODE_TO_RATE.get(frames.polling[4]) ?? null,
    buttonResponseCode: frames.buttons[16],
  };
}

export function sameMm710Frames(a: Mm710Frames, b: Mm710Frames): boolean {
  return BLOCKS.every(block => sameMm710Bytes(a[block], b[block]));
}

function write(block: Mm710Block, reply: Uint8Array): Mm710Write {
  const request = mm710Reply(reply, block);
  request[0] = 0x51;
  return { block, request };
}

function dpiPlan(snapshot: Mm710Snapshot, edit: Extract<Mm710Edit, { kind: 'dpi' }>): Mm710Write[] {
  fields(edit, ['kind', 'stages', 'activeStage']);
  const dpi = snapshot.dpi;
  if (!dpi) throw new Mm710CodecError(snapshot.dpiIssue ?? 'DPI unavailable');
  if (dpi.legacyOrder) throw new Mm710CodecError('Legacy stage order is read-only');
  if (edit.stages !== undefined && (!Array.isArray(edit.stages) || edit.stages.length > 7)) {
    throw new Mm710CodecError('Expected at most seven indexed stage edits');
  }
  const stages = dpi.stages.map(stage => ({ ...stage }));
  const seen = new Set<number>();
  for (const patch of edit.stages ?? []) {
    fields(patch, ['index', 'x', 'y', 'enabled']);
    integer(patch.index, 0, 6, 'Stage index');
    if (seen.has(patch.index)) throw new Mm710CodecError('Duplicate stage edit');
    seen.add(patch.index);
    const stage = stages[patch.index];
    if ((patch.x !== undefined || patch.y !== undefined) && (stage.rawScale & ~0x11) !== 0) {
      throw new Mm710CodecError('Unknown scale byte cannot be edited');
    }
    if (patch.x !== undefined) {
      const axis = encodeMm710Axis(patch.x);
      if (patch.x !== stage.x) {
        stage.rawX = axis.code;
        stage.rawScale = (stage.rawScale & ~1) | Number(axis.doubled);
        stage.x = patch.x;
      }
    }
    if (patch.y !== undefined) {
      const axis = encodeMm710Axis(patch.y);
      if (patch.y !== stage.y) {
        stage.rawY = axis.code;
        stage.rawScale = (stage.rawScale & ~0x10) | (Number(axis.doubled) << 4);
        stage.y = patch.y;
      }
    }
    if (patch.enabled !== undefined) {
      if (typeof patch.enabled !== 'boolean') throw new Mm710CodecError('Enabled must be boolean');
      if (patch.enabled && !stage.enabled
        && ((stage.rawScale & ~0x11) !== 0 || !validMm710Dpi(stage.x) || !validMm710Dpi(stage.y))) {
        throw new Mm710CodecError('Cannot enable an unrecognized stage');
      }
      stage.enabled = patch.enabled;
    }
    stage.canonical = (stage.rawScale & ~0x11) === 0 && validMm710Dpi(stage.x) && validMm710Dpi(stage.y);
  }
  const active = edit.activeStage ?? dpi.activeStage;
  integer(active, 0, 6, 'Active stage');
  if (!stages[active].enabled) throw new Mm710CodecError('Active stage must remain enabled');
  if (active !== dpi.activeStage && !stages[active].canonical) {
    throw new Mm710CodecError('Cannot select an unrecognized stage');
  }
  const enableChanged = stages.some((stage, index) => stage.enabled !== dpi.stages[index].enabled);
  const order = enableChanged
    ? [...stages.filter(stage => stage.enabled), ...stages.filter(stage => !stage.enabled)].map(stage => stage.index)
    : dpi.order;
  const p = snapshot.frames.performance.slice();
  const o = snapshot.frames.order.slice();
  p[4] = order.indexOf(active);
  p[5] = stages.filter(stage => stage.enabled).length;
  o.set(order, 4);
  order.forEach((index, packed) => {
    p[6 + packed] = stages[index].rawY;
    p[13 + packed] = stages[index].rawX;
    p[20 + packed] = stages[index].rawScale;
  });
  const writes: Mm710Write[] = [];
  const orderChanged = !sameMm710Bytes(o, snapshot.frames.order);
  if (orderChanged) writes.push(write('order', o));
  if (orderChanged || !sameMm710Bytes(p, snapshot.frames.performance)) writes.push(write('performance', p));
  return writes;
}

export function planMm710Edit(frames: Mm710Frames, edit: Mm710Edit): Mm710Plan {
  const snapshot = decodeMm710Snapshot(frames);
  if (!edit || typeof edit !== 'object') throw new Mm710CodecError('Expected an edit');
  if (edit.kind === 'dpi') return { kind: edit.kind, writes: dpiPlan(snapshot, edit) };
  let block: Mm710Block;
  let offset: number;
  let value: number;
  switch (edit.kind) {
    case 'polling':
      fields(edit, ['kind', 'hz']);
      if (!RATE_TO_CODE.has(edit.hz)) throw new Mm710CodecError('Unknown polling rate');
      block = 'polling'; offset = 4; value = RATE_TO_CODE.get(edit.hz)!;
      break;
    case 'button-response':
      fields(edit, ['kind', 'code']);
      integer(edit.code, 1, 8, 'Button response raw code');
      block = 'buttons'; offset = 16; value = edit.code;
      break;
    case 'profile':
      fields(edit, ['kind', 'profile']);
      integer(edit.profile, 0, 4, 'Profile');
      block = 'profile'; offset = 4; value = edit.profile;
      break;
    default:
      throw new Mm710CodecError('Unknown edit kind');
  }
  const reply = snapshot.frames[block].slice();
  reply[offset] = value;
  return {
    kind: edit.kind,
    writes: sameMm710Bytes(reply, snapshot.frames[block]) ? [] : [write(block, reply)],
  };
}
