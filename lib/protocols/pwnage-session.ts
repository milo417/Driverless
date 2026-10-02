import type { HidDevice } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions, RuntimeAdapterMatch } from './runtime';
import { DeviceError } from './core/device-error';
import { HidSession } from './core/session';
import { requireTransport, type HidTransport } from './core/transport';
import type { WriteTarget } from './core/write-gate';
import { pwnageModel } from './pwnage-models';
import {
  encodePwnagePowerRead,
  decodePwnagePowerValue,
  validatePwnagePowerDraft,
  planPwnagePower,
  samePwnagePower,
  PWNAGE_LIGHT_MAX,
  PWNAGE_DEEP_MAX,
  PWNAGE_DEEP_DISABLED,
  type PwnagePower,
  type PwnagePowerDraft
} from './pwnage-power-codec';
import {
  decodePwnageReply,
  decodePwnageValue,
  encodePwnageRead,
  encodePwnageWrite,
  PwnageReadUnavailable,
  validPwnageValue,
  PWNAGE_RATES,
  PWNAGE_LODS,
  type PwnageSetting
} from './pwnage-codec';
import {
  decodePwnageDpiReply,
  decodePwnageDpiTable,
  decodePwnageDpiColors,
  decodePwnageDpiActive,
  decodePwnageDpiMaximum,
  encodePwnageDpiRead,
  validPwnageDpiSnapshot,
  samePwnageDpi,
  planPwnageDpi,
  type PwnageDpiSnapshot,
  type PwnageDpiChange
} from './pwnage-dpi-codec';
import {
  decodePwnageButtonReply,
  decodePwnageButtonRecord,
  encodePwnageButtonRead,
  encodePwnageButtonWrite,
  pwnageButtonActionValue,
  pwnageKeyboardValue,
  pwnageKeepsLeft,
  pwnageButtonState,
  samePwnageButtons,
  type PwnageButtonRecord
} from './pwnage-button-codec';
import type { DeviceKeyboardBinding } from './settings-types';

type Snapshot = {
  profile: number;
  dpi?: PwnageDpiSnapshot;
  buttons?: PwnageButtonRecord[];
  power?: PwnagePower;
} & Partial<Record<PwnageSetting, number>>;
const settings: PwnageSetting[] = [
  'motion-sync',
  'sleep',
  'polling-rate',
  'lod',
  'angle-snapping',
  'ripple-control'
];

export function matchPwnageAdapter(device: HidDevice): RuntimeAdapterMatch | null {
  const model = device && pwnageModel(device.productId);
  if (!device || device.vendorId !== 0x3662 || !model || !Array.isArray(device.collections)) return null;
  if (device.collections.some(c => !c || !Array.isArray(c.featureReports))) return null;
  const reports = device.collections.flatMap(c =>
    c.featureReports.filter(r => r?.reportId === 0).map(report => ({ collection: c, report }))
  );
  if (reports.length !== 1) return null;
  const { collection, report } = reports[0];
  if (
    !Number.isInteger(collection.usagePage) ||
    collection.usagePage < 0xff00 ||
    collection.usagePage > 0xffff ||
    !Array.isArray(report.items) ||
    !report.items.length ||
    report.items.some(
      i =>
        !i ||
        !Number.isInteger(i.reportSize) ||
        !Number.isInteger(i.reportCount) ||
        i.reportSize < 1 ||
        i.reportCount < 1
    )
  )
    return null;
  if (report.items.reduce((sum, i) => sum + i.reportSize * i.reportCount, 0) !== 512) return null;
  return {
    adapterId: 'pwnage-stormbreaker-v2',
    model: model.model,
    vendorId: device.vendorId,
    productId: device.productId,
    connection: device.productId === model.wired ? 'wired' : 'receiver',
    discovery: 'protocol-handshake',
    hardwareVerified: false,
    writeMode: 'experimental-device',
    evidence: [
      'Pwnage native Hub apps/hub/index.js SHA256 e3b659bbb05f197fde39421aabc692bd1dc3913e7772e2e44f813af27d30ca8e',
      'Original rust_app_bg.wasm SHA256 66d3e468d724e1a7bbe1bab2c84786c5afbf07757703b59f7d6244a9c100d913'
    ]
  };
}
function same(a: Snapshot, b: Snapshot, required?: PwnageSetting): boolean {
  return (
    a.profile === b.profile &&
    (!required || (a[required] !== undefined && b[required] !== undefined)) &&
    settings.every(key => a[key] === undefined || b[key] === undefined || a[key] === b[key]) &&
    (!a.dpi || !b.dpi || samePwnageDpi(a.dpi, b.dpi)) &&
    (!a.buttons || !b.buttons || samePwnageButtons(a.buttons, b.buttons)) &&
    (!a.power || !b.power || samePwnagePower(a.power, b.power))
  );
}
/** The setting each simple Pwnage write changes, as the write gate names it. */
const SETTING_TARGETS: Record<PwnageSetting, WriteTarget> = {
  'motion-sync': { setting: 'motionSync' },
  sleep: { setting: 'settingGroup', item: 'pwnage-sleep' },
  'polling-rate': { setting: 'pollingRate' },
  lod: { setting: 'liftOffDistance' },
  'angle-snapping': { setting: 'angleSnapping' },
  'ripple-control': { setting: 'settingGroup', item: 'pwnage-ripple' }
};
class Session extends HidSession<DeviceRuntimeState, Snapshot> implements MouseSession {
  private issues = new Map<PwnageSetting, string>();
  private dpiIssue?: string;
  private dpiRangeIssue?: string;
  private buttonIssue?: string;
  private powerDetected = false;
  private powerUnavailable = false;
  private powerIssue?: string;
  private powerDraftSeconds = new Map<number, number>();
  constructor(
    device: HidTransport,
    private match: RuntimeAdapterMatch,
    options: MouseSessionOptions
  ) {
    // Pwnage checks the session before each device call, not after it. The
    // write catches below keep the session on any error from a live session,
    // so a check after the call would turn an identity change into a kept error
    // instead of ending the session.
    super(device, options, { label: 'Pwnage', timeoutMs: options.timeoutMs ?? 1800, checkAfterIo: false });
  }
  protected identityHolds(): boolean {
    return matchPwnageAdapter(this.device)?.productId === this.match.productId;
  }
  private async command(packet: Uint8Array<ArrayBuffer>, decode = decodePwnageReply): Promise<Uint8Array> {
    this.check();
    this.requireOpen();
    await this.io(() => this.device.sendFeatureReport!(0, packet));
    for (let attempt = 0; attempt < 3; attempt++) {
      await this.io(() => new Promise(resolve => setTimeout(resolve, 10)));
      const reply = await this.io(() => this.device.receiveFeatureReport!(0));
      if (reply.byteLength === 64 && (reply.getUint8(4) !== packet[4] || reply.getUint8(5) !== packet[5]))
        continue;
      return decode(reply, packet);
    }
    throw new PwnageReadUnavailable('No matching Pwnage reply.');
  }
  private async profile(): Promise<number> {
    return decodePwnageValue('profile', await this.command(encodePwnageRead('profile')));
  }
  private async readDpi(profile: number): Promise<PwnageDpiSnapshot | undefined> {
    if (this.dpiIssue) return;
    try {
      const stages = decodePwnageDpiTable(
        await this.command(encodePwnageDpiRead('table', profile), decodePwnageDpiReply)
      );
      const colors = decodePwnageDpiColors(
        await this.command(encodePwnageDpiRead('colors', profile), decodePwnageDpiReply)
      );
      const active = decodePwnageDpiActive(
        await this.command(encodePwnageDpiRead('active', profile), decodePwnageDpiReply)
      );
      const dpi: PwnageDpiSnapshot = { stages, colors, active };
      if (!validPwnageDpiSnapshot(dpi))
        throw new PwnageReadUnavailable('Pwnage DPI table, active stage or colors are inconsistent.');
      if (!this.dpiRangeIssue)
        try {
          dpi.maximum = decodePwnageDpiMaximum(
            await this.command(encodePwnageDpiRead('maximum'), decodePwnageDpiReply)
          );
        } catch (error) {
          if (
            this.failure ||
            (!(error instanceof PwnageReadUnavailable) &&
              !(error instanceof Error && error.name === 'NotSupportedError'))
          )
            throw error;
          this.dpiRangeIssue = String(error);
        }
      return dpi;
    } catch (error) {
      if (
        this.failure ||
        (!(error instanceof PwnageReadUnavailable) &&
          !(error instanceof Error && error.name === 'NotSupportedError'))
      )
        throw error;
      this.dpiIssue = String(error);
      return;
    }
  }
  private async readButtons(profile: number): Promise<PwnageButtonRecord[] | undefined> {
    if (this.buttonIssue) return;
    try {
      const rows: PwnageButtonRecord[] = [];
      for (const button of [1, 3, 2, 5, 4])
        rows.push(
          decodePwnageButtonRecord(
            await this.command(encodePwnageButtonRead(profile, button), decodePwnageButtonReply)
          )
        );
      return rows.sort((a, b) => a.id - b.id);
    } catch (error) {
      if (
        this.failure ||
        (!(error instanceof PwnageReadUnavailable) &&
          !(error instanceof Error && error.name === 'NotSupportedError'))
      )
        throw error;
      this.buttonIssue = String(error);
      return;
    }
  }
  private async snapshot(): Promise<Snapshot> {
    const profile = await this.profile(),
      result: Snapshot = { profile };
    result.power = await this.readPower(profile);
    for (const kind of settings) {
      if (kind === 'sleep' && (this.powerDetected || !pwnageModel(this.match.productId)?.legacySleep))
        continue;
      if (this.issues.has(kind)) continue;
      try {
        result[kind] = decodePwnageValue(kind, await this.command(encodePwnageRead(kind, profile)));
      } catch (error) {
        if (
          !(error instanceof PwnageReadUnavailable) &&
          !(error instanceof Error && error.name === 'NotSupportedError')
        )
          throw error;
        this.issues.set(kind, String(error));
      }
    }
    result.dpi = await this.readDpi(profile);
    result.buttons = await this.readButtons(profile);
    if (profile !== (await this.profile()))
      throw this.fail(
        'changed-during-read',
        'Pwnage profile changed during reading. Refresh before editing.',
        { keepSession: true, refresh: true }
      );
    return result;
  }
  private async stable(): Promise<Snapshot> {
    const first = await this.snapshot(),
      second = await this.snapshot();
    if (first.profile !== second.profile)
      throw this.fail('changed-during-read', 'Pwnage profile changed. Refresh before editing.', {
        keepSession: true,
        refresh: true
      });
    for (const kind of settings) {
      if (first[kind] !== undefined && second[kind] !== undefined && first[kind] !== second[kind])
        this.issues.set(kind, 'Pwnage setting changed during reading.');
      if (this.issues.has(kind)) delete second[kind];
    }
    if (first.dpi && second.dpi) {
      if (!samePwnageDpi({ ...first.dpi, maximum: undefined }, { ...second.dpi, maximum: undefined }))
        this.dpiIssue = 'Pwnage DPI configuration changed during reading.';
      if (
        first.dpi.maximum !== undefined &&
        second.dpi.maximum !== undefined &&
        first.dpi.maximum !== second.dpi.maximum
      )
        this.dpiRangeIssue = 'Pwnage DPI range changed during reading.';
    }
    if (this.dpiIssue) delete second.dpi;
    else if (second.dpi && this.dpiRangeIssue) delete second.dpi.maximum;
    if (first.buttons && second.buttons && !samePwnageButtons(first.buttons, second.buttons))
      this.buttonIssue = 'Pwnage button assignments changed during reading.';
    if (this.buttonIssue) delete second.buttons;
    if (first.power && second.power && !samePwnagePower(first.power, second.power))
      this.powerIssue = 'Pwnage sleep configuration changed during reading.';
    if (this.powerIssue && second.power) delete second.power.deep;
    return second;
  }
  private publish(snapshot: Snapshot): DeviceRuntimeState {
    this.check();
    const state: DeviceRuntimeState = {
      adapterId: this.match.adapterId,
      model: this.match.model,
      connection: this.match.connection,
      settingsTarget: `pwnage-v2:${snapshot.profile}`,
      protocolVersion: 'Pwnage native stormbreaker_1 / Feature 0',
      hardwareVerified: false,
      writeMode: 'experimental-device',
      telemetry: {
        activeProfile: snapshot.profile + 1,
        ...(snapshot.sleep === undefined ? {} : { sleepTimeoutSeconds: snapshot.sleep }),
        ...(snapshot['polling-rate'] === undefined ? {} : { pollingRateHz: snapshot['polling-rate'] })
      },
      ...(snapshot['motion-sync'] === undefined
        ? {}
        : { motionSync: { current: snapshot['motion-sync'] === 1 } }),
      ...(snapshot['polling-rate'] === undefined
        ? {}
        : { pollingRate: { current: snapshot['polling-rate'], options: [...PWNAGE_RATES] } }),
      ...(snapshot.lod === undefined
        ? {}
        : { liftOffDistance: { current: snapshot.lod, options: [...PWNAGE_LODS] } }),
      ...(snapshot.sleep === undefined
        ? {}
        : {
            settingGroups: [
              {
                id: 'pwnage-sleep',
                replaces: 'sleepTimeout',
                label: { zh: '休眠时间', en: 'Sleep timeout' },
                section: 'power',
                fields: [
                  {
                    key: 'seconds',
                    label: { zh: '等待时间', en: 'Timeout' },
                    kind: 'number',
                    current: snapshot.sleep,
                    min: 1,
                    max: 65025,
                    step: 1,
                    unit: 's'
                  }
                ]
              }
            ]
          }),
      ...(this.issues.size
        ? {
            featureIssues: [...this.issues].map(([kind, message]) => ({
              feature:
                kind === 'sleep'
                  ? ('power' as const)
                  : kind === 'polling-rate'
                    ? ('polling-rate' as const)
                    : ('sensor' as const),
              message
            }))
          }
        : {})
    };
    if (snapshot.dpi) {
      const { stages, colors, active, maximum } = snapshot.dpi,
        stage = stages[active],
        numbers = stages.map((_, i) => i + 1);
      Object.assign(state.telemetry!, {
        dpiStages: structuredClone(stages),
        activeStage: active + 1,
        dpiX: stage.x,
        dpiY: stage.y
      });
      state.activeDpiStage = { current: active + 1, options: numbers };
      state.dpiColors = { colors: structuredClone(colors.slice(0, stages.length)) };
      if (maximum !== undefined && stages.every(s => s.x <= maximum && s.y <= maximum)) {
        state.dpi = { current: stage.x, min: 50, max: maximum, step: 1, axes: 'xy', editableStages: numbers };
        state.dpiTable = {
          min: 50,
          max: maximum,
          step: 1,
          minStages: stages.length,
          maxStages: stages.length,
          axes: 'independent'
        };
      }
    }
    if (snapshot['angle-snapping'] !== undefined)
      state.angleSnapping = { current: snapshot['angle-snapping'] === 1 };
    if (snapshot['ripple-control'] !== undefined)
      (state.settingGroups ??= []).push({
        id: 'pwnage-ripple',
        label: { zh: '波纹抑制', en: 'Ripple control' },
        section: 'performance',
        fields: [
          {
            key: 'enabled',
            label: { zh: '启用', en: 'Enabled' },
            kind: 'boolean',
            current: snapshot['ripple-control'],
            options: [0, 1]
          }
        ]
      });
    if (snapshot.power?.deep !== undefined) {
      const { light, deep } = snapshot.power,
        enabled = deep !== PWNAGE_DEEP_DISABLED;
      if (enabled) this.powerDraftSeconds.set(snapshot.profile, deep);
      state.telemetry!.sleepTimeoutSeconds = enabled ? deep : null;
      (state.settingGroups ??= []).push({
        id: 'pwnage-power',
        replaces: 'sleepTimeout',
        label: { zh: '休眠配置', en: 'Sleep configuration' },
        section: 'power',
        description: {
          zh: '深度休眠须晚于浅度休眠。关闭时，深度时间输入仅供下次开启使用。',
          en: 'Deep sleep must follow light sleep. While disabled, its timeout is a draft for enabling it.'
        },
        fields: [
          {
            key: 'lightSeconds',
            label: { zh: '浅度休眠等待', en: 'Light sleep after' },
            kind: 'number',
            current: light,
            min: 1,
            max: PWNAGE_LIGHT_MAX,
            step: 1,
            unit: 's'
          },
          {
            key: 'deepEnabled',
            label: { zh: '启用深度休眠', en: 'Enable deep sleep' },
            kind: 'boolean',
            current: Number(enabled),
            options: [0, 1]
          },
          {
            key: 'deepSeconds',
            label: { zh: '深度休眠等待', en: 'Deep sleep after' },
            kind: 'number',
            current: enabled
              ? deep
              : (this.powerDraftSeconds.get(snapshot.profile) ?? Math.max(1800, light + 1)),
            min: 2,
            max: PWNAGE_DEEP_MAX,
            step: 1,
            unit: 's'
          }
        ]
      });
    } else if (this.powerIssue && (this.powerDetected || !pwnageModel(this.match.productId)?.legacySleep)) {
      state.featureIssues ??= [];
      if (this.powerDetected) state.featureIssues.push({ feature: 'power', message: this.powerIssue });
      else
        state.featureIssues.push({
          feature: 'power',
          kind: 'limitation',
          message: this.powerIssue,
          label: {
            zh: '设备未返回浅度与深度休眠联动设置。',
            en: 'The device did not return coupled light/deep sleep settings.'
          }
        });
    }
    if (this.dpiIssue || this.dpiRangeIssue)
      (state.featureIssues ??= []).push({ feature: 'dpi', message: this.dpiIssue ?? this.dpiRangeIssue! });
    if (snapshot.buttons) {
      state.buttonActions = pwnageButtonState(snapshot.buttons);
      state.telemetry!.buttonAssignments = snapshot.buttons.map(row => ({
        id: row.id,
        type: row.kind,
        data: [...row.data]
      }));
    }
    if (this.buttonIssue)
      (state.featureIssues ??= []).push({ feature: 'buttons', message: this.buttonIssue });
    return this.showState(state, snapshot);
  }
  connect(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      if (!this.owned) await this.open();
      return this.publish(await this.stable());
    });
  }
  read(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      this.issues.clear();
      this.dpiIssue = undefined;
      this.dpiRangeIssue = undefined;
      this.buttonIssue = undefined;
      this.powerUnavailable = false;
      this.powerIssue = undefined;
      return this.publish(await this.stable());
    });
  }
  private set(kind: PwnageSetting, value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.writeSetting(SETTING_TARGETS[kind], consent, () => {
      if (!validPwnageValue(kind, value))
        throw this.fail('invalid-value', 'Invalid Pwnage setting.', {
          keepSession: true,
          setting: SETTING_TARGETS[kind].setting
        });
      const shown = this.shown ? { ...this.shown } : undefined;
      if (!shown || shown[kind] === undefined || this.refreshRequired)
        throw this.fail('stale', 'Read this Pwnage setting before editing.', {
          keepSession: true,
          setting: SETTING_TARGETS[kind].setting
        });
      return async () => {
        if (!this.shown || this.refreshRequired || !same(shown, this.shown, kind))
          throw this.fail('stale', 'Pwnage settings changed since this edit was requested.', {
            keepSession: true,
            refresh: true
          });
        const before = await this.stable();
        if (!same(shown, before, kind))
          throw this.fail('stale', 'Pwnage target or setting changed. Refresh before editing.', {
            keepSession: true,
            refresh: true
          });
        if (before[kind] === value) return this.publish(before);
        await this.sending(async () => {
          try {
            await this.command(encodePwnageWrite(kind, before.profile, value));
          } catch (error) {
            if (this.failure) throw error;
            throw this.fail(
              'write-unconfirmed',
              `Pwnage write was sent; completion is uncertain. Refresh to inspect it. ${String(error)}`,
              { keepSession: true, refresh: true }
            );
          }
        });
        const after = await this.verifying(() => this.stable()),
          expected = { ...before, [kind]: value };
        if (!same(expected, after, kind))
          throw this.fail(
            'readback-mismatch',
            'Pwnage independent readback did not confirm the write. No write was repeated; refresh to inspect the result.',
            { keepSession: true, refresh: true }
          );
        return this.publish(after);
      };
    });
  }
  setMotionSync(value: boolean, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return typeof value === 'boolean'
      ? this.set('motion-sync', Number(value), consent)
      : Promise.reject(
          this.fail('invalid-value', 'Expected a Pwnage boolean.', {
            keepSession: true,
            setting: 'motionSync'
          })
        );
  }
  setSettingGroup(
    id: string,
    values: Record<string, number>,
    consent?: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    if (id === 'pwnage-power') return this.setPower(values, consent);
    const field = id === 'pwnage-sleep' ? 'seconds' : id === 'pwnage-ripple' ? 'enabled' : undefined;
    if (
      !field ||
      !values ||
      typeof values !== 'object' ||
      Array.isArray(values) ||
      Object.keys(values).length !== 1 ||
      !Object.hasOwn(values, field)
    )
      return Promise.reject(
        this.fail('invalid-value', 'Invalid Pwnage setting group.', {
          keepSession: true,
          setting: 'settingGroup'
        })
      );
    return this.set(id === 'pwnage-sleep' ? 'sleep' : 'ripple-control', values[field], consent);
  }
  setAngleSnapping(value: boolean, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return typeof value === 'boolean'
      ? this.set('angle-snapping', Number(value), consent)
      : Promise.reject(
          this.fail('invalid-value', 'Expected a Pwnage boolean.', {
            keepSession: true,
            setting: 'angleSnapping'
          })
        );
  }
  private async readPower(profile: number): Promise<PwnagePower | undefined> {
    if (this.powerUnavailable) return;
    let light: number;
    try {
      light = decodePwnagePowerValue('light', await this.command(encodePwnagePowerRead('light', profile)));
    } catch (error) {
      if (
        this.failure ||
        (!(error instanceof PwnageReadUnavailable) &&
          !(error instanceof Error && error.name === 'NotSupportedError'))
      )
        throw error;
      this.powerUnavailable = true;
      this.powerIssue = String(error);
      return;
    }
    this.powerDetected = true;
    const power: PwnagePower = { light };
    try {
      power.deep = decodePwnagePowerValue('deep', await this.command(encodePwnagePowerRead('deep', profile)));
    } catch (error) {
      if (
        this.failure ||
        (!(error instanceof PwnageReadUnavailable) &&
          !(error instanceof Error && error.name === 'NotSupportedError'))
      )
        throw error;
      this.powerIssue = String(error);
    }
    return power;
  }
  private setPower(values: Record<string, number>, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.writeSetting({ setting: 'settingGroup', item: 'pwnage-power' }, consent, () => {
      const draft = validatePwnagePowerDraft(values);
      if (this.shown?.power?.deep === undefined || this.refreshRequired || this.powerIssue)
        throw this.fail('stale', 'Read both Pwnage sleep settings before applying.', {
          keepSession: true,
          setting: 'settingGroup'
        });
      const shown = structuredClone(this.shown);
      return async () => {
        if (!this.shown || this.refreshRequired || !same(shown, this.shown))
          throw this.fail('stale', 'Pwnage settings changed since the sleep edit was requested.', {
            keepSession: true,
            refresh: true
          });
        const before = await this.stable();
        if (before.power?.deep === undefined || !same(shown, before))
          throw this.fail('stale', 'Pwnage sleep preflight changed or could not be read.', {
            keepSession: true,
            refresh: true
          });
        const { expected, packets } = planPwnagePower(before.profile, { ...draft });
        if (samePwnagePower(before.power, expected)) {
          if (!draft.deepEnabled) this.powerDraftSeconds.set(before.profile, draft.deepSeconds);
          return this.publish(before);
        }
        for (const [index, packet] of packets.entries()) {
          if (before.profile !== (await this.profile()))
            throw this.fail(
              'changed-during-read',
              'Pwnage profile changed during sleep configuration. A partial change may have applied.',
              { keepSession: true, refresh: true }
            );
          const field = index === 0 ? 'light' : 'deep';
          await this.sending(async () => {
            const unconfirmed = (reason: string) =>
              this.fail(
                'write-unconfirmed',
                `Pwnage sleep step ${index + 1}/2 was not confirmed. No SET was repeated; refresh to inspect the partial result. ${reason}`,
                { keepSession: true, refresh: true }
              );
            let value: number;
            try {
              await this.command(packet);
              value = decodePwnagePowerValue(
                field,
                await this.verifying(() => this.command(encodePwnagePowerRead(field, before.profile)))
              );
            } catch (error) {
              if (this.failure) throw error;
              throw unconfirmed(String(error));
            }
            // The reason keeps the 'Error: ' prefix it had when the mismatch was a thrown plain Error.
            if (value !== expected[field]) throw unconfirmed('Error: Independent sleep readback differs.');
          });
        }
        const after = await this.verifying(() => this.stable());
        if (after.power?.deep === undefined || !same({ ...before, power: expected }, after))
          throw this.fail(
            'readback-mismatch',
            'Pwnage sleep readback did not confirm the complete configuration.',
            { keepSession: true, refresh: true }
          );
        if (!draft.deepEnabled) this.powerDraftSeconds.set(before.profile, draft.deepSeconds);
        return this.publish(after);
      };
    });
  }
  private editButton(
    target: WriteTarget,
    button: number,
    value: { kind: number; data: number[] },
    consent?: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    return this.writeSetting(target, consent, () => {
      if (!this.shown?.buttons || this.refreshRequired)
        throw this.fail('stale', 'Read Pwnage button assignments before editing.', {
          keepSession: true,
          setting: target.setting
        });
      const shown = structuredClone(this.shown),
        packet = encodePwnageButtonWrite(shown.profile, button, value);
      if (!pwnageKeepsLeft(shown.buttons!, button, value))
        throw this.fail('rule-violation', 'Keep at least one Pwnage left-click assignment.', {
          params: { rule: 'keep-left-click' }
        });
      return async () => {
        if (!this.shown?.buttons || this.refreshRequired || !same(shown, this.shown))
          throw this.fail('stale', 'Pwnage settings changed since the button edit was requested.', {
            keepSession: true,
            refresh: true
          });
        const before = await this.stable();
        if (!before.buttons || !same(shown, before))
          throw this.fail('stale', 'Pwnage button preflight changed or is unavailable. Refresh settings.', {
            keepSession: true,
            refresh: true
          });
        const expected = structuredClone(before),
          replacement = decodePwnageButtonRecord(packet);
        expected.buttons = before.buttons.map(row =>
          row.id === button ? replacement : structuredClone(row)
        );
        if (samePwnageButtons(before.buttons, expected.buttons)) return this.publish(before);
        await this.sending(async () => {
          try {
            await this.command(packet, decodePwnageButtonReply);
          } catch (error) {
            if (this.failure) throw error;
            throw this.fail(
              'write-unconfirmed',
              'Pwnage button SET was sent but not confirmed. No SET was repeated; refresh to inspect it. ' +
                String(error),
              { keepSession: true, refresh: true }
            );
          }
        });
        const after = await this.verifying(() => this.stable());
        if (!after.buttons || !same(expected, after))
          throw this.fail(
            'readback-mismatch',
            'Pwnage independent button readback did not confirm the edit. No SET was repeated; refresh to inspect the result.',
            { keepSession: true, refresh: true }
          );
        return this.publish(after);
      };
    });
  }
  setButtonAction(button: number, id: string, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    try {
      return this.editButton(
        { setting: 'buttonAction', item: button },
        button,
        pwnageButtonActionValue(id),
        consent
      );
    } catch (error) {
      return Promise.reject(error);
    }
  }
  setKeyboardBinding(
    button: number,
    binding: DeviceKeyboardBinding,
    consent?: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    try {
      return this.editButton(
        { setting: 'keyboardBinding', item: button },
        button,
        pwnageKeyboardValue(binding),
        consent
      );
    } catch (error) {
      return Promise.reject(error);
    }
  }
  private editDpi(
    target: WriteTarget,
    change: PwnageDpiChange,
    consent?: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    return this.writeSetting(target, consent, () => {
      if (!this.shown?.dpi || this.refreshRequired)
        throw this.fail('stale', 'Read Pwnage DPI before editing.', {
          keepSession: true,
          setting: target.setting
        });
      const shown = structuredClone(this.shown),
        request = structuredClone(change);
      planPwnageDpi(shown.profile, shown.dpi!, request);
      return async () => {
        if (!this.shown?.dpi || this.refreshRequired || !same(shown, this.shown))
          throw this.fail('stale', 'Pwnage settings changed since the DPI edit was requested.', {
            keepSession: true,
            refresh: true
          });
        const before = await this.stable();
        if (!before.dpi || !same(shown, before))
          throw this.fail(
            'stale',
            'Pwnage DPI preflight changed or is unavailable. Refresh before editing.',
            { keepSession: true, refresh: true }
          );
        if ((request.kind === 'value' || request.kind === 'table') && before.dpi.maximum === undefined)
          throw this.fail(
            'stale',
            'Pwnage DPI range became unavailable. Refresh before changing DPI values.',
            { keepSession: true, refresh: true }
          );
        const { expected, packets } = planPwnageDpi(before.profile, before.dpi, request);
        if (!packets.length) return this.publish(before);
        for (const [index, packet] of packets.entries()) {
          if (before.profile !== (await this.profile()))
            throw this.fail(
              'changed-during-read',
              'Pwnage active profile changed during the DPI operation. A partial change may have applied.',
              { keepSession: true, refresh: true }
            );
          await this.sending(async () => {
            try {
              await this.command(packet, decodePwnageDpiReply);
            } catch (error) {
              if (this.failure) throw error;
              throw this.fail(
                'write-unconfirmed',
                `Pwnage DPI step ${index + 1}/${packets.length} was sent but not confirmed. No SET was repeated; refresh to inspect the partial result. ${String(error)}`,
                { keepSession: true, refresh: true }
              );
            }
          });
        }
        const after = await this.verifying(() => this.stable());
        if (!after.dpi || !same({ ...before, dpi: expected }, after))
          throw this.fail(
            'readback-mismatch',
            'Pwnage DPI independent readback did not confirm the complete edit. No SET was repeated; refresh to inspect the result.',
            { keepSession: true, refresh: true }
          );
        return this.publish(after);
      };
    });
  }
  setDpi(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.editDpi(
      { setting: 'dpi' },
      { kind: 'value', stage: (this.shown?.dpi?.active ?? -1) + 1, value },
      consent
    );
  }
  setDpiStage(stage: number, value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.editDpi({ setting: 'dpiStage', item: stage }, { kind: 'value', stage, value }, consent);
  }
  setDpiTable(stages: { x: number; y: number }[], consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.editDpi({ setting: 'dpiTable' }, { kind: 'table', stages }, consent);
  }
  setActiveDpiStage(stage: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.editDpi({ setting: 'activeDpiStage', item: stage }, { kind: 'active', stage }, consent);
  }
  setDpiColor(
    stage: number,
    color: { r: number; g: number; b: number },
    consent?: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    return this.editDpi({ setting: 'dpiColor', item: stage }, { kind: 'color', stage, color }, consent);
  }
  setPollingRate(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.set('polling-rate', value, consent);
  }
  setLiftOffDistance(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.set('lod', value, consent);
  }
}
export function createPwnageSession(device: HidDevice, options: MouseSessionOptions = {}): MouseSession {
  const match = matchPwnageAdapter(device),
    feature = requireTransport(device, ['feature']);
  if (!match || !feature) throw new DeviceError('unsupported', 'Unsupported Pwnage configuration interface.');
  return new Session(feature, match, options);
}
