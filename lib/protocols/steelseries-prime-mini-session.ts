import { matchSteelSeriesPrimeMiniAdapter } from './steelseries-prime-mini-match';
export { matchSteelSeriesPrimeMiniAdapter } from './steelseries-prime-mini-match';
import { createHidCloser } from './hid-close';
import type { HidApi, HidDevice } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions } from './runtime';
import {
  PRIME_MINI, PRIME_MINI_POLLING_RATES, PRIME_MINI_BUTTON_ACTIONS, copyPrimeMiniBytes, primeMiniRead,
  primeMiniCommand, primeMiniDecodeDpi, primeMiniDecodePolling, primeMiniDecodeActive,
  primeMiniDecodeFirmware, primeMiniVerifySlot, primeMiniEditDpi, primeMiniEditDpiTable,
  primeMiniDecodeButtons, primeMiniEditButton,
  primeMiniEncodeActive, primeMiniEncodePolling, primeMiniAcknowledgement,
} from './steelseries-prime-mini-codec';

interface PrimeMiniConfig { firmware: Uint8Array; table: Uint8Array; polling: Uint8Array; buttons: Uint8Array }
interface PrimeMiniEdit { frame: Uint8Array; expected: PrimeMiniConfig }
function sameConfig(a: PrimeMiniConfig, b: PrimeMiniConfig): boolean {
  return a.firmware.length === b.firmware.length && a.firmware.every((value, index) => value === b.firmware[index]) &&
    a.table.length === b.table.length && a.polling.length === b.polling.length &&
    a.buttons.length === b.buttons.length && a.buttons.every((value, index) => value === b.buttons[index]) &&
    a.table.every((value, index) => value === b.table[index]) && a.polling.every((value, index) => value === b.polling[index]);
}
function primeMiniInput(data: DataView): Uint8Array {
  if (!(data instanceof DataView) || data.byteLength !== 64) throw new Error('Prime Mini requires a 64-byte input report.');
  return copyPrimeMiniBytes(data);
}
function editableDpi(config: PrimeMiniConfig): ReturnType<typeof primeMiniDecodeDpi> {
  const table = primeMiniDecodeDpi(config.table);
  if (table.dpi.slice(0, table.count).some(value => value === null)) throw new Error('Prime Mini DPI settings are unavailable for editing.');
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

class PrimeMiniSession extends EventTarget implements MouseSession {
  private readonly token = Symbol('steelseries-prime-mini');
  private readonly aborter = new AbortController();
  private readonly timeout: number;
  private readonly hidApi?: HidApi;
  private tail: Promise<unknown> = Promise.resolve();
  private opening?: Promise<void>;
  private closer?: () => Promise<void>;
  private owned = false;
  private failure?: Error;
  private displayed?: PrimeMiniConfig;
  private pending?: { command: number; resolve: (bytes: Uint8Array) => void; reject: (error: Error) => void };

  constructor(private readonly device: OutputDevice, private readonly options: MouseSessionOptions) {
    super();
    this.timeout = options.timeoutMs ?? 1800;
    if (!Number.isInteger(this.timeout) || this.timeout < 20 || this.timeout > 10000) throw new Error('Invalid Prime Mini timeout.');
    this.hidApi = options.hidApi ?? (typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { hid?: HidApi }).hid);
    this.hidApi?.addEventListener('disconnect', this.onUnplug);
  }
  private onUnplug = (event: Event): void => {
    if ((event as Event & { device: HidDevice }).device === this.device) this.end(new Error('Prime Mini device disconnected.'));
  };
  private onInput = (event: Event): void => {
    try {
      const input = event as Event & { device: OutputDevice; reportId: number; data: DataView };
      if (input.device !== this.device || input.reportId !== 0 || !this.pending) throw new Error('Unexpected Prime Mini input report.');
      const bytes = primeMiniInput(input.data);
      if (bytes[0] !== this.pending.command) throw new Error('Prime Mini reply does not match the pending command.');
      const pending = this.pending;
      this.pending = undefined;
      pending.resolve(bytes);
    } catch (error) { this.end(error instanceof Error ? error : new Error(String(error))); }
  };
  private check(): void {
    if (this.failure) throw this.failure;
    if (this.options.confirmRead !== true) throw new Error('Explicit confirmation is required for experimental Prime Mini reads.');
    if (!matchSteelSeriesPrimeMiniAdapter(this.device)) throw new Error('Prime Mini identity or descriptor changed.');
    if (this.owned && OWNERS.get(this.device) !== this.token) throw new Error('Prime Mini ownership changed.');
  }
  private connected(): void {
    this.check();
    if (!this.owned || !this.device.opened) throw new Error('Connect the Prime Mini device first.');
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
      timeoutMs: this.timeout, label: 'Prime Mini',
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
          abort = () => reject(this.failure ?? new Error('Prime Mini session cancelled.'));
          this.aborter.signal.addEventListener('abort', abort, { once: true });
          timer = setTimeout(() => {
            const error = new Error('Prime Mini communication timed out. Reconnect before retrying.');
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
      const abort = () => { clearTimeout(timer); reject(this.failure ?? new Error('Prime Mini cancelled.')); };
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
    return this.exchange(primeMiniCommand(command, ...parameters));
  }
  private async readFirmware(): Promise<Uint8Array> {
    const frame = await this.exchange(primeMiniRead('firmware'));
    if (primeMiniDecodeFirmware(frame) !== PRIME_MINI.firmware) throw new Error('Unreviewed Prime Mini firmware. Only 1.0.11 +b30061bc is implemented.');
    return frame;
  }
  private async readConfig(): Promise<PrimeMiniConfig> {
    const firmware = await this.readFirmware();
    const table = primeMiniDecodeDpi(await this.exchange(primeMiniRead('dpi')));
    for (let slot = 0; slot < 5; slot++) primeMiniVerifySlot(await this.query(0xac, slot), table, slot);
    if (primeMiniDecodeActive(await this.exchange(primeMiniRead('active'))).active !== table.active) throw new Error('Prime Mini active-stage read disagrees with the DPI table.');
    const polling = primeMiniDecodePolling(await this.exchange(primeMiniRead('polling')));
    const buttons = primeMiniDecodeButtons(await this.exchange(primeMiniRead('buttons')));
    const afterFirmware = await this.readFirmware();
    if (!firmware.every((value, index) => value === afterFirmware[index])) throw new Error('Prime Mini full firmware identity changed during the read.');
    return { firmware, table: table.frame, polling: polling.frame, buttons: buttons.frame };
  }
  private async stableConfig(): Promise<PrimeMiniConfig> {
    const first = await this.readConfig();
    const second = await this.readConfig();
    if (!sameConfig(first, second)) throw new EditNeedsRead('Prime Mini settings changed during read. Read again before editing.');
    return second;
  }
  private publish(config: PrimeMiniConfig): DeviceRuntimeState {
    this.connected();
    const table = primeMiniDecodeDpi(config.table), polling = primeMiniDecodePolling(config.polling);
    const stages = table.dpi.slice(0, table.count);
    const stageIds = stages.map((_, index) => index + 1);
    const state: DeviceRuntimeState = {
      adapterId: 'steelseries-prime-mini', model: PRIME_MINI.model, connection: 'wired',
      protocolVersion: `Prime Mini ${PRIME_MINI.firmware}; 64-byte report 0`,
      hardwareVerified: false, writeMode: 'experimental-device',
      telemetry: { firmware: PRIME_MINI.firmware, activeStage: table.active + 1 },
    };
    if (stages.every((value): value is number => value !== null)) {
      const current = stages[table.active];
      state.dpi = { current, min: 50, max: 18000, step: 50, editableStages: stageIds };
      state.activeDpiStage = { current: table.active + 1, options: stageIds };
      state.dpiTable = { min: 50, max: 18000, step: 50, minStages: 1, maxStages: 5, axes: 'linked' };
      Object.assign(state.telemetry!, { dpiX: current, dpiY: current, dpiStages: stages.map(x => ({ x, y: x })) });
    } else (state.featureIssues ??= []).push({ feature: 'dpi', message: 'Prime Mini returned a DPI value outside the reviewed range. Raw values are preserved; DPI editing is unavailable.' });
    if (polling.hz !== null) {
      state.pollingRate = { current: polling.hz, options: [...PRIME_MINI_POLLING_RATES] };
      state.telemetry!.pollingRateHz = polling.hz;
    } else (state.featureIssues ??= []).push({ feature: 'polling-rate', message: 'Prime Mini returned an unsupported polling selector. Other settings remain available.' });
    const records = primeMiniDecodeButtons(config.buttons).records;
    state.buttonActions = {
      actions: PRIME_MINI_BUTTON_ACTIONS.map(action => ({ id: action.id, label: { ...action.label }, category: 'mouse' })),
      buttons: records.slice(0, 5).map((record, index) => ({ id: index + 1,
        current: PRIME_MINI_BUTTON_ACTIONS.find(action => action.code === record[0])?.id ?? `raw:${record[0].toString(16).padStart(2, '0')}`,
        options: PRIME_MINI_BUTTON_ACTIONS.map(action => action.id) })),
    };
    state.telemetry!.buttonAssignments = records.map((record, index) => ({ id: index + 1, type: record[0], data: [...record.slice(1)] }));
    this.displayed = structuredClone(config);
    this.dispatchEvent(new CustomEvent('statechange', { detail: structuredClone(state) }));
    this.connected();
    return structuredClone(state);
  }
  connect(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      if (!this.owned) {
        if (this.device.opened || OWNERS.has(this.device)) throw new Error('Prime Mini device is already open or opening in another session.');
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
  private edit(consent: { confirm: true } | undefined, build: (config: PrimeMiniConfig) => PrimeMiniEdit): Promise<DeviceRuntimeState> {
    try {
      if (consent?.confirm !== true) throw new Error('Explicit confirmation is required for Prime Mini writes.');
      if (!this.displayed) throw this.failure ?? new Error('Read Prime Mini settings before editing.');
      const snapshot = structuredClone(this.displayed);
      const edit = build(snapshot);
      return this.enqueue(() => this.write(snapshot, edit));
    } catch (error) { return Promise.reject(error); }
  }
  private async write(snapshot: PrimeMiniConfig, edit: PrimeMiniEdit): Promise<DeviceRuntimeState> {
    if (!this.displayed) throw new EditNeedsRead('Read Prime Mini settings before editing.');
    const before = await this.stableConfig();
    if (!sameConfig(before, snapshot)) throw new EditNeedsRead('Prime Mini settings changed since display. Read again before editing.');
    if (sameConfig(before, edit.expected)) return this.publish(before);
    primeMiniAcknowledgement(await this.exchange(edit.frame), edit.frame);
    await this.delay(50);
    if (!sameConfig(await this.stableConfig(), edit.expected)) throw new EditNeedsRead('Prime Mini live readback mismatch. No save was sent. Read again before editing.');
    // Native SAVE commits configuration records; its ACK cannot prove power-cycle persistence.
    const save = primeMiniCommand(0x11);
    primeMiniAcknowledgement(await this.exchange(save), save);
    await this.delay(200);
    const after = await this.stableConfig();
    if (!sameConfig(after, edit.expected)) throw new EditNeedsRead('Prime Mini post-save readback mismatch. Read again before editing.');
    return this.publish(after);
  }
  private dpiEdit(config: PrimeMiniConfig, stage: number, value: number): PrimeMiniEdit {
    editableDpi(config);
    const frame = primeMiniEditDpi(config.table, stage - 1, value);
    const expected = structuredClone(config);
    expected.table = frame.slice(); expected.table[0] = 0xad;
    return { frame, expected };
  }
  setDpi(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => this.dpiEdit(config, primeMiniDecodeDpi(config.table).active + 1, value));
  }
  setDpiStage(stage: number, value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => this.dpiEdit(config, stage, value));
  }
  setDpiTable(stages: { x: number; y: number }[], consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => {
      editableDpi(config);
      const frame = primeMiniEditDpiTable(config.table, stages), expected = structuredClone(config);
      expected.table = frame.slice(); expected.table[0] = 0xad;
      return { frame, expected };
    });
  }
  setButtonAction(button: number, actionId: string, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => {
      const frame = primeMiniEditButton(config.buttons, button, actionId), expected = structuredClone(config);
      expected.buttons = frame.slice(); expected.buttons[0] = 0xaa;
      return { frame, expected };
    });
  }
  setActiveDpiStage(stage: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => {
      const table = editableDpi(config), frame = primeMiniEncodeActive(stage - 1, table.count);
      const expected = structuredClone(config); expected.table[2] = stage - 1;
      return { frame, expected };
    });
  }
  setPollingRate(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => {
      if (primeMiniDecodePolling(config.polling).hz === null) throw new Error('Prime Mini polling rate is unavailable for editing.');
      const frame = primeMiniEncodePolling(value), expected = structuredClone(config);
      expected.polling[1] = frame[1];
      return { frame, expected };
    });
  }
  cancel(): void { this.end(new Error('Prime Mini session cancelled.')); }
  async disconnect(): Promise<void> { this.cancel(); await this.close(); }
}

export function createSteelSeriesPrimeMiniSession(device: HidDevice, options: MouseSessionOptions = {}): MouseSession {
  const output = device as OutputDevice;
  if (!matchSteelSeriesPrimeMiniAdapter(device) || !['open', 'close', 'sendReport', 'addEventListener', 'removeEventListener'].every(key => typeof output[key as keyof OutputDevice] === 'function')) throw new Error('No reviewed Prime Mini adapter matches this HID device.');
  return new PrimeMiniSession(output, { ...options });
}
