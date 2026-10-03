import type { WriteResult } from './write-result';
import type { HidDevice, HidReport } from '../hid';
import type { DeviceRuntimeState } from './runtime';
import { DeviceError } from './core/device-error';
import { HidSession } from './core/session';
import { requireTransport, type HidHost, type HidTransport } from './core/transport';
import { STEELSERIES_CANDIDATE as C, STEELSERIES_POLLING } from './steelseries-candidates';
import {
  readSteelSeriesPolling,
  readSteelSeriesTable,
  encodeSteelSeriesDpi,
  encodeSteelSeriesActiveStage,
  encodeSteelSeriesDpiTable,
  encodeSteelSeriesPolling,
  sameSteelSeriesConfig,
  steelSeriesCommand,
  steelSeriesDpi,
  steelSeriesDpiCode,
  steelSeriesInput,
  type SteelSeriesConfig
} from './steelseries-codec';
export interface SteelSeriesAdapterMatch {
  adapterId: 'steelseries-rival3';
  model: string;
  vendorId: number;
  productId: number;
  connection: 'wired';
  hardwareVerified: false;
  writeMode: 'experimental-device';
  evidence: string[];
}
export interface SteelSeriesDeviceState extends DeviceRuntimeState {
  adapterId: 'steelseries-rival3';
  model: string;
  protocolVersion: string;
  connection: 'wired';
  hardwareVerified: false;
  identityVerified: false;
  /** 'read-only' whenever a value in the reply could not be decoded. */
  writeMode: 'experimental-device' | 'read-only';
  evidenceLevel: 'source-reviewed-synthetic-tested';
  /** Withheld whole when the stage table cannot be trusted; never published short. */
  dpi?: { current: number; min: number; max: number; step: number; editableStages: number[] };
  activeDpiStage?: { current: number; options: number[] };
  pollingRate?: { current: number; options: number[] };
  telemetry: {
    firmware: string;
    activeStage?: number;
    dpiStages?: { x: number; y: number }[];
    dpiX?: number;
    dpiY?: number;
    pollingRateHz?: number;
  };
}
export interface SteelSeriesSessionOptions {
  hidApi?: HidHost;
  timeoutMs?: number;
}
export interface SteelSeriesSession extends EventTarget {
  connect(): Promise<SteelSeriesDeviceState>;
  read(): Promise<SteelSeriesDeviceState>;
  setDpi(value: number, consent: { confirm: true }): Promise<WriteResult<SteelSeriesDeviceState>>;
  setDpiStage(
    stage: number,
    value: number,
    consent: { confirm: true }
  ): Promise<WriteResult<SteelSeriesDeviceState>>;
  setDpiTable(
    stages: { x: number; y: number }[],
    consent: { confirm: true }
  ): Promise<WriteResult<SteelSeriesDeviceState>>;
  setActiveDpiStage(stage: number, consent: { confirm: true }): Promise<WriteResult<SteelSeriesDeviceState>>;
  setPollingRate(value: number, consent: { confirm: true }): Promise<WriteResult<SteelSeriesDeviceState>>;
  cancel(): void;
  disconnect(): Promise<void>;
}
function exactReport(list: HidReport[], size: number): boolean {
  return (
    Array.isArray(list) &&
    list.length === 1 &&
    list[0]?.reportId === 0 &&
    Array.isArray(list[0].items) &&
    list[0].items.length === 1 &&
    list[0].items[0]?.reportSize === 8 &&
    list[0].items[0]?.reportCount === size
  );
}
export function matchSteelSeriesAdapter(device: HidDevice): SteelSeriesAdapterMatch | null {
  if (
    !device ||
    device.vendorId !== C.vendorId ||
    device.productId !== C.productId ||
    !Array.isArray(device.collections) ||
    device.collections.length !== 1
  )
    return null;
  const c = device.collections[0];
  // Descriptor recovered from the exact official firmware. Reject mouse/keyboard,
  // sync interface FF00, duplicate channels, children and alternate report shapes.
  if (
    !c ||
    c.usagePage !== 0xffc0 ||
    c.usage !== 1 ||
    !Array.isArray(c.children) ||
    c.children.length ||
    !exactReport(c.inputReports, 32) ||
    !exactReport(c.outputReports, 32) ||
    !exactReport(c.featureReports, 514)
  )
    return null;
  return {
    adapterId: 'steelseries-rival3',
    model: C.model,
    vendorId: C.vendorId,
    productId: C.productId,
    connection: 'wired',
    hardwareVerified: false,
    writeMode: 'experimental-device',
    evidence: [C.sourceUrl]
  };
}
class Session extends HidSession<SteelSeriesDeviceState, SteelSeriesConfig> implements SteelSeriesSession {
  constructor(device: HidTransport, options: SteelSeriesSessionOptions) {
    super(device, options, {
      label: 'SteelSeries',
      timeoutMs: options.timeoutMs ?? 1800,
      input: 'open',
      unsolicitedInput: 'end'
    });
  }
  protected identityHolds(): boolean {
    return matchSteelSeriesAdapter(this.device) !== null;
  }
  private async query(command: number, ...parameters: number[]): Promise<Uint8Array> {
    this.connected();
    await this.sleep(10);
    let replied = false;
    const reply = await this.request({
      send: async () => {
        await this.device.sendReport!(0, steelSeriesCommand(command, ...parameters));
        this.check();
      },
      // One reply per command: a second one ends the session, like any unsolicited input.
      accept: input => {
        if (replied || input.reportId !== 0)
          throw this.fail('protocol', 'Unexpected SteelSeries input report.');
        const bytes = steelSeriesInput(input.data);
        replied = true;
        return { value: bytes };
      }
    });
    this.check();
    return reply;
  }
  private async readConfig(): Promise<SteelSeriesConfig> {
    const reading = readSteelSeriesTable(await this.query(0x1b, 0));
    const table = reading.table;
    const dcpi: number[] = [];
    // Firmware GET13 takes a zero-based preset selector. Account for hidden DCPI
    // bytes and reject unsupported multipliers rather than display a guessed DPI.
    for (let slot = 0; slot < 5; slot++) {
      const reply = await this.query(0x13, 0, slot);
      if (
        reply[0] !== table[4 + slot] ||
        reply[1] !== 0 ||
        reply[2] !== table[2] - 1 ||
        reply[3] !== table[3] - 1 ||
        reply.slice(4).some(Boolean)
      )
        throw this.fail('unsupported', 'SteelSeries preset changed or uses unsupported DCPI.');
      dcpi.push(reply[1]);
    }
    // GG's descriptor erroneously names 04 as GET. Firmware dispatch proves 14.
    const polling = readSteelSeriesPolling(await this.query(0x14, 0));
    return {
      table,
      pollingCode: polling.code,
      dcpi,
      stagesUsable: reading.stagesUsable,
      issues: [...reading.issues, ...(polling.issue ? [polling.issue] : [])]
    };
  }
  private stableConfig(): Promise<SteelSeriesConfig> {
    return this.readStable(
      () => this.readConfig(),
      sameSteelSeriesConfig,
      () => this.fail('changed-during-read', 'SteelSeries settings changed during read.')
    );
  }
  private publish(config: SteelSeriesConfig): SteelSeriesDeviceState {
    this.connected();
    const stages = config.stagesUsable
      ? Array.from(config.table.slice(4, 4 + config.table[2]), steelSeriesDpi)
      : [];
    const hz = config.pollingCode === null ? undefined : STEELSERIES_POLLING[config.pollingCode - 1];
    const state: SteelSeriesDeviceState = {
      adapterId: 'steelseries-rival3',
      model: C.model,
      protocolVersion: 'Rival 3 firmware 0.81; output/input report 0',
      connection: 'wired',
      hardwareVerified: false,
      identityVerified: false,
      // Every write re-emits the whole table, so one undecoded field stops all of them.
      writeMode: config.issues.length ? 'read-only' : 'experimental-device',
      evidenceLevel: 'source-reviewed-synthetic-tested',
      // Withheld whole rather than shortened: a partial list would read as if a later
      // stage's value belonged to an earlier stage number.
      ...(config.stagesUsable
        ? {
            dpi: {
              current: stages[config.table[3] - 1],
              min: 200,
              max: 8500,
              step: 100,
              editableStages: stages.map((_, i) => i + 1)
            },
            activeDpiStage: { current: config.table[3], options: stages.map((_, i) => i + 1) }
          }
        : {}),
      ...(hz === undefined ? {} : { pollingRate: { current: hz, options: [...STEELSERIES_POLLING] } }),
      ...(config.issues.length
        ? {
            featureIssues: config.issues.map(issue => ({
              feature: issue.field === 'polling-code' ? ('polling-rate' as const) : ('dpi' as const),
              kind: 'limitation' as const,
              label:
                issue.field === 'polling-code'
                  ? { zh: '回报率暂不可读', en: 'Polling rate unreadable' }
                  : { zh: 'DPI 档位暂不可读', en: 'DPI stages unreadable' },
              message: `SteelSeries ${issue.field}${issue.stage === undefined ? '' : ` (stage ${issue.stage})`}: ${issue.reason}`
            }))
          }
        : {}),
      telemetry: {
        firmware: `${C.firmwareMajor}.${C.firmwareMinor}`,
        ...(config.stagesUsable
          ? {
              activeStage: config.table[3],
              dpiStages: stages.map(x => ({ x, y: x })),
              dpiX: stages[config.table[3] - 1],
              dpiY: stages[config.table[3] - 1]
            }
          : {}),
        ...(hz === undefined ? {} : { pollingRateHz: hz })
      }
    };
    if (config.stagesUsable)
      state.dpiTable = { min: 200, max: 8500, step: 100, minStages: 1, maxStages: 5, axes: 'linked' };
    return this.showState(state, config);
  }
  connect(): Promise<SteelSeriesDeviceState> {
    return this.enqueue(async () => {
      if (!this.owned) {
        await this.open();
        const fw = await this.query(0x10, 0);
        if (fw[0] !== C.firmwareMinor || fw[1] !== C.firmwareMajor || fw.slice(2).some(Boolean))
          throw this.fail(
            'unsupported',
            'Unreviewed SteelSeries firmware. Only Rival 3 firmware 0.81 is enabled.'
          );
      }
      return this.publish(await this.stableConfig());
    });
  }
  read(): Promise<SteelSeriesDeviceState> {
    return this.enqueue(async () => this.publish(await this.stableConfig()));
  }
  private async write(
    snapshot: SteelSeriesConfig,
    build: (c: SteelSeriesConfig) => { frame: Uint8Array<ArrayBuffer>; expected: SteelSeriesConfig }
  ): Promise<SteelSeriesDeviceState> {
    const before = await this.stableConfig();
    if (!sameSteelSeriesConfig(before, snapshot))
      throw this.fail(
        'stale',
        'SteelSeries settings changed since they were displayed. Reconnect and read settings before editing.'
      );
    const { frame, expected } = build(before);
    if (sameSteelSeriesConfig(before, expected)) return this.publish(before);
    await this.sending(async () => {
      await this.io(() => this.device.sendReport!(0, frame));
      await this.sleep(50);
    });
    // Verify live settings before committing flash, then query hardware again.
    if (!sameSteelSeriesConfig(await this.verifying(() => this.stableConfig()), expected))
      throw this.fail('readback-mismatch', 'SteelSeries live readback mismatch.');
    await this.sending(async () => {
      await this.io(() => this.device.sendReport!(0, steelSeriesCommand(0x09, 0)));
      await this.sleep(200);
    });
    const after = await this.verifying(() => this.stableConfig());
    if (!sameSteelSeriesConfig(after, expected))
      throw this.fail('readback-mismatch', 'SteelSeries post-save readback mismatch.');
    return this.publish(after);
  }
  private snapshot(): SteelSeriesConfig {
    if (!this.shown)
      throw this.fail('not-connected', 'Connect the SteelSeries device first.', { keepSession: true });
    return structuredClone(this.shown);
  }
  setDpi(value: number, consent: { confirm: true }): Promise<WriteResult<SteelSeriesDeviceState>> {
    return this.writeSetting({ setting: 'dpi' }, consent, () => {
      const snapshot = this.snapshot();
      steelSeriesDpiCode(value);
      const stage = snapshot.table[3];
      return () => this.write(snapshot, c => encodeSteelSeriesDpi(c, stage, value));
    });
  }
  setDpiStage(
    stage: number,
    value: number,
    consent: { confirm: true }
  ): Promise<WriteResult<SteelSeriesDeviceState>> {
    return this.writeSetting({ setting: 'dpiStage', item: stage }, consent, () => {
      const snapshot = this.snapshot();
      encodeSteelSeriesDpi(snapshot, stage, value);
      return () => this.write(snapshot, c => encodeSteelSeriesDpi(c, stage, value));
    });
  }
  setDpiTable(
    stages: { x: number; y: number }[],
    consent: { confirm: true }
  ): Promise<WriteResult<SteelSeriesDeviceState>> {
    return this.writeSetting({ setting: 'dpiTable' }, consent, () => {
      const snapshot = this.snapshot();
      encodeSteelSeriesDpiTable(snapshot, stages);
      const requested = stages.map(({ x, y }) => ({ x, y }));
      return () => this.write(snapshot, c => encodeSteelSeriesDpiTable(c, requested));
    });
  }
  setActiveDpiStage(stage: number, consent: { confirm: true }): Promise<WriteResult<SteelSeriesDeviceState>> {
    return this.writeSetting({ setting: 'activeDpiStage', item: stage }, consent, () => {
      const snapshot = this.snapshot();
      encodeSteelSeriesActiveStage(snapshot, stage);
      return () => this.write(snapshot, c => encodeSteelSeriesActiveStage(c, stage));
    });
  }
  setPollingRate(value: number, consent: { confirm: true }): Promise<WriteResult<SteelSeriesDeviceState>> {
    return this.writeSetting({ setting: 'pollingRate' }, consent, () => {
      const snapshot = this.snapshot();
      encodeSteelSeriesPolling(snapshot, value);
      return () => this.write(snapshot, c => encodeSteelSeriesPolling(c, value));
    });
  }
}
export function createSteelSeriesSession(
  device: HidDevice,
  options: SteelSeriesSessionOptions = {}
): SteelSeriesSession {
  const output = requireTransport(device, ['output', 'input']);
  if (!matchSteelSeriesAdapter(device) || !output)
    throw new DeviceError('unsupported', 'No reviewed SteelSeries adapter matches this HID device.');
  return new Session(output, options);
}
