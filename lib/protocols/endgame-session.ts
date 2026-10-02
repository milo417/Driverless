import type { HidCollection, HidDevice, HidReport } from '../hid';
import { DeviceError } from './core/device-error';
import { HidSession } from './core/session';
import { requireTransport, type HidHost, type HidTransport } from './core/transport';
import type { WriteTarget } from './core/write-gate';
import type { DeviceSettingGroup } from './settings-types';
import {
  endgameCandidate,
  endgameDpiValues,
  validEndgameDpi,
  type EndgameCandidate
} from './endgame-candidates';
import {
  ENDGAME_REPORT,
  readEndgameConfig,
  decodeEndgameFeature,
  encodeEndgameConfigQuery,
  encodeEndgameDpiStage,
  encodeEndgameDpiAxes,
  encodeEndgamePolling,
  encodeEndgameLiftOffDistance,
  encodeEndgameMotionSync,
  encodeEndgameForceMaxSensorFps,
  encodeEndgameSensorTuning,
  sameEndgameConfig,
  type EndgameConfig
} from './endgame-codec';
import type { DeviceRuntimeState } from './runtime';

export interface EndgameAdapterMatch {
  adapterId: 'endgame-op1-config';
  model: string;
  vendorId: number;
  productId: number;
  connection: 'wired';
  hardwareVerified: false;
  writeMode: 'experimental-device';
  evidence: string[];
}
export interface EndgameDeviceState {
  adapterId: 'endgame-op1-config';
  model: string;
  protocolVersion: string;
  connection: 'wired';
  hardwareVerified: false;
  identityVerified: false;
  /** 'read-only' whenever a field in the reply could not be decoded. */
  writeMode: 'experimental-device' | 'read-only';
  evidenceLevel: 'source-reviewed-synthetic-tested';
  /** Withheld whole when the stage table cannot be trusted; never published short. */
  dpiStageControls?: {
    min: number;
    max: number;
    step: number;
    values?: number[];
    stages: { stage: number; value: number }[];
    axes: 'xy';
  };
  pollingRate?: { current: number; options: number[] };
  liftOffDistance?: { current: number; options: number[] };
  motionSync?: { current: boolean };
  settingGroups?: DeviceSettingGroup[];
  /** Names the field that could not be read. Present only alongside writeMode 'read-only'. */
  featureIssues?: DeviceRuntimeState['featureIssues'];
  telemetry: { dpiStages?: { x: number; y: number }[]; pollingRateHz?: number };
}
export interface EndgameSessionOptions {
  hidApi?: HidHost;
  timeoutMs?: number;
}
export interface EndgameSession extends EventTarget {
  connect(): Promise<EndgameDeviceState>;
  read(): Promise<EndgameDeviceState>;
  setDpi(value: number, consent?: { confirm: true }): Promise<never>;
  setDpiStage(stage: number, value: number, consent?: { confirm: true }): Promise<EndgameDeviceState>;
  setPollingRate(value: number, consent?: { confirm: true }): Promise<EndgameDeviceState>;
  setLiftOffDistance(value: number, consent?: { confirm: true }): Promise<EndgameDeviceState>;
  setMotionSync(value: boolean, consent?: { confirm: true }): Promise<EndgameDeviceState>;
  setSettingGroup(
    id: string,
    values: Record<string, number>,
    consent?: { confirm: true }
  ): Promise<EndgameDeviceState>;
  cancel(): void;
  disconnect(): Promise<void>;
}

function reportBytes(report: HidReport): number {
  if (!report || !Array.isArray(report.items) || report.items.length < 1 || report.items.length > 64)
    return -1;
  let bits = 0;
  for (const item of report.items) {
    if (
      !item ||
      !Number.isInteger(item.reportSize) ||
      !Number.isInteger(item.reportCount) ||
      item.reportSize < 1 ||
      item.reportSize > 32 ||
      item.reportCount < 1 ||
      item.reportCount > 4096
    )
      return -1;
    bits += item.reportSize * item.reportCount;
  }
  return bits % 8 ? -1 : bits / 8;
}

export function matchEndgameAdapter(device: HidDevice): EndgameAdapterMatch | null {
  if (
    !device ||
    device.vendorId !== 0x3367 ||
    !Number.isInteger(device.productId) ||
    !Array.isArray(device.collections) ||
    !device.collections.length ||
    device.collections.length > 32
  )
    return null;
  const candidate = endgameCandidate(device.productId);
  if (!candidate) return null;
  let channelCount = 0;
  let configCount = 0;
  let commandCount = 0;
  for (const collection of device.collections) {
    if (
      !collection ||
      !Array.isArray(collection.featureReports) ||
      !Array.isArray(collection.children) ||
      !Number.isInteger(collection.usagePage) ||
      !Number.isInteger(collection.usage)
    )
      return null;
    // WebHID top-level report lists already flatten their nested collections.
    const config = collection.featureReports.filter(report => report?.reportId === ENDGAME_REPORT.config);
    const command = collection.featureReports.filter(report => report?.reportId === ENDGAME_REPORT.command);
    configCount += config.length;
    commandCount += command.length;
    if (
      collection.usagePage === 0xff01 &&
      collection.usage === 2 &&
      config.length === 1 &&
      command.length === 1 &&
      reportBytes(config[0]) === 1040 &&
      reportBytes(command[0]) === 63
    )
      channelCount++;
    const queue: { collection: HidCollection; depth: number }[] = collection.children.map(child => ({
      collection: child,
      depth: 1
    }));
    let count = 0;
    while (queue.length) {
      const item = queue.shift()!;
      if (++count > 64 || item.depth > 8 || !item.collection || !Array.isArray(item.collection.children))
        return null;
      queue.push(...item.collection.children.map(child => ({ collection: child, depth: item.depth + 1 })));
    }
  }
  if (channelCount !== 1 || configCount !== 1 || commandCount !== 1) return null;
  return {
    adapterId: 'endgame-op1-config',
    model: candidate.model,
    vendorId: device.vendorId,
    productId: device.productId,
    connection: 'wired',
    hardwareVerified: false,
    writeMode: 'experimental-device',
    evidence: [candidate.sourceUrl]
  };
}

class Session extends HidSession<EndgameDeviceState, EndgameConfig> implements EndgameSession {
  private readonly candidate: EndgameCandidate;

  constructor(
    device: HidTransport,
    private readonly match: EndgameAdapterMatch,
    options: EndgameSessionOptions
  ) {
    super(device, options, { label: 'Endgame', timeoutMs: options.timeoutMs ?? 1800 });
    this.candidate = endgameCandidate(match.productId)!;
  }

  protected identityHolds(): boolean {
    return matchEndgameAdapter(this.device)?.productId === this.match.productId;
  }

  private connected(): void {
    this.check();
    this.requireOpen();
  }

  private async receive(reportId: number): Promise<Uint8Array> {
    this.connected();
    for (let attempt = 0; attempt < 10; attempt++) {
      const reply = decodeEndgameFeature(
        await this.io(() => this.device.receiveFeatureReport!(reportId)),
        reportId
      );
      if (reply.status === 'ready') return reply.payload;
      if (attempt < 9) await this.sleep(100);
    }
    throw this.fail('device-not-ready', 'Endgame device stayed busy. Reconnect before retrying.');
  }

  private async readConfig(): Promise<EndgameConfig> {
    this.connected();
    await this.io(() => this.device.sendFeatureReport!(ENDGAME_REPORT.command, encodeEndgameConfigQuery()));
    await this.sleep(80);
    return readEndgameConfig(await this.receive(ENDGAME_REPORT.config), this.candidate);
  }

  private async stableConfig(): Promise<EndgameConfig> {
    const before = await this.readConfig();
    const after = await this.readConfig();
    if (!sameEndgameConfig(before.bytes, after.bytes))
      throw this.fail(
        'changed-during-read',
        'Endgame configuration changed during the read. Reconnect to refresh.'
      );
    return after;
  }

  private publish(config: EndgameConfig): EndgameDeviceState {
    this.connected();
    const settingGroups: DeviceSettingGroup[] = [];
    const dpiValues = endgameDpiValues(this.candidate);
    for (const [index, pair] of (config.stagesUsable
      ? config.stages.slice(0, config.enabledStages)
      : []
    ).entries()) {
      const stage = index + 1;
      settingGroups.push({
        id: `endgame-dpi-${stage}-axes`,
        label: { zh: `存储档位 ${stage} 独立轴`, en: `Stored stage ${stage} axes` },
        section: 'performance',
        description: {
          zh: '分别保存 X、Y；两个值相等时同步双轴。当前运行档位尚未确认。',
          en: 'Save X and Y separately; equal values link both axes. The running stage is not reported.'
        },
        fields: (['x', 'y'] as const).map(key => ({
          key,
          label: { zh: `档位 ${stage} ${key.toUpperCase()}`, en: `Stage ${stage} ${key.toUpperCase()}` },
          kind: 'number',
          current: pair[key],
          min: this.candidate.dpiMin,
          max: this.candidate.dpiMax,
          step: this.candidate.dpiStep,
          unit: 'DPI',
          ...(dpiValues ? { options: dpiValues } : {})
        }))
      });
    }
    if (config.forceMaxSensorFps !== undefined)
      settingGroups.push({
        id: 'forceMaxSensorFps',
        label: { zh: '强制传感器最高帧率', en: 'Force max Sensor FPS' },
        section: 'performance',
        fields: [
          {
            key: 'enabled',
            label: { zh: '启用', en: 'Enabled' },
            kind: 'boolean',
            current: Number(config.forceMaxSensorFps)
          }
        ]
      });
    if (config.cpiDownshift !== undefined)
      settingGroups.push({
        id: 'cpiDownshift',
        label: { zh: 'CPI 降档调节', en: 'CPI Downshift Tuning' },
        section: 'performance',
        fields: [
          {
            key: 'mode',
            label: { zh: '模式', en: 'Mode' },
            kind: 'number',
            current: config.cpiDownshift,
            options: [2, 3, 1, 0],
            optionLabels: {
              2: { zh: '强制关闭', en: 'Force Off' },
              3: { zh: '仅轻度计时', en: 'Light Timer Only' },
              1: { zh: '仅中度计时', en: 'Medium Timer Only' },
              0: { zh: '默认', en: 'Default' }
            }
          }
        ]
      });
    if (config.smoothing !== undefined)
      settingGroups.push({
        id: 'smoothing',
        label: { zh: '平滑调节', en: 'Smoothing Tuning' },
        section: 'performance',
        fields: [
          {
            key: 'mode',
            label: { zh: '模式', en: 'Mode' },
            kind: 'number',
            current: config.smoothing,
            options: [2, 0, 1],
            optionLabels: {
              2: { zh: '强制关闭', en: 'Force Off' },
              0: { zh: '关闭波纹抑制', en: 'Ripple Control Off' },
              1: { zh: '开启波纹抑制', en: 'Ripple Control On' }
            }
          }
        ]
      });
    const rate = config.pollingRateHz;
    const state: EndgameDeviceState = {
      adapterId: 'endgame-op1-config',
      model: this.match.model,
      protocolVersion: 'Endgame Gear A0/A1 configuration',
      connection: 'wired',
      hardwareVerified: false,
      identityVerified: false,
      evidenceLevel: 'source-reviewed-synthetic-tested',
      // Every write re-emits the whole 1024-byte body, so one undecoded field stops all of them.
      writeMode: config.issues.length ? 'read-only' : 'experimental-device',
      ...(config.stagesUsable
        ? {
            dpiStageControls: {
              min: this.candidate.dpiMin,
              max: this.candidate.dpiMax,
              step: this.candidate.dpiStep,
              axes: 'xy',
              ...(endgameDpiValues(this.candidate) ? { values: endgameDpiValues(this.candidate) } : {}),
              stages: config.stages
                .slice(0, config.enabledStages)
                .map((entry, index) => ({ stage: index + 1, value: entry.x }))
            }
          }
        : {}),
      // OP1 hides 8000 Hz while Motion Sync is stored, except when 8000 Hz is the observed current rate: the shared
      // control validator requires the current value in options, so dropping it would block lowering the rate.
      ...(!config.glassMode && rate !== undefined
        ? {
            pollingRate: {
              current: rate,
              options: this.candidate.pollingRates.filter(
                entry =>
                  !(
                    this.candidate.family === 'op1-8k' &&
                    entry === 8000 &&
                    config.motionSync &&
                    rate !== 8000
                  )
              )
            }
          }
        : {}),
      ...(config.liftOffDistance === undefined || !config.liftOffDistanceOptions
        ? {}
        : {
            liftOffDistance: { current: config.liftOffDistance, options: [...config.liftOffDistanceOptions] }
          }),
      ...(config.motionSyncWritable ? { motionSync: { current: config.motionSync } } : {}),
      ...(settingGroups.length ? { settingGroups } : {}),
      ...(config.issues.length
        ? {
            featureIssues: config.issues.map(issue => ({
              feature: issue.field === 'polling-divider' ? ('polling-rate' as const) : ('dpi' as const),
              kind: 'limitation' as const,
              label:
                issue.field === 'polling-divider'
                  ? { zh: '回报率暂不可读', en: 'Polling rate unreadable' }
                  : { zh: 'DPI 档位暂不可读', en: 'DPI stages unreadable' },
              message: `Endgame ${issue.field} at body byte ${issue.offset}: ${issue.reason}`
            }))
          }
        : {}),
      // Withheld whole rather than shortened: a partial list would read as if a later
      // stage's value belonged to an earlier stage number.
      telemetry: {
        ...(config.stagesUsable ? { dpiStages: config.stages.map(({ x, y }) => ({ x, y })) } : {}),
        ...(rate === undefined ? {} : { pollingRateHz: rate })
      }
    };
    return this.showState(state, config);
  }

  connect(): Promise<EndgameDeviceState> {
    return this.enqueue(async () => {
      if (!this.state) await this.open();
      return this.publish(await this.stableConfig());
    });
  }
  read(): Promise<EndgameDeviceState> {
    return this.enqueue(async () => this.publish(await this.stableConfig()));
  }
  setDpi(): Promise<never> {
    return Promise.reject(
      this.fail(
        'unavailable',
        'The running Endgame DPI stage is not reported. Select a specific DPI stage to edit.',
        { keepSession: true, setting: 'dpi' }
      )
    );
  }

  private async write(
    displayed: EndgameConfig,
    build: (config: EndgameConfig) => { frame: Uint8Array<ArrayBuffer>; expected: Uint8Array }
  ): Promise<EndgameDeviceState> {
    if (!this.shown || !sameEndgameConfig(displayed.bytes, this.shown.bytes))
      throw this.fail(
        'stale',
        'Endgame configuration changed since this edit was requested. Reconnect to refresh before editing.'
      );
    const config = await this.stableConfig();
    // A fresh read that no longer decodes is refused as read-only and keeps the session, so a queued read can show it.
    if (config.issues.length)
      throw this.fail(
        'read-only',
        `This Endgame device is read-only because a field could not be decoded: ${config.issues.map(issue => issue.reason).join('; ')}`,
        { keepSession: true }
      );
    if (!sameEndgameConfig(config.bytes, displayed.bytes))
      throw this.fail(
        'stale',
        'Endgame configuration changed since it was displayed. Reconnect to refresh before editing.'
      );
    const { frame, expected } = build(config);
    if (sameEndgameConfig(config.bytes, expected)) return this.publish(config);
    await this.sending(async () => {
      await this.io(() => this.device.sendFeatureReport!(ENDGAME_REPORT.config, frame));
      await this.sleep(300);
      await this.receive(ENDGAME_REPORT.command);
    });
    const confirmed = await this.verifying(() => this.stableConfig());
    if (!sameEndgameConfig(confirmed.bytes, expected))
      throw this.fail(
        'readback-mismatch',
        'Endgame configuration readback mismatch. The device may have changed; reconnect to read it.'
      );
    return this.publish(confirmed);
  }

  setDpiStage(stage: number, value: number, consent?: { confirm: true }): Promise<EndgameDeviceState> {
    return this.writeSetting({ setting: 'dpiStage', item: stage }, consent, () => {
      if (!this.state)
        throw this.fail('not-connected', 'Connect the Endgame device first.', {
          keepSession: true,
          setting: 'dpiStage'
        });
      if (
        !this.state.dpiStageControls?.stages.some(entry => entry.stage === stage) ||
        !validEndgameDpi(this.candidate, value)
      )
        throw this.fail('invalid-value', 'Unsupported Endgame DPI stage, value or step.', {
          keepSession: true,
          setting: 'dpiStage'
        });
      if (!this.shown)
        throw this.fail('stale', 'Read the Endgame configuration before writing.', {
          keepSession: true,
          setting: 'dpiStage'
        });
      const displayed = structuredClone(this.shown);
      return () =>
        this.write(displayed, config => encodeEndgameDpiStage(config, this.candidate, stage, value));
    });
  }
  setPollingRate(value: number, consent?: { confirm: true }): Promise<EndgameDeviceState> {
    return this.writeSetting({ setting: 'pollingRate' }, consent, () => {
      if (!this.state)
        throw this.fail('not-connected', 'Connect the Endgame device first.', {
          keepSession: true,
          setting: 'pollingRate'
        });
      if (!this.candidate.pollingRates.includes(value))
        throw this.fail('invalid-value', 'Unsupported Endgame polling rate.', {
          keepSession: true,
          setting: 'pollingRate'
        });
      if (!this.shown)
        throw this.fail('stale', 'Read the Endgame configuration before writing.', {
          keepSession: true,
          setting: 'pollingRate'
        });
      const displayed = structuredClone(this.shown);
      // Reject constraints already visible to the user without poisoning the queue.
      encodeEndgamePolling(displayed, this.candidate, value);
      return () => this.write(displayed, config => encodeEndgamePolling(config, this.candidate, value));
    });
  }
  private controlChange(
    kind: 'liftOffDistance' | 'motionSync',
    value: number | boolean,
    consent?: { confirm: true }
  ): Promise<EndgameDeviceState> {
    return this.writeSetting({ setting: kind }, consent, () => {
      if (!this.state?.[kind] || !this.shown)
        throw this.fail(
          'unavailable',
          'This Endgame control is unavailable in the displayed configuration.',
          { keepSession: true, setting: kind }
        );
      const displayed = structuredClone(this.shown);
      const build = (config: EndgameConfig) =>
        kind === 'liftOffDistance'
          ? encodeEndgameLiftOffDistance(config, this.candidate, value as number)
          : encodeEndgameMotionSync(config, this.candidate, value as boolean);
      build(displayed);
      return () => this.write(displayed, build);
    });
  }
  setLiftOffDistance(value: number, consent?: { confirm: true }): Promise<EndgameDeviceState> {
    return this.controlChange('liftOffDistance', value, consent);
  }
  setMotionSync(value: boolean, consent?: { confirm: true }): Promise<EndgameDeviceState> {
    return this.controlChange('motionSync', value, consent);
  }
  setSettingGroup(
    id: string,
    values: Record<string, number>,
    consent?: { confirm: true }
  ): Promise<EndgameDeviceState> {
    return this.writeSetting({ setting: 'settingGroup', item: id }, consent, () => {
      const group = this.state?.settingGroups?.find(entry => entry.id === id);
      if (!group || !this.shown)
        throw this.fail(
          'unavailable',
          'This Endgame setting group is unavailable in the displayed configuration.',
          { keepSession: true, setting: 'settingGroup' }
        );
      const axes = /^endgame-dpi-([1-4])-axes$/.exec(id);
      if (axes) {
        if (
          !values ||
          Array.isArray(values) ||
          Object.getPrototypeOf(values) !== Object.prototype ||
          Object.keys(values).length !== 2 ||
          !Object.hasOwn(values, 'x') ||
          !Object.hasOwn(values, 'y') ||
          !validEndgameDpi(this.candidate, values.x) ||
          !validEndgameDpi(this.candidate, values.y)
        )
          throw this.fail('invalid-value', 'Invalid Endgame axis values.', {
            keepSession: true,
            setting: 'settingGroup'
          });
        const displayed = structuredClone(this.shown),
          stage = Number(axes[1]),
          { x, y } = values;
        return () =>
          this.write(displayed, config => encodeEndgameDpiAxes(config, this.candidate, stage, x, y));
      }
      if (!['forceMaxSensorFps', 'cpiDownshift', 'smoothing'].includes(id))
        throw this.fail('invalid-value', 'Unknown Endgame setting group.', {
          keepSession: true,
          setting: 'settingGroup'
        });
      const key = id === 'forceMaxSensorFps' ? 'enabled' : 'mode';
      if (
        !values ||
        Array.isArray(values) ||
        Object.getPrototypeOf(values) !== Object.prototype ||
        Object.keys(values).length !== 1 ||
        !Object.hasOwn(values, key) ||
        !Number.isInteger(values[key]) ||
        values[key] < 0 ||
        values[key] > (id === 'forceMaxSensorFps' ? 1 : id === 'cpiDownshift' ? 3 : 2)
      )
        throw this.fail('invalid-value', 'Invalid Endgame setting group values.', {
          keepSession: true,
          setting: 'settingGroup'
        });
      const displayed = structuredClone(this.shown),
        value = values[key];
      const build = (config: EndgameConfig) =>
        id === 'forceMaxSensorFps'
          ? encodeEndgameForceMaxSensorFps(config, this.candidate, value === 1)
          : encodeEndgameSensorTuning(config, this.candidate, id as 'cpiDownshift' | 'smoothing', value);
      build(displayed);
      return () => this.write(displayed, build);
    });
  }
}

export function createEndgameSession(device: HidDevice, options: EndgameSessionOptions = {}): EndgameSession {
  const match = matchEndgameAdapter(device);
  const feature = requireTransport(device, ['feature']);
  if (!match || !feature)
    throw new DeviceError(
      'unsupported',
      'No reviewed Endgame configuration adapter matches this HID device.'
    );
  return new Session(feature, match, options);
}
