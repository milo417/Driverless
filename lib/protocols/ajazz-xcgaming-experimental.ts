// Offline experiment. No registry entry or HID implementation.
export const AJAZZ_XC_STATUS = 'experimental-unregistered' as const;
export type XcBlock = 'identity' | 'keys' | 'rate' | 'dpi' | 'colors' | 'light' | 'sensor' | 'sleep';
const COMMANDS: Readonly<Record<XcBlock, number>> = Object.freeze({
  identity: 0x10, keys: 0x11, rate: 0x12, dpi: 0x13,
  colors: 0x14, light: 0x15, sensor: 0x16, sleep: 0x17,
});
const BLOCKS = Object.keys(COMMANDS) as XcBlock[];
const RATES = [1, 2, 4, 8] as const;
const CLAIMED_PEERS = new WeakSet<XcSyntheticPeer>();

export interface XcBinding {
  deviceId: 'P630' | 'P179';
  connection: 'usb' | '2.4ghz';
  vendorId: number;
  productId: number;
  usagePage: number;
  usage: number;
}
export interface XcRequest {
  sessionToken: symbol;
  requestId: number;
  context: string;
  kind: 'read' | 'write';
  block: XcBlock;
  reportId: 0;
  data: Uint8Array;
}
export interface XcReply {
  sessionToken: symbol;
  requestId: number;
  context: string;
  kind: 'read' | 'ack';
  block: XcBlock;
  data: Uint8Array;
}
// Token, requestId and context belong only to the synthetic host contract.
export interface XcSyntheticPeer {
  readonly kind: 'synthetic';
  context(): string;
  exchange(request: XcRequest, signal: AbortSignal): Promise<XcReply>;
}
export interface XcSnapshot {
  revision: number;
  deviceId: string;
  firmwareRaw: string;
  blocks: Record<XcBlock, Uint8Array>;
}
export type XcSleepField = 'sleepRaw' | 'moveWakeRaw' | 'moveCloseLightRaw' | 'buttonResponseRaw';
export type XcChange =
  | { kind: 'rate'; code: 1 | 2 | 4 | 8 }
  | { kind: 'sleep'; patch: Partial<Record<XcSleepField, number>> };
export type XcSessionState = 'needs-read' | 'ready' | 'quarantined' | 'closed';

export class XcError extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.name = 'XcError'; this.code = code; }
}
function byte(value: number): number {
  if (!Number.isInteger(value) || value < 0 || value > 255) throw new XcError('invalid-byte');
  return value;
}
function same(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}
function packet(command: number, body?: Uint8Array): Uint8Array {
  const out = new Uint8Array(32);
  out[0] = command;
  if (body) { out[2] = 1; out[3] = body.length; out.set(body, 4); }
  out[31] = out.subarray(4, 31).reduce((sum, n) => sum + n, 0) & 255;
  return out;
}
export function xcReadPacket(block: XcBlock): Uint8Array {
  if (!Object.hasOwn(COMMANDS, block)) throw new XcError('unknown-block');
  return packet(COMMANDS[block]);
}
export function validateXcBinding(binding: XcBinding): void {
  if (!['P630', 'P179'].includes(binding.deviceId)) throw new XcError('unknown-device-id');
  const pair = binding.connection === 'usb' ? [0x248a, 0x5e2e]
    : binding.connection === '2.4ghz' ? [0x249a, 0x5c2f] : [];
  if (binding.vendorId !== pair[0] || binding.productId !== pair[1]
      || binding.usagePage !== 0xff01 || binding.usage !== 0x10) throw new XcError('binding-mismatch');
}
function fullBlock(data: Uint8Array): Uint8Array {
  if (!(data instanceof Uint8Array) || data.length !== 32) throw new XcError('incomplete-block');
  if ([0xc0, 0xc1, 0xc2].includes(data[0])) throw new XcError('status-is-not-configuration');
  return data.slice();
}
// Width is experimental; the physical input descriptor remains unknown.
export function observeXcInputReport(reportId: number, data: DataView): {
  reportId: number; raw: Uint8Array; correlated: false;
} {
  byte(reportId);
  if (!(data instanceof DataView)) throw new XcError('invalid-input-view');
  return { reportId, raw: fullBlock(new Uint8Array(data.buffer, data.byteOffset, data.byteLength)), correlated: false };
}
export function xcPhysicalAdmission(binding: XcBinding): {
  admitted: false; model: 'AJ159P-3950' | 'AJ179P-3950'; firmwareRange: null;
  reasons: readonly string[];
} {
  validateXcBinding(binding);
  return {
    admitted: false, model: binding.deviceId === 'P630' ? 'AJ159P-3950' : 'AJ179P-3950', firmwareRange: null,
    reasons: [
      'Input/output descriptors and the physical input report ID are unproven.',
      'FIFO responses lack source-proven command, checksum and transaction correlation.',
      'Software versions and display defaults do not establish a firmware range.',
      'Browser-local profiles do not identify a hardware profile or device instance.',
    ],
  };
}
function identity(data: Uint8Array): { deviceId: string; firmwareRaw: string } {
  const deviceId = String.fromCharCode(...data.subarray(4, 8));
  const firmwareRaw = [...data.subarray(8, 10)].reverse().map(n => n.toString(16).padStart(2, '0')).join('');
  return { deviceId, firmwareRaw };
}
function cloneSnapshot(s: XcSnapshot): XcSnapshot {
  return { ...s, blocks: Object.fromEntries(BLOCKS.map(k => [k, s.blocks[k].slice()])) as Record<XcBlock, Uint8Array> };
}
function equalConfiguration(a: XcSnapshot, b: XcSnapshot): boolean {
  if (!same(a.blocks.identity.subarray(4, 12), b.blocks.identity.subarray(4, 12))) return false;
  // Keep every configuration-body byte, including unparsed bytes.
  return BLOCKS.filter(k => k !== 'identity').every(k => same(a.blocks[k].subarray(4, 31), b.blocks[k].subarray(4, 31)));
}
export function decodeXcBlocks(blocks: Record<XcBlock, Uint8Array>, revision = 0): XcSnapshot {
  const copy = Object.fromEntries(BLOCKS.map(k => [k, fullBlock(blocks[k])])) as Record<XcBlock, Uint8Array>;
  const info = identity(copy.identity);
  if (!['P630', 'P179'].includes(info.deviceId)) throw new XcError('unknown-device-id');
  if (!(RATES as readonly number[]).includes(copy.rate[4])) throw new XcError('invalid-rate-read');
  const count = copy.dpi[4] & 15;
  const active = copy.dpi[4] >>> 4;
  if (count < 1 || count > 7 || active >= count) throw new XcError('invalid-dpi-read');
  return { revision, ...info, blocks: copy };
}
export function planXcChange(snapshot: XcSnapshot, change: XcChange): {
  block: XcBlock; data: Uint8Array; expected: XcSnapshot; changed: boolean;
} {
  const expected = decodeXcBlocks(snapshot.blocks, snapshot.revision);
  let data: Uint8Array;
  let block: XcBlock;
  if (change.kind === 'rate') {
    if (!(RATES as readonly number[]).includes(change.code)) throw new XcError('invalid-rate');
    block = 'rate';
    data = packet(2, Uint8Array.of(change.code));
    expected.blocks.rate[4] = change.code;
  } else if (change.kind === 'sleep') {
    const fields: XcSleepField[] = ['sleepRaw', 'moveWakeRaw', 'moveCloseLightRaw', 'buttonResponseRaw'];
    const keys = Object.keys(change.patch);
    if (keys.length === 0 || keys.some(k => !fields.includes(k as XcSleepField))) throw new XcError('invalid-sleep-patch');
    const body = expected.blocks.sleep.slice(4, 8);
    for (const key of keys as XcSleepField[]) body[fields.indexOf(key)] = byte(change.patch[key]!);
    block = 'sleep';
    data = packet(7, body);
    expected.blocks.sleep.set(body, 4);
  } else throw new XcError('unsupported-change');
  return { block, data, expected, changed: !equalConfiguration(snapshot, expected) };
}

export class AjazzXcSyntheticSession {
  #peer: XcSyntheticPeer;
  #sessionToken = Symbol('ajazz-xc-session');
  #binding: XcBinding;
  #context: string;
  #timeoutMs: number;
  #requestId = 0;
  #revision = 0;
  #busy = false;
  #state: XcSessionState = 'needs-read';
  #snapshot: XcSnapshot | null = null;
  #firmware: string | null = null;
  #pending: AbortController | null = null;
  constructor(peer: XcSyntheticPeer, binding: XcBinding, timeoutMs = 1000) {
    if (peer.kind !== 'synthetic') throw new XcError('synthetic-only');
    validateXcBinding(binding);
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 30000) throw new XcError('invalid-timeout');
    this.#peer = peer; this.#binding = { ...binding }; this.#context = peer.context(); this.#timeoutMs = timeoutMs;
    if (!this.#context) throw new XcError('missing-context');
    if (CLAIMED_PEERS.has(peer)) throw new XcError('peer-already-claimed');
    // A timed-out peer may still complete work; never reassign it.
    CLAIMED_PEERS.add(peer);
  }
  get state(): XcSessionState { return this.#state; }
  get snapshot(): XcSnapshot | null { return this.#snapshot && cloneSnapshot(this.#snapshot); }
  close(): void {
    this.#state = 'closed'; this.#snapshot = null;
    this.#pending?.abort(new XcError('closed'));
  }
  #checkContext(): void {
    if (this.#state === 'closed' || this.#state === 'quarantined') throw new XcError(this.#state);
    if (this.#peer.context() !== this.#context) {
      this.#state = 'quarantined'; this.#snapshot = null; throw new XcError('context-changed');
    }
  }
  async #exchange(kind: 'read' | 'write', block: XcBlock, data: Uint8Array): Promise<Uint8Array> {
    this.#checkContext();
    const requestId = ++this.#requestId;
    const controller = new AbortController();
    this.#pending = controller;
    let rejectAbort!: (reason: unknown) => void;
    const aborted = new Promise<never>((_, reject) => { rejectAbort = reject; });
    const onAbort = () => rejectAbort(controller.signal.reason);
    controller.signal.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => {
      if (this.#state !== 'closed') this.#state = 'quarantined';
      controller.abort(new XcError('timeout'));
    }, this.#timeoutMs);
    try {
      const reply = await Promise.race([this.#peer.exchange({ sessionToken: this.#sessionToken, requestId, context: this.#context, kind, block, reportId: 0, data: data.slice() }, controller.signal), aborted]);
      this.#checkContext();
      if (reply.sessionToken !== this.#sessionToken || reply.requestId !== requestId || reply.context !== this.#context || reply.block !== block
          || reply.kind !== (kind === 'read' ? 'read' : 'ack')) throw new XcError('uncorrelated-response');
      return kind === 'read' ? fullBlock(reply.data) : new Uint8Array();
    } finally {
      clearTimeout(timer); controller.signal.removeEventListener('abort', onAbort); this.#pending = null;
    }
  }
  async #fresh(): Promise<XcSnapshot> {
    const blocks = {} as Record<XcBlock, Uint8Array>;
    for (const block of BLOCKS) blocks[block] = await this.#exchange('read', block, xcReadPacket(block));
    const endIdentity = await this.#exchange('read', 'identity', xcReadPacket('identity'));
    if (!same(blocks.identity.subarray(4, 12), endIdentity.subarray(4, 12))) throw new XcError('identity-changed-during-read');
    const snapshot = decodeXcBlocks(blocks);
    if (snapshot.deviceId !== this.#binding.deviceId) throw new XcError('wrong-model');
    if (this.#firmware !== null && snapshot.firmwareRaw !== this.#firmware) {
      this.#state = 'quarantined'; throw new XcError('firmware-changed');
    }
    return snapshot;
  }
  #publish(snapshot: XcSnapshot): XcSnapshot {
    this.#checkContext();
    snapshot.revision = ++this.#revision;
    this.#snapshot = snapshot; this.#firmware = snapshot.firmwareRaw; this.#state = 'ready';
    return cloneSnapshot(snapshot);
  }
  async #run<T>(operation: () => Promise<T>): Promise<T> {
    this.#checkContext();
    if (this.#busy) throw new XcError('busy');
    this.#busy = true;
    try { return await operation(); }
    catch (error) {
      this.#snapshot = null;
      if (this.#state !== 'closed' && this.#state !== 'quarantined') this.#state = 'needs-read';
      throw error;
    } finally { this.#busy = false; }
  }
  read(): Promise<XcSnapshot> { return this.#run(async () => this.#publish(await this.#fresh())); }
  write(change: XcChange, revision: number): Promise<{ changed: boolean; snapshot: XcSnapshot }> {
    return this.#run(async () => {
      const base = this.#snapshot;
      if (!base || base.revision !== revision) throw new XcError('fresh-snapshot-required');
      const frozenChange: XcChange = change.kind === 'sleep'
        ? { kind: 'sleep', patch: { ...change.patch } } : { ...change };
      planXcChange(base, frozenChange);
      const before = await this.#fresh();
      if (!equalConfiguration(base, before)) throw new XcError('prewrite-conflict');
      const plan = planXcChange(before, frozenChange);
      if (!plan.changed) return { changed: false, snapshot: this.#publish(before) };
      await this.#exchange('write', plan.block, plan.data);
      const after = await this.#fresh();
      if (!equalConfiguration(plan.expected, after)) throw new XcError('independent-readback-mismatch');
      return { changed: true, snapshot: this.#publish(after) };
    });
  }
}
