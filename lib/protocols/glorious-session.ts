import type { HidDevice } from '../hid';
import { groupSelectedFeatureInterfaces } from './hid-feature-group';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions, RuntimeAdapterMatch } from './runtime';
import { DeviceError } from './core/device-error';
import { HidSession } from './core/session';
import { requireTransport, type HidTransport } from './core/transport';
import type { WriteTarget } from './core/write-gate';
import { GLORIOUS_ETERNAL_CANDIDATE as C, gloriousRuntimeEligible } from './glorious-candidates';
import {
  GLORIOUS_ETERNAL_DPI_VALUES,
  GLORIOUS_ETERNAL_PROFILES,
  decodeGloriousEternalReport,
  readGloriousEternalResearchBlock,
  encodeGloriousEternalQuery,
  encodeGloriousEternalWrite,
  sameGloriousEternalSnapshot,
  type GloriousEternalResearchChange,
  type GloriousEternalSnapshot
} from './glorious-codec';

export function matchGloriousAdapter(device: HidDevice): RuntimeAdapterMatch | null {
  return gloriousRuntimeEligible(device)
    ? {
        adapterId: 'glorious-eternal-config',
        model: C.model,
        vendorId: C.vendorId,
        productId: C.productId,
        connection: 'wired',
        hardwareVerified: false,
        writeMode: 'experimental-device',
        evidence: [C.sourceUrl]
      }
    : null;
}

/** One chooser result is one physical device, including its separate interfaces. */
export function groupGloriousChooserSelection(devices: readonly HidDevice[]): HidDevice | null {
  if (
    devices.length < 2 ||
    devices.some(device => device.vendorId !== C.vendorId || device.productId !== C.productId)
  )
    return null;
  const owners = (id: number) =>
    devices.filter(device =>
      device.collections.some(collection => collection.featureReports.some(report => report.reportId === id))
    );
  const data = owners(4),
    query = owners(5);
  if (data.length !== 1 || query.length !== 1 || data[0] === query[0]) return null;
  const combined = groupSelectedFeatureInterfaces(
    devices,
    new Map([
      [4, data[0]],
      [5, query[0]]
    ])
  );
  return gloriousRuntimeEligible(combined) ? combined : null;
}

class Session extends HidSession<DeviceRuntimeState, GloriousEternalSnapshot> implements MouseSession {
  private profile = 1;

  constructor(device: HidTransport, options: MouseSessionOptions) {
    super(device, options, { label: 'Glorious', timeoutMs: options.timeoutMs ?? 1800 });
  }
  protected identityHolds(): boolean {
    return matchGloriousAdapter(this.device) !== null;
  }
  private connected(): void {
    this.check();
    this.requireOpen();
  }
  private async readProfile(profile: number): Promise<GloriousEternalSnapshot> {
    this.connected();
    await this.io(() => this.device.sendFeatureReport!(5, encodeGloriousEternalQuery(profile)));
    await this.sleep(30);
    const result = decodeGloriousEternalReport(
      await this.io(() => this.device.receiveFeatureReport!(4)),
      profile
    );
    await this.sleep(20);
    return result;
  }
  private async stableProfile(profile: number): Promise<GloriousEternalSnapshot> {
    const first = await this.readProfile(profile),
      second = await this.readProfile(profile);
    if (!sameGloriousEternalSnapshot(first, second))
      throw this.fail('changed-during-read', 'Glorious stored profile changed during the read.');
    return second;
  }
  private publish(snapshot: GloriousEternalSnapshot): DeviceRuntimeState {
    this.connected();
    const parsed = readGloriousEternalResearchBlock(snapshot.block);
    const usable = parsed.issues.length === 0;
    const state: DeviceRuntimeState = {
      adapterId: 'glorious-eternal-config',
      model: C.model,
      protocolVersion: `Glorious Eternal / stored profile ${snapshot.profile}`,
      connection: 'wired',
      settingsTarget: `stored-profile:${snapshot.profile}`,
      hardwareVerified: false,
      // A field this build could not read is a field it cannot preserve across a write.
      writeMode: usable ? 'experimental-device' : 'read-only',
      // Withheld whole, never shortened: the stage numbers key every write address.
      ...(usable
        ? {
            dpiStageControls: {
              min: 50,
              max: 12000,
              step: 50,
              values: [...GLORIOUS_ETERNAL_DPI_VALUES],
              axes: 'xy' as const,
              stages: parsed.stages.map(row => ({ stage: row.stage, value: row.dpi }))
            }
          }
        : {}),
      ...(parsed.pollingHz === undefined
        ? {}
        : { pollingRate: { current: parsed.pollingHz, options: [125, 250, 500, 1000] } }),
      settingGroups: [
        {
          id: 'gloriousStoredProfile',
          label: { zh: '正在编辑的已存配置', en: 'Stored profile to edit' },
          section: 'performance',
          draftScope: 'device',
          description: {
            zh: 'DPI 和回报率属于这里选择的已存配置；选择配置只读取其设置，不切换鼠标的活动配置。',
            en: 'DPI and polling belong to this stored profile. Selecting a profile reads its settings without activating it on the mouse.'
          },
          fields: [
            {
              key: 'profile',
              label: { zh: '配置编号', en: 'Profile number' },
              kind: 'number',
              current: snapshot.profile,
              options: [...GLORIOUS_ETERNAL_PROFILES]
            }
          ]
        }
      ]
    };
    if (parsed.issues.length)
      (state.featureIssues ??= []).push(
        ...parsed.issues.map(issue => ({
          feature: issue.field === 'polling-code' ? ('polling-rate' as const) : ('dpi' as const),
          kind: 'limitation' as const,
          label: { zh: '部分设置暂不可读', en: 'Some settings unreadable' },
          message: `Glorious ${issue.field}${issue.stage ? ` stage ${issue.stage}` : ''} at byte ${issue.offset}: ${issue.reason}`
        }))
      );
    this.profile = snapshot.profile;
    return this.showState(state, snapshot);
  }
  connect(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      if (!this.owned) await this.open();
      return this.publish(await this.stableProfile(this.profile));
    });
  }
  read(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => this.publish(await this.stableProfile(this.profile)));
  }
  setDpi(): Promise<never> {
    return Promise.reject(
      this.fail(
        'unavailable',
        'The active Glorious hardware profile is not queried. Select a stored DPI stage to edit.',
        { keepSession: true, setting: 'dpi' }
      )
    );
  }
  private change(
    target: WriteTarget,
    change: GloriousEternalResearchChange,
    consent?: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    return this.writeSetting(target, consent, () => {
      if (!this.shown)
        throw this.fail('stale', 'Read a Glorious stored profile before editing.', { keepSession: true });
      const shown = structuredClone(this.shown);
      encodeGloriousEternalWrite(shown, change);
      return async () => {
        if (!this.shown || !sameGloriousEternalSnapshot(shown, this.shown))
          throw this.fail('stale', 'Glorious stored profile changed since this edit was requested.');
        const before = await this.stableProfile(shown.profile);
        if (!sameGloriousEternalSnapshot(shown, before))
          throw this.fail('stale', 'Glorious stored profile changed since it was displayed.');
        const { frame, expected } = encodeGloriousEternalWrite(before, change);
        if (sameGloriousEternalSnapshot(before, expected)) return this.publish(before);
        await this.sending(async () => {
          await this.io(() => this.device.sendFeatureReport!(4, frame));
          await this.sleep(100);
        });
        const after = await this.verifying(() => this.stableProfile(shown.profile));
        if (!sameGloriousEternalSnapshot(after, expected))
          throw this.fail(
            'readback-mismatch',
            'Glorious profile readback mismatch. The write may have applied; reconnect and inspect the stored profile.'
          );
        return this.publish(after);
      };
    });
  }
  setDpiStage(stage: number, dpi: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.change({ setting: 'dpiStage', item: stage }, { kind: 'dpi-stage', stage, dpi }, consent);
  }
  setPollingRate(hz: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.change({ setting: 'pollingRate' }, { kind: 'polling', hz }, consent);
  }
  setSettingGroup(
    id: string,
    values: Record<string, number>,
    consent?: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    if (consent?.confirm !== true)
      return Promise.reject(
        this.fail(
          'consent-required',
          'Explicit confirmation is required to select a stored Glorious profile.',
          { keepSession: true, setting: 'settingGroup' }
        )
      );
    if (!this.shown)
      return Promise.reject(
        this.failure ??
          this.fail('not-connected', 'Connect the Glorious device first.', {
            keepSession: true,
            setting: 'settingGroup'
          })
      );
    if (
      id !== 'gloriousStoredProfile' ||
      !values ||
      Array.isArray(values) ||
      Object.getPrototypeOf(values) !== Object.prototype ||
      Object.keys(values).length !== 1 ||
      !Object.hasOwn(values, 'profile')
    )
      return Promise.reject(
        this.fail('invalid-value', 'Invalid Glorious stored profile selection.', {
          keepSession: true,
          setting: 'settingGroup'
        })
      );
    const profile = values.profile;
    try {
      encodeGloriousEternalQuery(profile);
    } catch (error) {
      return Promise.reject(error);
    }
    return this.enqueue(async () => this.publish(await this.stableProfile(profile)));
  }
}

export function createGloriousSession(device: HidDevice, options: MouseSessionOptions = {}): MouseSession {
  const feature = requireTransport(device, ['feature']);
  if (!matchGloriousAdapter(device) || !feature)
    throw new DeviceError(
      'unsupported',
      'No reviewed Glorious configuration adapter matches this HID device.'
    );
  return new Session(feature, options);
}
