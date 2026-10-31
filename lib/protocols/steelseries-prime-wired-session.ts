import { matchSteelSeriesPrimeWiredAdapter } from './steelseries-prime-wired-match';
export { matchSteelSeriesPrimeWiredAdapter } from './steelseries-prime-wired-match';
import { createHidCloser } from './hid-close';
import type { HidApi, HidDevice } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions } from './runtime';
import {
  PRIME_WIRED, PRIME_WIRED_POLLING_RATES, copyPrimeWiredBytes, primeWiredRead,
  primeWiredCommand, primeWiredDecodeDpi, primeWiredDecodePolling, primeWiredDecodeActive,
  primeWiredDecodeFirmware, primeWiredVerifySlot, primeWiredEditDpi,
  primeWiredEncodeActive, primeWiredEncodePolling, primeWiredAcknowledgement, primeWiredEditDpiTable,
} from './steelseries-prime-wired-codec';

interface PrimeWiredConfig { firmware: Uint8Array; table: Uint8Array; polling: Uint8Array }
interface PrimeWiredEdit { frame: Uint8Array; expected: PrimeWiredConfig }
function sameConfig(a: PrimeWiredConfig, b: PrimeWiredConfig): boolean {
  return a.firmware.length === b.firmware.length && a.firmware.every((value, index) => value === b.firmware[index]) &&
    a.table.length === b.table.length && a.polling.length === b.polling.length &&
    a.table.every((value, index) => value === b.table[index]) && a.polling.every((value, index) => value === b.polling[index]);
}
function primeWiredInput(data: DataView): Uint8Array {
  if (!(data instanceof DataView) || data.byteLength !== 64) throw new Error('Prime requires a 64-byte input report.');
  return copyPrimeWiredBytes(data);
}
function editableDpi(config: PrimeWiredConfig): ReturnType<typeof primeWiredDecodeDpi> {
  const table = primeWiredDecodeDpi(config.table);
  if (table.dpi.slice(0, table.count).some(value => value === null)) throw new Error('Prime DPI settings are unavailable for editing.');
  return table;
}

interface OutputDevice extends HidDevice, EventTarget {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(id: number, data: BufferSource): Promise<void>;
}
const OWNERS = new WeakMap<object, symbol>();
class EditNeedsRead extends Error {}

class PrimeWiredSession extends EventTarget implements MouseSession {
  private readonly token = Symbol('steelseries-prime-wired');
  private readonly aborter = new AbortController();
  private readonly timeout: number;
  private readonly hidApi?: HidApi;
  private tail: Promise<unknown> = Promise.resolve();
  private opening?: Promise<void>;
  private closer?: () => Promise<void>;
  private owned = false;
  private failure?: Error;
  private displayed?: PrimeWiredConfig;
  private pending?: { command: number; resolve: (bytes: Uint8Array) => void; reject: (error: Error) => void };

  constructor(private readonly device: OutputDevice, private readonly options: MouseSessionOptions) {
    super();
    this.timeout = options.timeoutMs ?? 1800;
    if (!Number.isInteger(this.timeout) || this.timeout < 20 || this.timeout > 10000) throw new Error('Invalid Prime timeout.');
    this.hidApi = options.hidApi ?? (typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { hid?: HidApi }).hid);
    this.hidApi?.addEventListener('disconnect', this.onUnplug);
  }
  private onUnplug = (event: Event): void => {
    if ((event as Event & { device: HidDevice }).device === this.device) this.end(new Error('Prime device disconnected.'));
  };
  private onInput = (event: Event): void => {
    try {
      const input = event as Event & { device: OutputDevice; reportId: number; data: DataView };
      if (input.device !== this.device || input.reportId !== 0 || !this.pending) throw new Error('Unexpected Prime input report.');
      const bytes = primeWiredInput(input.data);
      const pending = this.pending;
      this.pending = undefined;
      pending.resolve(bytes);
    } catch (error) { this.end(error instanceof Error ? error : new Error(String(error))); }
  };
  private check(): void {
    if (this.failure) throw this.failure;
    if (this.options.confirmRead !== true) throw new Error('Explicit confirmation is required for experimental Prime reads.');
    if (!matchSteelSeriesPrimeWiredAdapter(this.device)) throw new Error('Prime identity or descriptor changed.');
    if (this.owned && OWNERS.get(this.device) !== this.token) throw new Error('Prime ownership changed.');
  }
  private connected(): void {
    this.check();
    if (!this.owned || !this.device.opened) throw new Error('Connect the Prime device first.');
  }
  private end(error: Error): void {
    if (this.failure) return;
    this.failure = error;
    this.displayed = undefined;
    this.pending?.reject(error);
    this.pending = undefined;
    this.aborter.abort();
    this.hidApi?.removeEventListener('disconnect', this.onUnplug);
    this.device.removeEventListener('inputreport', this.onInput);
    this.dispatchEvent(new CustomEvent('disconnect', { detail: error }));
    void this.close().catch(() => undefined);
  }
  private close(): Promise<void> {
    this.closer ??= createHidCloser({ device: this.device,
      ownsDevice: () => this.owned && OWNERS.get(this.device) === this.token,
      opening: () => this.opening,
      release: () => { if (OWNERS.get(this.device) === this.token) OWNERS.delete(this.device); this.owned = false; },
      timeoutMs: this.timeout, label: 'Prime',
    });
    return this.closer();
  }
  private async io<T>(operation: () => Promise<T>): Promise<T> {
    this.check();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let abort = () => {};
    try {
      const value = await Promise.race([
        Promise.resolve().then(() => { this.check(); return operation(); }),
        new Promise<never>((_, reject) => {
          abort = () => reject(this.failure ?? new Error('Prime session cancelled.'));
          this.aborter.signal.addEventListener('abort', abort, { once: true });
          timer = setTimeout(() => {
            const error = new Error('Prime communication timed out. Reconnect before retrying.');
            this.end(error); reject(error);
          }, this.timeout);
        }),
      ]);
      this.check();
      return value;
    } finally { clearTimeout(timer); this.aborter.signal.removeEventListener('abort', abort); }
  }
  private delay(milliseconds: number): Promise<void> {
    this.check();
    return new Promise((resolve, reject) => {
      const abort = () => { clearTimeout(timer); reject(this.failure ?? new Error('Prime cancelled.')); };
      const timer = setTimeout(() => { this.aborter.signal.removeEventListener('abort', abort); resolve(); }, milliseconds);
      this.aborter.signal.addEventListener('abort', abort, { once: true });
    });
  }
  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const task = this.tail.then(async () => {
      try { this.check(); return await operation(); }
      catch (error) {
        if (error instanceof EditNeedsRead) this.displayed = undefined;
        else this.end(error instanceof Error ? error : new Error(String(error)));
        throw error;
      }
    });
    this.tail = task.catch(() => undefined);
    return task;
  }
  private async exchange(frame: Uint8Array): Promise<Uint8Array> {
    this.connected();
    await this.delay(30);
    return this.io(async () => {
      const reply = new Promise<Uint8Array>((resolve, reject) => { this.pending = { command: frame[0], resolve, reject }; });
      void reply.catch(() => undefined);
      await this.device.sendReport(0, Uint8Array.from(frame));
      this.check();
      return reply;
    });
  }
  private async send(frame: Uint8Array): Promise<void> {
    this.connected(); await this.delay(30);
    await this.io(() => this.device.sendReport(0, Uint8Array.from(frame)));
  }
  private query(command: number, ...parameters: number[]): Promise<Uint8Array> {
    return this.exchange(primeWiredCommand(command, ...parameters));
  }
  private async readFirmware(): Promise<Uint8Array> {
    const frame = await this.exchange(primeWiredRead('firmware'));
    if (primeWiredDecodeFirmware(frame) !== PRIME_WIRED.firmware) throw new Error('Unreviewed Prime firmware. Only 1.0.15+4244c08 is implemented.');
    return frame;
  }
  private async readConfig(): Promise<PrimeWiredConfig> {
    const firmware = await this.readFirmware();
    const table = primeWiredDecodeDpi(await this.exchange(primeWiredRead('dpi')));
    for (let slot = 0; slot < 5; slot++) primeWiredVerifySlot(await this.query(0xd3, slot), table, slot);
    if (primeWiredDecodeActive(await this.exchange(primeWiredRead('active'))).active !== table.active) throw new Error('Prime active-stage read disagrees with the DPI table.');
    const polling = primeWiredDecodePolling(await this.exchange(primeWiredRead('polling')));
    const afterFirmware = await this.readFirmware();
    if (!firmware.every((value, index) => value === afterFirmware[index])) throw new Error('Prime full firmware identity changed during the read.');
    return { firmware, table: table.frame, polling: polling.frame };
  }
  private async stableConfig(): Promise<PrimeWiredConfig> {
    const first = await this.readConfig();
    const second = await this.readConfig();
    if (!sameConfig(first, second)) throw new EditNeedsRead('Prime settings changed during read. Read again before editing.');
    return second;
  }
  private publish(config: PrimeWiredConfig): DeviceRuntimeState {
    this.connected();
    const table = primeWiredDecodeDpi(config.table), polling = primeWiredDecodePolling(config.polling);
    const stages = table.dpi.slice(0, table.count);
    const stageIds = stages.map((_, index) => index + 1);
    const state: DeviceRuntimeState = {
      adapterId: 'steelseries-prime-wired', model: PRIME_WIRED.model, connection: 'wired',
      protocolVersion: `Prime ${PRIME_WIRED.firmware}; 64-byte report 0`,
      hardwareVerified: false, writeMode: 'experimental-device',
      telemetry: { firmware: PRIME_WIRED.firmware, activeStage: table.active + 1 },
    };
    if (stages.every((value): value is number => value !== null)) {
      const current = stages[table.active];
      state.dpi = { current, min: 50, max: 18000, step: 50, editableStages: stageIds };
      state.activeDpiStage = { current: table.active + 1, options: stageIds };
      state.dpiTable = { min: 50, max: 18000, step: 50, minStages: 1, maxStages: 5, axes: 'linked' };
      Object.assign(state.telemetry!, { dpiX: current, dpiY: current, dpiStages: stages.map(x => ({ x, y: x })) });
    } else (state.featureIssues ??= []).push({ feature: 'dpi', message: 'Prime returned a DPI value outside the reviewed range. Raw values are preserved; DPI editing is unavailable.' });
    if (polling.hz !== null) {
      state.pollingRate = { current: polling.hz, options: [...PRIME_WIRED_POLLING_RATES] };
      state.telemetry!.pollingRateHz = polling.hz;
    } else (state.featureIssues ??= []).push({ feature: 'polling-rate', message: 'Prime returned an unsupported polling selector. Other settings remain available.' });
    this.displayed = structuredClone(config);
    this.dispatchEvent(new CustomEvent('statechange', { detail: structuredClone(state) }));
    this.connected();
    return structuredClone(state);
  }
  connect(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      if (!this.owned) {
        if (this.device.opened || OWNERS.has(this.device)) throw new Error('Prime device is already open or opening in another session.');
        OWNERS.set(this.device, this.token);
        this.owned = true;
        this.device.addEventListener('inputreport', this.onInput);
        await this.io(() => { this.opening = this.device.open(); return this.opening; });
        await this.delay(500);
      }
      return this.publish(await this.stableConfig());
    });
  }
  read(): Promise<DeviceRuntimeState> { return this.enqueue(async () => this.publish(await this.stableConfig())); }
  private edit(consent: { confirm: true } | undefined, build: (config: PrimeWiredConfig) => PrimeWiredEdit): Promise<DeviceRuntimeState> {
    try {
      if (consent?.confirm !== true) throw new Error('Explicit confirmation is required for Prime writes.');
      if (!this.displayed) throw this.failure ?? new Error('Read Prime settings before editing.');
      const snapshot = structuredClone(this.displayed);
      const edit = build(snapshot);
      return this.enqueue(() => this.write(snapshot, edit));
    } catch (error) { return Promise.reject(error); }
  }
  private async write(snapshot: PrimeWiredConfig, edit: PrimeWiredEdit): Promise<DeviceRuntimeState> {
    if (!this.displayed) throw new EditNeedsRead('Read Prime settings before editing.');
    const before = await this.stableConfig();
    if (!sameConfig(before, snapshot)) throw new EditNeedsRead('Prime settings changed since display. Read again before editing.');
    if (sameConfig(before, edit.expected)) return this.publish(before);
    if (edit.frame[0] === 0x5d) primeWiredAcknowledgement(await this.exchange(edit.frame));
    else await this.send(edit.frame);
    await this.delay(50);
    if (!sameConfig(await this.stableConfig(), edit.expected)) throw new EditNeedsRead('Prime live readback mismatch. No save was sent. Read again before editing.');
    // Native SAVE response is zero-filled; live readback cannot prove power-cycle persistence.
    const save = primeWiredCommand(0x59, 0);
    primeWiredAcknowledgement(await this.exchange(save));
    await this.delay(200);
    const after = await this.stableConfig();
    if (!sameConfig(after, edit.expected)) throw new EditNeedsRead('Prime post-save readback mismatch. Read again before editing.');
    return this.publish(after);
  }
  private dpiEdit(config: PrimeWiredConfig, stage: number, value: number): PrimeWiredEdit {
    editableDpi(config);
    const frame = primeWiredEditDpi(config.table, stage - 1, value);
    const expected = structuredClone(config);
    expected.table = new Uint8Array(64); expected.table.set(frame.subarray(1, 13));
    return { frame, expected };
  }
  setDpi(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => this.dpiEdit(config, primeWiredDecodeDpi(config.table).active + 1, value));
  }
  setDpiStage(stage: number, value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => this.dpiEdit(config, stage, value));
  }
  setDpiTable(stages: { x: number; y: number }[], consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => {
      editableDpi(config);
      const frame = primeWiredEditDpiTable(config.table, stages), expected = structuredClone(config);
      expected.table = new Uint8Array(64); expected.table.set(frame.subarray(1, 13));
      return { frame, expected };
    });
  }
  setActiveDpiStage(stage: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => {
      const table = editableDpi(config), frame = primeWiredEncodeActive(stage - 1, table.count);
      const expected = structuredClone(config); expected.table[1] = stage - 1;
      return { frame, expected };
    });
  }
  setPollingRate(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => {
      if (primeWiredDecodePolling(config.polling).hz === null) throw new Error('Prime polling rate is unavailable for editing.');
      const frame = primeWiredEncodePolling(value), expected = structuredClone(config);
      expected.polling[0] = frame[1];
      return { frame, expected };
    });
  }
  cancel(): void { this.end(new Error('Prime session cancelled.')); }
  async disconnect(): Promise<void> { this.cancel(); await this.close(); }
}

export function createSteelSeriesPrimeWiredSession(device: HidDevice, options: MouseSessionOptions = {}): MouseSession {
  const output = device as OutputDevice;
  if (!matchSteelSeriesPrimeWiredAdapter(device) || !['open', 'close', 'sendReport', 'addEventListener', 'removeEventListener'].every(key => typeof output[key as keyof OutputDevice] === 'function')) throw new Error('No reviewed Prime adapter matches this HID device.');
  return new PrimeWiredSession(output, { ...options });
}
