import type { WriteResult } from './write-result';
import type { HidDevice } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions, RuntimeAdapterMatch } from './runtime';
import { DeviceError } from './core/device-error';
import { HidSession } from './core/session';
import { requireTransport, type HidTransport } from './core/transport';
import type { WriteTarget } from './core/write-gate';
import {
  VALKYRIE_DPI_UI_SOURCE,
  VALKYRIE_MODEL_SOURCE,
  VALKYRIE_PROTOCOL_SOURCE,
  valkyrieCandidate,
  type ValkyrieCandidate
} from './valkyrie-candidates';
import {
  VALKYRIE_RATES,
  decodeValkyrieIdentity,
  decodeValkyrieRate,
  patchValkyrieDpi,
  patchValkyrieDpiGroup,
  valkyrieIndependentAxes,
  valkyrieDpiKey,
  valkyrieDpiPacket,
  valkyrieDpiWritable,
  valkyriePacket,
  valkyrieRatePacket,
  valkyrieReply,
  validValkyrieDpi,
  type ValkyrieDpi,
  type ValkyrieIdentity,
  readValkyrieDpi,
  type ValkyrieReadIssue
} from './valkyrie-codec';

export interface ValkyrieSessionOptions extends MouseSessionOptions {
  commandDelayMs?: number;
  settleAfterWriteMs?: number;
}
export function matchValkyrieAdapter(device: HidDevice): RuntimeAdapterMatch | null {
  const candidate = valkyrieCandidate(device);
  return candidate
    ? {
        adapterId: 'valkyrie-m5-config',
        model: candidate.model,
        vendorId: candidate.vendorId,
        productId: candidate.productId,
        connection: 'wired',
        hardwareVerified: false,
        writeMode: 'read-only',
        discovery: 'protocol-handshake',
        evidence: [VALKYRIE_MODEL_SOURCE, VALKYRIE_PROTOCOL_SOURCE, VALKYRIE_DPI_UI_SOURCE]
      }
    : null;
}
interface Snapshot {
  identity: ValkyrieIdentity;
  profile: number;
  dpi: ValkyrieDpi;
  rate: number;
  lod?: number;
  angle?: boolean;
  motion?: boolean;
  ripple?: boolean;
}
/** A GET that never returned a stable readable reply. optional() turns it into a missing control. */
class ValkyrieReadError extends DeviceError {
  constructor(message: string) {
    super('device-not-ready', message);
  }
}
const identityKey = (identity: ValkyrieIdentity) => `${identity.id}:${identity.firmware}`;
const snapshotKey = (value: Snapshot) =>
  JSON.stringify([
    identityKey(value.identity),
    value.profile,
    valkyrieDpiKey(value.dpi),
    value.rate,
    value.lod,
    value.angle,
    value.motion,
    value.ripple
  ]);

class ValkyrieSession extends HidSession<DeviceRuntimeState, Snapshot> implements MouseSession {
  private readonly commandDelay: number;
  private readonly settle: number;
  private identity?: ValkyrieIdentity;
  constructor(
    device: HidTransport,
    private readonly candidate: ValkyrieCandidate,
    options: ValkyrieSessionOptions
  ) {
    super(device, options, { label: 'Valkyrie', timeoutMs: options.timeoutMs ?? 1500 });
    this.commandDelay = options.commandDelayMs ?? 10;
    this.settle = options.settleAfterWriteMs ?? 100;
  }
  protected identityHolds(): boolean {
    return valkyrieCandidate(this.device) === this.candidate;
  }
  /** A vendor delay. A 0 ms delay schedules no timer, only the check. */
  private async delay(milliseconds: number): Promise<void> {
    if (milliseconds === 0) {
      this.check();
      return;
    }
    await this.sleep(milliseconds);
  }
  private async send(packet: Uint8Array<ArrayBuffer>): Promise<void> {
    this.connected();
    await this.delay(this.commandDelay);
    await this.io(() => this.device.sendFeatureReport!(0, packet));
  }
  /** Only GET is repeatable. No response checksum/profile echo is invented. */
  private async query<T>(
    command: number,
    args: readonly number[],
    decode: (raw: Uint8Array<ArrayBuffer>) => T,
    key: (value: T) => string
  ): Promise<T> {
    let previous: string | undefined;
    for (let attempt = 0; attempt < 4; attempt++) {
      await this.send(valkyriePacket(command, args));
      await this.delay(this.commandDelay);
      const raw = valkyrieReply(await this.io(() => this.device.receiveFeatureReport!(0)), command);
      if (!raw) {
        previous = undefined;
        continue;
      }
      let value: T;
      try {
        value = decode(raw);
      } catch {
        previous = undefined;
        continue;
      }
      const current = key(value);
      if (current === previous) return value;
      previous = current;
    }
    throw new ValkyrieReadError(
      `Valkyrie GET ${command.toString(16)} did not return stable readable settings.`
    );
  }
  private async readIdentity(): Promise<ValkyrieIdentity> {
    const current = await this.query(
      0x8f,
      [],
      raw => decodeValkyrieIdentity(raw, this.candidate),
      identityKey
    );
    if (this.identity && identityKey(current) !== identityKey(this.identity))
      throw this.fail(
        'identity-changed',
        'Valkyrie runtime model or firmware changed. Reconnect before editing.'
      );
    this.identity = current;
    return current;
  }
  /** The vendor's getProfile is `if(t!==void 0)return t[1]` — raw, no bound. Ours is a
   *  value check, so it degrades rather than losing the device. */
  private profile(): Promise<number> {
    return this.query(0x82, [], raw => raw[1], String);
  }
  private async optional(command: number, valid: (value: number) => boolean): Promise<number | undefined> {
    try {
      return await this.query(
        command,
        [],
        raw => {
          if (!valid(raw[1])) throw this.fail('protocol', 'Unsupported Valkyrie sensor value.');
          return raw[1];
        },
        String
      );
    } catch (error) {
      if (error instanceof ValkyrieReadError) return undefined;
      throw error;
    }
  }
  private async snapshotOnce(): Promise<Snapshot> {
    this.connected();
    const identity = await this.readIdentity(),
      profile = await this.profile();
    // Tolerant: the 64-byte length and the 0x90 echo stay fatal inside readValkyrieDpi,
    // the two value conditions come back as issues. The key still uses the raw bytes, so
    // the two-read stability check is unaffected by which fields decoded.
    const reading = await this.query(0x90, [profile], readValkyrieDpi, r => valkyrieDpiKey(r.dpi));
    const dpi = reading.dpi;
    this.readIssues = [
      ...reading.issues,
      ...(profile > 7
        ? [
            {
              field: 'profile' as const,
              offset: 1,
              raw: [profile],
              reason: `active profile ${profile} is outside the eight this build reads; the raw byte is preserved and no profile is assumed`
            }
          ]
        : [])
    ];
    const rate = await this.query(
      0x88,
      [],
      raw => {
        const value = decodeValkyrieRate(raw[1]);
        if (value === undefined) throw this.fail('protocol', 'Unknown Valkyrie rate.');
        return value;
      },
      String
    );
    let lod: number | undefined, angle: boolean | undefined, motion: boolean | undefined;
    if (this.candidate.lod.length) {
      const code = await this.optional(0x91, value => value < this.candidate.lod.length);
      if (code !== undefined) lod = this.candidate.lod[code];
      const a = await this.optional(0x92, value => value <= 1),
        m = await this.optional(0x94, value => value <= 1);
      if (a !== undefined) angle = !!a;
      if (m !== undefined) motion = !!m;
    }
    const rippleCode = await this.optional(0x93, value => value <= 1),
      ripple = rippleCode === undefined ? undefined : rippleCode === 1;
    if ((await this.profile()) !== profile)
      throw this.fail(
        'changed-during-read',
        'Valkyrie profile changed while reading. Refresh the configuration.',
        { keepSession: true, refresh: true }
      );
    await this.readIdentity();
    return { identity, profile, dpi, rate, lod, angle, motion, ripple };
  }
  private async snapshot(): Promise<Snapshot> {
    const first = await this.snapshotOnce(),
      second = await this.snapshotOnce();
    // A missing optional reading removes that control, not primary settings.
    for (const key of ['lod', 'angle', 'motion', 'ripple'] as const)
      if (first[key] === undefined || second[key] === undefined) {
        first[key] = undefined;
        second[key] = undefined;
      }
    if (snapshotKey(first) !== snapshotKey(second))
      throw this.fail(
        'changed-during-read',
        'Valkyrie configuration changed during the full read. Refresh before editing.',
        { keepSession: true, refresh: true }
      );
    return second;
  }
  private readIssues: ValkyrieReadIssue[] = [];
  private publish(snapshot: Snapshot): DeviceRuntimeState {
    this.connected();
    const { dpi } = snapshot,
      stages = dpi.stages,
      active = stages[dpi.active],
      rates = VALKYRIE_RATES.filter(rate => rate <= this.candidate.pollingMax);
    // A field this build could not read is a field it cannot preserve across a write.
    const usable = this.readIssues.length === 0,
      writable = usable && valkyrieDpiWritable(dpi, this.candidate);
    const state: DeviceRuntimeState = {
      adapterId: 'valkyrie-m5-config',
      model: this.candidate.model,
      connection: 'wired',
      protocolVersion: `Valkyrie CH585 / model ${snapshot.identity.id}`,
      settingsTarget: `valkyrie:${snapshot.identity.id}:profile:${snapshot.profile}`,
      hardwareVerified: false,
      writeMode: usable ? 'experimental-device' : 'read-only',
      telemetry: {
        firmware: `0x${snapshot.identity.firmware.toString(16).padStart(4, '0')}`,
        ...(usable
          ? {
              activeProfile: snapshot.profile + 1,
              activeStage: dpi.active + 1,
              dpiX: active.x,
              dpiY: active.y,
              dpiStages: stages.map(({ x, y }) => ({ x, y }))
            }
          : {}),
        pollingRateHz: snapshot.rate
      }
    };
    if (rates.includes(snapshot.rate)) state.pollingRate = { current: snapshot.rate, options: rates };
    if (writable) {
      const editable = stages
          .slice(0, 6)
          .flatMap((stage, index) => (validValkyrieDpi(stage.x, this.candidate) ? [index + 1] : [])),
        stageAxes = Object.fromEntries(
          editable.map(stage => [stage, stages[stage - 1].x === stages[stage - 1].y ? 'xy' : 'x'])
        ) as Record<number, 'x' | 'xy'>;
      state.dpi = {
        current: active.x,
        min: 50,
        max: this.candidate.dpiMax,
        step: 50,
        axes: stageAxes[dpi.active + 1],
        stageAxes,
        editableStages: editable
      };
      state.activeDpiStage = { current: dpi.active + 1, options: editable };
      const groups = (state.settingGroups ??= []);
      for (const stage of editable) {
        const stored = stages[stage - 1];
        groups.push({
          id: `valkyrie-color-${stage}`,
          section: 'lighting',
          label: { zh: `DPI 档位 ${stage} 颜色`, en: `DPI stage ${stage} color` },
          color: { r: 'r', g: 'g', b: 'b' },
          fields: [
            { key: 'r', value: stored.rgb >>> 16 },
            { key: 'g', value: (stored.rgb >>> 8) & 255 },
            { key: 'b', value: stored.rgb & 255 }
          ].map(({ key, value }) => ({
            key,
            label: { zh: key.toUpperCase(), en: key.toUpperCase() },
            kind: 'number',
            current: value,
            min: 0,
            max: 255,
            step: 1
          }))
        });
        if (
          valkyrieIndependentAxes(snapshot.identity, this.candidate) &&
          validValkyrieDpi(stored.y, this.candidate)
        )
          groups.push({
            id: `valkyrie-axes-${stage}`,
            section: 'performance',
            label: { zh: `DPI 档位 ${stage} 独立轴`, en: `DPI stage ${stage} axes` },
            fields: (['x', 'y'] as const).map(key => ({
              key,
              label: { zh: `${key.toUpperCase()} 轴`, en: `${key.toUpperCase()} axis` },
              kind: 'number',
              current: stored[key],
              min: 50,
              max: this.candidate.dpiMax,
              step: 50
            }))
          });
      }
    }
    if (this.readIssues.length)
      (state.featureIssues ??= []).push(
        ...this.readIssues.map(issue => ({
          feature: issue.field === 'profile' ? ('profile' as const) : ('dpi' as const),
          kind: 'limitation' as const,
          label: { zh: '部分设置暂不可读', en: 'Some settings unreadable' },
          message: `Valkyrie ${issue.field} at byte ${issue.offset}: ${issue.reason}`
        }))
      );
    if (snapshot.lod !== undefined)
      state.liftOffDistance = { current: snapshot.lod, options: [...this.candidate.lod] };
    if (snapshot.angle !== undefined) state.angleSnapping = { current: snapshot.angle };
    if (snapshot.motion !== undefined) state.motionSync = { current: snapshot.motion };
    if (snapshot.ripple !== undefined)
      (state.settingGroups ??= []).push({
        id: 'valkyrie-ripple',
        section: 'performance',
        label: { zh: '波纹修正', en: 'Ripple correction' },
        description: {
          zh: '只修改已独立读取的波纹修正开关，并回读确认；保留当前配置的其他设置。',
          en: 'Change the independently read ripple setting and verify it, preserving the rest of the current configuration.'
        },
        fields: [
          {
            key: 'enabled',
            label: { zh: '启用波纹修正', en: 'Enable ripple correction' },
            kind: 'boolean',
            current: Number(snapshot.ripple)
          }
        ]
      });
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
      // Every setter funnels through here. A field this build could not read is a field it
      // cannot preserve across a write, so nothing is sent while any issue stands.
      if (this.readIssues.length)
        throw this.fail(
          'read-only',
          `This Valkyrie mouse is read-only: ${this.readIssues.map(issue => issue.reason).join('; ')}`
        );
      const displayed = this.shown ? snapshotKey(this.shown) : undefined;
      return async () => {
        this.connected();
        if (!displayed || !this.shown || this.refreshRequired || snapshotKey(this.shown) !== displayed)
          throw this.fail('stale', 'Refresh Valkyrie settings before applying this edit.', {
            keepSession: true,
            refresh: true
          });
        const before = await this.snapshot();
        if (snapshotKey(before) !== displayed)
          throw this.fail(
            'stale',
            'Valkyrie settings changed since they were displayed. Refresh before editing.',
            { keepSession: true, refresh: true }
          );
        const expected = structuredClone(before),
          packet = change(expected);
        if (snapshotKey(before) === snapshotKey(expected)) return this.publish(before);
        // SET is sent once. A successful HID promise is not a verified change.
        await this.sending(async () => {
          await this.send(packet);
          await this.delay(this.settle);
        });
        let after: Snapshot;
        try {
          after = await this.verifying(() => this.snapshot());
        } catch {
          throw this.fail(
            'write-unconfirmed',
            'Valkyrie write could not be verified. Reconnect to inspect the mouse.'
          );
        }
        if (snapshotKey(after) !== snapshotKey(expected))
          throw this.fail(
            'readback-mismatch',
            'Valkyrie configuration readback mismatch. Reconnect to inspect the mouse.'
          );
        return this.publish(after);
      };
    });
  }
  private setDpiValue(
    value: number,
    stage: number | undefined,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    if (
      !validValkyrieDpi(value, this.candidate) ||
      (stage !== undefined && (!Number.isInteger(stage) || stage < 1 || stage > 6))
    )
      return Promise.reject(
        this.fail('invalid-value', 'Unsupported Valkyrie DPI value or stage.', {
          keepSession: true,
          setting: 'dpi'
        })
      );
    if (
      !this.shown ||
      !valkyrieDpiWritable(this.shown.dpi, this.candidate) ||
      (stage !== undefined && !validValkyrieDpi(this.shown.dpi.stages[stage - 1].x, this.candidate))
    )
      return Promise.reject(
        this.fail(
          'unsupported',
          'Valkyrie DPI table or disabled stage is outside the confirmed write scope.',
          { keepSession: true, setting: 'dpi' }
        )
      );
    const target: WriteTarget =
      stage === undefined ? { setting: 'dpi' } : { setting: 'dpiStage', item: stage };
    return this.mutate(
      target,
      expected => {
        expected.dpi = patchValkyrieDpi(
          expected.dpi,
          stage === undefined ? expected.dpi.active : stage - 1,
          value,
          this.candidate
        );
        return valkyrieDpiPacket(expected.dpi, expected.profile, this.candidate);
      },
      consent
    );
  }
  setDpi(value: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return this.setDpiValue(value, undefined, consent);
  }
  setDpiStage(
    stage: number,
    value: number,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    return this.setDpiValue(value, stage, consent);
  }
  setActiveDpiStage(stage: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    const dpi = this.shown?.dpi;
    if (
      !dpi ||
      !valkyrieDpiWritable(dpi, this.candidate) ||
      !Number.isInteger(stage) ||
      stage < 1 ||
      stage > 6 ||
      !validValkyrieDpi(dpi.stages[stage - 1].x, this.candidate)
    )
      return Promise.reject(
        this.fail('invalid-value', 'Unsupported or disabled Valkyrie DPI stage.', {
          keepSession: true,
          setting: 'activeDpiStage'
        })
      );
    return this.mutate(
      { setting: 'activeDpiStage', item: stage },
      expected => {
        expected.dpi.active = stage - 1;
        expected.dpi.raw[2] = stage - 1;
        return valkyrieDpiPacket(expected.dpi, expected.profile, this.candidate);
      },
      consent
    );
  }
  setPollingRate(value: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    let packet: Uint8Array<ArrayBuffer>;
    try {
      packet = valkyrieRatePacket(value, this.candidate);
    } catch (error) {
      return Promise.reject(error);
    }
    return this.mutate(
      { setting: 'pollingRate' },
      expected => {
        expected.rate = value;
        return packet;
      },
      consent
    );
  }
  setLiftOffDistance(value: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    const index = this.candidate.lod.indexOf(value);
    if (index < 0 || this.shown?.lod === undefined)
      return Promise.reject(
        this.fail('invalid-value', 'Unsupported Valkyrie lift-off setting.', {
          keepSession: true,
          setting: 'liftOffDistance'
        })
      );
    return this.mutate(
      { setting: 'liftOffDistance' },
      expected => {
        if (expected.lod === undefined)
          throw this.fail('unavailable', 'Valkyrie lift-off reading is unavailable.', {
            keepSession: true,
            refresh: true,
            setting: 'liftOffDistance'
          });
        expected.lod = value;
        return valkyriePacket(0x11, [index]);
      },
      consent
    );
  }
  private booleanSetting(
    key: 'angle' | 'motion',
    value: boolean,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    if (typeof value !== 'boolean' || this.shown?.[key] === undefined)
      return Promise.reject(
        this.fail('invalid-value', 'Unsupported Valkyrie sensor setting.', {
          keepSession: true,
          setting: key === 'angle' ? 'angleSnapping' : 'motionSync'
        })
      );
    const setting = key === 'angle' ? 'angleSnapping' : 'motionSync';
    return this.mutate(
      { setting },
      expected => {
        if (expected[key] === undefined)
          throw this.fail('unavailable', 'Valkyrie sensor reading is unavailable.', {
            keepSession: true,
            refresh: true,
            setting
          });
        expected[key] = value;
        return valkyriePacket(key === 'angle' ? 0x12 : 0x14, [Number(value)]);
      },
      consent
    );
  }
  setMotionSync(value: boolean, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return this.booleanSetting('motion', value, consent);
  }
  setAngleSnapping(value: boolean, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return this.booleanSetting('angle', value, consent);
  }
  setSettingGroup(
    id: string,
    values: Record<string, number>,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    const group = /^valkyrie-(axes|color)-([1-6])$/.exec(id);
    if (group) {
      if (!this.shown)
        return Promise.reject(
          this.fail('stale', 'Read Valkyrie settings before editing.', {
            keepSession: true,
            setting: 'settingGroup'
          })
        );
      const kind = group[1] as 'axes' | 'color',
        stage = Number(group[2]) - 1;
      const draft = values && Object.getPrototypeOf(values) === Object.prototype ? { ...values } : values;
      try {
        patchValkyrieDpiGroup(this.shown.dpi, stage, kind, draft, this.candidate, this.shown.identity);
      } catch (error) {
        return Promise.reject(error);
      }
      return this.mutate(
        { setting: 'settingGroup', item: id },
        expected => {
          expected.dpi = patchValkyrieDpiGroup(
            expected.dpi,
            stage,
            kind,
            draft,
            this.candidate,
            expected.identity
          );
          return valkyrieDpiPacket(expected.dpi, expected.profile, this.candidate);
        },
        consent
      );
    }
    if (
      id !== 'valkyrie-ripple' ||
      !values ||
      Object.getPrototypeOf(values) !== Object.prototype ||
      Object.keys(values).length !== 1 ||
      !Object.hasOwn(values, 'enabled') ||
      ![0, 1].includes(values.enabled)
    )
      return Promise.reject(
        this.fail('invalid-value', 'Unsupported Valkyrie setting group or value.', {
          keepSession: true,
          setting: 'settingGroup'
        })
      );
    if (this.shown?.ripple === undefined)
      return Promise.reject(
        this.fail('unavailable', 'Valkyrie ripple reading is unavailable.', {
          keepSession: true,
          setting: 'settingGroup'
        })
      );
    const enabled = values.enabled === 1;
    return this.mutate(
      { setting: 'settingGroup', item: id },
      expected => {
        if (expected.ripple === undefined)
          throw this.fail('unavailable', 'Valkyrie ripple reading is unavailable.', {
            keepSession: true,
            refresh: true,
            setting: 'settingGroup'
          });
        expected.ripple = enabled;
        return valkyriePacket(0x13, [Number(enabled)]);
      },
      consent
    );
  }
}
export function createValkyrieSession(device: HidDevice, options: ValkyrieSessionOptions = {}): MouseSession {
  const candidate = valkyrieCandidate(device),
    feature = requireTransport(device, ['feature', 'input']);
  if (!candidate || !feature)
    throw new DeviceError('unsupported', 'Unsupported Valkyrie wired configuration interface.');
  return new ValkyrieSession(feature, candidate, options);
}
