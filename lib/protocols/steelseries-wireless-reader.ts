import { getHid, type HidApi, type HidDevice } from '../hid-browser';
import { createHidCloser } from './hid-close';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions, RuntimeAdapterMatch } from './runtime';

interface OutputDevice extends HidDevice, EventTarget {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(id: number, data: BufferSource): Promise<void>;
}

interface WirelessProtocol<Kind, Snapshot> {
  name: string;
  closeLabel: string;
  device: { firmware: string; initialSettleMs: number; spacingMs: number };
  match(device: HidDevice): RuntimeAdapterMatch | null;
  sequence: readonly Kind[];
  read(kind: Kind): Uint8Array;
  decode(kind: Kind, view: DataView): Uint8Array;
  snapshot(frames: Uint8Array[]): Snapshot;
  sameSnapshot(first: Snapshot, second: Snapshot): boolean;
  project(snapshot: NoInfer<Snapshot>): Pick<DeviceRuntimeState, 'telemetry' | 'featureIssues'>;
}

const owners = new WeakMap<HidDevice, symbol>();
const requiredMethods = ['open', 'close', 'sendReport', 'addEventListener', 'removeEventListener'] as const;
const asError = (error: unknown) => error instanceof Error ? error : new Error(String(error));

/** A confirmed GET-only session on a wireless model's wired control interface. */
export class SteelSeriesWirelessReader<Kind, Snapshot> extends EventTarget implements MouseSession {
  private readonly device: OutputDevice;
  private readonly options: MouseSessionOptions;
  private readonly identity: RuntimeAdapterMatch;
  private readonly descriptor: string;
  private readonly timeout: number;
  private readonly hidApi?: HidApi;
  private readonly token: symbol;
  private readonly aborter = new AbortController();
  private readonly close: () => Promise<void>;
  private tail: Promise<unknown> = Promise.resolve();
  private opening?: Promise<void>;
  private failure?: Error;
  private snapshot?: Snapshot;
  private pending?: { kind: Kind; resolve(bytes: Uint8Array): void; reject(error: Error): void };

  constructor(device: HidDevice, options: MouseSessionOptions, private readonly protocol: WirelessProtocol<Kind, Snapshot>) {
    super();
    const match = protocol.match(device);
    const output = device as OutputDevice;
    if (!match || !requiredMethods.every(key => typeof output[key] === 'function')) {
      throw new Error(`No reviewed ${protocol.name} control interface.`);
    }
    this.device = output;
    this.identity = match;
    this.options = { ...options };
    this.timeout = this.options.timeoutMs ?? 1800;
    if (!Number.isInteger(this.timeout) || this.timeout < 20 || this.timeout > 10000) {
      throw new Error(`Invalid ${protocol.name} timeout.`);
    }
    this.descriptor = JSON.stringify(device.collections);
    this.token = Symbol(match.adapterId);
    this.close = createHidCloser({
      device: output,
      ownsDevice: () => owners.get(device) === this.token,
      opening: () => this.opening,
      release: () => { owners.delete(device); },
      timeoutMs: this.timeout,
      label: protocol.closeLabel,
    });
    this.hidApi = this.options.hidApi ?? getHid();
    this.hidApi?.addEventListener('disconnect', this.onUnplug);
  }

  private onUnplug = (event: Event): void => {
    if ((event as Event & { device: HidDevice }).device === this.device) {
      this.end(new Error(`${this.protocol.name} device disconnected.`));
    }
  };

  private onInput = (event: Event): void => {
    const input = event as Event & { device: HidDevice; reportId: number; data: DataView };
    if (input.device !== this.device) return;
    try {
      const pending = this.pending;
      if (input.reportId !== 0 || !pending || !(input.data instanceof DataView)) {
        throw new Error(`Unexpected ${this.protocol.name} input report.`);
      }
      const bytes = this.protocol.decode(pending.kind, input.data);
      this.pending = undefined;
      pending.resolve(bytes);
    } catch (error) {
      this.end(asError(error));
    }
  };

  private check(): void {
    if (this.failure) throw this.failure;
    if (this.options.confirmRead !== true) {
      throw new Error(`Explicit confirmation is required for ${this.protocol.name} reads.`);
    }
    if (!this.protocol.match(this.device) || JSON.stringify(this.device.collections) !== this.descriptor) {
      throw new Error(`${this.protocol.name} identity or descriptor changed.`);
    }
    if (this.opening && owners.get(this.device) !== this.token) {
      throw new Error(`${this.protocol.name} ownership changed.`);
    }
  }

  private connected(): void {
    this.check();
    if (owners.get(this.device) !== this.token || !this.device.opened) {
      throw new Error(`Connect the ${this.protocol.name} first.`);
    }
  }

  private end(error: Error): void {
    if (this.failure) return;
    this.failure = error;
    this.snapshot = undefined;
    this.pending?.reject(error);
    this.pending = undefined;
    this.aborter.abort();
    this.device.removeEventListener('inputreport', this.onInput);
    this.hidApi?.removeEventListener('disconnect', this.onUnplug);
    this.dispatchEvent(new CustomEvent('disconnect', { detail: error }));
    void this.close().catch(() => undefined);
  }

  private async io<T>(operation: () => Promise<T>): Promise<T> {
    this.check();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let abort = () => {};
    try {
      const result = await Promise.race([
        Promise.resolve().then(() => { this.check(); return operation(); }),
        new Promise<never>((_, reject) => {
          abort = () => reject(this.failure ?? new Error(`${this.protocol.name} session cancelled.`));
          this.aborter.signal.addEventListener('abort', abort, { once: true });
          timer = setTimeout(() => {
            const error = new Error(`${this.protocol.name} timed out. Reconnect before retrying.`);
            this.end(error);
            reject(error);
          }, this.timeout);
        }),
      ]);
      this.check();
      return result;
    } finally {
      clearTimeout(timer);
      this.aborter.signal.removeEventListener('abort', abort);
    }
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const task = this.tail.then(async () => {
      try {
        this.check();
        return await operation();
      } catch (error) {
        this.end(asError(error));
        throw error;
      }
    });
    this.tail = task.catch(() => undefined);
    return task;
  }

  private delay(milliseconds: number): Promise<void> {
    this.connected();
    return new Promise((resolve, reject) => {
      const abort = () => {
        clearTimeout(timer);
        reject(this.failure ?? new Error(`${this.protocol.name} cancelled.`));
      };
      const timer = setTimeout(() => {
        this.aborter.signal.removeEventListener('abort', abort);
        resolve();
      }, milliseconds);
      this.aborter.signal.addEventListener('abort', abort, { once: true });
    });
  }

  private async query(kind: Kind): Promise<Uint8Array> {
    await this.delay(this.protocol.device.spacingMs);
    return this.io(async () => {
      this.connected();
      if (this.pending) throw new Error(`Concurrent ${this.protocol.name} request.`);
      const reply = new Promise<Uint8Array>((resolve, reject) => { this.pending = { kind, resolve, reject }; });
      // A synchronous reply can settle before WebHID finishes sending the report.
      void reply.catch(() => undefined);
      await this.device.sendReport(0, Uint8Array.from(this.protocol.read(kind)));
      this.connected();
      return reply;
    });
  }

  private async capture(): Promise<Snapshot> {
    const frames: Uint8Array[] = [];
    for (const kind of this.protocol.sequence) frames.push(await this.query(kind));
    this.connected();
    return this.protocol.snapshot(frames);
  }

  private async readState(): Promise<DeviceRuntimeState> {
    this.connected();
    const first = await this.capture();
    const second = await this.capture();
    if (!this.protocol.sameSnapshot(first, second)) {
      throw new Error(`${this.protocol.name} settings changed during read. Reconnect before retrying.`);
    }
    this.connected();
    const state: DeviceRuntimeState = {
      adapterId: this.identity.adapterId,
      model: this.identity.model,
      connection: 'wired',
      protocolVersion: `${this.protocol.name} reported ${this.protocol.device.firmware}; read-only`,
      writeMode: 'read-only',
      hardwareVerified: false,
      ...this.protocol.project(second),
    };
    this.snapshot = structuredClone(second);
    this.dispatchEvent(new CustomEvent('statechange', { detail: structuredClone(state) }));
    this.connected();
    return structuredClone(state);
  }

  connect(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      if (owners.get(this.device) !== this.token) {
        if (this.device.opened || owners.has(this.device)) {
          throw new Error(`${this.protocol.name} device is already open or opening.`);
        }
        owners.set(this.device, this.token);
        this.device.addEventListener('inputreport', this.onInput);
        await this.io(() => {
          this.opening = this.device.open();
          return this.opening;
        });
        await this.delay(this.protocol.device.initialSettleMs);
      }
      return this.readState();
    });
  }

  read(): Promise<DeviceRuntimeState> { return this.enqueue(() => this.readState()); }

  getRawSnapshot(): Snapshot | null {
    this.check();
    return this.snapshot ? structuredClone(this.snapshot) : null;
  }

  private readOnlyError(): Error {
    this.check();
    return new Error(`${this.protocol.name} adapter is read-only; configuration writes are unavailable.`);
  }
  async setDpi(): Promise<never> { throw this.readOnlyError(); }
  async setPollingRate(): Promise<never> { throw this.readOnlyError(); }
  async setDpiStage(): Promise<never> { throw this.readOnlyError(); }
  async setDpiTable(): Promise<never> { throw this.readOnlyError(); }
  async setDpiColor(): Promise<never> { throw this.readOnlyError(); }
  async setSettingGroup(): Promise<never> { throw this.readOnlyError(); }
  async setActiveDpiStage(): Promise<never> { throw this.readOnlyError(); }
  async setLiftOffDistance(): Promise<never> { throw this.readOnlyError(); }
  async setDebounce(): Promise<never> { throw this.readOnlyError(); }
  async setMotionSync(): Promise<never> { throw this.readOnlyError(); }
  async setAngleSnapping(): Promise<never> { throw this.readOnlyError(); }
  async setAngleTuning(): Promise<never> { throw this.readOnlyError(); }
  async setSleepTimeout(): Promise<never> { throw this.readOnlyError(); }
  async setButtonMapping(): Promise<never> { throw this.readOnlyError(); }
  async setButtonAction(): Promise<never> { throw this.readOnlyError(); }
  async setKeyboardBinding(): Promise<never> { throw this.readOnlyError(); }
  async setButtonParameters(): Promise<never> { throw this.readOnlyError(); }
  async setMacro(): Promise<never> { throw this.readOnlyError(); }
  async deleteMacro(): Promise<never> { throw this.readOnlyError(); }
  async setMacroBinding(): Promise<never> { throw this.readOnlyError(); }

  cancel(): void { this.end(new Error(`${this.protocol.name} session cancelled.`)); }

  async disconnect(): Promise<void> {
    this.cancel();
    await this.close();
  }
}
