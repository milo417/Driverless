import {
  CONFIG_SIZE, REPORT_ID, ControlhubError, bytesEqual, controlRequest,
  decodeConfig, integer, memoryRequest, planConfigEdits, requireValue, responseBytes,
} from './teevolution-controlhub-codec.ts';
import type { ConfigEdit, InputReport, SensorProfile } from './teevolution-controlhub-codec.ts';

export interface ControlhubModel extends SensorProfile {
  readonly key: string;
  readonly vendorId: number;
  readonly wiredPids: readonly number[];
  readonly receiverPids: readonly number[];
  readonly cid: number;
  readonly mids: readonly number[];
  readonly maxShortcutKeys: 3;
  readonly admission: 'experimental-unregistered';
}

export interface ControlhubPort {
  readonly descriptor: { readonly vendorId: number; readonly productId: number; readonly connectionKey: string };
  exchange(reportId: number, request: Uint8Array, signal: AbortSignal): Promise<InputReport>;
  // Must discard late reports and settle cancelled exchanges without device writes.
  quiesce(signal: AbortSignal): Promise<void>;
}

export interface ConfigIdentity {
  readonly model: string;
  readonly connectionKey: string;
  readonly productId: number;
  readonly cid: number;
  readonly mid: number;
  readonly connectionType: number;
  readonly firmwareBytes: string;
  readonly profile: number;
  readonly radioAddressBytes: string;
  readonly declaredBatch: 'unresolved' | 'batch1' | 'batch2' | 'not-classified';
}

export interface ConfigSnapshot {
  readonly revision: number;
  readonly identity: ConfigIdentity;
  readonly image: Uint8Array;
  readonly decoded: ReturnType<typeof decodeConfig>;
  readonly verification: 'two-matching-synthetic-or-injected-reads';
}

export interface MutationReceipt {
  readonly attemptedChunks: number;
  readonly independentlyVerifiedChunks: number;
  readonly complete: boolean;
  readonly reason: string | null;
}

interface LoadedConfig { identity: ConfigIdentity; image: Uint8Array }

export function freezeModel(model: ControlhubModel): ControlhubModel {
  return Object.freeze({ ...model, wiredPids: Object.freeze([...model.wiredPids]),
    receiverPids: Object.freeze([...model.receiverPids]), mids: Object.freeze([...model.mids]) });
}

const identityEqual = (a: ConfigIdentity, b: ConfigIdentity): boolean => JSON.stringify(a) === JSON.stringify(b);
const hex = (bytes: Uint8Array) => Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');

export class ControlhubSession {
  readonly #model: ControlhubModel;
  readonly #declaredBatch: ConfigIdentity['declaredBatch'];
  readonly #port: ControlhubPort;
  readonly #descriptor: ControlhubPort['descriptor'];
  readonly #timeoutMs: number;
  #state: 'empty' | 'busy' | 'ready' | 'stale' | 'closed' = 'empty';
  #active: AbortController | null = null;
  #current: ConfigSnapshot | null = null;
  #baseline: LoadedConfig | null = null;
  #revision = 0;
  #mutation: MutationReceipt | null = null;

  constructor(port: ControlhubPort, model: ControlhubModel,
    options: { experimental: true; declaredBatch?: ConfigIdentity['declaredBatch']; timeoutMs?: number }) {
    requireValue(options.experimental === true && model.admission === 'experimental-unregistered', 'EXPERIMENTAL_OPT_IN');
    requireValue(model.sensor === '3395' || model.sensor === '3950', 'SENSOR_DIALECT');
    integer(model.maxDpi, 50, model.sensor === '3395' ? 52000 : 60000);
    requireValue(port.descriptor.vendorId === model.vendorId &&
      [...model.wiredPids, ...model.receiverPids].includes(port.descriptor.productId), 'MODEL_ENDPOINT');
    requireValue(port.descriptor.connectionKey.length > 0, 'CONNECTION_IDENTITY');
    this.#port = port;
    this.#descriptor = Object.freeze({ ...port.descriptor });
    this.#model = freezeModel(model);
    this.#declaredBatch = options.declaredBatch ?? 'unresolved';
    requireValue(['unresolved', 'batch1', 'batch2', 'not-classified'].includes(this.declaredBatch), 'BATCH_LABEL');
    this.#timeoutMs = integer(options.timeoutMs ?? 500, 1, 30000);
  }

  get model() { return this.#model; }
  get declaredBatch() { return this.#declaredBatch; }
  get state() { return this.#state; }
  get currentSnapshot() { return this.#state === 'ready' ? this.#current : null; }
  get lastMutation() { return this.#mutation; }

  close(): void {
    this.#state = 'closed';
    this.#current = null;
    this.#baseline = null;
    this.#active?.abort();
  }

  async #bounded<T>(action: (signal: AbortSignal) => Promise<T>, signal: AbortSignal): Promise<T> {
    requireValue(!signal.aborted, 'ABORTED');
    const controller = new AbortController();
    return new Promise<T>((resolve, reject) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout>;
      const finish = (error: unknown, value?: T) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
        if (error) reject(error); else resolve(value as T);
      };
      const abort = () => { controller.abort(); finish(new ControlhubError('ABORTED')); };
      signal.addEventListener('abort', abort, { once: true });
      timer = setTimeout(() => { controller.abort(); finish(new ControlhubError('TIMEOUT')); }, this.#timeoutMs);
      Promise.resolve().then(() => {
        requireValue(!controller.signal.aborted, 'ABORTED');
        return action(controller.signal);
      }).then(value => finish(null, value), error => finish(error));
    });
  }

  #checkConnection(): void {
    const descriptor = this.#port.descriptor;
    requireValue(descriptor.vendorId === this.#descriptor.vendorId && descriptor.productId === this.#descriptor.productId &&
      descriptor.connectionKey === this.#descriptor.connectionKey, 'CONNECTION_CHANGED');
  }

  async #request(request: Uint8Array, signal: AbortSignal): Promise<Uint8Array> {
    requireValue(this.#state !== 'closed' && !signal.aborted, 'ABORTED');
    this.#checkConnection();
    const response = await this.#bounded(child => this.#port.exchange(REPORT_ID, request.slice(), child), signal);
    requireValue(!signal.aborted, 'ABORTED');
    this.#checkConnection();
    return responseBytes(request, response);
  }

  async #identity(signal: AbortSignal): Promise<ConfigIdentity> {
    const nonce = crypto.getRandomValues(new Uint8Array(4));
    const info = await this.#request(controlRequest(1, nonce), signal);
    const cid = info[9], mid = info[10], connectionType = info[11];
    requireValue(cid === this.model.cid && this.model.mids.includes(mid), 'MODEL_IDENTITY');
    integer(connectionType, 0, 5);
    const pids = connectionType === 2 || connectionType === 3 ? this.model.wiredPids : this.model.receiverPids;
    requireValue(pids.includes(this.#descriptor.productId), 'CONNECTION_TYPE');
    const online = await this.#request(controlRequest(3), signal);
    requireValue(online[5] === 1, 'DEVICE_OFFLINE');
    const version = await this.#request(controlRequest(18), signal);
    const profile = await this.#request(controlRequest(14), signal);
    return Object.freeze({ model: this.model.key, connectionKey: this.#descriptor.connectionKey,
      productId: this.#descriptor.productId, cid, mid, connectionType,
      firmwareBytes: hex(version.subarray(5, 7)), profile: profile[5],
      radioAddressBytes: hex(online.subarray(6, 9)), declaredBatch: this.declaredBatch });
  }

  async #readRange(address: number, length: number, signal: AbortSignal): Promise<Uint8Array> {
    const image = new Uint8Array(length);
    for (let offset = 0; offset < length; offset += 10) {
      const count = Math.min(10, length - offset);
      const response = await this.#request(memoryRequest(8, address + offset, count), signal);
      image.set(response.subarray(5, 5 + count), offset);
    }
    return image;
  }

  async #load(signal: AbortSignal): Promise<LoadedConfig> {
    const identity = await this.#identity(signal);
    const first = await this.#readRange(0, CONFIG_SIZE, signal);
    requireValue(identityEqual(identity, await this.#identity(signal)), 'IDENTITY_CHANGED');
    const second = await this.#readRange(0, CONFIG_SIZE, signal);
    requireValue(identityEqual(identity, await this.#identity(signal)), 'IDENTITY_CHANGED');
    requireValue(bytesEqual(first, second), 'UNSTABLE_CONFIG');
    return { identity, image: second };
  }

  #publish(loaded: LoadedConfig, signal: AbortSignal): ConfigSnapshot {
    requireValue(!signal.aborted && this.#state === 'busy', 'ABORTED');
    this.#checkConnection();
    this.#baseline = { identity: loaded.identity, image: loaded.image.slice() };
    this.#current = Object.freeze({ revision: ++this.#revision, identity: loaded.identity,
      image: loaded.image.slice(), decoded: decodeConfig(loaded.image),
      verification: 'two-matching-synthetic-or-injected-reads' as const });
    return this.#current;
  }

  async #operation<T>(action: (signal: AbortSignal) => Promise<T>, external?: AbortSignal): Promise<T> {
    requireValue(this.#state !== 'closed', 'CLOSED');
    requireValue(this.#state !== 'busy', 'BUSY');
    requireValue(!external?.aborted, 'ABORTED');
    this.#state = 'busy';
    this.#current = null;
    this.#baseline = null;
    const controller = new AbortController();
    this.#active = controller;
    const abort = () => controller.abort();
    external?.addEventListener('abort', abort, { once: true });
    try {
      await this.#bounded(signal => this.#port.quiesce(signal), controller.signal);
      const result = await action(controller.signal);
      requireValue(!controller.signal.aborted, 'ABORTED');
      this.#state = this.#current === null ? 'empty' : 'ready';
      return result;
    } catch (error) {
      this.#current = null;
      this.#baseline = null;
      if ((this.#state as string) !== 'closed') this.#state = 'stale';
      throw error;
    } finally {
      external?.removeEventListener('abort', abort);
      this.#active = null;
    }
  }

  async readSnapshot(signal?: AbortSignal): Promise<ConfigSnapshot> {
    return this.#operation(async child => this.#publish(await this.#load(child), child), signal);
  }

  async readStatus(signal?: AbortSignal) {
    return this.#operation(async child => {
      const identity = await this.#identity(child);
      const battery = await this.#request(controlRequest(4), child);
      requireValue(battery[5] <= 100 && battery[6] <= 1, 'BATTERY_RANGE');
      requireValue(identityEqual(identity, await this.#identity(child)), 'IDENTITY_CHANGED');
      return Object.freeze({ identity, batteryPercent: battery[5], charging: battery[6] === 1,
        voltageRaw: (battery[7] << 8) | battery[8] });
    }, signal);
  }

  async applyEdits(expected: ConfigSnapshot, edits: readonly ConfigEdit[], signal?: AbortSignal): Promise<ConfigSnapshot> {
    requireValue(this.#state !== 'busy', 'BUSY');
    requireValue(this.#state !== 'closed', 'CLOSED');
    requireValue(expected === this.#current && this.#baseline !== null, 'STALE_SNAPSHOT');
    const baseline = this.#baseline;
    const requested = structuredClone(edits);
    for (const edit of requested) {
      if (edit.kind === 'shortcut') requireValue(edit.keys.length <= this.model.maxShortcutKeys, 'DESKTOP_SHORTCUT_LIMIT');
    }
    const plan = planConfigEdits(baseline.image, requested, this.model, baseline.identity.connectionType);
    let attemptedChunks = 0, independentlyVerifiedChunks = 0;
    return this.#operation(async child => {
      this.#mutation = Object.freeze({ attemptedChunks, independentlyVerifiedChunks, complete: false, reason: 'IN_PROGRESS' });
      const before = await this.#load(child);
      requireValue(identityEqual(before.identity, baseline.identity), 'IDENTITY_CHANGED');
      requireValue(bytesEqual(before.image, baseline.image), 'CONFIG_CHANGED');
      for (const patch of plan.patches) {
        for (let offset = 0; offset < patch.after.length; offset += 10) {
          const count = Math.min(10, patch.after.length - offset);
          const address = patch.address + offset;
          const after = patch.after.slice(offset, offset + count);
          requireValue(identityEqual(baseline.identity, await this.#identity(child)), 'IDENTITY_CHANGED');
          const current = await this.#readRange(address, count, child);
          requireValue(bytesEqual(current, patch.before.subarray(offset, offset + count)), 'WRITE_PRECONDITION');
          requireValue(identityEqual(baseline.identity, await this.#identity(child)), 'IDENTITY_CHANGED');
          attemptedChunks++;
          await this.#request(memoryRequest(7, address, count, after), child);
          const actual = await this.#readRange(address, count, child);
          requireValue(bytesEqual(actual, after), 'WRITE_READBACK');
          requireValue(identityEqual(baseline.identity, await this.#identity(child)), 'IDENTITY_CHANGED');
          independentlyVerifiedChunks++;
        }
      }
      const final = plan.patches.length ? await this.#load(child) : before;
      requireValue(identityEqual(baseline.identity, final.identity), 'IDENTITY_CHANGED');
      requireValue(bytesEqual(final.image, plan.image), 'FINAL_CONFIG_MISMATCH');
      const snapshot = this.#publish(final, child);
      this.#mutation = Object.freeze({ attemptedChunks, independentlyVerifiedChunks, complete: true, reason: null });
      return snapshot;
    }, signal).catch(error => {
      this.#mutation = Object.freeze({ attemptedChunks, independentlyVerifiedChunks, complete: false,
        reason: error instanceof ControlhubError ? error.code : 'TRANSPORT_FAILURE' });
      throw error;
    });
  }
}

export const TEEVOLUTION_MODELS = Object.freeze({
  terraBkWh: freezeModel({ key: 'teevolution-terra-bkwh-desktop-1.0.0.43', vendorId: 0x3554,
    wiredPids: [0xf5bb, 0xf522], receiverPids: [0xf520, 0xf523], cid: 14, mids: [2, 3],
    sensor: '3950', maxDpi: 42000, maxShortcutKeys: 3, admission: 'experimental-unregistered' }),
  terraGnOrPackage: freezeModel({ key: 'teevolution-terra-gnor-package-1.1.0.43', vendorId: 0x3554,
    wiredPids: [0xf5bb, 0xf522], receiverPids: [0xf520, 0xf523], cid: 14, mids: [2, 3, 5, 6],
    sensor: '3950', maxDpi: 42000, maxShortcutKeys: 3, admission: 'experimental-unregistered' }),
});
