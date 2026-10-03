import type { WriteResult } from './write-result';
import type { HidDevice } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions, RuntimeAdapterMatch } from './runtime';
import { DeviceError } from './core/device-error';
import { HidSession } from './core/session';
import { requireTransport, type HidTransport } from './core/transport';
import type { WriteTarget } from './core/write-gate';
import {
  getZaunkoenigCandidate,
  getZaunkoenigTransport,
  ZAUNKOENIG_SOURCE,
  type ZaunkoenigCandidate
} from './zaunkoenig-candidates';
import {
  readZaunkoenigConfig,
  decodeZaunkoenigVersion,
  encodeZaunkoenigConfig,
  patchZaunkoenigConfig,
  zaunkoenigPollingOptions,
  type ZaunkoenigChange,
  type ZaunkoenigConfig
} from './zaunkoenig-codec';

interface Snapshot {
  version: string;
  config: ZaunkoenigConfig;
}
const sameSnapshot = (left: Snapshot, right: Snapshot): boolean =>
  left.version === right.version && left.config.word === right.config.word;

export function matchZaunkoenigAdapter(device: HidDevice): RuntimeAdapterMatch | null {
  const candidate = device && getZaunkoenigCandidate(device.vendorId, device.productId);
  return candidate && getZaunkoenigTransport(device)
    ? {
        adapterId: 'zaunkoenig-m2k-m3k-config',
        model: candidate.model,
        vendorId: candidate.vendorId,
        productId: candidate.productId,
        connection: 'wired',
        discovery: 'protocol-handshake',
        hardwareVerified: false,
        writeMode: 'experimental-device',
        evidence: [ZAUNKOENIG_SOURCE]
      }
    : null;
}

class Session extends HidSession<DeviceRuntimeState, Snapshot> implements MouseSession {
  private readonly descriptor: string;

  constructor(
    device: HidTransport,
    private readonly candidate: ZaunkoenigCandidate,
    options: MouseSessionOptions
  ) {
    super(device, options, { label: 'Zaunkoenig', timeoutMs: options.timeoutMs ?? 1800 });
    this.descriptor = JSON.stringify(getZaunkoenigTransport(device));
  }
  protected identityHolds(): boolean {
    return (
      this.device.vendorId === this.candidate.vendorId &&
      this.device.productId === this.candidate.productId &&
      !!getZaunkoenigTransport(this.device) &&
      JSON.stringify(getZaunkoenigTransport(this.device)) === this.descriptor
    );
  }
  private async snapshot(): Promise<Snapshot> {
    this.connected();
    const version = decodeZaunkoenigVersion(await this.io(() => this.device.receiveFeatureReport!(2)));
    const first = readZaunkoenigConfig(
      await this.io(() => this.device.receiveFeatureReport!(3)),
      this.candidate
    );
    const config = readZaunkoenigConfig(
      await this.io(() => this.device.receiveFeatureReport!(3)),
      this.candidate
    );
    if (first.word !== config.word)
      throw this.fail(
        'changed-during-read',
        'Zaunkoenig configuration changed during the read. Refresh before editing.'
      );
    return { version, config };
  }
  private publish(snapshot: Snapshot): DeviceRuntimeState {
    this.connected();
    const { config } = snapshot;
    const state: DeviceRuntimeState = {
      adapterId: 'zaunkoenig-m2k-m3k-config',
      model: this.candidate.model,
      protocolVersion: snapshot.version,
      connection: 'wired',
      hardwareVerified: false,
      // One word carries every setting, and every write re-emits the whole word, so one
      // undecoded field stops all of them.
      writeMode: config.issues.length ? 'read-only' : 'experimental-device',
      ...(config.issues.some(issue => issue.field === 'dpi')
        ? {}
        : {
            dpi: {
              current: config.dpi,
              min: this.candidate.dpiStep,
              max: this.candidate.dpiMax,
              step: this.candidate.dpiStep,
              axes: 'xy'
            }
          }),
      pollingRate: { current: config.pollingRate, options: zaunkoenigPollingOptions(config) },
      ...(config.liftOffDistance === undefined
        ? {}
        : {
            liftOffDistance: { current: config.liftOffDistance, options: Object.values(this.candidate.lod) }
          }),
      angleSnapping: { current: config.angleSnapping },
      ...(config.issues.length
        ? {
            featureIssues: config.issues.map(issue => ({
              feature: issue.field === 'dpi' ? ('dpi' as const) : ('sensor' as const),
              kind: 'limitation' as const,
              label:
                issue.field === 'dpi'
                  ? { zh: 'DPI 暂不可读', en: 'DPI unreadable' }
                  : { zh: '抬升高度暂不可读', en: 'Lift-off distance unreadable' },
              message: `Zaunkoenig ${issue.field} in word 0x${issue.word.toString(16).padStart(4, '0')}: ${issue.reason}`
            }))
          }
        : {}),
      settingGroups: [
        {
          id: 'buttons',
          section: 'buttons',
          label: { zh: '鼠标按键', en: 'Mouse buttons' },
          fields: [
            {
              key: 'swapButtons',
              label: { zh: '交换左右键', en: 'Swap left and right buttons' },
              kind: 'boolean',
              current: config.swapButtons ? 1 : 0
            }
          ]
        },
        {
          id: 'usb-speed',
          section: 'performance',
          label: { zh: 'USB 速度配置', en: 'USB speed configuration' },
          description: {
            zh: '保存后重新读取配置。若连接中断，请重新连接确认；不会自动重试写入。',
            en: 'The configuration is read again after saving. If disconnected, reconnect to verify it. Writes are not retried.'
          },
          fields: [
            {
              key: 'mode',
              label: { zh: 'USB 模式', en: 'USB mode' },
              kind: 'number',
              current: Number(config.highSpeedUsb),
              options: [0, 1],
              optionLabels: {
                0: { zh: '全速（1000 Hz）', en: 'Full speed (1000 Hz)' },
                1: { zh: '高速', en: 'High speed' }
              }
            }
          ]
        }
      ],
      telemetry: {
        firmware: snapshot.version,
        ...(config.issues.some(issue => issue.field === 'dpi') ? {} : { dpiX: config.dpi, dpiY: config.dpi }),
        pollingRateHz: config.pollingRate
      }
    };
    return this.showState(state, snapshot);
  }
  connect(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      if (!this.owned) await this.open();
      return this.publish(await this.snapshot());
    });
  }
  read(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => this.publish(await this.snapshot()));
  }
  private change(
    target: WriteTarget,
    change: ZaunkoenigChange,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    return this.writeSetting(target, consent, () => {
      if (!this.shown) throw this.fail('stale', 'Read Zaunkoenig settings before editing.');
      const shown = structuredClone(this.shown);
      const requested = { ...change };
      patchZaunkoenigConfig(shown.config, this.candidate, requested);
      return async () => {
        if (!this.shown || !sameSnapshot(shown, this.shown))
          throw this.fail(
            'stale',
            'Zaunkoenig settings changed since this edit was requested. Refresh before editing.',
            { keepSession: true }
          );
        const before = await this.snapshot();
        if (!sameSnapshot(shown, before))
          throw this.fail(
            'stale',
            'Zaunkoenig settings changed since they were displayed. Refresh before editing.',
            { keepSession: true }
          );
        const config = patchZaunkoenigConfig(before.config, this.candidate, requested);
        if (config.word === before.config.word) return this.publish(before);
        await this.sending(() =>
          this.io(() =>
            this.device.sendFeatureReport!(3, encodeZaunkoenigConfig(config.word, this.candidate))
          )
        );
        const after = await this.verifying(() => this.snapshot());
        if (!sameSnapshot({ version: before.version, config }, after))
          throw this.fail(
            'readback-mismatch',
            'Zaunkoenig readback mismatch. The write may have applied; reconnect to inspect the current settings.'
          );
        return this.publish(after);
      };
    });
  }
  setDpi(value: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return this.change({ setting: 'dpi' }, { kind: 'dpi', value }, consent);
  }
  setPollingRate(value: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return this.change({ setting: 'pollingRate' }, { kind: 'polling', value }, consent);
  }
  setLiftOffDistance(value: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return this.change({ setting: 'liftOffDistance' }, { kind: 'lod', value }, consent);
  }
  setAngleSnapping(value: boolean, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return this.change({ setting: 'angleSnapping' }, { kind: 'angle-snapping', value }, consent);
  }
  setSettingGroup(
    id: string,
    values: Record<string, number>,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    if (id === 'usb-speed') {
      if (
        !values ||
        Object.getPrototypeOf(values) !== Object.prototype ||
        Object.keys(values).length !== 1 ||
        !Object.hasOwn(values, 'mode') ||
        ![0, 1].includes(values.mode)
      )
        return Promise.reject(
          this.fail('invalid-value', 'Invalid Zaunkoenig USB mode.', {
            keepSession: true,
            setting: 'settingGroup'
          })
        );
      return this.change(
        { setting: 'settingGroup', item: id },
        { kind: 'usb-speed', value: values.mode === 1 },
        consent
      );
    }
    if (
      id !== 'buttons' ||
      !values ||
      Array.isArray(values) ||
      Object.getPrototypeOf(values) !== Object.prototype ||
      Object.keys(values).length !== 1 ||
      !Object.hasOwn(values, 'swapButtons') ||
      ![0, 1].includes(values.swapButtons)
    )
      return Promise.reject(
        this.fail('invalid-value', 'Invalid Zaunkoenig button setting.', {
          keepSession: true,
          setting: 'settingGroup'
        })
      );
    return this.change(
      { setting: 'settingGroup', item: id },
      { kind: 'swap-buttons', value: values.swapButtons === 1 },
      consent
    );
  }
}
export function createZaunkoenigSession(device: HidDevice, options: MouseSessionOptions = {}): MouseSession {
  const candidate = device && getZaunkoenigCandidate(device.vendorId, device.productId);
  const feature = requireTransport(device, ['feature']);
  if (!candidate || !getZaunkoenigTransport(device) || !feature)
    throw new DeviceError(
      'unsupported',
      'No Zaunkoenig M2K/M3K configuration interface matches this device.'
    );
  return new Session(feature, candidate, options);
}
