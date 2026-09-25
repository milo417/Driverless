import { createHidCloser } from './hid-close';
import { aeroxButtonCapabilities, decodeAeroxButtons, encodeAeroxButton } from './steelseries-aerox-buttons';
import { AEROX3_REACTIVE_GROUP, aeroxReactiveGroup, decodeAeroxReactive, encodeAeroxReactive } from './steelseries-aerox-reactive';
import type { HidApi, HidDevice, HidReport } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions, RuntimeAdapterMatch } from './runtime';
import {
  AEROX3, AEROX3_BRIGHTNESS_GROUP, aeroxCommand, aeroxDpi, aeroxInput, aeroxPolling, aeroxReply,
  encodeAeroxActiveStage, encodeAeroxBrightness, encodeAeroxDpi,
  encodeAeroxPolling, encodeAeroxTable, readAeroxTable, sameAeroxConfig, verifyAeroxAck,
  verifyAeroxFirmware, verifyAeroxSlot, type AeroxConfig, type AeroxEdit,
} from './steelseries-aerox-codec';

interface OutputDevice extends HidDevice, EventTarget {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(id: number, data: BufferSource): Promise<void>;
}
const OWNERS = new WeakMap<object, symbol>();
class EditNeedsRead extends Error {}
function exactReport(reports: HidReport[], bytes: number): boolean {
  return Array.isArray(reports) && reports.length === 1 && reports[0]?.reportId === 0 &&
    Array.isArray(reports[0].items) && reports[0].items.length === 1 && reports[0].items[0]?.reportSize === 8 && reports[0].items[0]?.reportCount === bytes;
}
export function matchSteelSeriesAerox3Adapter(device: HidDevice): RuntimeAdapterMatch | null {
  if (!device || device.vendorId !== AEROX3.vendorId || device.productId !== AEROX3.productId || !Array.isArray(device.collections) || device.collections.length !== 1) return null;
  const channel = device.collections[0];
  if (!channel || channel.usagePage !== 0xffc0 || channel.usage !== 1 || !Array.isArray(channel.children) || channel.children.length ||
    !exactReport(channel.inputReports, 64) || !exactReport(channel.outputReports, 64) || !exactReport(channel.featureReports, 514)) return null;
  return { adapterId: 'steelseries-aerox3', model: AEROX3.model, vendorId: AEROX3.vendorId, productId: AEROX3.productId,
    connection: 'wired', hardwareVerified: false, writeMode: 'experimental-device', evidence: [AEROX3.source] };
}

class AeroxSession extends EventTarget implements MouseSession {
  private readonly token = Symbol('steelseries-aerox3');
  private readonly aborter = new AbortController();
  private readonly timeout: number;
  private readonly hidApi?: HidApi;
  private tail: Promise<unknown> = Promise.resolve();
  private opening?: Promise<void>;
  private closer?: () => Promise<void>;
  private owned = false;
  private failure?: Error;
  private displayed?: AeroxConfig;
  private pending?: { command: number; resolve: (bytes: Uint8Array) => void; reject: (error: Error) => void };

  constructor(private readonly device: OutputDevice, private readonly options: MouseSessionOptions) {
    super();
    this.timeout = options.timeoutMs ?? 1800;
    if (!Number.isInteger(this.timeout) || this.timeout < 20 || this.timeout > 10000) throw new Error('Invalid Aerox timeout.');
    this.hidApi = options.hidApi ?? (typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { hid?: HidApi }).hid);
    this.hidApi?.addEventListener('disconnect', this.onUnplug);
  }
  private onUnplug = (event: Event): void => {
    if ((event as Event & { device: HidDevice }).device === this.device) this.end(new Error('Aerox device disconnected.'));
  };
  private onInput = (event: Event): void => {
    try {
      const input = event as Event & { device: OutputDevice; reportId: number; data: DataView };
      if (input.device !== this.device || input.reportId !== 0 || !this.pending) throw new Error('Unexpected Aerox input report.');
      const bytes = aeroxInput(input.data);
      if (bytes[0] !== this.pending.command) throw new Error('Aerox reply does not match the pending command.');
      const pending = this.pending;
      this.pending = undefined;
      pending.resolve(bytes);
    } catch (error) { this.end(error instanceof Error ? error : new Error(String(error))); }
  };
  private check(): void {
    if (this.failure) throw this.failure;
    if (this.options.confirmRead !== true) throw new Error('Explicit confirmation is required for experimental Aerox reads.');
    if (!matchSteelSeriesAerox3Adapter(this.device)) throw new Error('Aerox identity or descriptor changed.');
    if (this.owned && OWNERS.get(this.device) !== this.token) throw new Error('Aerox ownership changed.');
  }
  private connected(): void {
    this.check();
    if (!this.owned || !this.device.opened) throw new Error('Connect the Aerox device first.');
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
      timeoutMs: this.timeout, label: 'Aerox',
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
          abort = () => reject(this.failure ?? new Error('Aerox session cancelled.'));
          this.aborter.signal.addEventListener('abort', abort, { once: true });
          timer = setTimeout(() => {
            const error = new Error('Aerox communication timed out. Reconnect before retrying.');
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
      const abort = () => { clearTimeout(timer); reject(this.failure ?? new Error('Aerox cancelled.')); };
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
  private async exchange(frame: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
    this.connected();
    await this.delay(10);
    return this.io(async () => {
      const reply = new Promise<Uint8Array>((resolve, reject) => { this.pending = { command: frame[0], resolve, reject }; });
      void reply.catch(() => undefined);
      await this.device.sendReport(0, frame);
      this.check();
      return reply;
    });
  }
  private query(command: number, ...parameters: number[]): Promise<Uint8Array> {
    return this.exchange(aeroxCommand(command, ...parameters));
  }
  private async readConfig(): Promise<AeroxConfig> {
    const reading = readAeroxTable(await this.query(0xad));
    const table = reading.table;
    // The slot and active-stage cross-reads exist to confirm the table this build decoded.
    // With the table withheld there is nothing to confirm them against, and the raw 0xAD
    // bytes already key stability; they are skipped, never compared against a null.
    if (table) {
      for (let slot = 0; slot < 5; slot++) verifyAeroxSlot(await this.query(0xac, slot), table, slot);
      if (aeroxReply(await this.query(0xae), 0xae, 1)[0] !== table.active) throw new Error('Aerox active-stage read disagrees with the DPI table.');
    }
    const pollingCode = aeroxReply(await this.query(0xab), 0xab, 1)[0];
    const brightness = aeroxReply(await this.query(0xa3), 0xa3, 1)[0];
    const buttons = decodeAeroxButtons(await this.query(0xaa));
    const reactive = decodeAeroxReactive(await this.query(0xa6));
    return { table, tableRaw: reading.raw, tableIssues: reading.issues, pollingCode, brightness, buttons, reactive };
  }
  private async stableConfig(): Promise<AeroxConfig> {
    const first = await this.readConfig();
    const second = await this.readConfig();
    if (!sameAeroxConfig(first, second)) throw new EditNeedsRead('Aerox settings changed during read. Read again before editing.');
    return second;
  }
  private publish(config: AeroxConfig): DeviceRuntimeState {
    this.connected();
    const table = config.table;
    // A withheld table cannot be indexed and cannot be offered for editing. The rest of the
    // config was read independently and stays; the whole session goes read-only because
    // every write re-reads and compares the entire config, table included.
    const state: DeviceRuntimeState = {
      adapterId: 'steelseries-aerox3', model: AEROX3.model, connection: 'wired',
      protocolVersion: `Aerox 3 ${AEROX3.firmware}; 64-byte report 0`,
      hardwareVerified: false, writeMode: table ? 'experimental-device' : 'read-only',
      telemetry: { firmware: AEROX3.firmware },
      featureIssues: [], settingGroups: [],
      buttonActions: aeroxButtonCapabilities(config.buttons),
    };
    if (table) {
      const stages = table.codes.slice(0, table.count).map(aeroxDpi);
      const stageIds = stages.map((_, index) => index + 1);
      const current = stages[table.active];
      state.dpi = { current, min: 200, max: 8500, step: 100, editableStages: stageIds };
      state.dpiTable = { min: 200, max: 8500, step: 100, minStages: 1, maxStages: 5, axes: 'linked' };
      state.activeDpiStage = { current: table.active + 1, options: stageIds };
      Object.assign(state.telemetry!, { activeStage: table.active + 1, dpiX: current, dpiY: current, dpiStages: stages.map(x => ({ x, y: x })) });
    } else state.featureIssues!.push(...config.tableIssues.map(issue => ({
      feature: 'dpi' as const, kind: 'limitation' as const,
      label: { zh: '部分设置暂不可读', en: 'Some settings unreadable' },
      message: `Aerox ${issue.field} at byte ${issue.offset}: ${issue.reason}`,
    })));
    if (config.pollingCode >= 1 && config.pollingCode <= 4) {
      const hz = aeroxPolling[config.pollingCode - 1];
      state.pollingRate = { current: hz, options: [...aeroxPolling] };
      state.telemetry!.pollingRateHz = hz;
    } else state.featureIssues!.push({ feature: 'polling-rate', message: 'Aerox returned an unsupported polling code. DPI remains independently readable.' });
    if (config.brightness <= 100) state.settingGroups!.push({
      id: AEROX3_BRIGHTNESS_GROUP, section: 'lighting', label: { zh: 'Aerox 灯光亮度', en: 'Aerox lighting brightness' },
      description: { zh: '调整亮度，保留现有灯效。保存后独立回读。', en: 'Change brightness while preserving the current effect. Independently read back after saving.' },
      fields: [{ key: 'brightness', label: { zh: '亮度（%）', en: 'Brightness (%)' }, kind: 'number', current: config.brightness, min: 0, max: 100, step: 1 }],
    });
    else state.featureIssues!.push({ feature: 'lighting', message: 'Aerox returned an unsupported brightness value. Other independently read settings remain available.' });
    const reactive = aeroxReactiveGroup(config.reactive);
    if (reactive) state.settingGroups!.push(reactive);
    else state.featureIssues!.push({ feature: 'lighting', message: 'Aerox returned invalid reactive-lighting flags. Other independently read settings remain available.' });
    this.displayed = structuredClone(config);
    this.dispatchEvent(new CustomEvent('statechange', { detail: structuredClone(state) }));
    return structuredClone(state);
  }
  connect(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      if (!this.owned) {
        if (this.device.opened || OWNERS.has(this.device)) throw new Error('Aerox device is already open or opening in another session.');
        OWNERS.set(this.device, this.token);
        this.owned = true;
        this.device.addEventListener('inputreport', this.onInput);
        await this.io(() => { this.opening = this.device.open(); return this.opening; });
        await this.delay(500);
        verifyAeroxFirmware(await this.query(0x90));
      }
      return this.publish(await this.stableConfig());
    });
  }
  read(): Promise<DeviceRuntimeState> { return this.enqueue(async () => this.publish(await this.stableConfig())); }
  private edit(consent: { confirm: true } | undefined, build: (config: AeroxConfig) => AeroxEdit): Promise<DeviceRuntimeState> {
    try {
      if (consent?.confirm !== true) throw new Error('Explicit confirmation is required for Aerox writes.');
      if (!this.displayed) throw this.failure ?? new Error('Read Aerox settings before editing.');
      // Every setter routes through here. write() re-reads and compares the whole config, so
      // a table this build could not read makes any save unverifiable. Thrown inside this
      // try, so it rejects before enqueue(), which would otherwise end the session.
      if (this.displayed.tableIssues.length) throw new Error(`This Aerox device is read-only: ${this.displayed.tableIssues.map(issue => issue.reason).join('; ')}`);
      const snapshot = structuredClone(this.displayed);
      const edit = build(snapshot);
      return this.enqueue(() => this.write(snapshot, edit));
    } catch (error) { return Promise.reject(error); }
  }
  private async write(snapshot: AeroxConfig, edit: AeroxEdit): Promise<DeviceRuntimeState> {
    if (!this.displayed) throw new EditNeedsRead('Read Aerox settings before editing.');
    const before = await this.stableConfig();
    if (!sameAeroxConfig(before, snapshot)) throw new EditNeedsRead('Aerox settings changed since display. Read again before editing.');
    if (sameAeroxConfig(before, edit.expected)) return this.publish(before);
    verifyAeroxAck(await this.exchange(edit.frame), edit.frame[0]);
    await this.delay(50);
    if (!sameAeroxConfig(await this.stableConfig(), edit.expected)) throw new EditNeedsRead('Aerox live readback mismatch. No save was sent. Read again before editing.');
    // SAVE ACK does not certify nonvolatile persistence.
    verifyAeroxAck(await this.query(0x11), 0x11);
    await this.delay(200);
    const after = await this.stableConfig();
    if (!sameAeroxConfig(after, edit.expected)) throw new EditNeedsRead('Aerox post-save readback mismatch. Read again before editing.');
    return this.publish(after);
  }
  setDpi(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    // edit() has already refused a withheld table; the fallback stage only satisfies the type and encodeAeroxDpi rejects it.
    return this.edit(consent, config => encodeAeroxDpi(config, (config.table?.active ?? -1) + 1, value));
  }
  setDpiStage(stage: number, value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => encodeAeroxDpi(config, stage, value));
  }
  setDpiTable(stages: {x: number; y: number}[], consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => encodeAeroxTable(config, stages));
  }
  setActiveDpiStage(stage: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => encodeAeroxActiveStage(config, stage));
  }
  setPollingRate(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => encodeAeroxPolling(config, value));
  }
  setButtonAction(button: number, actionId: string, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => encodeAeroxButton(config, button, actionId));
  }
  setSettingGroup(id: string, values: Record<string, number>, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.edit(consent, config => {
      if (id === AEROX3_REACTIVE_GROUP) return encodeAeroxReactive(config, values);
      if (id !== AEROX3_BRIGHTNESS_GROUP || !values || Object.keys(values).length !== 1 || !Object.hasOwn(values, 'brightness')) throw new Error('Unknown or incomplete Aerox setting group.');
      return encodeAeroxBrightness(config, values.brightness);
    });
  }
  cancel(): void { this.end(new Error('Aerox session cancelled.')); }
  async disconnect(): Promise<void> { this.cancel(); await this.close(); }
}

// Registry uses this exact factory; firmware gating stays inside connect().
export function createSteelSeriesAerox3Session(device: HidDevice, options: MouseSessionOptions = {}): MouseSession {
  const output = device as OutputDevice;
  if (!matchSteelSeriesAerox3Adapter(device) || !['open', 'close', 'sendReport', 'addEventListener', 'removeEventListener'].every(key => typeof output[key as keyof OutputDevice] === 'function')) throw new Error('No reviewed Aerox 3 adapter matches this HID device.');
  return new AeroxSession(output, { ...options });
}
