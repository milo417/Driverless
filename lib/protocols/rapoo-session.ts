import type { HidDevice } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions, RuntimeAdapterMatch } from './runtime';
import { DeviceError } from './core/device-error';
import { HidSession } from './core/session';
import { requireTransport, type HidTransport } from './core/transport';
import type { WriteTarget } from './core/write-gate';
import {
  getRapooCandidate,
  getRapooTransport,
  RAPOO_DECLARATIONS_SOURCE,
  RAPOO_DPI_SOURCE,
  RAPOO_POLLING_SOURCE,
  RAPOO_SOURCE,
  type RapooCandidate
} from './rapoo-candidates';
import {
  applyRapooPatch,
  decodeRapooAck,
  decodeRapooRead,
  readRapooSettings,
  encodeRapooRead,
  encodeRapooWrite,
  planRapooChange,
  RAPOO_FEATURE_REPORT_ID,
  RAPOO_OUTPUT_REPORT_ID,
  RAPOO_POLLING_RATES,
  RAPOO_PROFILE_ADDRESS,
  rapooProfileBase,
  rapooReplyStatus,
  sameRapooSnapshot,
  type RapooChange,
  type RapooSnapshot
} from './rapoo-codec';

export function matchRapooAdapter(device: HidDevice): RuntimeAdapterMatch | null {
  const candidate = device && getRapooCandidate(device.vendorId, device.productId);
  return candidate && getRapooTransport(device)
    ? {
        adapterId: 'rapoo-vt-config',
        model: candidate.model,
        vendorId: candidate.vendorId,
        productId: candidate.productId,
        connection: 'wired',
        discovery: 'protocol-handshake',
        hardwareVerified: false,
        writeMode: 'experimental-device',
        evidence: [RAPOO_SOURCE, RAPOO_DECLARATIONS_SOURCE, RAPOO_DPI_SOURCE, RAPOO_POLLING_SOURCE]
      }
    : null;
}

class Session extends HidSession<DeviceRuntimeState, RapooSnapshot> implements MouseSession {
  private readonly descriptor: string;

  constructor(
    device: HidTransport,
    private readonly candidate: RapooCandidate,
    options: MouseSessionOptions
  ) {
    super(device, options, { label: 'Rapoo', timeoutMs: options.timeoutMs ?? 1800 });
    this.descriptor = JSON.stringify(getRapooTransport(device));
  }
  protected identityHolds(): boolean {
    return (
      this.device.vendorId === this.candidate.vendorId &&
      this.device.productId === this.candidate.productId &&
      !!getRapooTransport(this.device) &&
      JSON.stringify(getRapooTransport(this.device)) === this.descriptor
    );
  }
  private connected(): void {
    this.check();
    this.requireOpen();
  }
  private async command(payload: Uint8Array): Promise<DataView> {
    this.connected();
    await this.io(() => this.device.sendReport!(RAPOO_OUTPUT_REPORT_ID, payload as Uint8Array<ArrayBuffer>));
    for (let attempt = 0; attempt < 5; attempt++) {
      await this.sleep(10);
      const reply = await this.io(() => this.device.receiveFeatureReport!(RAPOO_FEATURE_REPORT_ID));
      const status = rapooReplyStatus(reply);
      if (status === 2) {
        if (attempt < 4) await this.sleep(100);
        continue;
      }
      decodeRapooAck(reply);
      return reply;
    }
    throw this.fail('device-not-ready', 'Rapoo remained busy after five feature replies.');
  }
  private async readBytes(address: number, length: number): Promise<Uint8Array> {
    return decodeRapooRead(await this.command(encodeRapooRead(address, length)), length);
  }
  private async readOnce(): Promise<RapooSnapshot> {
    const profileBytes = await this.readBytes(RAPOO_PROFILE_ADDRESS, 4);
    const profile = profileBytes[0],
      base = rapooProfileBase(profile),
      settings = new Uint8Array(25);
    settings.set(await this.readBytes(base + 640, 24));
    settings.set(await this.readBytes(base + 664, 1), 24);
    const y = await this.readBytes(base + 712, 14);
    const lastProfile = await this.readBytes(RAPOO_PROFILE_ADDRESS, 4);
    if (!profileBytes.every((value, index) => value === lastProfile[index]))
      throw this.fail('changed-during-read', 'Rapoo profile changed during the read.');
    const snapshot = { profile, profileBytes, settings, y };
    // Reads the whole snapshot without throwing on a value; framing and the profile echo still do.
    readRapooSettings(snapshot, this.candidate);
    return snapshot;
  }
  private async snapshot(): Promise<RapooSnapshot> {
    this.connected();
    const first = await this.readOnce(),
      second = await this.readOnce();
    if (!sameRapooSnapshot(first, second))
      throw this.fail('changed-during-read', 'Rapoo configuration changed during the read.');
    return second;
  }
  private publish(snapshot: RapooSnapshot): DeviceRuntimeState {
    this.connected();
    const config = readRapooSettings(snapshot, this.candidate);
    const current = config.stagesUsable ? config.stages[config.activeStage] : undefined;
    const stages = config.stagesUsable ? config.stages.slice(0, config.stageCount) : [],
      stageNumbers = stages.map((_, index) => index + 1);
    const stageAxes = Object.fromEntries(
      stages.map((stage, index) => [index + 1, stage.x === stage.y ? 'xy' : 'x'])
    ) as Record<number, 'x' | 'xy'>;
    const state: DeviceRuntimeState = {
      adapterId: 'rapoo-vt-config',
      model: this.candidate.model,
      protocolVersion: 'Rapoo VT_nrf54L EEPROM',
      connection: 'wired',
      settingsTarget: `profile:${config.profile}`,
      hardwareVerified: false,
      // Every write is bound to a snapshot that is re-read and compared, so one undecoded
      // field stops all of them.
      writeMode: config.issues.length ? 'read-only' : 'experimental-device',
      // Withheld whole rather than shortened: a partial list would read as if a later
      // stage's value belonged to an earlier stage number.
      ...(current
        ? {
            dpi: {
              current: current.x,
              min: this.candidate.dpiMin,
              max: this.candidate.dpiMax,
              step: this.candidate.dpiStep,
              axes: current.x === current.y ? 'xy' : 'x',
              stageAxes,
              editableStages: stageNumbers
            },
            activeDpiStage: { current: config.activeStage + 1, options: stageNumbers },
            dpiTable: {
              min: this.candidate.dpiMin,
              max: this.candidate.dpiMax,
              step: this.candidate.dpiStep,
              minStages: 1,
              maxStages: 7,
              axes: 'independent'
            }
          }
        : {}),
      ...(config.pollingRate === null
        ? {}
        : { pollingRate: { current: config.pollingRate, options: [...RAPOO_POLLING_RATES] } }),
      ...(config.issues.length
        ? {
            featureIssues: config.issues.map(issue => ({
              feature: issue.field === 'polling-code' ? ('polling-rate' as const) : ('dpi' as const),
              kind: 'limitation' as const,
              label:
                issue.field === 'polling-code'
                  ? { zh: '回报率暂不可读', en: 'Polling rate unreadable' }
                  : { zh: 'DPI 档位暂不可读', en: 'DPI stages unreadable' },
              message: `Rapoo ${issue.field}${issue.stage === undefined ? '' : ` (stage ${issue.stage})`}: ${issue.reason}`
            }))
          }
        : {}),
      telemetry: {
        activeProfile: config.profile + 1,
        ...(current
          ? { activeStage: config.activeStage + 1, dpiX: current.x, dpiY: current.y, dpiStages: stages }
          : {}),
        ...(config.pollingRate === null ? {} : { pollingRateHz: config.pollingRate })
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
    change: RapooChange,
    consent?: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    return this.writeSetting(target, consent, () => {
      if (!this.shown) throw this.fail('stale', 'Read Rapoo settings before editing.', { keepSession: true });
      const shown = structuredClone(this.shown),
        requested = structuredClone(change);
      planRapooChange(shown, this.candidate, requested);
      return async () => {
        if (!this.shown || !sameRapooSnapshot(shown, this.shown))
          throw this.fail(
            'stale',
            'Rapoo settings changed since this edit was requested. Refresh before editing.',
            { keepSession: true }
          );
        const before = await this.snapshot();
        if (!sameRapooSnapshot(shown, before))
          throw this.fail(
            'stale',
            'Rapoo settings changed since they were displayed. Refresh before editing.',
            { keepSession: true }
          );
        const patches = planRapooChange(before, this.candidate, requested);
        let expected = before;
        for (const patch of patches) {
          // DPI table fields are separate EEPROM writes. Verify the complete
          // scoped state and current profile after each before issuing the next.
          await this.sending(() => this.command(encodeRapooWrite(patch.address, patch.data)));
          expected = applyRapooPatch(expected, patch);
          const after = await this.verifying(() => this.snapshot());
          if (!sameRapooSnapshot(expected, after))
            throw this.fail(
              'readback-mismatch',
              'Rapoo readback mismatch. A partial change may have applied; reconnect to inspect settings.'
            );
          expected = after;
        }
        return this.publish(expected);
      };
    });
  }
  setDpi(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.change({ setting: 'dpi' }, { kind: 'dpi', value }, consent);
  }
  setDpiStage(stage: number, value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.change({ setting: 'dpiStage', item: stage }, { kind: 'dpi', stage, value }, consent);
  }
  setDpiTable(stages: { x: number; y: number }[], consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.change({ setting: 'dpiTable' }, { kind: 'table', stages }, consent);
  }
  setPollingRate(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.change({ setting: 'pollingRate' }, { kind: 'polling', value }, consent);
  }
  setActiveDpiStage(stage: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.change({ setting: 'activeDpiStage', item: stage }, { kind: 'stage', value: stage }, consent);
  }
}

export function createRapooSession(device: HidDevice, options: MouseSessionOptions = {}): MouseSession {
  // Rapoo writes with output reports and reads feature replies; it never sends a feature report.
  const candidate = device && getRapooCandidate(device.vendorId, device.productId),
    endpoint = requireTransport(device, ['output']);
  if (
    !candidate ||
    !getRapooTransport(device) ||
    !endpoint ||
    typeof endpoint.receiveFeatureReport !== 'function'
  )
    throw new DeviceError(
      'unsupported',
      'No supported Rapoo VT wired configuration interface matches this device.'
    );
  return new Session(endpoint, candidate, options);
}
