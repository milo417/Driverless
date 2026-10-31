import { matchSteelSeriesPrimePlusAdapter } from './steelseries-prime-plus-match';
export { matchSteelSeriesPrimePlusAdapter } from './steelseries-prime-plus-match';
import { createHidCloser } from './hid-close';
import type { HidApi, HidDevice } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions } from './runtime';
import {
  PRIME_PLUS, PRIME_PLUS_POLLING_RATES, copyPrimePlusBytes, primePlusRead,
  primePlusCommand, primePlusDecodeDpi, primePlusDecodePolling, primePlusDecodeActive,
  primePlusDecodeFirmware, primePlusVerifySlot, primePlusEditDpi,
  primePlusEncodeActive, primePlusEncodePolling, primePlusAcknowledgement, primePlusEditDpiTable,
} from './steelseries-prime-plus-codec';

interface PrimePlusConfig { table: Uint8Array; polling: Uint8Array; firmware: Uint8Array }
interface PrimePlusEdit { frame: Uint8Array; expected: PrimePlusConfig }
function sameConfig(a: PrimePlusConfig, b: PrimePlusConfig): boolean {
  return a.table.length === b.table.length && a.polling.length === b.polling.length &&
    a.table.every((value, index) => value === b.table[index]) && a.polling.every((value, index) => value === b.polling[index]) && a.firmware.length === b.firmware.length &&
    a.firmware.every((value, index) => value === b.firmware[index]);
}
function primePlusInput(data: DataView): Uint8Array {
  if (!(data instanceof DataView) || data.byteLength !== 64) throw new Error('Prime+ requires a 64-byte input report.');
  return copyPrimePlusBytes(data);
}
function editableDpi(config: PrimePlusConfig): ReturnType<typeof primePlusDecodeDpi> {
  const table = primePlusDecodeDpi(config.table);
  if (table.dpi.slice(0, table.count).some(value => value === null)) throw new Error('Prime+ DPI settings are unavailable for editing.');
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

class PrimePlusSession extends EventTarget implements MouseSession {
  private readonly token = Symbol('steelseries-prime-plus');
  private readonly aborter = new AbortController();
  private readonly timeout: number;
  private readonly hidApi?: HidApi;
  private tail: Promise<unknown> = Promise.resolve();
  private opening?: Promise<void>;
  private closer?: () => Promise<void>;
  private owned = false;
  private failure?: Error;
  private displayed?: PrimePlusConfig;
  private pending?: { command: number; resolve: (bytes: Uint8Array) => void; reject: (error: Error) => void };

  constructor(private readonly device: OutputDevice, private readonly options: MouseSessionOptions) {
    super();
    this.timeout = options.timeoutMs ?? 1800;
    if (!Number.isInteger(this.timeout) || this.timeout < 20 || this.timeout > 10000) throw new Error('Invalid Prime+ timeout.');
    this.hidApi = options.hidApi ?? (typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { hid?: HidApi }).hid);
    this.hidApi?.addEventListener('disconnect', this.onUnplug);
  }
  private onUnplug = (event: Event): void => {
    if ((event as Event & { device: HidDevice }).device === this.device) this.end(new Error('Prime+ device disconnected.'));
  };
  private onInput = (event: Event): void => {
    try {
      const input = event as Event & { device: OutputDevice; reportId: number; data: DataView };
      if (input.device !== this.device || input.reportId !== 0 || !this.pending) throw new Error('Unexpected Prime+ input report.');
      const bytes = primePlusInput(input.data);
      const pending = this.pending;
      this.pending = undefined;
      pending.resolve(bytes);
    } catch (error) { this.end(error instanceof Error ? error : new Error(String(error))); }
  };
  private check(): void {
    if (this.failure) throw this.failure;
    if (this.options.confirmRead !== true) throw new Error('Explicit confirmation is required for experimental Prime+ reads.');
    if (!matchSteelSeriesPrimePlusAdapter(this.device)) throw new Error('Prime+ identity or descriptor changed.');
    if (this.owned && OWNERS.get(this.device) !== this.token) throw new Error('Prime+ ownership changed.');
  }
  private connected(): void {
    this.check();
    if (!this.owned || !this.device.opened) throw new Error('Connect the Prime+ device first.');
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
      timeoutMs: this.timeout, label: 'Prime+',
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
          abort = () => reject(this.failure ?? new Error('Prime+ session cancelled.'));
          this.aborter.signal.addEventListener('abort', abort, { once: true });
          timer = setTimeout(() => {
            const error = new Error('Prime+ communication timed out. Reconnect before retrying.');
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
      const abort = () => { clearTimeout(timer); reject(this.failure ?? new Error('Prime+ cancelled.')); };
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
    return this.exchange(primePlusCommand(command, ...parameters));
  }
  private async readFirmware(): Promise<Uint8Array> {
    const frame = await this.exchange(primePlusRead('firmware'));
    if (primePlusDecodeFirmware(frame) !== PRIME_PLUS.firmware) throw new Error('Unreviewed Prime+ firmware. Only 1.0.16+c4f2004 is implemented.');
    return frame;
  }
  private async readConfig(): Promise<PrimePlusConfig> {
    const firmware = await this.readFirmware();
    const table = primePlusDecodeDpi(await this.exchange(primePlusRead('dpi')));
    for (let slot = 0; slot < 5; slot++) primePlusVerifySlot(await this.query(0xd3, slot), table, slot);
    if (primePlusDecodeActive(await this.exchange(primePlusRead('active'))).active !== table.active) throw new Error('Prime+ active-stage read disagrees with the DPI table.');
    const polling = primePlusDecodePolling(await this.exchange(primePlusRead('polling')));
    const afterFirmware = await this.readFirmware();
    if (!firmware.every((value, index) => value === afterFirmware[index])) throw new Error('Prime+ full firmware identity changed during the read.');
    return { table: table.frame, polling: polling.frame, firmware };
  }
  private async stableConfig(): Promise<PrimePlusConfig> {
    const first = await this.readConfig();
    const second = await this.readConfig();
    if (!sameConfig(first, second)) throw new EditNeedsRead('Prime+ settings changed during read. Read again before editing.');
    return second;
  }
  private publish(config: PrimePlusConfig): DeviceRuntimeState {
    this.connected();
    const table = primePlusDecodeDpi(config.table), polling = primePlusDecodePolling(config.polling);
    const stages = table.dpi.slice(0, table.count);
    const stageIds = stages.map((_, index) => index + 1);
    const state: DeviceRuntimeState = {
      adapterId: 'steelseries-prime-plus', model: PRIME_PLUS.model, connection: 'wired',
      protocolVersion: `Prime+ ${PRIME_PLUS.firmware}; 64-byte report 0`,
      hardwareVerified: false, writeMode: 'experimental-device',
      telemetry: { firmware: PRIME_PLUS.firmware, activeStage: table.active + 1 },
    };
    if (stages.every((value): value is number => value !== null)) {
      const current = stages[table.active];
      state.dpi = { current, min: 50, max: 18000, step: 50, editableStages: stageIds };
      state.dpiTable = { min: 50, max: 18000, step: 50, minStages: 1, maxStages: 5, axes: 'linked' };
      state.activeDpiStage = { current: table.active + 1, options: stageIds };
      Object.assign(state.telemetry!, { dpiX: current, dpiY: current, dpiStages: stages.map(x => ({ x, y: x })) });
    } else (state.featureIssues ??= []).push({ feature: 'dpi', message: 'Prime+ returned a DPI value outside the reviewed range. Raw values are preserved; DPI editing is unavailable.' });
    if (polling.hz !== null) {
      state.pollingRate = { current: polling.hz, options: [...PRIME_PLUS_POLLING_RATES] };
      state.telemetry!.pollingRateHz = polling.hz;
    } else (state.featureIssues ??= []).push({ feature: 'polling-rate', message: 'Prime+ returned an unsupported polling selector. Other settings remain available.' });
    this.displayed = structuredClone(config);
    this.dispatchEvent(new CustomEvent('statechange', { detail: structuredClone(state) }));
    this.connected();
    return structuredClone(state);
  }
  connect(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      if (!this.owned) {
        if (this.device.opened || OWNERS.has(this.device)) throw new Error('Prime+ device is already open or opening in another session.');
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
  private edit(consent: { confirm: true } | undefined, build: (config: PrimePlusConfig) => PrimePlusEdit): Promise<DeviceRuntimeState> {
    try {
      if (consent?.confirm !== true) throw new Error('Explicit confirmation is required for Prime+ writes.');
      if (!this.displayed) throw this.failure ?? new Error('Read Prime+ settings before editing.');
      const snapshot = structuredClone(this.displayed);
      const edit = build(snapshot);
      return this.enqueue(() => this.write(snapshot, edit));
    } catch (error) { return Promise.reject(error); }
  }
  private async write(snapshot: PrimePlusConfig, edit: PrimePlusEdit): Promise<DeviceRuntimeState> {
    if (!this.displayed) throw new EditNeedsRead('Read Prime+ settings before editing.');
    const before = await this.stableConfig();
    if (!sameConfig(before, snapshot)) throw new EditNeedsRead('Prime+ settings changed since display. Read again before editing.');
    if (sameConfig(before, edit.expected)) return this.publish(before);
    if (edit.frame[0] === 0x5d) primePlusAcknowledgement(await this.exchange(edit.frame));
    else await this.send(edit.frame);
    await this.delay(50);
    if (!sameConfig(await this.stableConfig(), edit.expected)) throw new EditNeedsRead('Prime+ live readback mismatch. No save was sent. Read again before editing.');
    // Native SAVE response is zero-filled; live readback cannot prove power-cycle persistence.
    const save = primePlusCommand(0x59, 0);
    primePlusAcknowledgement(await this.exchange(save));
    await this.delay(200);
    const after = await this.stableConfig();
    if (!sameConfig(after, edit.expected)) throw new EditNeedsRead('Prime+ post-save readback mismatch. Read again before editing.');
    return this.publish(after);
  }
  private dpiEdit(config: PrimePlusConfig, stage: number, value: number): PrimePlusEdit {
    editableDpi(config);
    const frame = primePlusEditDpi(config.table, stage - 1, value);
    const expected = structuredClone(config);
    expected.table = new Uint8Array(64); expected.table.set(frame.subarray(1, 13));
    return { frame, expected };
  }
  setDpi(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => this.dpiEdit(config, primePlusDecodeDpi(config.table).active + 1, value));
  }
  setDpiStage(stage: number, value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => this.dpiEdit(config, stage, value));
  }
  setDpiTable(stages: { x: number; y: number }[], consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => {
      editableDpi(config);
      const frame = primePlusEditDpiTable(config.table, stages), expected = structuredClone(config);
      expected.table = new Uint8Array(64); expected.table.set(frame.subarray(1, 13));
      return { frame, expected };
    });
  }
  setActiveDpiStage(stage: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => {
      const table = editableDpi(config), frame = primePlusEncodeActive(stage - 1, table.count);
      const expected = structuredClone(config); expected.table[1] = stage - 1;
      return { frame, expected };
    });
  }
  setPollingRate(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => {
      if (primePlusDecodePolling(config.polling).hz === null) throw new Error('Prime+ polling rate is unavailable for editing.');
      const frame = primePlusEncodePolling(value), expected = structuredClone(config);
      expected.polling[0] = frame[1];
      return { frame, expected };
    });
  }
  cancel(): void { this.end(new Error('Prime+ session cancelled.')); }
  async disconnect(): Promise<void> { this.cancel(); await this.close(); }
}

export function createSteelSeriesPrimePlusSession(device: HidDevice, options: MouseSessionOptions = {}): MouseSession {
  const output = device as OutputDevice;
  if (!matchSteelSeriesPrimePlusAdapter(device) || !['open', 'close', 'sendReport', 'addEventListener', 'removeEventListener'].every(key => typeof output[key as keyof OutputDevice] === 'function')) throw new Error('No reviewed Prime+ adapter matches this HID device.');
  return new PrimePlusSession(output, { ...options });
}
