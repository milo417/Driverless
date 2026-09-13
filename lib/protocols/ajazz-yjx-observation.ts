// Read-only YJX layouts. Bulk SET mapping is not admitted.
export type YjxLayout = 'l0a91-carbon' | 'aj139-v2-mc';
export const AJAZZ_YJX_STATUS = 'read-only-experimental-unregistered' as const;
export interface YjxObservation {
  layout: YjxLayout;
  raw: Uint8Array;
  lightRaw: number;
  reportRateRaw: number;
  activeDpiRaw: number;
  dpiCount: number;
  dpi: number[];
  scrollRaw: number;
  lodRaw: number;
  sensorRaw: number;
  buttonResponseRaw: number;
  sleepRaw: number;
  highSpeedRaw: number;
  wakeRaw: number;
  moveLightRaw: number | null;
  unparsed: { offset: number; data: Uint8Array }[];
}
function checkLayout(layout: YjxLayout): void {
  if (layout !== 'l0a91-carbon' && layout !== 'aj139-v2-mc') throw new Error('unknown-yjx-layout');
}
export function yjxConfigurationRead(layout: YjxLayout): { reportId: 0; data: Uint8Array } {
  checkLayout(layout);
  const data = new Uint8Array(64);
  data.set([0x55, 0x0e, 0xa5, 0x0b, layout === 'l0a91-carbon' ? 48 : 47, 1, 1, layout === 'l0a91-carbon' ? 1 : 0]);
  return { reportId: 0, data };
}
export function yjxVersionRead(layout: YjxLayout): { reportId: 0; data: Uint8Array } {
  checkLayout(layout);
  const data = new Uint8Array(64);
  data.set([0x55, 3]);
  return { reportId: 0, data };
}
export function observeYjxVersion(layout: YjxLayout, input: Uint8Array): {
  layout: YjxLayout; raw: Uint8Array; version: string;
} {
  checkLayout(layout);
  if (!(input instanceof Uint8Array) || input.length !== 64) throw new Error('incomplete-yjx-version');
  const raw = input.slice();
  const digits = raw.slice(23, 26);
  if (digits.some(n => n < 48 || n > 57)) throw new Error('invalid-yjx-version-digits');
  return { layout, raw, version: [...digits].map(n => String.fromCharCode(n)).join('.') };
}
// Preserve the DataView window and observed ID without asserting correlation.
export function observeYjxInputReport(reportId: number, data: DataView): {
  reportId: number; raw: Uint8Array; correlated: false;
} {
  if (!Number.isInteger(reportId) || reportId < 0 || reportId > 255) throw new Error('invalid-yjx-report-id');
  if (!(data instanceof DataView) || data.byteLength !== 64) throw new Error('incomplete-yjx-input');
  return { reportId, raw: new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice(), correlated: false };
}
export function observeYjxConfiguration(layout: YjxLayout, input: Uint8Array): YjxObservation {
  checkLayout(layout);
  if (!(input instanceof Uint8Array) || input.length !== 64) throw new Error('incomplete-yjx-configuration');
  const raw = input.slice();
  if ([0, 255].some(v => raw[13] === v && raw[14] === v && raw[15] === v)) throw new Error('uninitialized-yjx-configuration');
  if (raw[11] < 1 || raw[11] > 6 || raw[12] < 1 || raw[12] > raw[11]) throw new Error('invalid-yjx-dpi-identity');
  return {
    layout, raw, lightRaw: raw[9], reportRateRaw: raw[10], activeDpiRaw: raw[12], dpiCount: raw[11],
    dpi: Array.from({ length: 6 }, (_, i) => raw[13 + i * 2] | raw[14 + i * 2] << 8),
    scrollRaw: raw[48], lodRaw: raw[49], sensorRaw: raw[50], buttonResponseRaw: raw[51],
    sleepRaw: raw[52], highSpeedRaw: raw[53],
    wakeRaw: layout === 'l0a91-carbon' ? raw[55] & 15 : raw[55],
    moveLightRaw: layout === 'l0a91-carbon' ? raw[55] >>> 4 : null,
    unparsed: [[0, 9], [25, 48], [54, 55], [56, 64]].map(([start, end]) => ({ offset: start, data: raw.slice(start, end) })),
  };
}
export function yjxWriteAdmission(): { admitted: false; reasons: readonly string[] } {
  return { admitted: false, reasons: [
    'Unparsed bytes are zeroed by vendor bulk SET; their round-trip mapping is unproven.',
    'Both GET layouts read wake at payload 55; both SET paths write payload 54.',
    'Carbon GET uses low wake/high move nibbles; SET reverses that order.',
    'Source model, firmware, batch and connection admission is incomplete.',
  ] };
}

// All envelope fields are synthetic host metadata, never wire fields.
export interface YjxReadRequest {
  sessionToken: symbol;
  requestId: number;
  context: string;
  layout: YjxLayout;
  kind: 'configuration-read';
  reportId: 0;
  data: Uint8Array;
}
export interface YjxReadReply {
  sessionToken: symbol;
  requestId: number;
  context: string;
  layout: YjxLayout;
  kind: 'configuration';
  data: Uint8Array;
}
export interface YjxSyntheticReadPeer {
  readonly kind: 'synthetic';
  context(): string;
  exchange(request: YjxReadRequest, signal: AbortSignal): Promise<YjxReadReply>;
}
export interface YjxReadSnapshot extends YjxObservation { revision: number }
export type YjxReadState = 'needs-read' | 'ready' | 'quarantined' | 'closed';
const CLAIMED_PEERS = new WeakSet<YjxSyntheticReadPeer>();

export class AjazzYjxSyntheticReadSession {
  #peer: YjxSyntheticReadPeer;
  #layout: YjxLayout;
  #context: string;
  #timeoutMs: number;
  #sessionToken = Symbol('ajazz-yjx-session');
  #requestId = 0;
  #revision = 0;
  #busy = false;
  #state: YjxReadState = 'needs-read';
  #snapshot: YjxReadSnapshot | null = null;
  #pending: AbortController | null = null;
  constructor(peer: YjxSyntheticReadPeer, layout: YjxLayout, timeoutMs = 1000) {
    if (peer.kind !== 'synthetic') throw new Error('synthetic-only');
    yjxConfigurationRead(layout);
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 30000) throw new Error('invalid-timeout');
    this.#peer = peer; this.#layout = layout; this.#context = peer.context(); this.#timeoutMs = timeoutMs;
    if (!this.#context) throw new Error('missing-context');
    if (CLAIMED_PEERS.has(peer)) throw new Error('peer-already-claimed');
    CLAIMED_PEERS.add(peer);
  }
  get state(): YjxReadState { return this.#state; }
  get snapshot(): YjxReadSnapshot | null {
    return this.#snapshot && { ...observeYjxConfiguration(this.#layout, this.#snapshot.raw), revision: this.#snapshot.revision };
  }
  close(): void {
    this.#state = 'closed'; this.#snapshot = null;
    this.#pending?.abort(new Error('closed'));
  }
  #checkContext(): void {
    if (this.#state === 'closed' || this.#state === 'quarantined') throw new Error(this.#state);
    if (this.#peer.context() !== this.#context) {
      this.#state = 'quarantined'; this.#snapshot = null; throw new Error('context-changed');
    }
  }
  async read(): Promise<YjxReadSnapshot> {
    this.#checkContext();
    if (this.#busy) throw new Error('busy');
    this.#busy = true;
    const controller = new AbortController();
    this.#pending = controller;
    let rejectAbort!: (reason: unknown) => void;
    const aborted = new Promise<never>((_, reject) => { rejectAbort = reject; });
    const onAbort = () => rejectAbort(controller.signal.reason);
    controller.signal.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => {
      if (this.#state !== 'closed') this.#state = 'quarantined';
      controller.abort(new Error('timeout'));
    }, this.#timeoutMs);
    try {
      const request: YjxReadRequest = { sessionToken: this.#sessionToken, requestId: ++this.#requestId,
        context: this.#context, layout: this.#layout, kind: 'configuration-read', ...yjxConfigurationRead(this.#layout) };
      const reply = await Promise.race([this.#peer.exchange(request, controller.signal), aborted]);
      this.#checkContext();
      if (reply.sessionToken !== this.#sessionToken || reply.requestId !== this.#requestId
          || reply.context !== this.#context || reply.layout !== this.#layout || reply.kind !== 'configuration') {
        throw new Error('uncorrelated-yjx-response');
      }
      const observed = observeYjxConfiguration(this.#layout, reply.data);
      this.#checkContext();
      this.#snapshot = { ...observed, revision: ++this.#revision }; this.#state = 'ready';
      return this.snapshot!;
    } catch (error) {
      this.#snapshot = null;
      if (this.#state !== 'closed' && this.#state !== 'quarantined') this.#state = 'needs-read';
      throw error;
    } finally {
      clearTimeout(timer); controller.signal.removeEventListener('abort', onAbort);
      this.#pending = null; this.#busy = false;
    }
  }
}
