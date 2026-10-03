import type { WriteResult } from './write-result';
import type { HidDevice, HidReport } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions, RuntimeAdapterMatch } from './runtime';
import type { DeviceKeyboardBinding } from './settings-types';
import { DeviceError } from './core/device-error';
import { HidSession } from './core/session';
import { requireTransport, type HidTransport } from './core/transport';
import type { WriteTarget } from './core/write-gate';
import { canApplyHardwareCommand } from './hardware-commands';
import {
  ENDGAME_PROFILE_SOURCE,
  endgameProfileCandidate,
  type EndgameProfileCandidate
} from './endgame-profile-candidates';
import {
  ENDGAME_PROFILE_PAGE_SIZES,
  ENDGAME_PROFILE_READ_ORDER,
  EndgameProfileResponseError,
  changeEndgameProfile,
  decodeEndgameProfileFeature,
  decodeEndgameProfilePages,
  encodeEndgameProfileCommand,
  encodeEndgameProfileHandshake,
  encodeEndgameProfileQuery,
  encodeEndgameProfileSave,
  sameEndgameProfilePages,
  type EndgameProfileChange,
  type EndgameProfilePage,
  type EndgameProfilePages,
  type EndgameProfileSnapshot
} from './endgame-profile-codec';
import { endgameProfileAction, endgameProfileState } from './endgame-profile-state';

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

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
      item.reportCount > 512
    )
      return -1;
    bits += item.reportSize * item.reportCount;
  }
  return bits / 8;
}
export function matchEndgameProfileAdapter(device: HidDevice): RuntimeAdapterMatch | null {
  if (
    !device ||
    device.vendorId !== 0x3367 ||
    !Array.isArray(device.collections) ||
    !device.collections.length ||
    device.collections.length > 32
  )
    return null;
  const candidate = endgameProfileCandidate(device.productId);
  if (!candidate) return null;
  let reports = 0,
    channels = 0;
  for (const collection of device.collections) {
    if (!collection || !Array.isArray(collection.featureReports)) return null;
    const matching = collection.featureReports.filter(report => report?.reportId === 0);
    reports += matching.length;
    if (
      collection.usagePage === 0xffa1 &&
      collection.usage === 0xa5 &&
      matching.length === 1 &&
      reportBytes(matching[0]) === 64
    )
      channels++;
  }
  return reports === 1 && channels === 1
    ? {
        adapterId: 'endgame-profile-config',
        vendorId: device.vendorId,
        productId: device.productId,
        model: candidate.model,
        connection: 'wired',
        hardwareVerified: false,
        writeMode: 'experimental-device',
        evidence: [ENDGAME_PROFILE_SOURCE]
      }
    : null;
}

class Session extends HidSession<DeviceRuntimeState, EndgameProfileSnapshot> implements MouseSession {
  private readonly candidate: EndgameProfileCandidate;
  private firmware?: string;
  private firmwareIssue?: string;

  constructor(
    device: HidTransport,
    private readonly match: RuntimeAdapterMatch,
    options: MouseSessionOptions
  ) {
    super(device, options, { label: 'Endgame profile', timeoutMs: options.timeoutMs ?? 1800 });
    this.candidate = endgameProfileCandidate(match.productId)!;
  }
  protected identityHolds(): boolean {
    return this.device.productId === this.match.productId && !!matchEndgameProfileAdapter(this.device);
  }
  private async exchange(
    packet: Uint8Array<ArrayBuffer>,
    accept: (reply: ReturnType<typeof decodeEndgameProfileFeature>) => boolean
  ): Promise<Uint8Array> {
    this.check();
    this.requireOpen();
    await this.io(() => this.device.sendFeatureReport!(0, packet));
    for (let attempt = 0; attempt < 10; attempt++) {
      const reply = decodeEndgameProfileFeature(await this.io(() => this.device.receiveFeatureReport!(0)));
      if (reply.status !== 0 && accept(reply)) return reply.data;
    }
    throw new EndgameProfileResponseError('Endgame did not return a matching completed response.');
  }
  private async page(page: EndgameProfilePage, profile: number): Promise<Uint8Array> {
    const data = await this.exchange(encodeEndgameProfileQuery(page, profile), reply => {
      const bytes = reply.data;
      if (bytes[0] !== page || bytes[1] !== profile) return false;
      if (reply.status === 20 && bytes[3] === 0) return false;
      if (bytes[3] < 1 || bytes[3] > 5 || bytes[1] >= bytes[3] || bytes[2] >= bytes[3])
        throw this.fail('protocol', 'Invalid Endgame profile response metadata.');
      return true;
    });
    return data.slice(0, ENDGAME_PROFILE_PAGE_SIZES[page]);
  }
  private async readSnapshot(): Promise<EndgameProfileSnapshot> {
    let base = await this.page(0, 0);
    if (base[2] !== 0) base = await this.page(0, base[2]);
    if (base[1] !== base[2])
      throw this.fail('changed-during-read', 'Endgame active profile changed during the read.');
    const pages = { 0: base } as EndgameProfilePages;
    for (const page of ENDGAME_PROFILE_READ_ORDER)
      if (page !== 0) pages[page] = await this.page(page, base[1]);
    return decodeEndgameProfilePages(pages, this.candidate);
  }
  private stableSnapshot(): Promise<EndgameProfileSnapshot> {
    return this.readStable(
      () => this.readSnapshot(),
      (before, after) => sameEndgameProfilePages(before.pages, after.pages),
      () =>
        this.fail('changed-during-read', 'Endgame profile changed during the read. Refresh before editing.')
    );
  }
  private publish(snapshot: EndgameProfileSnapshot): DeviceRuntimeState {
    this.check();
    const state = endgameProfileState(snapshot, this.candidate, this.firmware);
    if (this.firmwareIssue)
      state.featureIssues = [
        ...(state.featureIssues ?? []),
        { feature: 'profile', message: this.firmwareIssue }
      ];
    return this.showState(state, snapshot);
  }
  connect(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      if (!this.shown) {
        await this.open();
        await this.exchange(encodeEndgameProfileHandshake(), () => true);
        try {
          const firmware = await this.exchange(encodeEndgameProfileCommand(17), reply => reply.status === 21);
          this.firmware = Array.from(firmware.slice(0, 3)).join('.');
        } catch (error) {
          if (!(error instanceof EndgameProfileResponseError)) throw error;
          this.firmwareIssue = `Firmware metadata unavailable: ${error.message}`;
        }
      }
      return this.publish(await this.stableSnapshot());
    });
  }
  read(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => this.publish(await this.stableSnapshot()));
  }

  private change(
    target: WriteTarget,
    change: EndgameProfileChange,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    return this.writeSetting(target, consent, () => {
      if (!this.shown) throw this.fail('stale', 'Read the Endgame profile before writing.');
      const displayed = structuredClone(this.shown),
        request = structuredClone(change);
      changeEndgameProfile(displayed, this.candidate, request);
      return async () => {
        if (!this.shown || !sameEndgameProfilePages(displayed.pages, this.shown.pages))
          throw this.fail(
            'stale',
            'Endgame profile changed since this edit was requested. Refresh before editing.'
          );
        const before = await this.stableSnapshot();
        if (!sameEndgameProfilePages(before.pages, displayed.pages))
          throw this.fail('stale', 'Endgame profile changed since it was displayed. Refresh before editing.');
        const expected = changeEndgameProfile(before, this.candidate, request);
        if (sameEndgameProfilePages(before.pages, expected)) return this.publish(before);
        return this.sending(async () => {
          try {
            for (const packet of encodeEndgameProfileSave(expected)) await this.exchange(packet, () => true);
            const after = await this.verifying(() => this.stableSnapshot());
            if (!sameEndgameProfilePages(after.pages, expected))
              throw this.fail('readback-mismatch', 'Endgame full-profile readback mismatch.');
            return this.publish(after);
          } catch (error) {
            throw this.fail(
              'write-unconfirmed',
              `Endgame write may have partially applied. Reconnect to read the device. ${messageOf(error)}`
            );
          }
        });
      };
    });
  }
  setDpi(value: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    if (!this.state?.dpi || !this.shown)
      return Promise.reject(
        this.fail('unavailable', 'The active Endgame DPI is not editable.', {
          keepSession: true,
          setting: 'dpi'
        })
      );
    return this.change(
      { setting: 'dpi' },
      { kind: 'dpi', stage: this.shown.activeStage + 1, value },
      consent
    );
  }
  setDpiStage(
    stage: number,
    value: number,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    return this.change({ setting: 'dpiStage', item: stage }, { kind: 'dpi', stage, value }, consent);
  }
  setPollingRate(value: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return this.change({ setting: 'pollingRate' }, { kind: 'rate', value }, consent);
  }
  setLiftOffDistance(value: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return this.change({ setting: 'liftOffDistance' }, { kind: 'lod', value }, consent);
  }
  setActiveDpiStage(stage: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return this.change({ setting: 'activeDpiStage', item: stage }, { kind: 'stage', stage }, consent);
  }
  setAngleSnapping(enabled: boolean, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return this.change({ setting: 'angleSnapping' }, { kind: 'flag', mask: 8, enabled }, consent);
  }
  setDpiColor(
    stage: number,
    color: { r: number; g: number; b: number },
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    return this.change(
      { setting: 'dpiColor', item: stage },
      { kind: 'color', stage, r: color?.r, g: color?.g, b: color?.b },
      consent
    );
  }
  setButtonAction(
    button: number,
    actionId: string,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    const action = endgameProfileAction(actionId);
    if (action === undefined || action === 7)
      return Promise.reject(
        this.fail('invalid-value', 'Select a supported Endgame action or an explicit keyboard binding.', {
          keepSession: true,
          setting: 'buttonAction'
        })
      );
    return this.change(
      { setting: 'buttonAction', item: button },
      { kind: 'button', button, action },
      consent
    );
  }
  setKeyboardBinding(
    button: number,
    binding: DeviceKeyboardBinding,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    return this.change(
      { setting: 'keyboardBinding', item: button },
      { kind: 'button', button, action: 7, usage: binding?.usage, modifiers: binding?.modifiers },
      consent
    );
  }
  setSettingGroup(
    id: string,
    values: Record<string, number>,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    if (!canApplyHardwareCommand(this.state ?? null, { kind: 'settingGroup', groupId: id, values }))
      return Promise.reject(
        this.fail('invalid-value', 'Invalid or unavailable Endgame setting group.', {
          keepSession: true,
          setting: 'settingGroup'
        })
      );
    const stage = /^endgame-stage-([1-4])-(axes|mode)$/.exec(id);
    const target: WriteTarget = { setting: 'settingGroup', item: id };
    if (stage)
      return this.change(
        target,
        stage[2] === 'axes'
          ? { kind: 'axes', stage: Number(stage[1]), x: values.x, y: values.y }
          : {
              kind: 'stageMode',
              stage: Number(stage[1]),
              enabled: values.enabled === 1,
              independent: values.independent === 1
            },
        consent
      );
    const masks: Record<string, 32 | 64 | 32768> = {
      'endgame-motion-smooth': 32,
      'endgame-ripple': 64,
      'endgame-slam': 32768
    };
    if (Object.hasOwn(masks, id))
      return this.change(target, { kind: 'flag', mask: masks[id], enabled: values.enabled === 1 }, consent);
    if (id === 'endgame-rgb')
      return this.change(
        target,
        {
          kind: 'lighting',
          enabled: values.enabled === 1,
          mode: values.mode,
          r: values.r,
          g: values.g,
          b: values.b,
          brightness: values.brightness,
          speed: values.speed
        },
        consent
      );
    return Promise.reject(
      this.fail('invalid-value', 'Unknown Endgame setting group.', {
        keepSession: true,
        setting: 'settingGroup'
      })
    );
  }
}

export function createEndgameProfileSession(
  device: HidDevice,
  options: MouseSessionOptions = {}
): MouseSession {
  const match = matchEndgameProfileAdapter(device),
    feature = requireTransport(device, ['feature']);
  if (!match || !feature)
    throw new DeviceError('unsupported', 'No reviewed Endgame profile adapter matches this device.');
  return new Session(feature, match, options);
}
