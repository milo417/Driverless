import type { WriteResult } from './write-result';
import type { HidCollection, HidDevice } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions, RuntimeAdapterMatch } from './runtime';
import { DeviceError } from './core/device-error';
import { HidSession } from './core/session';
import type { HidTransport } from './core/transport';
import type { WriteTarget } from './core/write-gate';
import { applyCorsairDpiEdit, corsairDpiSettingGroups, parseCorsairDpiEdit } from './corsair-dpi-settings';
import {
  CORSAIR_NXP_CANDIDATES,
  CORSAIR_NXP_SOURCE,
  CorsairReplyMismatch,
  corsairIdentity,
  corsairPacket,
  corsairReply,
  corsairStage,
  corsairStageWrite,
  validCorsairDpi,
  type CorsairIdentity,
  type CorsairStage
} from './corsair-codec';
export interface CorsairSessionOptions extends MouseSessionOptions {
  settleMs?: number;
}
export function matchCorsairAdapter(device: HidDevice): RuntimeAdapterMatch | null {
  const row =
    device &&
    CORSAIR_NXP_CANDIDATES.find(
      item => item.vendorId === device.vendorId && item.productId === device.productId
    );
  if (!row || !Array.isArray(device.collections)) return null;
  const seen = new Set<HidCollection>(),
    queue = [...device.collections];
  let count = 0;
  while (queue.length) {
    const item = queue.shift()!;
    if (
      !item ||
      seen.has(item) ||
      seen.size >= 64 ||
      !Array.isArray(item.children) ||
      !Array.isArray(item.featureReports)
    )
      return null;
    seen.add(item);
    const reports = item.featureReports.filter(report => report?.reportId === 0);
    if (reports.length) {
      if (item.usagePage !== 0xffc2 || item.usage !== 4 || reports.length !== 1) return null;
      const parts = reports[0].items;
      if (!Array.isArray(parts) || parts.length > 64) return null;
      if (parts.length) {
        let bits = 0;
        for (const part of parts) {
          if (
            !part ||
            !Number.isInteger(part.reportSize) ||
            !Number.isInteger(part.reportCount) ||
            part.reportSize < 1 ||
            part.reportSize > 32 ||
            part.reportCount < 1 ||
            part.reportCount > 512
          )
            return null;
          bits += part.reportSize * part.reportCount;
        }
        if (bits !== 512) return null;
      }
      count++;
    }
    queue.push(...item.children);
  }
  return count === 1
    ? {
        adapterId: 'corsair-nxp-config',
        vendorId: row.vendorId,
        productId: row.productId,
        model: row.model,
        connection: row.connection,
        writeMode: 'experimental-volatile',
        hardwareVerified: false,
        evidence: [CORSAIR_NXP_SOURCE]
      }
    : null;
}
interface Snapshot {
  identity: CorsairIdentity;
  mask: number;
  active: number;
  current: { x: number; y: number };
  stages: CorsairStage[];
  lift?: number;
  snap?: number;
}
const key = (value: Snapshot) => JSON.stringify(value);
class CorsairSession extends HidSession<DeviceRuntimeState, Snapshot> implements MouseSession {
  private readonly settle: number;
  private liftAvailable?: boolean;
  private snapAvailable?: boolean;
  constructor(device: HidTransport, options: CorsairSessionOptions) {
    super(device, options, { label: 'Corsair', timeoutMs: options.timeoutMs ?? 1500 });
    this.settle = options.settleMs ?? 20;
  }
  protected identityHolds(): boolean {
    return matchCorsairAdapter(this.device) !== null;
  }
  private async query(field: number, subcommand = 0): Promise<Uint8Array<ArrayBuffer>> {
    this.connected();
    const request = corsairPacket(false, field, subcommand);
    for (let attempt = 0; attempt < 3; attempt++) {
      await this.io(() => this.device.sendFeatureReport!(0, request));
      await this.sleep(this.settle);
      const view = await this.io(() => this.device.receiveFeatureReport!(0));
      try {
        return corsairReply(view, request);
      } catch (error) {
        if (!(error instanceof CorsairReplyMismatch)) throw error;
      }
    }
    throw new CorsairReplyMismatch('Corsair did not return the requested configuration field.');
  }
  private async optional(subcommand: 3 | 4): Promise<number | undefined> {
    const available = subcommand === 3 ? this.liftAvailable : this.snapAvailable;
    if (available === false) return undefined;
    try {
      const value = (await this.query(0x13, subcommand))[4];
      if (subcommand === 3) this.liftAvailable = true;
      else this.snapAvailable = true;
      return value;
    } catch (error) {
      if (this.failure || available === true || !(error instanceof CorsairReplyMismatch)) throw error;
      if (subcommand === 3) this.liftAvailable = false;
      else this.snapAvailable = false;
      return undefined;
    }
  }
  private async once(): Promise<Snapshot> {
    const identity = corsairIdentity(await this.query(1));
    if (
      identity.vendorId !== this.device.vendorId ||
      identity.productId !== this.device.productId ||
      ![1, 2, 4, 8].includes(identity.interval)
    )
      throw this.fail('protocol', 'Corsair identity or polling reply is invalid.');
    const mask = (await this.query(0x13, 5))[4],
      rawCurrent = await this.query(0x13, 2),
      currentStage = corsairStage(rawCurrent),
      active = rawCurrent[4];
    if (
      mask < 1 ||
      mask > 63 ||
      active > 5 ||
      !(mask & (1 << active)) ||
      !validCorsairDpi(currentStage.x) ||
      !validCorsairDpi(currentStage.y)
    )
      throw this.fail('protocol', 'Corsair current DPI is invalid.');
    const stages: CorsairStage[] = [];
    for (let slot = 0; slot < 6; slot++) {
      const stage = corsairStage(await this.query(0x13, 0xd0 | slot));
      if (mask & (1 << slot) && (!validCorsairDpi(stage.x) || !validCorsairDpi(stage.y)))
        throw this.fail('protocol', 'Corsair enabled DPI stage is invalid.');
      stages.push(stage);
    }
    if (stages[active].x !== currentStage.x || stages[active].y !== currentStage.y)
      throw this.fail('changed-during-read', 'Corsair current DPI and stored stage changed during reading.', {
        keepSession: true,
        refresh: true
      });
    return {
      identity,
      mask,
      active,
      current: { x: currentStage.x, y: currentStage.y },
      stages,
      lift: await this.optional(3),
      snap: await this.optional(4)
    };
  }
  private snapshot(): Promise<Snapshot> {
    return this.readStable(
      () => this.once(),
      (first, second) => key(first) === key(second),
      () =>
        this.fail('changed-during-read', 'Corsair settings changed during reading. Refresh before editing.', {
          keepSession: true,
          refresh: true
        })
    );
  }
  private publish(snapshot: Snapshot): DeviceRuntimeState {
    this.connected();
    const enabled = [1, 2, 3, 4, 5].filter(slot => snapshot.mask & (1 << slot));
    const dpi = {
      min: 100,
      max: 18000,
      step: 1,
      axes: snapshot.current.x === snapshot.current.y ? ('xy' as const) : ('x' as const)
    };
    const state: DeviceRuntimeState = {
      adapterId: 'corsair-nxp-config',
      model: 'Corsair NIGHTSWORD RGB',
      protocolVersion: 'Corsair NXP live configuration',
      settingsTarget: 'corsair-live',
      connection: 'wired',
      writeMode: 'experimental-volatile',
      hardwareVerified: false,
      telemetry: {
        dpiX: snapshot.current.x,
        dpiY: snapshot.current.y,
        dpiStages: snapshot.stages.slice(1).map(({ x, y }) => ({ x, y })),
        pollingRateHz: 1000 / snapshot.identity.interval,
        firmware: `${snapshot.identity.firmware >>> 8}.${(snapshot.identity.firmware & 255).toString(16).padStart(2, '0')}`
      }
    };
    if (snapshot.active > 0) {
      state.dpi = {
        ...dpi,
        current: snapshot.current.x,
        editableStages: enabled,
        stageAxes: Object.fromEntries(
          enabled.map(slot => [slot, snapshot.stages[slot].x === snapshot.stages[slot].y ? 'xy' : 'x'])
        )
      };
      state.activeDpiStage = { current: snapshot.active, options: enabled };
      state.telemetry!.activeStage = snapshot.active;
    } else
      state.dpiStageControls = {
        ...dpi,
        axes: enabled.some(slot => snapshot.stages[slot].x !== snapshot.stages[slot].y) ? 'x' : 'xy',
        stageAxes: Object.fromEntries(
          enabled.map(slot => [slot, snapshot.stages[slot].x === snapshot.stages[slot].y ? 'xy' : 'x'])
        ),
        stages: enabled.map(slot => ({ stage: slot, value: snapshot.stages[slot].x }))
      };
    if (snapshot.snap === 0 || snapshot.snap === 1) state.angleSnapping = { current: snapshot.snap === 1 };
    if (snapshot.lift !== undefined && snapshot.lift >= 1 && snapshot.lift <= 5)
      state.settingGroups = [
        {
          id: 'corsairLiftHeight',
          section: 'performance',
          label: { zh: '抬升等级', en: 'Lift-off level' },
          description: {
            zh: '设备提供 1–5 级；这些数值不代表毫米。修改只作用于当前运行配置。',
            en: 'The device uses levels 1–5, not millimeters. Changes apply to the current live configuration.'
          },
          fields: [
            {
              key: 'level',
              kind: 'number',
              label: { zh: '等级', en: 'Level' },
              current: snapshot.lift,
              options: [1, 2, 3, 4, 5]
            }
          ]
        }
      ];
    if (enabled.length)
      state.settingGroups = [
        ...(state.settingGroups ?? []),
        ...enabled.map(slot => ({
          id: `corsair-dpi-${slot}-color`,
          section: 'lighting' as const,
          label: { zh: `档位 ${slot} 指示灯`, en: `Stage ${slot} indicator` },
          description: {
            zh: '只修改当前运行配置的指示颜色，不写入板载配置。',
            en: 'Change the live stage indicator color only. Onboard profiles are unchanged.'
          },
          color: { r: 'r', g: 'g', b: 'b' },
          fields: (['r', 'g', 'b'] as const).map((key, index) => ({
            key,
            kind: 'number' as const,
            label: { zh: key.toUpperCase(), en: key.toUpperCase() },
            current: snapshot.stages[slot].rgb[index],
            min: 0,
            max: 255,
            step: 1
          }))
        }))
      ];
    state.settingGroups = [...(state.settingGroups ?? []), ...corsairDpiSettingGroups(snapshot)];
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
      const displayed = this.shown ? key(this.shown) : undefined;
      return async () => {
        this.connected();
        if (!displayed || !this.shown || this.refreshRequired || key(this.shown) !== displayed)
          throw this.fail('stale', 'Read Corsair settings before applying this edit.', {
            keepSession: true,
            refresh: true
          });
        const before = await this.snapshot();
        if (key(before) !== displayed)
          throw this.fail('stale', 'Corsair settings changed since they were displayed.', {
            keepSession: true,
            refresh: true
          });
        const expected = structuredClone(before),
          packet = change(expected);
        if (key(expected) === key(before)) return this.publish(before);
        await this.sending(async () => {
          await this.io(() => this.device.sendFeatureReport!(0, packet));
          await this.sleep(this.settle);
        });
        const after = await this.verifying(() => this.snapshot());
        if (key(after) !== key(expected))
          throw this.fail(
            'readback-mismatch',
            'Corsair settings readback mismatch. Reconnect to inspect the device.'
          );
        return this.publish(after);
      };
    });
  }
  private dpi(
    value: number,
    slot: number | undefined,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    if (!validCorsairDpi(value) || (slot !== undefined && (!Number.isInteger(slot) || slot < 1 || slot > 5)))
      return Promise.reject(
        this.fail('invalid-value', 'Unsupported Corsair DPI value or stage.', {
          keepSession: true,
          setting: 'dpi'
        })
      );
    const edited: WriteTarget = slot === undefined ? { setting: 'dpi' } : { setting: 'dpiStage', item: slot };
    return this.mutate(
      edited,
      expected => {
        const target = slot ?? expected.active;
        if (target === 0 || !(expected.mask & (1 << target)))
          throw this.fail(
            'unavailable',
            'Choose an enabled numbered Corsair stage; the held Sniper stage is unchanged.',
            { keepSession: true, refresh: true, setting: edited.setting }
          );
        const old = expected.stages[target],
          next = { ...old, x: value, y: old.x === old.y ? value : old.y };
        expected.stages[target] = next;
        if (target === expected.active) expected.current = { x: next.x, y: next.y };
        return corsairStageWrite(target, next);
      },
      consent
    );
  }
  setDpi(value: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return this.dpi(value, undefined, consent);
  }
  setDpiStage(
    stage: number,
    value: number,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    return this.dpi(value, stage, consent);
  }
  setActiveDpiStage(stage: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    if (!Number.isInteger(stage) || stage < 1 || stage > 5)
      return Promise.reject(
        this.fail('invalid-value', 'Invalid Corsair numbered stage.', {
          keepSession: true,
          setting: 'activeDpiStage'
        })
      );
    return this.mutate(
      { setting: 'activeDpiStage', item: stage },
      expected => {
        if (!(expected.mask & (1 << stage)))
          throw this.fail('unavailable', 'The Corsair DPI stage is disabled.', {
            keepSession: true,
            refresh: true,
            setting: 'activeDpiStage'
          });
        expected.active = stage;
        expected.current = { x: expected.stages[stage].x, y: expected.stages[stage].y };
        return corsairPacket(true, 0x13, 2, [stage]);
      },
      consent
    );
  }
  setAngleSnapping(enabled: boolean, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    if (typeof enabled !== 'boolean')
      return Promise.reject(
        this.fail('invalid-value', 'Invalid Corsair angle snapping value.', {
          keepSession: true,
          setting: 'angleSnapping'
        })
      );
    return this.mutate(
      { setting: 'angleSnapping' },
      expected => {
        if (expected.snap !== 0 && expected.snap !== 1)
          throw this.fail('unavailable', 'Corsair angle snapping is unavailable.', {
            keepSession: true,
            refresh: true,
            setting: 'angleSnapping'
          });
        expected.snap = Number(enabled);
        return corsairPacket(true, 0x13, 4, [Number(enabled), 5]);
      },
      consent
    );
  }
  setSettingGroup(
    id: string,
    values: Record<string, number>,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    try {
      const edit = parseCorsairDpiEdit(id, values);
      if (edit) {
        if (!this.shown)
          throw this.fail('stale', 'Read Corsair settings before editing DPI.', {
            keepSession: true,
            setting: 'settingGroup'
          });
        applyCorsairDpiEdit(structuredClone(this.shown), edit);
        return this.mutate(
          { setting: 'settingGroup', item: id },
          expected => applyCorsairDpiEdit(expected, edit),
          consent
        );
      }
    } catch (error) {
      return Promise.reject(error);
    }
    const colorStage = /^corsair-dpi-([1-5])-color$/.exec(id);
    if (colorStage) {
      if (
        !values ||
        Object.getPrototypeOf(values) !== Object.prototype ||
        Object.keys(values).length !== 3 ||
        !['r', 'g', 'b'].every(
          key =>
            Object.hasOwn(values, key) &&
            Number.isInteger(values[key]) &&
            values[key] >= 0 &&
            values[key] <= 255
        )
      )
        return Promise.reject(
          this.fail('invalid-value', 'Invalid Corsair stage color.', {
            keepSession: true,
            setting: 'settingGroup'
          })
        );
      const slot = Number(colorStage[1]),
        rgb: [number, number, number] = [values.r, values.g, values.b];
      if (!this.shown || !(this.shown.mask & (1 << slot)))
        return Promise.reject(
          this.fail('unavailable', 'Read an enabled numbered Corsair stage before editing its color.', {
            keepSession: true,
            setting: 'settingGroup'
          })
        );
      return this.mutate(
        { setting: 'settingGroup', item: id },
        expected => {
          if (!(expected.mask & (1 << slot)))
            throw this.fail('unavailable', 'The Corsair color stage is disabled.', {
              keepSession: true,
              refresh: true,
              setting: 'settingGroup'
            });
          expected.stages[slot] = { ...expected.stages[slot], rgb: [...rgb] };
          return corsairStageWrite(slot, expected.stages[slot]);
        },
        consent
      );
    }
    if (
      id !== 'corsairLiftHeight' ||
      !values ||
      Array.isArray(values) ||
      Object.keys(values).length !== 1 ||
      !Object.hasOwn(values, 'level') ||
      !Number.isInteger(values.level) ||
      values.level < 1 ||
      values.level > 5
    )
      return Promise.reject(
        this.fail('invalid-value', 'Invalid Corsair lift-off level.', {
          keepSession: true,
          setting: 'settingGroup'
        })
      );
    const level = values.level;
    return this.mutate(
      { setting: 'settingGroup', item: id },
      expected => {
        if (expected.lift === undefined || expected.lift < 1 || expected.lift > 5)
          throw this.fail('unavailable', 'Corsair lift-off level is unavailable.', {
            keepSession: true,
            refresh: true,
            setting: 'settingGroup'
          });
        expected.lift = level;
        return corsairPacket(true, 0x13, 3, [level]);
      },
      consent
    );
  }
  setPollingRate(): Promise<never> {
    return Promise.reject(
      this.fail(
        'unsupported',
        'Corsair polling writes re-enumerate the device. The current polling rate is available as telemetry.',
        { keepSession: true, setting: 'pollingRate' }
      )
    );
  }
}
export function createCorsairSession(device: HidDevice, options: CorsairSessionOptions = {}): MouseSession {
  if (!matchCorsairAdapter(device))
    throw new DeviceError('unsupported', 'Unsupported Corsair configuration interface.');
  return new CorsairSession(device as HidTransport, options);
}
