import {
  decodeNativeImage, decodeNativeReadFrame, decodeNativeProfileFrame, nativeFamily, nativeReadFrame, nativeProfileFrame,
  planNativeScalar, RedragonNativeError, validateNativeWriteAck,
  type NativeImage, type NativeProfile, type NativeScalarChange, type RedragonNativeFamily,
} from './redragon-native-config.ts';

// Instance/firmware identity is fixture metadata. Config slots use the native GET.
export interface NativeIdentity {
  family: RedragonNativeFamily;
  vendorId: number;
  productId: number;
  cid: number;
  mid: number;
  connection: 'usb' | 'receiver';
  instance: string;
  firmware: string;
  profile: string | null;
  online: boolean;
}
export interface NativeRequest {
  owner: symbol;
  sequence: number;
  context: string;
  kind: 'host-identity' | 'read' | 'write';
  frame?: Uint8Array;
}
export interface NativeReply {
  owner: symbol;
  sequence: number;
  context: string;
  kind: 'host-identity' | 'read' | 'ack';
  identity?: NativeIdentity;
  frame?: Uint8Array;
}
export interface NativeSyntheticPeer {
  readonly kind: 'synthetic';
  context(): string;
  exchange(request: NativeRequest, signal: AbortSignal): Promise<NativeReply>;
}
export interface NativeSnapshot extends NativeImage {
  revision: number;
  identity: NativeIdentity;
  profile: NativeProfile;
  writable: boolean;
}
type State = 'needs-read' | 'ready' | 'quarantined' | 'closed';
interface Lease { owner: symbol; poisoned: boolean; }
const leases = new WeakMap<NativeSyntheticPeer, Lease>();
const equal = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
const identityKey = (i: NativeIdentity) => JSON.stringify([
  i.family, i.vendorId, i.productId, i.cid, i.mid, i.connection, i.instance, i.firmware, i.profile, i.online,
]);
const copySnapshot = (s: NativeSnapshot): NativeSnapshot => ({
  ...s, raw: s.raw.slice(), scalars: { ...s.scalars }, identity: { ...s.identity },
  profile: { ...s.profile, raw: s.profile.raw.slice() },
});

export class RedragonNativeSyntheticSession {
  #peer: NativeSyntheticPeer;
  #family: RedragonNativeFamily;
  #owner = Symbol('redragon-native');
  #lease: Lease;
  #context: string;
  #timeout: number;
  #state: State = 'needs-read';
  #busy = false;
  #sequence = 0;
  #revision = 0;
  #inFlight = 0;
  #pending: AbortController | null = null;
  #snapshot: NativeSnapshot | null = null;
  #pinnedIdentity: string | null = null;
  #pinnedProfile: Uint8Array | null = null;

  constructor(peer: NativeSyntheticPeer, family: RedragonNativeFamily, timeoutMs = 1000) {
    nativeFamily(family);
    if (peer.kind !== 'synthetic') throw new RedragonNativeError('synthetic-only');
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 30000) {
      throw new RedragonNativeError('invalid-timeout');
    }
    const context = peer.context();
    if (!context) throw new RedragonNativeError('missing-context');
    if (leases.has(peer)) throw new RedragonNativeError('peer-owned-or-quarantined');
    this.#peer = peer; this.#family = family; this.#context = context; this.#timeout = timeoutMs;
    this.#lease = { owner: this.#owner, poisoned: false };
    leases.set(peer, this.#lease);
  }
  get state(): State { return this.#state; }
  get snapshot(): NativeSnapshot | null {
    return !this.#busy && this.#snapshot ? copySnapshot(this.#snapshot) : null;
  }
  close(): void {
    this.#state = 'closed'; this.#snapshot = null;
    this.#pending?.abort(new RedragonNativeError('closed'));
    this.#releaseClosedLease();
  }
  #releaseClosedLease(): void {
    if (this.#state === 'closed' && this.#inFlight === 0 && !this.#lease.poisoned
        && leases.get(this.#peer) === this.#lease) leases.delete(this.#peer);
  }
  #quarantine(): void {
    this.#lease.poisoned = true;
    this.#snapshot = null;
    if (this.#state !== 'closed') this.#state = 'quarantined';
  }
  #check(): void {
    if (this.#state === 'closed' || this.#state === 'quarantined') throw new RedragonNativeError(this.#state);
    if (this.#peer.context() !== this.#context) {
      this.#quarantine(); throw new RedragonNativeError('context-changed');
    }
  }
  async #exchange(kind: NativeRequest['kind'], frame?: Uint8Array): Promise<NativeReply> {
    this.#check();
    const sequence = ++this.#sequence, controller = new AbortController();
    this.#pending = controller;
    let rejectAbort!: (reason: unknown) => void;
    const aborted = new Promise<never>((_, reject) => { rejectAbort = reject; });
    const onAbort = () => rejectAbort(controller.signal.reason);
    controller.signal.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => {
      this.#quarantine(); controller.abort(new RedragonNativeError('timeout'));
    }, this.#timeout);
    this.#inFlight++;
    const operation = Promise.resolve().then(() => {
      if (controller.signal.aborted) throw controller.signal.reason;
      return this.#peer.exchange({ owner: this.#owner, sequence, context: this.#context,
        kind, frame: frame?.slice() }, controller.signal);
    });
    const settled = () => { this.#inFlight--; this.#releaseClosedLease(); };
    operation.then(settled, settled);
    try {
      const reply = await Promise.race([operation, aborted]);
      this.#check();
      if (!reply || reply.owner !== this.#owner || reply.sequence !== sequence || reply.context !== this.#context
          || reply.kind !== (kind === 'write' ? 'ack' : kind)) {
        this.#quarantine(); throw new RedragonNativeError('uncorrelated-response');
      }
      return { ...reply, identity: reply.identity && { ...reply.identity }, frame: reply.frame?.slice() };
    } finally {
      clearTimeout(timer); controller.signal.removeEventListener('abort', onAbort); this.#pending = null;
    }
  }
  async #identity(): Promise<NativeIdentity> {
    const reply = await this.#exchange('host-identity');
    const i = reply.identity, d = nativeFamily(this.#family);
    if (!i || i.family !== this.#family || i.cid !== 23 || i.mid !== d.mid || i.vendorId !== 0x3554
        || !['usb', 'receiver'].includes(i.connection)
        || !(i.connection === 'usb' ? i.productId === d.mousePid : d.receiverPids.some(pid => pid === i.productId))
        || typeof i.instance !== 'string' || !i.instance || typeof i.firmware !== 'string' || !i.firmware
        || !(i.profile === null || typeof i.profile === 'string' && i.profile.length > 0) || i.online !== true) {
      if (this.#pinnedIdentity !== null) this.#quarantine();
      throw new RedragonNativeError('unproven-or-wrong-identity');
    }
    if (this.#pinnedIdentity !== null && identityKey(i) !== this.#pinnedIdentity) {
      this.#quarantine(); throw new RedragonNativeError('identity-or-profile-changed');
    }
    return { ...i };
  }
  async #image(): Promise<NativeImage> {
    const raw = new Uint8Array(192);
    for (let address = 0; address < raw.length; address += 10) {
      const request = nativeReadFrame(address, Math.min(10, raw.length - address));
      const reply = await this.#exchange('read', request);
      raw.set(decodeNativeReadFrame(request, reply.frame!), address);
    }
    return decodeNativeImage(this.#family, raw);
  }
  async #fresh(): Promise<NativeSnapshot> {
    const identity = await this.#identity();
    const profile = decodeNativeProfileFrame((await this.#exchange('read', nativeProfileFrame())).frame!);
    if (this.#pinnedProfile !== null && !equal(profile.raw, this.#pinnedProfile)) {
      this.#quarantine(); throw new RedragonNativeError('native-profile-changed');
    }
    const first = await this.#image(), second = await this.#image();
    if (!equal(first.raw, second.raw)) throw new RedragonNativeError('unstable-complete-read');
    const endProfile = decodeNativeProfileFrame((await this.#exchange('read', nativeProfileFrame())).frame!);
    if (!equal(profile.raw, endProfile.raw)) {
      this.#quarantine(); throw new RedragonNativeError('native-profile-changed-during-read');
    }
    const endIdentity = await this.#identity();
    if (identityKey(identity) !== identityKey(endIdentity)) {
      this.#quarantine(); throw new RedragonNativeError('identity-changed-during-read');
    }
    return { ...second, identity, profile, revision: 0, writable: identity.profile !== null };
  }
  #publish(snapshot: NativeSnapshot): NativeSnapshot {
    this.#check();
    snapshot.revision = ++this.#revision;
    this.#pinnedIdentity = identityKey(snapshot.identity);
    this.#pinnedProfile = snapshot.profile.raw.slice();
    this.#snapshot = snapshot; this.#state = 'ready';
    return copySnapshot(snapshot);
  }
  async #run<T>(operation: () => Promise<T>): Promise<T> {
    this.#check();
    if (this.#busy) throw new RedragonNativeError('busy');
    this.#busy = true;
    try { return await operation(); }
    catch (error) {
      this.#snapshot = null;
      if (this.#state !== 'closed' && this.#state !== 'quarantined') this.#state = 'needs-read';
      throw error;
    } finally { this.#busy = false; }
  }
  read(): Promise<NativeSnapshot> { return this.#run(async () => this.#publish(await this.#fresh())); }
  write(change: NativeScalarChange, revision: number): Promise<{ changed: boolean; snapshot: NativeSnapshot }> {
    return this.#run(async () => {
      const base = this.#snapshot;
      if (!base || base.revision !== revision) throw new RedragonNativeError('fresh-snapshot-required');
      if (!base.writable) throw new RedragonNativeError('profile-unproven-read-only');
      const frozen = { ...change } as NativeScalarChange;
      planNativeScalar(base, frozen);
      const before = await this.#fresh();
      if (!equal(base.raw, before.raw)) throw new RedragonNativeError('prewrite-conflict');
      const plan = planNativeScalar(before, frozen);
      if (!plan.changed) return { changed: false, snapshot: this.#publish(before) };
      const ack = await this.#exchange('write', plan.request);
      validateNativeWriteAck(plan.request, ack.frame!);
      const after = await this.#fresh();
      if (!equal(plan.expected.raw, after.raw)) throw new RedragonNativeError('independent-readback-mismatch');
      return { changed: true, snapshot: this.#publish(after) };
    });
  }
}
