import { matchSteelSeriesRival5Adapter } from './steelseries-rival5-match';
export { matchSteelSeriesRival5Adapter } from './steelseries-rival5-match';
import { DpiOperationConflict } from './dpi-operations';
import { createHidCloser } from './hid-close';
import type { HidApi, HidDevice } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions, VerifiedCurrentDpiConsent } from './runtime';
import type { FeatureExplanationV1 } from './feature-meta';
import {
  RIVAL5, RIVAL5_POLLING_RATES, copyRival5Bytes, rival5Read,
  rival5Command, rival5DecodeDpi, rival5DecodePolling, rival5DecodeActive,
  rival5DecodeFirmware, rival5VerifySlot, rival5EditDpi,
  rival5EncodeActive, rival5EncodePolling, rival5Acknowledgement, rival5EditDpiTable,
  RIVAL5_BUTTON_ACTIONS, rival5DecodeButtons, rival5EditButton,
} from './steelseries-rival5-codec';

interface Rival5Config { firmware: Uint8Array; table: Uint8Array; polling: Uint8Array; buttons: Uint8Array }
interface Rival5Edit { frame: Uint8Array; expected: Rival5Config }
function rival5FeatureExplanation(): FeatureExplanationV1 {
  return {
    schemaVersion: 1, observation: 'configuration-response',
    evidenceIds: ['research/artifacts/steelseries-rival5-20261021.json'],
    writeSequence: 'set-readback-save-readback', powerCyclePersistence: 'unverified',
    sourceFirmware: RIVAL5.firmware,
  };
}
function sameConfig(a: Rival5Config, b: Rival5Config): boolean {
  return a.firmware.length === b.firmware.length && a.firmware.every((value, index) => value === b.firmware[index]) &&
    a.table.length === b.table.length && a.polling.length === b.polling.length &&
    a.buttons.length === b.buttons.length && a.buttons.every((value, index) => value === b.buttons[index]) &&
    a.table.every((value, index) => value === b.table[index]) && a.polling.every((value, index) => value === b.polling[index]);
}
function rival5Input(data: DataView): Uint8Array {
  if (!(data instanceof DataView) || data.byteLength !== 64) throw new Error('Rival 5 requires a 64-byte input report.');
  return copyRival5Bytes(data);
}
function editableDpi(config: Rival5Config): ReturnType<typeof rival5DecodeDpi> {
  const table = rival5DecodeDpi(config.table);
  if (table.dpi.slice(0, table.count).some(value => value === null)) throw new Error('Rival 5 DPI settings are unavailable for editing.');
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

class Rival5Session extends EventTarget implements MouseSession {
  private readonly token = Symbol('steelseries-rival5');
  private readonly aborter = new AbortController();
  private readonly timeout: number;
  private readonly hidApi?: HidApi;
  private tail: Promise<unknown> = Promise.resolve();
  private opening?: Promise<void>;
  private closer?: () => Promise<void>;
  private owned = false;
  private failure?: Error;
  private displayed?: Rival5Config;
  private lastReading?: DeviceRuntimeState;
  private pending?: { command: number; resolve: (bytes: Uint8Array) => void; reject: (error: Error) => void };

  constructor(private readonly device: OutputDevice, private readonly options: MouseSessionOptions) {
    super();
    this.timeout = options.timeoutMs ?? 1800;
    if (!Number.isInteger(this.timeout) || this.timeout < 20 || this.timeout > 10000) throw new Error('Invalid Rival 5 timeout.');
    this.hidApi = options.hidApi ?? (typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { hid?: HidApi }).hid);
    this.hidApi?.addEventListener('disconnect', this.onUnplug);
  }
  private onUnplug = (event: Event): void => {
    if ((event as Event & { device: HidDevice }).device === this.device) this.end(new Error('Rival 5 device disconnected.'));
  };
  private onInput = (event: Event): void => {
    try {
      const input = event as Event & { device: OutputDevice; reportId: number; data: DataView };
      if (input.device !== this.device || input.reportId !== 0 || !this.pending) throw new Error('Unexpected Rival 5 input report.');
      const bytes = rival5Input(input.data);
      if (bytes[0] !== this.pending.command) throw new Error('Rival 5 reply does not match the pending command.');
      const pending = this.pending;
      this.pending = undefined;
      pending.resolve(bytes);
    } catch (error) { this.end(error instanceof Error ? error : new Error(String(error))); }
  };
  private check(): void {
    if (this.failure) throw this.failure;
    if (this.options.confirmRead !== true) throw new Error('Explicit confirmation is required for experimental Rival 5 reads.');
    if (!matchSteelSeriesRival5Adapter(this.device)) throw new Error('Rival 5 identity or descriptor changed.');
    if (this.owned && OWNERS.get(this.device) !== this.token) throw new Error('Rival 5 ownership changed.');
  }
  private connected(): void {
    this.check();
    if (!this.owned || !this.device.opened) throw new Error('Connect the Rival 5 device first.');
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
      timeoutMs: this.timeout, label: 'Rival 5',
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
          abort = () => reject(this.failure ?? new Error('Rival 5 session cancelled.'));
          this.aborter.signal.addEventListener('abort', abort, { once: true });
          timer = setTimeout(() => {
            const error = new Error('Rival 5 communication timed out. Reconnect before retrying.');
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
      const abort = () => { clearTimeout(timer); reject(this.failure ?? new Error('Rival 5 cancelled.')); };
      const timer = setTimeout(() => { this.aborter.signal.removeEventListener('abort', abort); resolve(); }, milliseconds);
      this.aborter.signal.addEventListener('abort', abort, { once: true });
    });
  }
  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const task = this.tail.then(async () => {
      try { this.check(); return await operation(); }
      catch (error) {
        if (error instanceof EditNeedsRead || error instanceof DpiOperationConflict) this.displayed = undefined;
        else this.end(error instanceof Error ? error : new Error(String(error)));
        throw error;
      }
    });
    this.tail = task.catch(() => undefined);
    return task;
  }
  private async exchange(frame: Uint8Array, beforeSend?: () => void): Promise<Uint8Array> {
    this.connected();
    await this.delay(10);
    return this.io(async () => {
      beforeSend?.();
      const reply = new Promise<Uint8Array>((resolve, reject) => { this.pending = { command: frame[0], resolve, reject }; });
      void reply.catch(() => undefined);
      await this.device.sendReport(0, Uint8Array.from(frame));
      this.check();
      return reply;
    });
  }
  private query(command: number, ...parameters: number[]): Promise<Uint8Array> {
    return this.exchange(rival5Command(command, ...parameters));
  }
  private async readFirmware(): Promise<Uint8Array> {
    const frame = await this.exchange(rival5Read('firmware'));
    if (rival5DecodeFirmware(frame) !== RIVAL5.firmware) throw new Error('Unreviewed Rival 5 firmware. Only 1.0.16 +344d4866 is implemented.');
    return frame;
  }
  private async readConfig(): Promise<Rival5Config> {
    const firmware = await this.readFirmware();
    const table = rival5DecodeDpi(await this.exchange(rival5Read('dpi')));
    for (let slot = 0; slot < 5; slot++) rival5VerifySlot(await this.query(0xac, slot), table, slot);
    if (rival5DecodeActive(await this.exchange(rival5Read('active'))).active !== table.active) throw new Error('Rival 5 active-stage read disagrees with the DPI table.');
    const polling = rival5DecodePolling(await this.exchange(rival5Read('polling')));
    const buttons = rival5DecodeButtons(await this.exchange(rival5Read('buttons')));
    const afterFirmware = await this.readFirmware();
    if (!firmware.every((value, index) => value === afterFirmware[index])) throw new Error('Rival 5 full firmware identity changed during the read.');
    return { firmware, table: table.frame, polling: polling.frame, buttons: buttons.frame };
  }
  private async stableConfig(Changed = EditNeedsRead): Promise<Rival5Config> {
    const first = await this.readConfig();
    const second = await this.readConfig();
    if (!sameConfig(first, second)) throw new Changed('Rival 5 settings changed during read. Read again before editing.');
    return second;
  }
  private describe(config: Rival5Config): DeviceRuntimeState {
    const table = rival5DecodeDpi(config.table), polling = rival5DecodePolling(config.polling);
    const stages = table.dpi.slice(0, table.count);
    const stageIds = stages.map((_, index) => index + 1);
    const state: DeviceRuntimeState = {
      adapterId: 'steelseries-rival5', model: RIVAL5.model, connection: 'wired',
      protocolVersion: `Rival 5 ${RIVAL5.firmware}; 64-byte report 0`,
      hardwareVerified: false, writeMode: 'experimental-device',
      telemetry: { firmware: RIVAL5.firmware, activeStage: table.active + 1 },
    };
    if (stages.every((value): value is number => value !== null)) {
      const current = stages[table.active];
      state.dpi = { current, min: 100, max: 18000, step: 100, editableStages: stageIds };
      (state.featureMeta ??= {}).dpi = rival5FeatureExplanation();
      state.activeDpiStage = { current: table.active + 1, options: stageIds };
      state.dpiTable = { min: 100, max: 18000, step: 100, minStages: 1, maxStages: 5, axes: 'linked' };
      Object.assign(state.telemetry!, { dpiX: current, dpiY: current, dpiStages: stages.map(x => ({ x, y: x })) });
    } else (state.featureIssues ??= []).push({ feature: 'dpi', message: 'Rival 5 returned a DPI value outside the reviewed range. Raw values are preserved; DPI editing is unavailable.' });
    if (polling.hz !== null) {
      state.pollingRate = { current: polling.hz, options: [...RIVAL5_POLLING_RATES] };
      (state.featureMeta ??= {}).pollingRate = rival5FeatureExplanation();
      state.telemetry!.pollingRateHz = polling.hz;
    } else (state.featureIssues ??= []).push({ feature: 'polling-rate', message: 'Rival 5 returned an unsupported polling selector. Other settings remain available.' });
    const records = rival5DecodeButtons(config.buttons).records;
    state.buttonActions = {
      actions: RIVAL5_BUTTON_ACTIONS.map(action => ({ id: action.id, label: { ...action.label }, category: 'mouse' })),
      buttons: records.slice(0, 5).map((record, index) => {
        const current = RIVAL5_BUTTON_ACTIONS.find(action => action.code === record[0]);
        const otherPrimary = records.slice(0, 5).some((other, otherIndex) => otherIndex !== index && other[0] === 1);
        return { id: index + 1, label: { zh: `按钮 B${index + 1}`, en: `Button B${index + 1}` },
          current: current?.id ?? `raw:${record[0].toString(16).padStart(2, '0')}`,
          options: current ? RIVAL5_BUTTON_ACTIONS.filter(action => action.code === current.code || action.code === 1 || otherPrimary).map(action => action.id) : [] };
      }),
    };
    if (records.slice(0, 5).some(record => record[0] < 1 || record[0] > 5)) (state.featureIssues ??= []).push({
      feature: 'buttons', message: 'A Rival 5 button has an unreviewed action. Its complete raw record is preserved and cannot be edited.',
    });
    state.telemetry!.buttonAssignments = records.map((record, index) => ({ id: index + 1, type: record[0], data: [...record.slice(1)] }));
    return state;
  }
  private publish(config: Rival5Config): DeviceRuntimeState {
    this.connected();
    const state = this.describe(config);
    this.displayed = structuredClone(config);
    this.dispatchEvent(new CustomEvent('statechange', { detail: structuredClone(state) }));
    this.connected();
    this.lastReading = state;
    return state;
  }
  connect(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      if (!this.owned) {
        if (this.device.opened || OWNERS.has(this.device)) throw new Error('Rival 5 device is already open or opening in another session.');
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
  private edit(consent: { confirm: true } | undefined, build: (config: Rival5Config) => Rival5Edit, verified?: VerifiedCurrentDpiConsent): Promise<DeviceRuntimeState> {
    try {
      if (consent?.confirm !== true) throw new Error('Explicit confirmation is required for Rival 5 writes.');
      if (!this.displayed) throw this.failure ?? new Error('Read Rival 5 settings before editing.');
      const snapshot = structuredClone(this.displayed);
      const edit = build(snapshot);
      return this.enqueue(() => this.write(snapshot, edit, verified));
    } catch (error) { return Promise.reject(error); }
  }
  private async write(snapshot: Rival5Config, edit: Rival5Edit, verified?: VerifiedCurrentDpiConsent): Promise<DeviceRuntimeState> {
    if (verified && this.lastReading !== verified.displayed) throw new DpiOperationConflict('The Rival 5 reading belongs to another session or has been superseded.');
    if (!this.displayed) throw new EditNeedsRead('Read Rival 5 settings before editing.');
    const Changed = verified ? DpiOperationConflict : EditNeedsRead;
    const before = await this.stableConfig(Changed);
    if (!sameConfig(before, snapshot)) throw new Changed('Rival 5 settings changed since display. Read again before editing.');
    const authorized = () => !verified || verified.acceptsBaseline(this.describe(before));
    const checkBeforeSet = () => {
      if (!authorized()) throw new DpiOperationConflict('The Rival 5 current DPI or its session changed before writing.');
    };
    if (sameConfig(before, edit.expected)) { checkBeforeSet(); return this.publish(before); }
    rival5Acknowledgement(await this.exchange(edit.frame, checkBeforeSet), edit.frame);
    await this.delay(50);
    if (!sameConfig(await this.stableConfig(), edit.expected)) throw new EditNeedsRead('Rival 5 live readback mismatch. No save was sent. Read again before editing.');
    // Native SAVE commits configuration records; its ACK cannot prove power-cycle persistence.
    const save = rival5Command(0x11);
    rival5Acknowledgement(await this.exchange(save, () => {
      if (!authorized()) throw new EditNeedsRead('The Rival 5 session changed after SET. No save was sent.');
    }), save);
    await this.delay(200);
    const after = await this.stableConfig();
    if (!sameConfig(after, edit.expected)) throw new EditNeedsRead('Rival 5 post-save readback mismatch. Read again before editing.');
    return this.publish(after);
  }
  private dpiEdit(config: Rival5Config, stage: number, value: number): Rival5Edit {
    editableDpi(config);
    const frame = rival5EditDpi(config.table, stage - 1, value);
    const expected = structuredClone(config);
    expected.table = frame.slice(); expected.table[0] = 0xad;
    return { frame, expected };
  }
  setVerifiedCurrentDpi(value: number, consent: VerifiedCurrentDpiConsent): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => this.dpiEdit(config, rival5DecodeDpi(config.table).active + 1, value), consent);
  }
  setDpi(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => this.dpiEdit(config, rival5DecodeDpi(config.table).active + 1, value));
  }
  setDpiStage(stage: number, value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => this.dpiEdit(config, stage, value));
  }
  setDpiTable(stages: { x: number; y: number }[], consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => {
      editableDpi(config);
      const frame = rival5EditDpiTable(config.table, stages), expected = structuredClone(config);
      expected.table = frame.slice(); expected.table[0] = 0xad;
      return { frame, expected };
    });
  }
  setActiveDpiStage(stage: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => {
      const table = editableDpi(config), frame = rival5EncodeActive(stage - 1, table.count);
      const expected = structuredClone(config); expected.table[2] = stage - 1;
      return { frame, expected };
    });
  }
  setPollingRate(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => {
      if (rival5DecodePolling(config.polling).hz === null) throw new Error('Rival 5 polling rate is unavailable for editing.');
      const frame = rival5EncodePolling(value), expected = structuredClone(config);
      expected.polling[1] = frame[1];
      return { frame, expected };
    });
  }
  setButtonAction(button: number, actionId: string, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => {
      const frame = rival5EditButton(config.buttons, button, actionId), expected = structuredClone(config);
      expected.buttons = frame.slice(); expected.buttons[0] = 0xaa;
      return { frame, expected };
    });
  }
  cancel(): void { this.end(new Error('Rival 5 session cancelled.')); }
  async disconnect(): Promise<void> { this.cancel(); await this.close(); }
}

export function createSteelSeriesRival5Session(device: HidDevice, options: MouseSessionOptions = {}): MouseSession {
  const output = device as OutputDevice;
  if (!matchSteelSeriesRival5Adapter(device) || !['open', 'close', 'sendReport', 'addEventListener', 'removeEventListener'].every(key => typeof output[key as keyof OutputDevice] === 'function')) throw new Error('No reviewed Rival 5 adapter matches this HID device.');
  return new Rival5Session(output, { ...options });
}
