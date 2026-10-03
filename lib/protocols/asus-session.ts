import type { WriteResult } from './write-result';
import type { HidDevice } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions, RuntimeAdapterMatch } from './runtime';
import { DeviceError } from './core/device-error';
import { HidSession } from './core/session';
import type { HidTransport, InputReport } from './core/transport';
import type { WriteTarget } from './core/write-gate';
import {
  ASUS_GHELPER_SOURCE,
  ASUS_KERIS_INTERFACE_SOURCE,
  ASUS_LIBRATBAG_SOURCE,
  asusWiredCandidate,
  type AsusCandidate
} from './asus-candidates';
import {
  ASUS_DEBOUNCE_MS,
  ASUS_POLLING_RATES,
  asusActiveStagePacket,
  asusAngleSnappingPacket,
  asusDebouncePacket,
  asusDpiPacket,
  asusRatePacket,
  asusReadPacket,
  asusReply,
  asusSavePacket,
  readAsusProfile,
  readAsusSettings,
  validAsusDpi,
  type AsusProfileReading,
  type AsusSettingsReading
} from './asus-codec';

export interface AsusSessionOptions extends MouseSessionOptions {
  settleAfterSaveMs?: number;
}
export function matchAsusAdapter(device: HidDevice): RuntimeAdapterMatch | null {
  const row = asusWiredCandidate(device);
  return row
    ? {
        adapterId: 'asus-wired-config',
        vendorId: row.vendorId,
        productId: row.productId,
        model: row.model,
        connection: 'wired',
        hardwareVerified: false,
        writeMode: 'experimental-device',
        evidence: [
          ASUS_LIBRATBAG_SOURCE,
          ASUS_GHELPER_SOURCE,
          ...(row.productId === 0x195c ? [ASUS_KERIS_INTERFACE_SOURCE] : [])
        ]
      }
    : null;
}
interface Snapshot {
  profile: AsusProfileReading;
  settings: AsusSettingsReading;
}
/** Any unreadable value makes the whole session read-only: the write path re-reads and
 *  compares the entire snapshot, so it cannot verify a save against a withheld field. */
const issuesOf = (value: Snapshot) => [...value.profile.issues, ...value.settings.issues];
const unreadable = (value: Snapshot) => issuesOf(value).length > 0;
/** One GET that went unanswered. query() retries it, so it keeps the session. */
class AsusReadTimeout extends DeviceError {}
const profileKey = (value: AsusProfileReading) => JSON.stringify(value);
const profileIdentityKey = (value: AsusProfileReading) =>
  JSON.stringify([value.profile, value.primary, value.secondary]);
const snapshotKey = (value: Snapshot) =>
  `${profileKey(value.profile)}:${Array.from(value.settings.raw).join(',')}`;

class AsusSession extends HidSession<DeviceRuntimeState, Snapshot> implements MouseSession {
  private readonly settle: number;
  constructor(
    device: HidTransport,
    private readonly candidate: AsusCandidate,
    options: AsusSessionOptions
  ) {
    super(device, options, { label: 'ASUS', timeoutMs: options.timeoutMs ?? 1200, input: 'construct' });
    this.settle = options.settleAfterSaveMs ?? 20;
  }
  protected identityHolds(): boolean {
    return asusWiredCandidate(this.device) === this.candidate;
  }
  private exchange(request: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
    this.connected();
    // The device may reply before sendReport resolves; the request settles once both have happened.
    return this.request({
      send: () => {
        this.requireOpen();
        return this.device.sendReport!(0, request);
      },
      accept: input => this.reply(input, request),
      onTimeout: sent => this.replyTimeout(request, sent)
    });
  }
  /** The reply to `request`, or undefined for another command's notification or a delayed response. */
  private reply(input: InputReport, request: Uint8Array): { value: Uint8Array<ArrayBuffer> } | undefined {
    if (input.reportId !== 0 || !(input.data instanceof DataView) || input.data.byteLength !== 64)
      return undefined;
    if (input.data.getUint16(0, true) === 0xaaff)
      throw this.fail('device-rejected', 'ASUS rejected the command or became unavailable.');
    try {
      return { value: asusReply(input.data, request) };
    } catch {
      return undefined;
    }
  }
  /** An unsent report or an unacknowledged write ends the session; an unanswered GET is retried by query(). */
  private replyTimeout(request: Uint8Array, sent: boolean): { end: DeviceError } | { error: DeviceError } {
    if (!sent) return { end: this.fail('timeout', 'ASUS report send timed out.') };
    if (request[0] === 0x12)
      return {
        error: new AsusReadTimeout('timeout', 'ASUS did not return the requested configuration.', {
          keepSession: true
        })
      };
    return { end: this.fail('timeout', 'ASUS write acknowledgement timed out. Reconnect before editing.') };
  }
  private async query(kind: 'profile' | 'settings'): Promise<Uint8Array<ArrayBuffer>> {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.exchange(asusReadPacket(kind));
      } catch (error) {
        if (!(error instanceof AsusReadTimeout)) throw error;
      }
    }
    throw this.fail('timeout', 'ASUS did not return readable configuration after three GET requests.');
  }
  private async profile(): Promise<AsusProfileReading> {
    return readAsusProfile(await this.query('profile'), this.candidate);
  }
  private async once(): Promise<Snapshot> {
    const before = await this.profile(),
      settings = readAsusSettings(await this.query('settings'), this.candidate),
      after = await this.profile();
    if (profileKey(before) !== profileKey(after))
      throw this.fail(
        'changed-during-read',
        'ASUS profile or DPI stage changed while reading. Refresh the configuration.',
        { keepSession: true, refresh: true }
      );
    return { profile: after, settings };
  }
  private async snapshot(): Promise<Snapshot> {
    return this.readStable(
      () => this.once(),
      (first, second) => snapshotKey(first) === snapshotKey(second),
      () =>
        this.fail(
          'changed-during-read',
          'ASUS configuration changed while reading. Refresh before editing.',
          { keepSession: true, refresh: true }
        )
    );
  }
  private publish(snapshot: Snapshot): DeviceRuntimeState {
    this.connected();
    const stages = snapshot.settings.stages,
      active = snapshot.profile.activeStage,
      limits = { min: 100, max: this.candidate.dpiMax, step: 100, axes: 'xy' as const };
    const rate = snapshot.settings.rate,
      degraded = unreadable(snapshot);
    // A bank byte this build cannot read is not published as a bank: drafts are scoped by
    // settingsTarget and the UI renders activeProfile, and both would name a bank that does not exist.
    const bank = snapshot.profile.issues.some(issue => issue.field === 'profile')
      ? undefined
      : snapshot.profile.profile;
    const state: DeviceRuntimeState = {
      adapterId: 'asus-wired-config',
      model: this.candidate.model,
      protocolVersion: 'ASUS wired 12/51 configuration',
      connection: 'wired',
      settingsTarget: `asus:${this.candidate.productId}:${bank ?? 'unknown'}`,
      hardwareVerified: false,
      writeMode: degraded ? 'read-only' : 'experimental-device',
      ...(rate === undefined ? {} : { pollingRate: { current: rate, options: [...ASUS_POLLING_RATES] } }),
      telemetry: {
        ...(bank === undefined ? {} : { activeProfile: bank + 1 }),
        ...(stages === null ? {} : { dpiStages: stages.map(value => ({ x: value, y: value })) }),
        ...(rate === undefined ? {} : { pollingRateHz: rate }),
        firmware: snapshot.profile.primary.join('.')
      }
    };
    // A withheld table cannot be indexed and cannot be offered for editing; a withheld
    // active stage is never used as an index. Both paths below need the table.
    if (stages !== null) {
      if (active !== null) {
        state.dpi = {
          ...limits,
          current: stages[active - 1],
          editableStages: stages.map((_, index) => index + 1)
        };
        state.telemetry!.dpiX = stages[active - 1];
        state.telemetry!.dpiY = stages[active - 1];
        state.telemetry!.activeStage = active;
        if (this.candidate.canSelectStage)
          state.activeDpiStage = { current: active, options: stages.map((_, index) => index + 1) };
      } else
        state.dpiStageControls = {
          ...limits,
          stages: stages.map((value, index) => ({ stage: index + 1, value }))
        };
    }
    if (snapshot.settings.angleSnapping !== undefined)
      state.angleSnapping = { current: snapshot.settings.angleSnapping };
    if (snapshot.settings.debounceMs !== undefined)
      state.debounce = {
        current: snapshot.settings.debounceMs,
        min: 12,
        max: 32,
        step: 4,
        values: [...ASUS_DEBOUNCE_MS]
      };
    const issues = issuesOf(snapshot);
    if (issues.length)
      (state.featureIssues ??= []).push(
        ...issues.map(issue => ({
          feature:
            issue.field === 'polling-rate'
              ? ('polling-rate' as const)
              : issue.field === 'profile'
                ? ('profile' as const)
                : ('dpi' as const),
          kind: 'limitation' as const,
          label: { zh: '部分设置暂不可读', en: 'Some settings unreadable' },
          message: `ASUS ${issue.field} at byte ${issue.offset}: ${issue.reason}`
        }))
      );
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
  private mutate(
    target: WriteTarget,
    change: (expected: Snapshot) => Uint8Array<ArrayBuffer>,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    return this.writeSetting(target, consent, () => {
      const displayed = this.shown ? snapshotKey(this.shown) : undefined;
      return async () => {
        this.connected();
        if (!displayed || !this.shown || this.refreshRequired || snapshotKey(this.shown) !== displayed)
          throw this.fail('stale', 'Refresh ASUS configuration before applying this edit.', {
            keepSession: true,
            refresh: true
          });
        // snapshotKey covers the readings' issues too, so a key-equal `before` is readable whenever `displayed` was.
        const before = await this.snapshot();
        if (snapshotKey(before) !== displayed)
          throw this.fail(
            'stale',
            'ASUS settings changed since they were displayed. Refresh before editing.',
            { keepSession: true, refresh: true }
          );
        const expected = structuredClone(before),
          packet = change(expected);
        if (snapshotKey(expected) === snapshotKey(before)) return this.publish(before);
        // Native implementations require one field SET followed by one SAVE.
        // Each command is sent once. ACKs only synchronize; independent GETs below
        // verify the actual fields. A profile change prevents saving another bank.
        await this.sending(() => this.exchange(packet));
        if (profileIdentityKey(await this.profile()) !== profileIdentityKey(expected.profile))
          throw this.fail(
            'changed-during-read',
            'ASUS profile changed during the edit. The save was not sent. Reconnect to inspect the mouse.'
          );
        await this.sending(async () => {
          await this.exchange(asusSavePacket());
          await this.sleep(this.settle);
        });
        let after: Snapshot;
        try {
          after = await this.verifying(() => this.snapshot());
        } catch {
          throw this.fail(
            'write-unconfirmed',
            'ASUS configuration could not be verified after saving. Reconnect to inspect the mouse.'
          );
        }
        if (snapshotKey(after) !== snapshotKey(expected))
          throw this.fail(
            'readback-mismatch',
            'ASUS saved configuration readback mismatch. Reconnect to inspect the mouse.'
          );
        return this.publish(after);
      };
    });
  }
  private dpi(
    target: WriteTarget,
    value: number,
    stage: number | undefined,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    if (
      !validAsusDpi(value, this.candidate) ||
      (stage !== undefined && (!Number.isInteger(stage) || stage < 1 || stage > this.candidate.dpiCount))
    )
      return Promise.reject(
        this.fail('invalid-value', 'Unsupported ASUS DPI value or stage.', {
          keepSession: true,
          setting: target.setting
        })
      );
    return this.mutate(
      target,
      expected => {
        const edited = stage ?? expected.profile.activeStage;
        if (edited === null)
          throw this.fail(
            'unavailable',
            'ASUS did not identify the active DPI stage. Edit a stored stage instead.',
            { keepSession: true, refresh: true, setting: 'dpi' }
          );
        // The snapshot matches the displayed one, which was writable and so readable: the table is present.
        const packet = asusDpiPacket(edited, value, this.candidate),
          view = new DataView(expected.settings.raw.buffer);
        view.setUint16(4 + (edited - 1) * 2, value / 100 - 1, true);
        expected.settings.stages![edited - 1] = value;
        return packet;
      },
      consent
    );
  }
  setDpi(value: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return this.dpi({ setting: 'dpi' }, value, undefined, consent);
  }
  setDpiStage(
    stage: number,
    value: number,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    return this.dpi({ setting: 'dpiStage', item: stage }, value, stage, consent);
  }
  setPollingRate(value: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    if (!ASUS_POLLING_RATES.includes(value))
      return Promise.reject(
        this.fail('invalid-value', 'Unsupported ASUS polling rate.', {
          keepSession: true,
          setting: 'pollingRate'
        })
      );
    return this.mutate(
      { setting: 'pollingRate' },
      expected => {
        const packet = asusRatePacket(value, this.candidate);
        new DataView(expected.settings.raw.buffer).setUint16(
          4 + this.candidate.dpiCount * 2,
          ASUS_POLLING_RATES.indexOf(value),
          true
        );
        expected.settings.rate = value;
        return packet;
      },
      consent
    );
  }
  setActiveDpiStage(stage: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    let packet: Uint8Array<ArrayBuffer>;
    try {
      packet = asusActiveStagePacket(stage, this.candidate);
    } catch (error) {
      return Promise.reject(error);
    }
    return this.mutate(
      { setting: 'activeDpiStage', item: stage },
      expected => {
        if (expected.profile.activeStage === null)
          throw this.fail('unavailable', 'ASUS active DPI stage is unavailable.', {
            keepSession: true,
            refresh: true,
            setting: 'activeDpiStage'
          });
        expected.profile.activeStage = stage;
        return packet;
      },
      consent
    );
  }
  setAngleSnapping(enabled: boolean, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    let packet: Uint8Array<ArrayBuffer>;
    try {
      packet = asusAngleSnappingPacket(enabled, this.candidate);
    } catch (error) {
      return Promise.reject(error);
    }
    if (this.shown?.settings.angleSnapping === undefined)
      return Promise.reject(
        this.fail('unavailable', 'ASUS angle snapping readback is unavailable.', {
          keepSession: true,
          setting: 'angleSnapping'
        })
      );
    return this.mutate(
      { setting: 'angleSnapping' },
      expected => {
        new DataView(expected.settings.raw.buffer).setUint16(
          8 + this.candidate.dpiCount * 2,
          Number(enabled),
          true
        );
        expected.settings.angleSnapping = enabled;
        return packet;
      },
      consent
    );
  }
  setDebounce(milliseconds: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    let packet: Uint8Array<ArrayBuffer>;
    try {
      packet = asusDebouncePacket(milliseconds, this.candidate);
    } catch (error) {
      return Promise.reject(error);
    }
    if (this.shown?.settings.debounceMs === undefined)
      return Promise.reject(
        this.fail('unavailable', 'ASUS debounce readback is unavailable.', {
          keepSession: true,
          setting: 'debounce'
        })
      );
    return this.mutate(
      { setting: 'debounce' },
      expected => {
        new DataView(expected.settings.raw.buffer).setUint16(
          6 + this.candidate.dpiCount * 2,
          packet[4],
          true
        );
        expected.settings.debounceMs = milliseconds;
        return packet;
      },
      consent
    );
  }
}
export function createAsusSession(device: HidDevice, options: AsusSessionOptions = {}): MouseSession {
  const candidate = asusWiredCandidate(device);
  if (!candidate) throw new DeviceError('unsupported', 'Unsupported ASUS wired configuration interface.');
  return new AsusSession(device as HidTransport, candidate, options);
}
