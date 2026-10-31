import { matchSteelSeriesRival3Gen2Adapter } from './steelseries-rival3-gen2-match';
export { matchSteelSeriesRival3Gen2Adapter } from './steelseries-rival3-gen2-match';
import { createHidCloser } from './hid-close';
import type { HidApi, HidDevice } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions } from './runtime';
import {
  RIVAL3_GEN2, RIVAL3_GEN2_POLLING_RATES, copyRival3Gen2Bytes, rival3Gen2Read,
  rival3Gen2Command, rival3Gen2DecodeMapping, rival3Gen2EditMapping, rival3Gen2DecodeDpi, rival3Gen2DecodePolling, rival3Gen2DecodeActive,
  rival3Gen2DecodeFirmware, rival3Gen2VerifySlot, rival3Gen2VerifyX, rival3Gen2DpiOptions, rival3Gen2EditDpi,
  rival3Gen2EncodeActive, rival3Gen2EncodePolling, rival3Gen2Acknowledgement, rival3Gen2EditDpiTable,
} from './steelseries-rival3-gen2-codec';

interface Rival3Gen2Config { firmware: Uint8Array; table: Uint8Array; polling: Uint8Array; mapping: Uint8Array }
interface Rival3Gen2Edit { frame: Uint8Array; expected: Rival3Gen2Config }
function sameConfig(a: Rival3Gen2Config, b: Rival3Gen2Config): boolean {
  return a.firmware.length === b.firmware.length && a.firmware.every((value, index) => value === b.firmware[index]) &&
    a.table.length === b.table.length && a.polling.length === b.polling.length && a.mapping.length === b.mapping.length &&
    a.mapping.every((value, index) => value === b.mapping[index]) &&
    a.table.every((value, index) => value === b.table[index]) && a.polling.every((value, index) => value === b.polling[index]);
}
function rival3Gen2Input(data: DataView): Uint8Array {
  if (!(data instanceof DataView) || data.byteLength !== 64) throw new Error('Rival 3 Gen 2 requires a 64-byte input report.');
  return copyRival3Gen2Bytes(data);
}
function editableDpi(config: Rival3Gen2Config): ReturnType<typeof rival3Gen2DecodeDpi> {
  const table = rival3Gen2DecodeDpi(config.table);
  if (table.dpi.slice(0, table.count).some(value => value.x === null || value.y === null)) throw new Error('Rival 3 Gen 2 DPI settings are unavailable for editing.');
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

class Rival3Gen2Session extends EventTarget implements MouseSession {
  private readonly token = Symbol('steelseries-rival3-gen2');
  private readonly aborter = new AbortController();
  private readonly timeout: number;
  private readonly hidApi?: HidApi;
  private tail: Promise<unknown> = Promise.resolve();
  private opening?: Promise<void>;
  private closer?: () => Promise<void>;
  private owned = false;
  private failure?: Error;
  private displayed?: Rival3Gen2Config;
  private pending?: { command: number; resolve: (bytes: Uint8Array) => void; reject: (error: Error) => void };

  constructor(private readonly device: OutputDevice, private readonly options: MouseSessionOptions) {
    super();
    this.timeout = options.timeoutMs ?? 1800;
    if (!Number.isInteger(this.timeout) || this.timeout < 20 || this.timeout > 10000) throw new Error('Invalid Rival 3 Gen 2 timeout.');
    this.hidApi = options.hidApi ?? (typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { hid?: HidApi }).hid);
    this.hidApi?.addEventListener('disconnect', this.onUnplug);
  }
  private onUnplug = (event: Event): void => {
    if ((event as Event & { device: HidDevice }).device === this.device) this.end(new Error('Rival 3 Gen 2 device disconnected.'));
  };
  private onInput = (event: Event): void => {
    try {
      const input = event as Event & { device: OutputDevice; reportId: number; data: DataView };
      if (input.device !== this.device || input.reportId !== 0 || !this.pending) throw new Error('Unexpected Rival 3 Gen 2 input report.');
      const bytes = rival3Gen2Input(input.data);
      if (bytes[0] !== this.pending.command) throw new Error('Rival 3 Gen 2 reply does not match the pending command.');
      const pending = this.pending;
      this.pending = undefined;
      pending.resolve(bytes);
    } catch (error) { this.end(error instanceof Error ? error : new Error(String(error))); }
  };
  private check(): void {
    if (this.failure) throw this.failure;
    if (this.options.confirmRead !== true) throw new Error('Explicit confirmation is required for experimental Rival 3 Gen 2 reads.');
    if (!matchSteelSeriesRival3Gen2Adapter(this.device)) throw new Error('Rival 3 Gen 2 identity or descriptor changed.');
    if (this.owned && OWNERS.get(this.device) !== this.token) throw new Error('Rival 3 Gen 2 ownership changed.');
  }
  private connected(): void {
    this.check();
    if (!this.owned || !this.device.opened) throw new Error('Connect the Rival 3 Gen 2 device first.');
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
      timeoutMs: this.timeout, label: 'Rival 3 Gen 2',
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
          abort = () => reject(this.failure ?? new Error('Rival 3 Gen 2 session cancelled.'));
          this.aborter.signal.addEventListener('abort', abort, { once: true });
          timer = setTimeout(() => {
            const error = new Error('Rival 3 Gen 2 communication timed out. Reconnect before retrying.');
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
      const abort = () => { clearTimeout(timer); reject(this.failure ?? new Error('Rival 3 Gen 2 cancelled.')); };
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
    await this.delay(10);
    return this.io(async () => {
      const reply = new Promise<Uint8Array>((resolve, reject) => { this.pending = { command: frame[0], resolve, reject }; });
      void reply.catch(() => undefined);
      await this.device.sendReport(0, Uint8Array.from(frame));
      this.check();
      return reply;
    });
  }
  private query(command: number, ...parameters: number[]): Promise<Uint8Array> {
    return this.exchange(rival3Gen2Command(command, ...parameters));
  }
  private async readFirmware(): Promise<Uint8Array> {
    const frame = await this.exchange(rival3Gen2Read('firmware'));
    if (rival3Gen2DecodeFirmware(frame) !== RIVAL3_GEN2.firmware) throw new Error('Unreviewed Rival 3 Gen 2 firmware. Only 1.1.6 +e57ff6a1 is implemented.');
    return frame;
  }
  private async readConfig(): Promise<Rival3Gen2Config> {
    const firmware = await this.readFirmware();
    const table = rival3Gen2DecodeDpi(await this.exchange(rival3Gen2Read('dpi')));
    for (let slot = 0; slot < 5; slot++) rival3Gen2VerifySlot(await this.query(0xb3, slot), table, slot);
    rival3Gen2VerifyX(await this.query(0xad), table);
    if (rival3Gen2DecodeActive(await this.exchange(rival3Gen2Read('active'))).active !== table.active) throw new Error('Rival 3 Gen 2 active-stage read disagrees with the DPI table.');
    const polling = rival3Gen2DecodePolling(await this.exchange(rival3Gen2Read('polling')));
    const mapping = rival3Gen2DecodeMapping(await this.exchange(rival3Gen2Read('mapping')));
    const afterFirmware = await this.readFirmware();
    if (!firmware.every((value, index) => value === afterFirmware[index])) throw new Error('Rival 3 Gen 2 full firmware identity changed during the read.');
    return { firmware, table: table.frame, polling: polling.frame, mapping };
  }
  private async stableConfig(): Promise<Rival3Gen2Config> {
    const first = await this.readConfig();
    const second = await this.readConfig();
    if (!sameConfig(first, second)) throw new EditNeedsRead('Rival 3 Gen 2 settings changed during read. Read again before editing.');
    return second;
  }
  private publish(config: Rival3Gen2Config): DeviceRuntimeState {
    this.connected();
    const table = rival3Gen2DecodeDpi(config.table), polling = rival3Gen2DecodePolling(config.polling);
    const stages = table.dpi.slice(0, table.count);
    const stageIds = stages.map((_, index) => index + 1);
    const state: DeviceRuntimeState = {
      adapterId: 'steelseries-rival3-gen2', model: RIVAL3_GEN2.model, connection: 'wired',
      protocolVersion: `Rival 3 Gen 2 ${RIVAL3_GEN2.firmware}; 64-byte report 0`,
      hardwareVerified: false, writeMode: 'experimental-device',
      telemetry: { firmware: RIVAL3_GEN2.firmware, activeStage: table.active + 1 },
    };
    if (stages.every((value): value is { x: number; y: number } => value.x !== null && value.y !== null)) {
      const current = stages[table.active];
      state.dpi = { current: current.x, min: 200, max: 8500, step: 100, values: rival3Gen2DpiOptions(), editableStages: stageIds, axes: current.x === current.y ? 'xy' : 'x', stageAxes: Object.fromEntries(stages.map((value, index) => [index + 1, value.x === value.y ? 'xy' : 'x'])) };
      state.activeDpiStage = { current: table.active + 1, options: stageIds };
      state.dpiTable = { min: 200, max: 8500, step: 100, minStages: 1, maxStages: 5, axes: 'independent' };
      Object.assign(state.telemetry!, { dpiX: current.x, dpiY: current.y, dpiStages: stages });
    } else (state.featureIssues ??= []).push({ feature: 'dpi', message: 'Rival 3 Gen 2 returned a DPI value outside the reviewed range. Raw values are preserved; DPI editing is unavailable.' });
    if (polling.hz !== null) {
      state.pollingRate = { current: polling.hz, options: [...RIVAL3_GEN2_POLLING_RATES] };
      state.telemetry!.pollingRateHz = polling.hz;
    } else (state.featureIssues ??= []).push({ feature: 'polling-rate', message: 'Rival 3 Gen 2 returned an unsupported polling selector. Other settings remain available.' });
    const mapping = rival3Gen2DecodeMapping(config.mapping);
    const functions = Array.from({ length: 5 }, (_, index) => mapping[1 + index * 5]);
    const primaries = functions.filter(value => value === 1).length;
    state.telemetry!.buttonAssignments = Array.from({ length: 8 }, (_, index) => ({ id: index + 1, type: mapping[1 + index * 5], data: [...mapping.slice(2 + index * 5, 6 + index * 5)] }));
    state.buttonMappings = { buttons: functions.map((current, index) => ({ id: index + 1, current,
      options: current < 1 || current > 5 ? [] : primaries === 0 ? [current, 1] : current === 1 && primaries === 1 ? [1] : [1, 2, 3, 4, 5],
    })) };
    if (functions.some(value => value < 1 || value > 5)) (state.featureIssues ??= []).push({ feature: 'buttons', message: 'A Rival 3 Gen 2 button has an unreviewed action. Its complete raw record is preserved and cannot be edited.' });
    this.displayed = structuredClone(config);
    this.dispatchEvent(new CustomEvent('statechange', { detail: structuredClone(state) }));
    this.connected();
    return structuredClone(state);
  }
  connect(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      if (!this.owned) {
        if (this.device.opened || OWNERS.has(this.device)) throw new Error('Rival 3 Gen 2 device is already open or opening in another session.');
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
  private edit(consent: { confirm: true } | undefined, build: (config: Rival3Gen2Config) => Rival3Gen2Edit): Promise<DeviceRuntimeState> {
    try {
      if (consent?.confirm !== true) throw new Error('Explicit confirmation is required for Rival 3 Gen 2 writes.');
      if (!this.displayed) throw this.failure ?? new Error('Read Rival 3 Gen 2 settings before editing.');
      const snapshot = structuredClone(this.displayed);
      const edit = build(snapshot);
      return this.enqueue(() => this.write(snapshot, edit));
    } catch (error) { return Promise.reject(error); }
  }
  private async write(snapshot: Rival3Gen2Config, edit: Rival3Gen2Edit): Promise<DeviceRuntimeState> {
    if (!this.displayed) throw new EditNeedsRead('Read Rival 3 Gen 2 settings before editing.');
    const before = await this.stableConfig();
    if (!sameConfig(before, snapshot)) throw new EditNeedsRead('Rival 3 Gen 2 settings changed since display. Read again before editing.');
    if (sameConfig(before, edit.expected)) return this.publish(before);
    rival3Gen2Acknowledgement(await this.exchange(edit.frame), edit.frame);
    await this.delay(50);
    if (!sameConfig(await this.stableConfig(), edit.expected)) throw new EditNeedsRead('Rival 3 Gen 2 live readback mismatch. No save was sent. Read again before editing.');
    // Native SAVE commits configuration records; its ACK cannot prove power-cycle persistence.
    const save = rival3Gen2Command(0x11);
    rival3Gen2Acknowledgement(await this.exchange(save), save);
    await this.delay(200);
    const after = await this.stableConfig();
    if (!sameConfig(after, edit.expected)) throw new EditNeedsRead('Rival 3 Gen 2 post-save readback mismatch. Read again before editing.');
    return this.publish(after);
  }
  private dpiEdit(config: Rival3Gen2Config, stage: number, value: number): Rival3Gen2Edit {
    editableDpi(config);
    const frame = rival3Gen2EditDpi(config.table, stage - 1, value);
    const expected = structuredClone(config);
    expected.table = frame.slice(); expected.table[0] = 0xb4;
    return { frame, expected };
  }
  setDpi(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => this.dpiEdit(config, rival3Gen2DecodeDpi(config.table).active + 1, value));
  }
  setDpiStage(stage: number, value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => this.dpiEdit(config, stage, value));
  }
  setDpiTable(stages: { x: number; y: number }[], consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => {
      editableDpi(config);
      const frame = rival3Gen2EditDpiTable(config.table, stages), expected = structuredClone(config);
      expected.table = frame.slice(); expected.table[0] = 0xb4;
      return { frame, expected };
    });
  }
  setActiveDpiStage(stage: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => {
      const table = editableDpi(config), frame = rival3Gen2EncodeActive(stage - 1, table.count);
      const expected = structuredClone(config); expected.table[2] = stage - 1;
      return { frame, expected };
    });
  }
  setPollingRate(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => {
      if (rival3Gen2DecodePolling(config.polling).hz === null) throw new Error('Rival 3 Gen 2 polling rate is unavailable for editing.');
      const frame = rival3Gen2EncodePolling(value), expected = structuredClone(config);
      expected.polling[1] = frame[1];
      return { frame, expected };
    });
  }
  setButtonMapping(button: number, action: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => {
      const frame = rival3Gen2EditMapping(config.mapping, button, action), expected = structuredClone(config);
      expected.mapping = frame.slice(); expected.mapping[0] = 0xaa;
      return { frame, expected };
    });
  }
  cancel(): void { this.end(new Error('Rival 3 Gen 2 session cancelled.')); }
  async disconnect(): Promise<void> { this.cancel(); await this.close(); }
}

export function createSteelSeriesRival3Gen2Session(device: HidDevice, options: MouseSessionOptions = {}): MouseSession {
  const output = device as OutputDevice;
  if (!matchSteelSeriesRival3Gen2Adapter(device) || !['open', 'close', 'sendReport', 'addEventListener', 'removeEventListener'].every(key => typeof output[key as keyof OutputDevice] === 'function')) throw new Error('No reviewed Rival 3 Gen 2 adapter matches this HID device.');
  return new Rival3Gen2Session(output, { ...options });
}
