// Unbound HUBX sensor experiment. No HID adapter or model registration.
export const REDRAGON_HUBX_STATUS = 'experimental-unregistered-no-model-binding' as const;
export type HubxBlock = 'identity' | 'sensor';
export type HubxState = 'needs-read' | 'ready' | 'quarantined' | 'closed';
export interface HubxRequest {
  requestId: number;
  context: string;
  kind: 'read' | 'write';
  block: HubxBlock;
  data: Uint8Array;
}
export interface HubxReply {
  requestId: number;
  context: string;
  kind: 'read' | 'ack';
  block: HubxBlock;
  data: Uint8Array;
}
// Context and requestId are synthetic host metadata, not wire fields.
export interface HubxSyntheticPeer {
  readonly kind: 'synthetic';
  context(): string;
  exchange(request: HubxRequest, signal: AbortSignal): Promise<HubxReply>;
}
export interface HubxSnapshot {
  revision: number;
  uuid: string;
  identity: Uint8Array;
  sensor: Uint8Array;
}
export interface HubxPatch {
  rateCode?: 0 | 1 | 2 | 3 | 4 | 5;
  lod?: 1 | 2;
  angleSnapping?: boolean;
  rippleControl?: boolean;
  motionSync?: boolean;
  highSpeed?: boolean;
}
export class HubxError extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.name = 'HubxError'; this.code = code; }
}
const FLAGS = Object.freeze({ angleSnapping: 1, rippleControl: 16, motionSync: 32, highSpeed: 64 });
const PATCH_KEYS = ['rateCode', 'lod', ...Object.keys(FLAGS)];
function same(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}
function full(data: Uint8Array, length: number): Uint8Array {
  if (!(data instanceof Uint8Array) || data.length !== length) throw new HubxError('incomplete-data');
  return data.slice();
}
function checksum(data: Uint8Array): void {
  data[0] = data.subarray(1).reduce((sum, value) => sum + value, 0) & 255;
}
export function hubxReadPacket(block: HubxBlock): Uint8Array {
  if (block !== 'identity' && block !== 'sensor') throw new HubxError('unknown-block');
  // 7 header + 55 body + 1 tail: an unbound experimental envelope.
  const out = new Uint8Array(63);
  out.set(block === 'identity' ? [2, 1, 0, 1] : [34, 33, 0, 1]);
  return out;
}
export function decodeHubxSensor(packet: Uint8Array): Uint8Array {
  return full(packet, 63).slice(7, 62);
}
export function planHubxSensor(sensor: Uint8Array, patch: HubxPatch): {
  packet: Uint8Array; expected: Uint8Array; changed: boolean;
} {
  const expected = full(sensor, 55);
  const keys = Object.keys(patch);
  if (keys.length === 0 || keys.some(key => !PATCH_KEYS.includes(key))) throw new HubxError('invalid-patch');
  for (const key of keys) {
    const value = patch[key as keyof HubxPatch];
    if (key === 'rateCode') {
      if (!Number.isInteger(value) || ![0, 1, 2, 3, 4, 5].includes(value as number)) throw new HubxError('invalid-rate');
      expected[1] = value as number;
    } else if (key === 'lod') {
      if (value !== 1 && value !== 2) throw new HubxError('invalid-lod');
      expected[3] = value;
    } else {
      if (typeof value !== 'boolean') throw new HubxError('invalid-flag');
      const mask = FLAGS[key as keyof typeof FLAGS];
      expected[4] = value ? expected[4] | mask : expected[4] & ~mask;
    }
  }
  const packet = new Uint8Array(63);
  packet.set([35, 34, 0, 1, 0, 55, 0]);
  packet.set(expected, 7);
  checksum(packet);
  return { packet, expected, changed: !same(sensor, expected) };
}
function uuid(packet: Uint8Array): string {
  return [...packet.subarray(9, 15)].map(value => value.toString(16).padStart(2, '0')).join('');
}
function clone(s: HubxSnapshot): HubxSnapshot {
  return { ...s, identity: s.identity.slice(), sensor: s.sensor.slice() };
}
function equalConfiguration(a: HubxSnapshot, b: HubxSnapshot): boolean {
  return same(a.identity.subarray(7, 62), b.identity.subarray(7, 62)) && same(a.sensor, b.sensor);
}
export class RedragonHubxSyntheticSession {
  #peer: HubxSyntheticPeer;
  #context: string;
  #timeout: number;
  #state: HubxState = 'needs-read';
  #snapshot: HubxSnapshot | null = null;
  #uuid: string | null = null;
  #busy = false;
  #sequence = 0;
  #revision = 0;
  #pending: AbortController | null = null;
  constructor(peer: HubxSyntheticPeer, timeoutMs = 1000) {
    if (peer.kind !== 'synthetic') throw new HubxError('synthetic-only');
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 30000) throw new HubxError('invalid-timeout');
    this.#peer = peer; this.#context = peer.context(); this.#timeout = timeoutMs;
    if (!this.#context) throw new HubxError('missing-context');
  }
  get state(): HubxState { return this.#state; }
  get snapshot(): HubxSnapshot | null { return this.#snapshot && clone(this.#snapshot); }
  close(): void {
    this.#state = 'closed'; this.#snapshot = null; this.#pending?.abort(new HubxError('closed'));
  }
  #check(): void {
    if (this.#state === 'closed' || this.#state === 'quarantined') throw new HubxError(this.#state);
    if (this.#peer.context() !== this.#context) {
      this.#state = 'quarantined'; this.#snapshot = null; throw new HubxError('context-changed');
    }
  }
  async #exchange(kind: 'read' | 'write', block: HubxBlock, data: Uint8Array): Promise<Uint8Array> {
    this.#check();
    const requestId = ++this.#sequence;
    const controller = new AbortController();
    this.#pending = controller;
    let rejectAbort!: (reason: unknown) => void;
    const aborted = new Promise<never>((_, reject) => { rejectAbort = reject; });
    const onAbort = () => rejectAbort(controller.signal.reason);
    controller.signal.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => {
      if (this.#state !== 'closed') this.#state = 'quarantined';
      controller.abort(new HubxError('timeout'));
    }, this.#timeout);
    try {
      const reply = await Promise.race([
        this.#peer.exchange({ requestId, context: this.#context, kind, block, data: data.slice() }, controller.signal), aborted,
      ]);
      this.#check();
      if (reply.requestId !== requestId || reply.context !== this.#context || reply.block !== block
          || reply.kind !== (kind === 'read' ? 'read' : 'ack')) throw new HubxError('uncorrelated-response');
      return kind === 'read' ? full(reply.data, 63) : new Uint8Array();
    } finally {
      clearTimeout(timer); controller.signal.removeEventListener('abort', onAbort); this.#pending = null;
    }
  }
  async #fresh(): Promise<HubxSnapshot> {
    const before = await this.#exchange('read', 'identity', hubxReadPacket('identity'));
    const sensor = decodeHubxSensor(await this.#exchange('read', 'sensor', hubxReadPacket('sensor')));
    const after = await this.#exchange('read', 'identity', hubxReadPacket('identity'));
    if (!same(before.subarray(7, 62), after.subarray(7, 62))) throw new HubxError('identity-changed-during-read');
    const id = uuid(after);
    if (this.#uuid !== null && id !== this.#uuid) {
      this.#state = 'quarantined'; throw new HubxError('identity-changed');
    }
    return { revision: 0, uuid: id, identity: after, sensor };
  }
  #publish(snapshot: HubxSnapshot): HubxSnapshot {
    snapshot.revision = ++this.#revision;
    this.#snapshot = snapshot; this.#uuid = snapshot.uuid; this.#state = 'ready';
    return clone(snapshot);
  }
  async #run<T>(operation: () => Promise<T>): Promise<T> {
    this.#check();
    if (this.#busy) throw new HubxError('busy');
    this.#busy = true;
    try { return await operation(); }
    catch (error) {
      this.#snapshot = null;
      if (this.#state !== 'closed' && this.#state !== 'quarantined') this.#state = 'needs-read';
      throw error;
    } finally { this.#busy = false; }
  }
  read(): Promise<HubxSnapshot> { return this.#run(async () => this.#publish(await this.#fresh())); }
  write(patch: HubxPatch, revision: number): Promise<{ changed: boolean; snapshot: HubxSnapshot }> {
    return this.#run(async () => {
      const base = this.#snapshot;
      if (!base || base.revision !== revision) throw new HubxError('fresh-snapshot-required');
      const frozenPatch = { ...patch };
      planHubxSensor(base.sensor, frozenPatch);
      const before = await this.#fresh();
      if (!equalConfiguration(base, before)) throw new HubxError('prewrite-conflict');
      const plan = planHubxSensor(before.sensor, frozenPatch);
      if (!plan.changed) return { changed: false, snapshot: this.#publish(before) };
      await this.#exchange('write', 'sensor', plan.packet);
      const after = await this.#fresh();
      if (!same(before.identity.subarray(7, 62), after.identity.subarray(7, 62)) || !same(plan.expected, after.sensor)) {
        throw new HubxError('independent-readback-mismatch');
      }
      return { changed: true, snapshot: this.#publish(after) };
    });
  }
}
