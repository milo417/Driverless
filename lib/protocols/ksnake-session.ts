import type { HidCollection, HidDevice, HidReport } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions, RuntimeAdapterMatch } from './runtime';
import { DeviceError } from './core/device-error';
import { HidSession } from './core/session';
import { requireTransport, type HidTransport, type InputReport } from './core/transport';
import type { WriteTarget } from './core/write-gate';
import {
  KSNAKE_CANDIDATES,
  KSNAKE_HARDWARE_SOURCE,
  KSNAKE_MODEL_SOURCE,
  KSNAKE_PANEL_SOURCE
} from './ksnake-candidates';
import {
  KSNAKE_BUTTON_ACTIONS,
  KSNAKE_DPI,
  decodeKsnakeBattery,
  decodeKsnakeButtons,
  decodeKsnakeConfig,
  decodeKsnakeFirmware,
  encodeKsnakeButtons,
  encodeKsnakeConfig,
  encodeKsnakeRead,
  ksnakeActionId,
  ksnakeButtonEditKeepsLeftClick,
  ksnakeButtonsKey,
  ksnakeConfigurationKey,
  ksnakeScrollIsFixed,
  validKsnakeDpi,
  type KsnakeButtons,
  type KsnakeConfig,
  type KsnakeRead
} from './ksnake-codec';

export interface KsnakeAdapterMatch extends RuntimeAdapterMatch {
  adapterId: 'ksnake-x11-config';
  connection: 'wired' | 'receiver';
  writeMode: 'experimental-device';
  inputBytes: number;
  pollingRates: readonly number[];
}
export interface KsnakeSessionOptions extends MouseSessionOptions {
  settleAfterWriteMs?: number;
}
function reportBytes(report: HidReport): number {
  if (!report || !Array.isArray(report.items) || !report.items.length || report.items.length > 64) return -1;
  let bits = 0;
  for (const item of report.items) {
    if (
      !item ||
      !Number.isInteger(item.reportSize) ||
      !Number.isInteger(item.reportCount) ||
      item.reportSize < 1 ||
      item.reportSize > 32 ||
      item.reportCount < 1 ||
      item.reportCount > 1024
    )
      return -1;
    bits += item.reportSize * item.reportCount;
  }
  return bits % 8 ? -1 : bits / 8;
}
export function matchKsnakeAdapter(device: HidDevice): KsnakeAdapterMatch | null {
  const candidate =
    device &&
    KSNAKE_CANDIDATES.find(row => row.vendorId === device.vendorId && row.productId === device.productId);
  if (
    !candidate ||
    !Array.isArray(device.collections) ||
    !device.collections.length ||
    device.collections.length > 64
  )
    return null;
  const queue: { node: HidCollection; depth: number }[] = device.collections.map(node => ({
    node,
    depth: 0
  }));
  let visited = 0,
    channels = 0,
    inputBytes = 0;
  while (queue.length) {
    const { node, depth } = queue.shift()!;
    if (
      ++visited > 64 ||
      depth > 8 ||
      !node ||
      !Array.isArray(node.children) ||
      !Array.isArray(node.inputReports) ||
      !Array.isArray(node.outputReports)
    )
      return null;
    if (node.usagePage === 0xff01 && node.usage === 0x10) {
      const inputs = node.inputReports.filter(report => report?.reportId === 0),
        outputs = node.outputReports.filter(report => report?.reportId === 0);
      if (inputs.length !== 1 || outputs.length !== 1 || reportBytes(outputs[0]) !== 64) return null;
      const length = reportBytes(inputs[0]);
      if (length < 56 || length > 64) return null;
      channels++;
      inputBytes = length;
    }
    queue.push(...node.children.map(node => ({ node, depth: depth + 1 })));
  }
  if (channels !== 1) return null;
  return {
    ...candidate,
    adapterId: 'ksnake-x11-config',
    writeMode: 'experimental-device',
    hardwareVerified: false,
    inputBytes,
    evidence: [KSNAKE_PANEL_SOURCE, KSNAKE_MODEL_SOURCE, KSNAKE_HARDWARE_SOURCE]
  };
}

/** No valid reply to a GET. consistent() retries it; optional() reads it as absent metadata. */
class ReadTimeout extends DeviceError {}
/** Repeated GETs disagreed. optional() reads it as absent metadata; elsewhere it keeps the session and asks for a refresh. */
class ChangedDuringRead extends DeviceError {}
const validates: Record<KsnakeRead, (view: DataView) => unknown> = {
  config: decodeKsnakeConfig,
  battery: decodeKsnakeBattery,
  firmware: decodeKsnakeFirmware,
  buttons: decodeKsnakeButtons
};
class Session extends HidSession<DeviceRuntimeState, KsnakeConfig> implements MouseSession {
  private readonly settle: number;
  private buttons?: KsnakeButtons;
  private firmware?: string;
  private battery?: { percent: number; charging: boolean };
  constructor(
    device: HidTransport,
    private readonly match: KsnakeAdapterMatch,
    options: KsnakeSessionOptions
  ) {
    super(device, options, { label: 'K-snake', timeoutMs: options.timeoutMs ?? 1200, input: 'construct' });
    this.settle = options.settleAfterWriteMs ?? 250;
  }
  protected identityHolds(): boolean {
    const current = matchKsnakeAdapter(this.device);
    return (
      !!current && current.vendorId === this.match.vendorId && current.inputBytes === this.match.inputBytes
    );
  }
  /** The button map is shown next to the settings, so it is forgotten with them. */
  protected end(error: unknown): void {
    this.buttons = undefined;
    super.end(error);
  }
  private connected(): void {
    this.check();
    this.requireOpen();
  }
  private exchange(operation: KsnakeRead): Promise<DataView> {
    this.connected();
    return this.request({
      send: () => {
        this.requireOpen();
        return this.device.sendReport!(0, encodeKsnakeRead(operation));
      },
      accept: input => this.reply(input, operation),
      onTimeout: sent => this.replyTimeout(sent)
    });
  }
  /** A copy of a valid reply to `operation`, or undefined when the report is not one. */
  private reply(input: InputReport, operation: KsnakeRead): { value: DataView } | undefined {
    if (
      input.reportId !== 0 ||
      !(input.data instanceof DataView) ||
      input.data.byteLength !== this.match.inputBytes
    )
      return undefined;
    // The vendor protocol supplies no confirmed nonce/echo contract. Reject known
    // notifications and invalid bodies; repeated GETs must agree before publication.
    try {
      validates[operation](input.data);
    } catch {
      return undefined;
    }
    const bytes = Uint8Array.from(
      new Uint8Array(input.data.buffer, input.data.byteOffset, input.data.byteLength)
    );
    return { value: new DataView(bytes.buffer) };
  }
  /** An unsent report ends the session; a GET left unanswered is retried by consistent(). */
  private replyTimeout(sent: boolean): { end: DeviceError } | { error: DeviceError } {
    if (!sent) return { end: this.fail('timeout', 'K-snake report send timed out.') };
    return {
      error: new ReadTimeout('timeout', 'K-snake did not return a valid settings reply.', {
        keepSession: true
      })
    };
  }
  private async consistent<T>(
    operation: KsnakeRead,
    decode: (view: DataView) => T,
    key: (value: T) => string,
    attempts = 4
  ): Promise<T> {
    let previous: T | undefined;
    for (let attempt = 0; attempt < attempts; attempt++) {
      this.connected();
      let value: T;
      try {
        value = decode(await this.exchange(operation));
      } catch (error) {
        if (!(error instanceof ReadTimeout)) throw error;
        continue;
      }
      if (previous !== undefined && key(previous) === key(value)) return value;
      previous = value;
    }
    if (previous === undefined)
      throw new ReadTimeout(
        'timeout',
        'K-snake did not return readable settings. The mouse may be asleep or out of range.'
      );
    throw new ChangedDuringRead(
      'changed-during-read',
      'K-snake settings changed during reading. Refresh and try again.',
      { keepSession: true, refresh: true }
    );
  }
  private readConfig(): Promise<KsnakeConfig> {
    return this.consistent('config', decodeKsnakeConfig, ksnakeConfigurationKey);
  }
  private async optional<T>(
    operation: KsnakeRead,
    decode: (view: DataView) => T,
    key: (value: T) => string
  ): Promise<T | undefined> {
    try {
      return await this.consistent(operation, decode, key, 3);
    } catch (error) {
      this.check();
      if (error instanceof ReadTimeout || error instanceof ChangedDuringRead) return undefined;
      throw error;
    }
  }
  private async details(): Promise<void> {
    this.battery = await this.optional('battery', decodeKsnakeBattery, JSON.stringify);
    if (!this.firmware) this.firmware = await this.optional('firmware', decodeKsnakeFirmware, value => value);
    this.buttons = await this.optional('buttons', decodeKsnakeButtons, ksnakeButtonsKey);
  }
  private publish(config: KsnakeConfig): DeviceRuntimeState {
    this.connected();
    const stages = config.stages.slice(0, config.stageCount),
      dpi = stages[config.activeStage - 1];
    const state: DeviceRuntimeState = {
      adapterId: 'ksnake-x11-config',
      model: this.match.model,
      protocolVersion: 'K-snake X11 55 output/input',
      connection: this.match.connection,
      hardwareVerified: false,
      writeMode: 'experimental-device',
      dpi: { current: dpi, ...KSNAKE_DPI, axes: 'xy', editableStages: stages.map((_, index) => index + 1) },
      activeDpiStage: { current: config.activeStage, options: stages.map((_, index) => index + 1) },
      pollingRate: { current: config.rate, options: [...this.match.pollingRates] },
      ...([1, 2].includes(config.lod)
        ? {
            liftOffDistance: {
              current: config.lod,
              options: [1, 2],
              levels: { 1: 'low' as const, 2: 'high' as const }
            }
          }
        : {}),
      telemetry: {
        dpiX: dpi,
        dpiY: dpi,
        dpiStages: stages.map(value => ({ x: value, y: value })),
        activeStage: config.activeStage,
        pollingRateHz: config.rate,
        ...(this.battery ? { batteryPercent: this.battery.percent, charging: this.battery.charging } : {}),
        ...(this.firmware ? { firmware: this.firmware } : {})
      }
    };
    if (this.buttons) {
      const actions = KSNAKE_BUTTON_ACTIONS.map(({ id, label, category }) => ({
        id,
        label: { ...label },
        category
      }));
      const editable = ksnakeScrollIsFixed(this.buttons);
      const buttons = this.buttons.bindings.slice(0, 6).map((binding, index) => {
        const current = ksnakeActionId(binding);
        if (current.startsWith('custom-'))
          actions.push({ id: current, label: { zh: '自定义绑定', en: 'Custom binding' }, category: 'mouse' });
        return {
          id: index + 1,
          current,
          options:
            index > 0 && editable
              ? KSNAKE_BUTTON_ACTIONS.filter(action =>
                  ksnakeButtonEditKeepsLeftClick(this.buttons!, index + 1, action.bytes)
                ).map(action => action.id)
              : []
        };
      });
      state.buttonActions = {
        actions: [...new Map(actions.map(action => [action.id, action])).values()],
        buttons
      };
      state.telemetry!.buttonAssignments = this.buttons.bindings.map((binding, index) => ({
        id: index + 1,
        type: binding[0],
        data: binding.slice(1)
      }));
    }
    return this.showState(state, config);
  }
  private async refresh(): Promise<DeviceRuntimeState> {
    const before = await this.readConfig();
    await this.details();
    const after = await this.readConfig();
    if (ksnakeConfigurationKey(before) !== ksnakeConfigurationKey(after))
      throw this.fail(
        'changed-during-read',
        'K-snake configuration changed while reading details. Refresh before editing.',
        { keepSession: true, refresh: true }
      );
    return this.publish(after);
  }
  connect(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      if (!this.owned) await this.open();
      return this.refresh();
    });
  }
  read(): Promise<DeviceRuntimeState> {
    return this.enqueue(() => this.refresh());
  }
  private async preflight(displayed: string | undefined): Promise<KsnakeConfig> {
    this.connected();
    if (!displayed || !this.shown || this.refreshRequired || ksnakeConfigurationKey(this.shown) !== displayed)
      throw this.fail('stale', 'Refresh K-snake settings before applying this edit.', {
        keepSession: true,
        refresh: true
      });
    const current = await this.readConfig();
    if (ksnakeConfigurationKey(current) !== displayed)
      throw this.fail(
        'stale',
        'K-snake settings changed since they were displayed. Refresh before editing.',
        { keepSession: true, refresh: true }
      );
    return current;
  }
  private async sendWrite(frame: Uint8Array<ArrayBuffer>): Promise<void> {
    this.connected();
    await this.io(() => this.device.sendReport!(0, frame));
    // No ACK bytes are interpreted as confirmation. Give flash time to settle,
    // then issue new GET requests and compare the complete known configuration.
    await this.sleep(this.settle);
  }
  private setConfig(
    target: WriteTarget,
    operation: 'dpi' | 'stage' | 'polling' | 'lod',
    value: number,
    consent?: { confirm: true },
    stage?: number
  ): Promise<DeviceRuntimeState> {
    return this.writeSetting(target, consent, () => {
      if (
        operation === 'dpi'
          ? !validKsnakeDpi(value)
          : operation === 'polling'
            ? !this.match.pollingRates.includes(value)
            : operation === 'lod'
              ? ![1, 2].includes(value)
              : !Number.isInteger(value) || value < 1 || value > 6
      )
        throw this.fail('invalid-value', 'Unsupported K-snake setting value.', {
          keepSession: true,
          setting: target.setting
        });
      if (stage !== undefined && (!Number.isInteger(stage) || stage < 1 || stage > 6))
        throw this.fail('invalid-value', 'Invalid K-snake DPI stage.', {
          keepSession: true,
          setting: 'dpiStage'
        });
      const displayed = this.shown ? ksnakeConfigurationKey(this.shown) : undefined;
      return async () => {
        const current = await this.preflight(displayed),
          expected = structuredClone(current);
        if (operation === 'dpi') {
          const edited = stage ?? current.activeStage;
          if (edited > current.stageCount)
            throw this.fail('unavailable', 'The selected K-snake DPI stage is not enabled.', {
              keepSession: true,
              refresh: true,
              setting: target.setting
            });
          expected.stages[edited - 1] = value;
        } else if (operation === 'stage') {
          if (value > current.stageCount)
            throw this.fail('unavailable', 'The selected K-snake DPI stage is not enabled.', {
              keepSession: true,
              refresh: true,
              setting: 'activeDpiStage'
            });
          expected.activeStage = value;
        } else if (operation === 'polling') expected.rate = value;
        else {
          if (![1, 2].includes(current.lod))
            throw this.fail('unavailable', 'The K-snake lift-off setting is unavailable.', {
              keepSession: true,
              refresh: true,
              setting: 'liftOffDistance'
            });
          expected.lod = value;
        }
        if (ksnakeConfigurationKey(expected) === ksnakeConfigurationKey(current))
          return this.publish(current);
        await this.sending(() => this.sendWrite(encodeKsnakeConfig(expected)));
        const after = await this.verifying(() => this.readConfig());
        if (ksnakeConfigurationKey(after) !== ksnakeConfigurationKey(expected))
          throw this.fail(
            'readback-mismatch',
            'K-snake settings readback mismatch. Reconnect to read the device.'
          );
        return this.publish(after);
      };
    });
  }
  setDpi(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.setConfig({ setting: 'dpi' }, 'dpi', value, consent);
  }
  setDpiStage(stage: number, value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.setConfig({ setting: 'dpiStage', item: stage }, 'dpi', value, consent, stage);
  }
  setActiveDpiStage(stage: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.setConfig({ setting: 'activeDpiStage', item: stage }, 'stage', stage, consent);
  }
  setPollingRate(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.setConfig({ setting: 'pollingRate' }, 'polling', value, consent);
  }
  setLiftOffDistance(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.setConfig({ setting: 'liftOffDistance' }, 'lod', value, consent);
  }
  setButtonAction(
    button: number,
    actionId: string,
    consent?: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    return this.writeSetting({ setting: 'buttonAction', item: button }, consent, () => {
      const action = KSNAKE_BUTTON_ACTIONS.find(row => row.id === actionId);
      if (!action || !Number.isInteger(button) || button < 2 || button > 6)
        throw this.fail('unavailable', 'K-snake button action is not editable.', {
          keepSession: true,
          setting: 'buttonAction'
        });
      if (this.buttons && !ksnakeButtonEditKeepsLeftClick(this.buttons, button, action.bytes))
        throw this.fail('rule-violation', 'Keep at least one K-snake left-click binding.', {
          keepSession: true,
          setting: 'buttonAction',
          params: { rule: 'keep-left-click' }
        });
      const shown = this.buttons ? ksnakeButtonsKey(this.buttons) : undefined,
        displayed = this.shown ? ksnakeConfigurationKey(this.shown) : undefined;
      return async () => {
        const config = await this.preflight(displayed);
        if (!shown || !this.buttons || ksnakeButtonsKey(this.buttons) !== shown)
          throw this.fail('stale', 'Refresh the K-snake button map before editing.', {
            keepSession: true,
            refresh: true
          });
        const current = await this.consistent('buttons', decodeKsnakeButtons, ksnakeButtonsKey);
        if (ksnakeButtonsKey(current) !== shown)
          throw this.fail('stale', 'K-snake button mappings changed. Refresh before editing.', {
            keepSession: true,
            refresh: true
          });
        const expected = structuredClone(current);
        expected.bindings[button - 1] = [...action.bytes];
        if (ksnakeButtonsKey(current) === ksnakeButtonsKey(expected)) return this.publish(config);
        await this.sending(() => this.sendWrite(encodeKsnakeButtons(current, button, action.bytes)));
        const after = await this.verifying(() =>
          this.consistent('buttons', decodeKsnakeButtons, ksnakeButtonsKey)
        );
        if (ksnakeButtonsKey(after) !== ksnakeButtonsKey(expected))
          throw this.fail(
            'readback-mismatch',
            'K-snake button readback mismatch. Reconnect to read the device.'
          );
        const afterConfig = await this.readConfig();
        if (ksnakeConfigurationKey(afterConfig) !== ksnakeConfigurationKey(config))
          throw this.fail('changed-during-read', 'K-snake configuration changed during button mapping.');
        this.buttons = after;
        return this.publish(afterConfig);
      };
    });
  }
}
export function createKsnakeSession(device: HidDevice, options: KsnakeSessionOptions = {}): MouseSession {
  const match = matchKsnakeAdapter(device),
    output = requireTransport(device, ['output', 'input']);
  if (!match || !output)
    throw new DeviceError('unsupported', 'No K-snake X11 configuration interface matches this device.');
  return new Session(output, match, options);
}
