import type { WriteResult } from './write-result';
import type { HidCollection, HidDevice, HidReport } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions, RuntimeAdapterMatch } from './runtime';
import { DeviceError, OptionalReadFailure, toDeviceError } from './core/device-error';
import { HidSession } from './core/session';
import { requireTransport, type HidTransport, type InputReport } from './core/transport';
import type { WriteTarget } from './core/write-gate';
import {
  decodeEepromResponse,
  encodeEepromRead,
  encodeEepromActiveStageWrite,
  encodeEepromSimple,
  updateEepromScalar
} from './eeprom16-codec';
import {
  AULA_PIDS,
  AULA_SLEEP_SECONDS,
  AULA_ADDRESSES,
  aulaPollingOptions,
  decodeAulaIdentity,
  decodeAulaActiveStage,
  type AulaActiveStage,
  decodeAulaSetting,
  encodeAulaIdentityRead,
  encodeAulaSetting,
  validAulaSetting,
  type AulaIdentity,
  type AulaSetting
} from './aula-codec';

type Snapshot = {
  identity: AulaIdentity;
  profile?: number;
  bytes: Uint8Array;
  known: Uint8Array;
  values: Partial<Record<AulaSetting, number>>;
  stage?: AulaActiveStage;
};
const settings = Object.keys(AULA_ADDRESSES) as AulaSetting[];
/** Changes found by a read keep the session and need a new read before the next edit. */
const CONFLICT = { keepSession: true, refresh: true };
/** What a single-setting edit changes, as the write gate names it. */
const SETTING_TARGETS: Record<Exclude<AulaSetting, 'polling-rate' | 'sensor-mode'>, WriteTarget> = {
  'motion-sync': { setting: 'motionSync' },
  'angle-snapping': { setting: 'angleSnapping' },
  lod: { setting: 'liftOffDistance' },
  debounce: { setting: 'debounce' },
  ripple: { setting: 'settingGroup', item: 'aula-ripple' },
  sleep: { setting: 'settingGroup', item: 'aula-sleep' }
};
function reportBytes(report: HidReport): number {
  if (!Array.isArray(report.items) || !report.items.length) return -1;
  return (
    report.items.reduce(
      (bits, item) =>
        Number.isInteger(item.reportSize) &&
        Number.isInteger(item.reportCount) &&
        item.reportSize > 0 &&
        item.reportCount > 0
          ? bits + item.reportSize * item.reportCount
          : NaN,
      0
    ) / 8
  );
}
export function matchAulaAdapter(device: HidDevice): RuntimeAdapterMatch | null {
  if (
    !device ||
    device.vendorId !== 0x3554 ||
    !AULA_PIDS.some(pid => pid === device.productId) ||
    !Array.isArray(device.collections)
  )
    return null;
  const queue: { node: HidCollection; protectedParent: boolean }[] = device.collections.map(node => ({
    node,
    protectedParent: false
  }));
  let seen = 0,
    input = 0,
    output = 0,
    valid = 0;
  while (queue.length) {
    const { node, protectedParent } = queue.shift()!;
    if (
      ++seen > 64 ||
      !node ||
      !Array.isArray(node.children) ||
      !Array.isArray(node.inputReports) ||
      !Array.isArray(node.outputReports)
    )
      return null;
    const ins = node.inputReports.filter(r => r?.reportId === 8),
      outs = node.outputReports.filter(r => r?.reportId === 8);
    input += ins.length;
    output += outs.length;
    if (
      !protectedParent &&
      node.usagePage === 0xff02 &&
      node.usage === 2 &&
      ins.length === 1 &&
      outs.length === 1 &&
      reportBytes(ins[0]) === 16 &&
      reportBytes(outs[0]) === 16
    )
      valid++;
    queue.push(
      ...node.children.map(child => ({
        node: child,
        protectedParent: protectedParent || node.usagePage < 0xff00
      }))
    );
  }
  if (valid !== 1 || input !== 1 || output !== 1) return null;
  return {
    adapterId: 'aula-native-eeprom',
    model: 'AULA native configuration endpoint',
    vendorId: device.vendorId,
    productId: device.productId,
    connection: 'unknown',
    discovery: 'protocol-handshake',
    hardwareVerified: false,
    writeMode: 'read-only',
    evidence: [
      'AULA HUB native index-npIkQlTa.js SHA256 0b97fd16dc42ad77da883c318af8924318aeebd759270c944518c8afe7278090',
      'AULA Mouse-Btys7r-O.js SHA256 68674b3b52da0c9c1de7b24f1c7918e7bdac1dfa51cb077c408e7926cb1fbce6'
    ]
  };
}
function same(a: Snapshot, b: Snapshot): boolean {
  return (
    JSON.stringify(a.identity) === JSON.stringify(b.identity) &&
    a.profile === b.profile &&
    a.bytes.every((byte, i) => !a.known[i] || !b.known[i] || byte === b.bytes[i])
  );
}
/** Stage edits must retain every previously observed byte, including optional pages. */
function preservesKnown(a: Snapshot, b: Snapshot): boolean {
  return same(a, b) && a.known.every((known, i) => !known || !!b.known[i]);
}
class Session extends HidSession<DeviceRuntimeState, Snapshot> implements MouseSession {
  private pages = new Map<number, string>();
  private profileIssue?: string;
  private stageIssue?: string;
  private fieldIssues = new Map<AulaSetting, string>();
  constructor(
    device: HidTransport,
    private match: RuntimeAdapterMatch,
    options: MouseSessionOptions
  ) {
    super(device, options, { label: 'AULA', timeoutMs: options.timeoutMs ?? 1800, input: 'construct' });
  }
  protected identityHolds(): boolean {
    const match = matchAulaAdapter(this.device);
    return !!match && match.productId === this.match.productId;
  }
  /** The reply to `request`: its payload, an undecodable reply, or undefined when the report answers another command. */
  private reply(
    input: InputReport,
    request: Uint8Array,
    optional: boolean
  ): { value: Uint8Array } | { error: DeviceError } | undefined {
    if (input.reportId !== 8 || !(input.data instanceof DataView)) return undefined;
    if (input.data.byteLength && input.data.getUint8(0) !== request[0]) return undefined;
    if (
      request[0] === 8 &&
      input.data.byteLength >= 5 &&
      (input.data.getUint8(2) !== request[2] || input.data.getUint8(3) !== request[3])
    )
      return undefined;
    try {
      return { value: decodeEepromResponse(input.data, request) };
    } catch (error) {
      return { error: optional ? new OptionalReadFailure(String(error)) : toDeviceError(error) };
    }
  }
  private async command(request: Uint8Array<ArrayBuffer>, optional = false): Promise<Uint8Array> {
    this.check();
    this.requireOpen();
    return this.request({
      send: () => this.device.sendReport!(8, request),
      accept: input => this.reply(input, request, optional),
      // An optional read that was sent but got no answer is a gap, not a lost device.
      onTimeout: sent =>
        optional && sent ? { error: new OptionalReadFailure('AULA optional read timed out.') } : 'end',
      firstReplyWins: true
    });
  }
  private async profile(): Promise<number | undefined> {
    if (this.profileIssue) return;
    try {
      const data = await this.command(encodeEepromSimple('profile'), true);
      if (data.length < 1 || data[0] > 3) throw new OptionalReadFailure('Unknown AULA profile.');
      return data[0];
    } catch (error) {
      if (!(error instanceof OptionalReadFailure)) throw error;
      this.profileIssue = error.message;
      return;
    }
  }
  private async identity(): Promise<AulaIdentity> {
    const identity = decodeAulaIdentity(await this.command(encodeAulaIdentityRead()));
    if (identity.connection === 'receiver') {
      const online = await this.command(encodeEepromSimple('online'));
      if (online.length < 1 || online[0] !== 1)
        throw this.fail('device-not-ready', 'AULA receiver has no online mouse.');
    }
    return identity;
  }
  private async sample(): Promise<Snapshot> {
    const identity = await this.identity(),
      firstProfile = await this.profile(),
      bytes = new Uint8Array(260),
      known = new Uint8Array(260);
    for (let address = 0; address < 260; address += 10) {
      if (this.pages.has(address)) continue;
      try {
        const data = await this.command(encodeEepromRead(address, 10), true);
        bytes.set(data, address);
        known.fill(1, address, address + 10);
      } catch (error) {
        if (!(error instanceof OptionalReadFailure)) throw error;
        this.pages.set(address, error.message);
      }
    }
    const profile = await this.profile(),
      after = await this.identity();
    if (JSON.stringify(identity) !== JSON.stringify(after) || firstProfile !== profile)
      throw this.fail(
        'changed-during-read',
        'AULA identity or profile changed during reading. Refresh settings.',
        CONFLICT
      );
    const values: Snapshot['values'] = {};
    for (const setting of settings) {
      const address = AULA_ADDRESSES[setting];
      // The issue keeps the 'Error: ' prefix it had when this was a thrown plain Error.
      if (!known[address] || !known[address + 1]) {
        this.fieldIssues.set(setting, `Error: AULA ${setting} page is unavailable.`);
        continue;
      }
      try {
        values[setting] = decodeAulaSetting(bytes, setting);
      } catch (error) {
        this.fieldIssues.set(setting, String(error));
      }
    }
    if (
      values['polling-rate'] !== undefined &&
      !aulaPollingOptions(this.match.productId, identity).includes(values['polling-rate'])
    ) {
      delete values['polling-rate'];
      this.fieldIssues.set(
        'polling-rate',
        'AULA current rate is outside the native endpoint and type options.'
      );
    }
    let stage: AulaActiveStage | undefined;
    try {
      if (!known.slice(2, 6).every(Boolean)) throw new Error('AULA active DPI stage page is unavailable.');
      stage = decodeAulaActiveStage(bytes);
    } catch (error) {
      this.stageIssue = String(error);
    }
    return { identity, profile, bytes, known, values, stage };
  }
  private async snapshot(): Promise<Snapshot> {
    const first = await this.sample(),
      last = await this.sample();
    if (!same(first, last))
      throw this.fail(
        'changed-during-read',
        'AULA configuration changed during reading. Refresh settings.',
        CONFLICT
      );
    for (const setting of settings) if (this.fieldIssues.has(setting)) delete last.values[setting];
    if (this.stageIssue) delete last.stage;
    return last;
  }
  private publish(snapshot: Snapshot): DeviceRuntimeState {
    this.check();
    const v = snapshot.values;
    const state: DeviceRuntimeState = {
      adapterId: this.match.adapterId,
      model: snapshot.identity.model,
      protocolVersion: 'AULA native Output8 EEPROM',
      connection: snapshot.identity.connection,
      settingsTarget: `aula:${snapshot.identity.cid}:${snapshot.identity.mid}:${snapshot.identity.type}:${snapshot.profile ?? 'unknown'}`,
      hardwareVerified: false,
      writeMode: snapshot.profile === undefined ? 'read-only' : 'experimental-device',
      telemetry: {
        ...(snapshot.profile === undefined ? {} : { activeProfile: snapshot.profile + 1 }),
        ...(v.sleep === undefined ? {} : { sleepTimeoutSeconds: v.sleep })
      }
    };
    if (v['motion-sync'] !== undefined) state.motionSync = { current: !!v['motion-sync'] };
    if (v['angle-snapping'] !== undefined) state.angleSnapping = { current: !!v['angle-snapping'] };
    if (v.lod !== undefined) state.liftOffDistance = { current: v.lod, options: [1, 2] };
    if (v.debounce !== undefined) state.debounce = { current: v.debounce, min: 0, max: 15, step: 1 };
    if (v['polling-rate'] !== undefined) {
      state.telemetry!.pollingRateHz = v['polling-rate'];
      if (v['sensor-mode'] !== undefined)
        state.pollingRate = {
          current: v['polling-rate'],
          options: aulaPollingOptions(this.match.productId, snapshot.identity)
        };
    }
    const groups: NonNullable<DeviceRuntimeState['settingGroups']> = [];
    if (v.ripple !== undefined)
      groups.push({
        id: 'aula-ripple',
        label: { zh: '波纹抑制', en: 'Ripple control' },
        section: 'performance',
        fields: [{ key: 'enabled', label: { zh: '启用', en: 'Enabled' }, kind: 'boolean', current: v.ripple }]
      });
    if (v.sleep !== undefined)
      groups.push({
        id: 'aula-sleep',
        label: { zh: '休眠时间', en: 'Sleep timeout' },
        section: 'power',
        replaces: 'sleepTimeout',
        fields: [
          {
            key: 'seconds',
            label: { zh: '闲置时间', en: 'Idle time' },
            kind: 'number',
            current: v.sleep,
            options: [...AULA_SLEEP_SECONDS],
            unit: 's'
          }
        ]
      });
    if (snapshot.stage)
      groups.push({
        id: 'aula-active-dpi-stage',
        label: { zh: '当前 DPI 档位', en: 'Active DPI stage' },
        section: 'performance',
        fields: [
          {
            key: 'stage',
            label: { zh: '档位', en: 'Stage' },
            kind: 'number',
            current: snapshot.stage.index + 1,
            options: Array.from({ length: snapshot.stage.count }, (_, i) => i + 1)
          }
        ]
      });
    if (groups.length) state.settingGroups = groups;
    const issues: NonNullable<DeviceRuntimeState['featureIssues']> = [...this.fieldIssues].map(
      ([setting, message]) => ({
        feature:
          setting === 'sleep'
            ? 'power'
            : ['polling-rate', 'sensor-mode'].includes(setting)
              ? 'polling-rate'
              : 'sensor',
        message
      })
    );
    if (this.stageIssue) issues.push({ feature: 'dpi', message: this.stageIssue });
    if (this.profileIssue) issues.push({ feature: 'profile', message: this.profileIssue });
    if (issues.length) state.featureIssues = issues;
    return this.showState(state, snapshot);
  }
  connect(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      await this.open();
      return this.publish(await this.snapshot());
    });
  }
  read(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      this.pages.clear();
      this.fieldIssues.clear();
      this.profileIssue = undefined;
      this.stageIssue = undefined;
      return this.publish(await this.snapshot());
    });
  }
  private set(
    setting: keyof typeof SETTING_TARGETS,
    value: number,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    return this.edit(SETTING_TARGETS[setting], [{ setting, value }], consent);
  }
  private edit(
    target: WriteTarget,
    changes: { setting: AulaSetting; value: number }[],
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    return this.writeSetting(target, consent, () => {
      if (changes.some(({ setting, value }) => !validAulaSetting(setting, value)))
        throw this.fail('invalid-value', 'Unsupported AULA setting value.', {
          setting: target.setting
        });
      if (
        !this.shown ||
        this.shown.profile === undefined ||
        changes.some(({ setting }) => this.shown!.values[setting] === undefined) ||
        this.refreshRequired
      )
        throw this.fail('stale', 'Refresh the required AULA setting and profile before editing.', {
          setting: target.setting
        });
      const shown = structuredClone(this.shown);
      return async () => {
        if (!this.shown || this.refreshRequired || !same(shown, this.shown))
          throw this.fail(
            'stale',
            'AULA settings changed since the edit was requested. Refresh settings.',
            CONFLICT
          );
        let before = await this.snapshot();
        if (!same(shown, before) || changes.some(({ setting }) => before.values[setting] === undefined))
          throw this.fail(
            'stale',
            'AULA preflight changed or required readback is unavailable. Refresh settings.',
            CONFLICT
          );
        for (const { setting, value } of changes) {
          if (before.values[setting] === undefined)
            throw this.fail(
              'write-unconfirmed',
              'AULA required readback became unavailable after a partial change. No SET was repeated; refresh settings.',
              CONFLICT
            );
          if (before.values[setting] === value) continue;
          const packet = encodeAulaSetting(setting, value),
            expected = structuredClone(before);
          expected.bytes = updateEepromScalar(before.bytes, AULA_ADDRESSES[setting], packet[5]);
          expected.values[setting] = value;
          await this.sending(() => this.command(packet));
          const after = await this.verifying(() => this.snapshot());
          if (after.values[setting] !== value || !same(expected, after))
            throw this.fail(
              'readback-mismatch',
              'AULA independent readback did not confirm the write. No SET was repeated; refresh to inspect the result.',
              CONFLICT
            );
          before = after;
        }
        return this.publish(before);
      };
    });
  }
  setMotionSync(value: boolean, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return typeof value === 'boolean'
      ? this.set('motion-sync', Number(value), consent)
      : Promise.reject(
          this.fail('invalid-value', 'Expected a boolean.', { keepSession: true, setting: 'motionSync' })
        );
  }
  setAngleSnapping(value: boolean, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return typeof value === 'boolean'
      ? this.set('angle-snapping', Number(value), consent)
      : Promise.reject(
          this.fail('invalid-value', 'Expected a boolean.', { keepSession: true, setting: 'angleSnapping' })
        );
  }
  setLiftOffDistance(value: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return this.set('lod', value, consent);
  }
  setDebounce(value: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return this.set('debounce', value, consent);
  }
  private setActiveStage(
    value: number,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    return this.writeSetting({ setting: 'settingGroup', item: 'aula-active-dpi-stage' }, consent, () => {
      if (!Number.isInteger(value) || value < 1 || value > (this.shown?.stage?.count ?? 0))
        throw this.fail('invalid-value', 'Unsupported AULA active DPI stage.', { setting: 'settingGroup' });
      if (!this.shown?.stage || this.shown.profile === undefined || this.refreshRequired)
        throw this.fail('stale', 'Refresh the AULA stage and profile before editing.', {
          setting: 'settingGroup'
        });
      const shown = structuredClone(this.shown);
      return async () => {
        if (!this.shown || this.refreshRequired || !preservesKnown(shown, this.shown))
          throw this.fail(
            'stale',
            'AULA settings changed since the stage edit was requested. Refresh settings.',
            CONFLICT
          );
        const before = await this.snapshot();
        if (!before.stage || !preservesKnown(shown, before))
          throw this.fail(
            'stale',
            'AULA stage preflight changed or lost known data. Refresh settings.',
            CONFLICT
          );
        const index = value - 1;
        if (before.stage.index === index) return this.publish(before);
        const expected = structuredClone(before);
        expected.bytes = updateEepromScalar(before.bytes, 4, index);
        await this.sending(() => this.command(encodeEepromActiveStageWrite(index)));
        const after = await this.verifying(() => this.snapshot());
        if (after.stage?.index !== index || !preservesKnown(expected, after))
          throw this.fail(
            'readback-mismatch',
            'AULA independent stage readback did not confirm the write or preserve known data. No SET was repeated; refresh settings.',
            CONFLICT
          );
        return this.publish(after);
      };
    });
  }
  setSettingGroup(
    id: string,
    values: Record<string, number>,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    const field =
      id === 'aula-ripple'
        ? 'enabled'
        : id === 'aula-sleep'
          ? 'seconds'
          : id === 'aula-active-dpi-stage'
            ? 'stage'
            : undefined;
    if (
      !field ||
      !values ||
      typeof values !== 'object' ||
      Array.isArray(values) ||
      Object.keys(values).length !== 1 ||
      !Object.hasOwn(values, field)
    )
      return Promise.reject(
        this.fail('invalid-value', 'Invalid AULA setting group.', {
          keepSession: true,
          setting: 'settingGroup'
        })
      );
    if (id === 'aula-active-dpi-stage') return this.setActiveStage(values.stage, consent);
    return this.set(id === 'aula-ripple' ? 'ripple' : 'sleep', values[field], consent);
  }
  setDpi(): Promise<WriteResult<DeviceRuntimeState>> {
    return Promise.reject(
      this.fail('unsupported', 'AULA numeric DPI editing is not implemented.', {
        keepSession: true,
        setting: 'dpi'
      })
    );
  }
  setPollingRate(value: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    if (!this.shown || !aulaPollingOptions(this.match.productId, this.shown.identity).includes(value))
      return Promise.reject(
        this.fail('invalid-value', 'Unsupported AULA endpoint polling rate.', {
          keepSession: true,
          setting: 'pollingRate'
        })
      );
    return this.edit(
      { setting: 'pollingRate' },
      [
        { setting: 'sensor-mode', value: value >= 1000 ? 1 : 0 },
        { setting: 'polling-rate', value }
      ],
      consent
    );
  }
}
export function createAulaSession(device: HidDevice, options: MouseSessionOptions = {}): MouseSession {
  const match = matchAulaAdapter(device),
    native = requireTransport(device, ['output', 'input']);
  if (!match || !native) throw new DeviceError('unsupported', 'Unsupported AULA configuration interface.');
  return new Session(native, match, options);
}
