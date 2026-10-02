import type { HidDevice } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions, RuntimeAdapterMatch } from './runtime';
import { DeviceError } from './core/device-error';
import { HidSession } from './core/session';
import { requireTransport, type HidTransport, type InputReport } from './core/transport';
import type { WriteTarget } from './core/write-gate';
import {
  DARMOSHARK_DPI_SOURCE,
  DARMOSHARK_SENSOR_SOURCE,
  DARMOSHARK_SOURCE,
  getDarmosharkCandidate,
  getDarmosharkTransport,
  type DarmosharkCandidate
} from './darmoshark-candidates';
import {
  DARMOSHARK_BUTTON_ACTIONS,
  DARMOSHARK_KEYBOARD_USAGES,
  darmosharkActionRecord,
  darmosharkButtonCurrent,
  darmosharkButtonLayout,
  darmosharkKeepsLeft
} from './darmoshark-button-codec';
import type { DeviceKeyboardBinding, DeviceMacroBinding } from './settings-types';
import {
  DARMOSHARK_LIGHT_PIDS,
  DARMOSHARK_COLOR_EFFECTS,
  darmosharkLightColor,
  planDarmosharkLightColor,
  decodeDarmosharkLightMode,
  encodeDarmosharkLightRead,
  encodeDarmosharkLightMode,
  expectedDarmosharkLightMode,
  sameDarmosharkLights,
  type DarmosharkLightPages
} from './darmoshark-light-codec';
import {
  DarmosharkMacroReader,
  encodeDarmosharkMacroRead,
  sameDarmosharkMacros,
  darmosharkMacroStore,
  decodeDarmosharkMacroBinding,
  type DarmosharkMacroTable
} from './darmoshark-macro-codec';
import {
  DARMOSHARK_SLEEP_MINUTES,
  decodeDarmosharkPower,
  decodeDarmosharkReply,
  decodeDarmosharkSettings,
  readDarmosharkSettings,
  type DarmosharkReadIssue,
  encodeDarmosharkRead,
  encodeDarmosharkSave,
  encodeDarmosharkProfile,
  encodeDarmosharkButtonRead,
  planDarmosharkChange,
  sameDarmosharkSnapshot,
  type DarmosharkChange,
  type DarmosharkSnapshot
} from './darmoshark-codec';

/** An optional macro or lighting read that failed. The family records the gap and keeps reading. */
class OptionalDarmosharkRead extends DeviceError {
  constructor(message: string) {
    super('unavailable', message);
  }
}
/** What a reply to a packet must echo: its command and subcommand, and the index, sequence or macro page it names. */
interface ReplyKey {
  command: number;
  subcommand: number;
  index?: number;
  sequence?: number;
  macroIndex?: number;
}
function replyKey(packet: Uint8Array): ReplyKey {
  return {
    command: packet[0],
    subcommand: packet[3],
    ...(packet[0] === 3 && packet[3] === 3 ? { index: packet[4] } : {}),
    ...([5, 7].includes(packet[0]) && packet[3] === 1 ? { sequence: packet[1] } : {}),
    ...(packet[0] === 3 && packet[3] === 4 && packet[2] === 0x88 ? { macroIndex: packet[7] } : {})
  };
}
function answers(input: InputReport, key: ReplyKey): boolean {
  if (input.reportId !== 0 || !(input.data instanceof DataView) || input.data.byteLength < 4) return false;
  if (input.data.getUint8(0) !== key.command || input.data.getUint8(3) !== key.subcommand) return false;
  if (key.index !== undefined && (input.data.byteLength < 5 || input.data.getUint8(4) !== key.index))
    return false;
  if (key.sequence !== undefined && input.data.getUint8(1) !== key.sequence) return false;
  if (
    key.macroIndex !== undefined &&
    (input.data.byteLength < 8 || input.data.getUint8(7) !== key.macroIndex)
  )
    return false;
  return true;
}
/** What a record edit changes, as the write gate names it. */
function changeTarget(change: DarmosharkChange): WriteTarget {
  switch (change.kind) {
    case 'dpi':
      return change.stage === undefined ? { setting: 'dpi' } : { setting: 'dpiStage', item: change.stage };
    case 'table':
      return { setting: 'dpiTable' };
    case 'stage':
      return { setting: 'activeDpiStage', item: change.value };
    case 'polling':
      return { setting: 'pollingRate' };
    case 'lod':
      return { setting: 'liftOffDistance' };
    case 'angle':
      return { setting: 'angleTuning' };
    case 'motion':
      return { setting: 'motionSync' };
    case 'line':
      return { setting: 'angleSnapping' };
    case 'debounce':
      return { setting: 'debounce' };
    case 'sleep':
      return { setting: 'sleepTimeout' };
    case 'color':
      return { setting: 'dpiColor', item: change.stage };
    case 'group':
      return { setting: 'settingGroup', item: change.id };
    case 'button':
      return { setting: 'buttonAction', item: change.button };
    case 'keyboard':
      return { setting: 'keyboardBinding', item: change.button };
    case 'macro-binding':
      return { setting: 'macroBinding', item: change.button };
  }
}
export function matchDarmosharkAdapter(device: HidDevice): RuntimeAdapterMatch | null {
  const candidate = device && getDarmosharkCandidate(device.vendorId, device.productId);
  return candidate && getDarmosharkTransport(device)
    ? {
        adapterId: 'darmoshark-config',
        model: candidate.model,
        vendorId: candidate.vendorId,
        productId: candidate.productId,
        connection: 'wired',
        discovery: 'protocol-handshake',
        hardwareVerified: false,
        writeMode: 'experimental-device',
        evidence: [
          DARMOSHARK_SOURCE,
          DARMOSHARK_DPI_SOURCE,
          DARMOSHARK_SENSOR_SOURCE,
          candidate.productSource,
          candidate.definitionSource
        ]
      }
    : null;
}
class Session extends HidSession<DeviceRuntimeState, DarmosharkSnapshot> implements MouseSession {
  private readonly descriptor: string;
  private firmware?: string;
  private macroReadIssue?: string;
  private lightReadIssue?: string;
  constructor(
    device: HidTransport,
    private readonly candidate: DarmosharkCandidate,
    options: MouseSessionOptions
  ) {
    super(device, options, { label: 'Darmoshark', timeoutMs: options.timeoutMs ?? 1800, input: 'construct' });
    this.descriptor = JSON.stringify(getDarmosharkTransport(device));
  }
  protected identityHolds(): boolean {
    return (
      this.device.vendorId === this.candidate.vendorId &&
      this.device.productId === this.candidate.productId &&
      !!getDarmosharkTransport(this.device) &&
      JSON.stringify(getDarmosharkTransport(this.device)) === this.descriptor
    );
  }
  private connected(): void {
    this.check();
    this.requireOpen();
  }
  /** Decodes a reply. An optional read that cannot be decoded is a gap; any other one ends the session. */
  private decode(
    input: InputReport,
    key: ReplyKey,
    optional: boolean
  ): { value: Uint8Array } | { error: DeviceError } {
    try {
      return { value: decodeDarmosharkReply(input.data, key.command, key.subcommand) };
    } catch (error) {
      if (!optional) throw error;
      return { error: new OptionalDarmosharkRead(error instanceof Error ? error.message : String(error)) };
    }
  }
  private async command(packet: Uint8Array, optional = false): Promise<Uint8Array> {
    this.connected();
    const key = replyKey(packet);
    let replied = false;
    // A send can fail or remain pending after an input report has arrived.
    // Both transport completion and the correlated response are required.
    const reply = await this.request({
      send: () => this.device.sendReport!(0, packet as Uint8Array<ArrayBuffer>),
      accept: input => {
        // The first correlated reply settles the command; later ones are not read.
        if (replied || !answers(input, key)) return undefined;
        replied = true;
        return this.decode(input, key, optional);
      },
      onTimeout: sent =>
        optional && sent
          ? {
              error: new OptionalDarmosharkRead(
                'Darmoshark macro read timed out. Refresh to retry this feature.'
              )
            }
          : 'end'
    });
    // Every command ends with a check.
    this.check();
    return reply;
  }
  private async readMacros(): Promise<DarmosharkMacroTable | undefined> {
    if (this.macroReadIssue) return;
    const reader = new DarmosharkMacroReader();
    try {
      while (!reader.complete) {
        const reply = await this.command(encodeDarmosharkMacroRead(reader.nextPage), true);
        try {
          reader.push(reply);
        } catch (error) {
          throw new OptionalDarmosharkRead(String(error));
        }
      }
      try {
        return reader.finish();
      } catch (error) {
        throw new OptionalDarmosharkRead(String(error));
      }
    } catch (error) {
      if (!(error instanceof OptionalDarmosharkRead)) throw error;
      this.macroReadIssue = error.message;
      return;
    }
  }
  private async readOnce(): Promise<DarmosharkSnapshot> {
    const first = await this.command(encodeDarmosharkRead('power')),
      identity = decodeDarmosharkPower(first, this.candidate);
    const sensor = await this.command(encodeDarmosharkRead('sensor'));
    const system =
      identity.variant === 'dms_v2' ? await this.command(encodeDarmosharkRead('system')) : undefined;
    const buttons = [];
    for (const row of darmosharkButtonLayout(this.candidate.productId)) {
      const reply = await this.command(encodeDarmosharkButtonRead(row.index));
      buttons.push({ index: row.index, raw: reply.slice(5, 9) });
    }
    const macros = identity.variant === 'dms_v2' ? await this.readMacros() : undefined;
    const lightPages =
      identity.variant === 'dms_v2' && DARMOSHARK_LIGHT_PIDS.includes(this.candidate.productId)
        ? await this.readLights()
        : undefined;
    const power = await this.command(encodeDarmosharkRead('power')),
      last = decodeDarmosharkPower(power, this.candidate);
    if (
      identity.variant !== last.variant ||
      identity.profile !== last.profile ||
      identity.rateCount !== last.rateCount
    )
      throw this.fail('changed-during-read', 'Darmoshark identity or profile changed during the read.');
    const snapshot = {
      ...last,
      power,
      sensor,
      buttons,
      ...(system ? { system } : {}),
      ...(macros ? { macros } : {}),
      ...(lightPages ? { lightPages } : {})
    };
    // Tolerant on v2, unchanged on the non-v2 layout the audit could not reach.
    this.readIssues = readDarmosharkSettings(snapshot, this.candidate).issues;
    return snapshot;
  }
  private async snapshot(): Promise<DarmosharkSnapshot> {
    this.connected();
    const first = await this.readOnce(),
      second = await this.readOnce();
    if (!sameDarmosharkSnapshot(first, second))
      throw this.fail('changed-during-read', 'Darmoshark settings changed during the read.');
    if (!sameDarmosharkMacros(first.macros, second.macros))
      this.macroReadIssue ??= 'Darmoshark macro contents changed during reading. Refresh to retry.';
    if (this.macroReadIssue) delete second.macros;
    if (!sameDarmosharkLights(first.lightPages, second.lightPages))
      this.lightReadIssue ??= 'Darmoshark lighting changed during the read. Refresh to retry.';
    if (this.lightReadIssue) delete second.lightPages;
    return second;
  }
  private async readLights(): Promise<DarmosharkLightPages | undefined> {
    if (this.lightReadIssue) return;
    try {
      const pages: DarmosharkLightPages = [
        await this.command(encodeDarmosharkLightRead(0), true),
        await this.command(encodeDarmosharkLightRead(1), true)
      ];
      try {
        decodeDarmosharkLightMode(pages);
      } catch (error) {
        throw new OptionalDarmosharkRead(String(error));
      }
      return pages;
    } catch (error) {
      if (!(error instanceof OptionalDarmosharkRead)) throw error;
      this.lightReadIssue = 'Darmoshark lighting readback is unavailable. Refresh to retry this feature.';
      return;
    }
  }
  private readIssues: DarmosharkReadIssue[] = [];
  private publish(snapshot: DarmosharkSnapshot): DeviceRuntimeState {
    this.connected();
    const reading = readDarmosharkSettings(snapshot, this.candidate);
    this.readIssues = reading.issues;
    const power = decodeDarmosharkPower(snapshot.power, this.candidate);
    // A value this build cannot interpret keeps the device, read-only, with the field
    // named. Everything the unread value would have positioned is withheld whole rather
    // than shortened; the battery record is independent and still reads.
    if (!reading.settings) {
      const degraded: DeviceRuntimeState = {
        adapterId: 'darmoshark-config',
        model: this.candidate.model,
        protocolVersion: snapshot.variant,
        connection: 'wired',
        settingsTarget: `${snapshot.variant}:profile:${snapshot.profile}`,
        hardwareVerified: false,
        writeMode: 'read-only',
        featureIssues: reading.issues.map(issue => ({
          feature:
            issue.field === 'polling-rate'
              ? ('polling-rate' as const)
              : issue.field === 'lift-off' || issue.field === 'angle' || issue.field === 'sensor-boolean'
                ? ('sensor' as const)
                : ('dpi' as const),
          kind: 'limitation' as const,
          label: { zh: '部分设置暂不可读', en: 'Some settings unreadable' },
          message: `Darmoshark ${issue.field}${issue.offset === undefined ? '' : ` at byte ${issue.offset}`}: ${issue.reason}`
        })),
        telemetry: { batteryPercent: power.battery, charging: power.charge === 1 }
      };
      return this.showState(degraded, snapshot);
    }
    const config = reading.settings;
    const stages = config.stages.slice(0, config.stageCount),
      numbers = stages.map((_, index) => index + 1),
      current = stages[config.activeStage],
      v2 = snapshot.variant === 'dms_v2';
    const stageAxes = Object.fromEntries(
      stages.map((stage, index) => [index + 1, stage.x === stage.y ? 'xy' : 'x'])
    ) as Record<number, 'x' | 'xy'>;
    const state: DeviceRuntimeState = {
      adapterId: 'darmoshark-config',
      model: this.candidate.model,
      protocolVersion: snapshot.variant,
      connection: 'wired',
      settingsTarget: `${snapshot.variant}:profile:${snapshot.profile}`,
      hardwareVerified: false,
      writeMode: 'experimental-device',
      dpi: {
        current: current.x,
        min: this.candidate.dpiMin,
        max: this.candidate.dpiMax,
        step: 50,
        axes: current.x === current.y ? 'xy' : 'x',
        editableStages: numbers,
        stageAxes
      },
      dpiTable: {
        min: this.candidate.dpiMin,
        max: this.candidate.dpiMax,
        step: 50,
        minStages: 1,
        maxStages: 5,
        axes: 'independent'
      },
      activeDpiStage: { current: config.activeStage + 1, options: numbers },
      pollingRate: { current: config.pollingRate, options: config.pollingOptions },
      liftOffDistance: {
        current: config.lod,
        options: [0, 1, 2],
        levels: { 0: 'low', 1: 'medium', 2: 'high' }
      },
      angleTuning: { current: config.angle, min: -30, max: 30, step: 1 },
      motionSync: { current: config.motion },
      angleSnapping: { current: config.line },
      debounce: { current: config.debounce, min: 0, max: 255, step: 1 },
      ...(DARMOSHARK_SLEEP_MINUTES.includes(config.sleepSeconds / 60)
        ? {
            sleepTimeout: {
              current: config.sleepSeconds / 60,
              min: 1,
              max: 40,
              step: 1,
              values: [...DARMOSHARK_SLEEP_MINUTES]
            }
          }
        : {}),
      ...(v2
        ? {
            dpiColors: {
              colors: numbers.map((_, index) => ({
                r: snapshot.sensor[43 + index * 3],
                g: snapshot.sensor[44 + index * 3],
                b: snapshot.sensor[45 + index * 3]
              }))
            }
          }
        : {}),
      settingGroups: [
        {
          id: 'darmoshark-sensor',
          label: { zh: '传感器与滚轮', en: 'Sensor and wheel' },
          section: 'performance',
          description: {
            zh: '4,000 / 8,000 Hz 需要游戏或高性能模式。提高回报率时会启用游戏模式。',
            en: '4,000 / 8,000 Hz requires game or high-performance mode. Raising the polling rate enables game mode when needed.'
          },
          fields: [
            {
              key: 'ripple',
              label: { zh: '波纹抑制', en: 'Ripple suppression' },
              kind: 'boolean',
              current: Number(config.ripple)
            },
            {
              key: 'performanceMode',
              label: { zh: '性能模式', en: 'Performance mode' },
              kind: 'number',
              current: config.maxSpeed ? 2 : config.fullSpeed ? 1 : 0,
              options: config.pollingRate >= 4000 ? [1, 2] : [0, 1, 2],
              optionLabels: {
                0: { zh: '标准', en: 'Standard' },
                1: { zh: '游戏', en: 'Game' },
                2: { zh: '高性能', en: 'High performance' }
              }
            },
            {
              key: 'scrollReverse',
              label: { zh: '反转滚轮', en: 'Reverse wheel' },
              kind: 'boolean',
              current: Number(config.scrollReverse)
            },
            ...(v2
              ? [
                  {
                    key: 'quickResponse',
                    label: { zh: '快速响应', en: 'Quick response' },
                    kind: 'boolean' as const,
                    current: config.quickResponse!
                  }
                ]
              : [])
          ]
        },
        {
          id: 'darmoshark-profile',
          label: { zh: '设备配置', en: 'Device profile' },
          section: 'performance',
          draftScope: 'device',
          description: {
            zh: '切换后重新读取目标配置的全部设置。其他配置的内容保持不变。',
            en: 'Read the destination settings after switching. Other profiles are not edited.'
          },
          fields: [
            {
              key: 'profile',
              label: { zh: '配置编号', en: 'Profile number' },
              kind: 'number',
              current: snapshot.profile + 1,
              options: [1, 2, 3, 4, 5]
            }
          ]
        }
      ],
      telemetry: {
        firmware: this.firmware,
        activeProfile: snapshot.profile + 1,
        activeStage: config.activeStage + 1,
        dpiX: current.x,
        dpiY: current.y,
        dpiStages: stages,
        pollingRateHz: config.pollingRate,
        batteryPercent: power.battery,
        sleepTimeoutSeconds: config.sleepSeconds
      }
    };
    state.buttonActions = {
      actions: [
        ...DARMOSHARK_BUTTON_ACTIONS.map(({ id, label, category }) => ({
          id,
          label: { ...label },
          category
        })),
        {
          id: 'keyboard.combo',
          label: { zh: '键盘按键 / 组合键', en: 'Keyboard key / shortcut' },
          category: 'keyboard'
        },
        ...(v2
          ? [
              {
                id: 'macro',
                label: { zh: '现存设备宏', en: 'Existing device macro' },
                category: 'macro' as const
              }
            ]
          : [])
      ],
      ...(v2
        ? {
            macro: { actionId: 'macro', modes: ['repeat', 'hold', 'toggle'] as DeviceMacroBinding['mode'][] }
          }
        : {}),
      keyboard: {
        actionId: 'keyboard.combo',
        usages: structuredClone([...DARMOSHARK_KEYBOARD_USAGES]),
        modifierMask: 15
      },
      buttons: darmosharkButtonLayout(this.candidate.productId).map(({ id, index, label }) => {
        const raw = snapshot.buttons.find(row => row.index === index)!.raw;
        const options = DARMOSHARK_BUTTON_ACTIONS.filter(action =>
          darmosharkKeepsLeft(snapshot.buttons, index, darmosharkActionRecord(action.id))
        ).map(row => row.id);
        if (darmosharkKeepsLeft(snapshot.buttons, index, Uint8Array.of(0, 0, 4, 0)))
          options.push('keyboard.combo');
        const macro = v2 ? decodeDarmosharkMacroBinding(raw) : undefined;
        const macroSlots =
          snapshot.macros?.records
            .filter(record => !!record.events?.length)
            .map(record => record.index + 1) ?? [];
        if (macroSlots.length && darmosharkKeepsLeft(snapshot.buttons, index, Uint8Array.of(9, 1, 0, 4)))
          options.push('macro');
        return {
          id,
          label,
          ...darmosharkButtonCurrent(raw),
          ...(macro ? { current: 'macro', macro } : {}),
          options,
          ...(v2 ? { macroSlots } : {})
        };
      })
    };
    state.telemetry!.buttonAssignments = darmosharkButtonLayout(this.candidate.productId).map(
      ({ id, index }) => {
        const raw = snapshot.buttons.find(row => row.index === index)!.raw;
        return { id, type: raw[0], data: Array.from(raw.slice(1)) };
      }
    );
    if (snapshot.macros) state.macros = darmosharkMacroStore(snapshot.macros, snapshot.buttons);
    if (v2)
      state.featureIssues = [
        this.macroReadIssue
          ? { feature: 'macros', message: this.macroReadIssue }
          : {
              feature: 'macros',
              kind: 'limitation',
              message:
                'Existing keyboard macros can be read and assigned. Upload, replacement and deletion await verified chunk acknowledgements and storage lifecycle evidence. The displayed byte bound is a transport read limit, not device capacity.',
              label: {
                zh: '支持读取及现存宏绑定，暂不支持上传或删除。容量数值为读取范围上限。',
                en: 'Read and assign existing macros. Upload and deletion are unavailable; the byte bound is a read limit.'
              }
            }
      ];
    if (snapshot.lightPages)
      state.settingGroups!.push({
        id: 'darmoshark-light-mode',
        section: 'lighting',
        label: { zh: '鼠标灯效', en: 'Mouse lighting mode' },
        description: {
          zh: '只切换灯效，保留各模式已存储的颜色、亮度和速度。',
          en: 'Switch the effect while preserving each mode’s stored colors, brightness and speed.'
        },
        fields: [
          {
            key: 'mode',
            kind: 'number',
            label: { zh: '灯效', en: 'Effect' },
            current: decodeDarmosharkLightMode(snapshot.lightPages),
            options: [3, 0, 2, 1],
            optionLabels: {
              3: { zh: '关闭', en: 'Off' },
              0: { zh: '单色常亮', en: 'Single color' },
              2: { zh: '单色呼吸', en: 'Single-color breathing' },
              1: { zh: '全彩循环', en: 'Color cycle' }
            }
          }
        ]
      });
    if (this.lightReadIssue)
      state.featureIssues = [
        ...(state.featureIssues ?? []),
        { feature: 'lighting', message: this.lightReadIssue }
      ];
    if (snapshot.lightPages) {
      let unavailable = false;
      for (const effect of DARMOSHARK_COLOR_EFFECTS) {
        const color = darmosharkLightColor(snapshot.lightPages, effect.mode);
        if (!color) {
          unavailable = true;
          continue;
        }
        state.settingGroups!.push({
          id: effect.id,
          section: 'lighting',
          label: { ...effect.label },
          color: { r: 'r', g: 'g', b: 'b' },
          description: {
            zh: '修改该灯效已存储的颜色，不切换当前灯效，保留亮度和速度。',
            en: 'Edit the stored effect color without changing the active effect, brightness or speed.'
          },
          fields: (
            [
              ['r', '红', 'Red'],
              ['g', '绿', 'Green'],
              ['b', '蓝', 'Blue']
            ] as const
          ).map(([key, zh, en]) => ({
            key,
            label: { zh, en },
            kind: 'number',
            current: color[key],
            min: 0,
            max: 255,
            step: 1
          }))
        });
      }
      if (unavailable)
        state.featureIssues = [
          ...(state.featureIssues ?? []),
          {
            feature: 'lighting',
            kind: 'limitation',
            message: 'Some effect records have unverified fixed fields; their color editors are unavailable.',
            label: {
              zh: '部分灯效记录尚未确认，暂不提供对应颜色编辑。模式切换仍可用。',
              en: 'Some effect records are unverified. Their color editors are unavailable; mode selection remains available.'
            }
          }
        ];
    }
    return this.showState(state, snapshot);
  }
  connect(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      if (!this.owned) await this.open();
      const snapshot = await this.snapshot();
      const version = await this.command(encodeDarmosharkRead('version'));
      const finalIdentity = decodeDarmosharkPower(
        await this.command(encodeDarmosharkRead('power')),
        this.candidate
      );
      if (
        finalIdentity.variant !== snapshot.variant ||
        finalIdentity.profile !== snapshot.profile ||
        finalIdentity.rateCount !== snapshot.rateCount
      )
        throw this.fail(
          'changed-during-read',
          'Darmoshark identity or profile changed while reading firmware.'
        );
      this.firmware = `${version[9]}.${version[8] >>> 4}.${version[8] & 15}`;
      return this.publish(snapshot);
    });
  }
  read(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      this.macroReadIssue = undefined;
      this.lightReadIssue = undefined;
      return this.publish(await this.snapshot());
    });
  }
  private switchProfile(profile: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.writeSetting({ setting: 'settingGroup', item: 'darmoshark-profile' }, consent, () => {
      if (this.readIssues.length)
        throw this.fail(
          'read-only',
          `This Darmoshark device is read-only: ${this.readIssues.map(issue => issue.reason).join('; ')}`,
          { keepSession: true, setting: 'settingGroup' }
        );
      if (!this.shown)
        throw this.fail('stale', 'Read Darmoshark settings before selecting a profile.', {
          keepSession: true,
          setting: 'settingGroup'
        });
      const shown = structuredClone(this.shown);
      const packet = encodeDarmosharkProfile(shown.variant, profile);
      return async () => {
        if (!this.shown || !sameDarmosharkSnapshot(shown, this.shown))
          throw this.fail(
            'stale',
            'Darmoshark settings changed since this profile was selected. Refresh before switching.',
            { keepSession: true }
          );
        const before = await this.snapshot();
        if (!sameDarmosharkSnapshot(shown, before))
          throw this.fail(
            'stale',
            'Darmoshark settings changed since they were displayed. Refresh before switching.',
            { keepSession: true }
          );
        if (before.profile === profile) return this.publish(before);
        await this.sending(async () => {
          await this.command(packet);
          await this.command(encodeDarmosharkSave());
        });
        this.macroReadIssue = undefined;
        this.lightReadIssue = undefined;
        const after = await this.verifying(() => this.snapshot());
        if (
          after.profile !== profile ||
          after.variant !== before.variant ||
          after.rateCount !== before.rateCount
        )
          throw this.fail(
            'readback-mismatch',
            'Darmoshark profile readback mismatch. Reconnect to inspect the selected profile.'
          );
        // A profile switch is a write, so its destination is re-decoded strictly at the
        // write boundary: a destination this build cannot read whole is not a confirmed
        // switch, and must not publish success. Reads elsewhere stay tolerant.
        decodeDarmosharkSettings(after, this.candidate);
        return this.publish(after);
      };
    });
  }
  private changeLight(
    target: WriteTarget,
    mode: number,
    consent?: { confirm: true },
    color?: { r: number; g: number; b: number }
  ): Promise<DeviceRuntimeState> {
    return this.writeSetting(target, consent, () => {
      if (this.readIssues.length)
        throw this.fail(
          'read-only',
          `This Darmoshark device is read-only: ${this.readIssues.map(issue => issue.reason).join('; ')}`,
          { keepSession: true, setting: target.setting }
        );
      if (
        !this.shown?.lightPages ||
        this.shown.variant !== 'dms_v2' ||
        !DARMOSHARK_LIGHT_PIDS.includes(this.candidate.productId)
      )
        throw this.fail('unavailable', 'Read the supported Darmoshark lighting mode before editing.', {
          keepSession: true,
          setting: target.setting
        });
      const shown = structuredClone(this.shown);
      let packet: Uint8Array, expected: DarmosharkLightPages;
      if (color) ({ packet, expected } = planDarmosharkLightColor(shown.lightPages!, mode, color));
      else {
        packet = encodeDarmosharkLightMode(mode);
        expected = expectedDarmosharkLightMode(shown.lightPages!, mode);
      }
      return async () => {
        if (
          !this.shown ||
          !sameDarmosharkSnapshot(shown, this.shown) ||
          !sameDarmosharkLights(shown.lightPages, this.shown.lightPages)
        )
          throw this.fail(
            'stale',
            'Darmoshark lighting changed since this edit was requested. Refresh before editing.',
            { keepSession: true }
          );
        const before = await this.snapshot();
        if (
          !sameDarmosharkSnapshot(shown, before) ||
          !sameDarmosharkLights(shown.lightPages, before.lightPages)
        )
          throw this.fail(
            'stale',
            'Darmoshark lighting changed since it was displayed. Refresh before editing.',
            { keepSession: true }
          );
        if (sameDarmosharkLights(before.lightPages, expected)) return this.publish(before);
        await this.sending(async () => {
          await this.command(packet);
          await this.command(encodeDarmosharkSave());
        });
        const after = await this.verifying(() => this.snapshot());
        if (!sameDarmosharkSnapshot(before, after))
          throw this.fail(
            'changed-during-read',
            'Darmoshark configuration changed during lighting readback.'
          );
        if (!sameDarmosharkLights(expected, after.lightPages))
          throw this.fail(
            'readback-mismatch',
            'Darmoshark lighting was sent but not independently confirmed. Refresh to inspect it; the write was not repeated.',
            { keepSession: true }
          );
        return this.publish(after);
      };
    });
  }
  private change(change: DarmosharkChange, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    // Record edits share this gate, before consent; profile and lighting paths check it separately.
    if (this.readIssues.length)
      return Promise.reject(
        this.fail(
          'read-only',
          `This Darmoshark device is read-only: ${this.readIssues.map(issue => issue.reason).join('; ')}`,
          { keepSession: true }
        )
      );
    return this.writeSetting(changeTarget(change), consent, () => {
      if (!this.shown)
        throw this.fail('stale', 'Read Darmoshark settings before editing.', { keepSession: true });
      const shown = structuredClone(this.shown),
        requested = structuredClone(change);
      planDarmosharkChange(shown, this.candidate, requested);
      return async () => {
        if (!this.shown || !sameDarmosharkSnapshot(shown, this.shown))
          throw this.fail(
            'stale',
            'Darmoshark settings changed since this edit was requested. Refresh before editing.',
            { keepSession: true }
          );
        if (requested.kind === 'macro-binding' && !sameDarmosharkMacros(shown.macros, this.shown.macros))
          throw this.fail(
            'stale',
            'Darmoshark macros changed since this edit was requested. Refresh before editing.',
            { keepSession: true }
          );
        const before = await this.snapshot();
        if (!sameDarmosharkSnapshot(shown, before))
          throw this.fail(
            'stale',
            'Darmoshark settings changed since they were displayed. Refresh before editing.',
            { keepSession: true }
          );
        if (requested.kind === 'macro-binding' && !sameDarmosharkMacros(shown.macros, before.macros))
          throw this.fail(
            'stale',
            'Darmoshark macro readback is unavailable or changed. Refresh before assigning a macro.',
            { keepSession: true }
          );
        let latest = before;
        for (const write of planDarmosharkChange(before, this.candidate, requested)) {
          await this.sending(async () => {
            await this.command(write.packet);
            await this.command(encodeDarmosharkSave());
          });
          const after = await this.verifying(() => this.snapshot());
          if (!sameDarmosharkSnapshot(write.expected, after))
            throw this.fail(
              'readback-mismatch',
              'Darmoshark readback mismatch. A partial change may have applied; reconnect to inspect settings.'
            );
          if (requested.kind === 'macro-binding' && !sameDarmosharkMacros(before.macros, after.macros))
            throw this.fail(
              'readback-mismatch',
              'The Darmoshark binding was sent, but its macro contents could not be confirmed unchanged. Refresh to inspect it; the write was not repeated.',
              { keepSession: true }
            );
          latest = after;
        }
        return this.publish(latest);
      };
    });
  }
  setDpi(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.change({ kind: 'dpi', value }, consent);
  }
  setDpiStage(stage: number, value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.change({ kind: 'dpi', stage, value }, consent);
  }
  setDpiTable(stages: { x: number; y: number }[], consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.change({ kind: 'table', stages }, consent);
  }
  setActiveDpiStage(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.change({ kind: 'stage', value }, consent);
  }
  setPollingRate(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.change({ kind: 'polling', value }, consent);
  }
  setLiftOffDistance(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.change({ kind: 'lod', value }, consent);
  }
  setAngleTuning(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.change({ kind: 'angle', value }, consent);
  }
  setMotionSync(value: boolean, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.change({ kind: 'motion', value }, consent);
  }
  setAngleSnapping(value: boolean, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.change({ kind: 'line', value }, consent);
  }
  setDebounce(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.change({ kind: 'debounce', value }, consent);
  }
  setSleepTimeout(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.change({ kind: 'sleep', value }, consent);
  }
  setDpiColor(
    stage: number,
    color: { r: number; g: number; b: number },
    consent?: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    return this.change({ kind: 'color', stage, color }, consent);
  }
  setSettingGroup(
    id: string,
    values: Record<string, number>,
    consent?: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    if (id === 'darmoshark-light-mode') {
      if (
        !values ||
        Object.getPrototypeOf(values) !== Object.prototype ||
        Object.keys(values).length !== 1 ||
        !Object.hasOwn(values, 'mode')
      )
        return Promise.reject(
          this.fail('invalid-value', 'Invalid Darmoshark lighting selection.', {
            keepSession: true,
            setting: 'settingGroup'
          })
        );
      return this.changeLight({ setting: 'settingGroup', item: id }, values.mode, consent);
    }
    const effect = DARMOSHARK_COLOR_EFFECTS.find(row => row.id === id);
    if (effect) {
      if (
        !values ||
        Object.getPrototypeOf(values) !== Object.prototype ||
        Object.keys(values).length !== 3 ||
        !['r', 'g', 'b'].every(key => Object.hasOwn(values, key))
      )
        return Promise.reject(
          this.fail('invalid-value', 'Invalid Darmoshark effect color selection.', {
            keepSession: true,
            setting: 'settingGroup'
          })
        );
      return this.changeLight({ setting: 'settingGroup', item: effect.id }, effect.mode, consent, {
        r: values.r,
        g: values.g,
        b: values.b
      });
    }
    if (id === 'darmoshark-profile') {
      if (
        !values ||
        Object.getPrototypeOf(values) !== Object.prototype ||
        Object.keys(values).length !== 1 ||
        !Object.hasOwn(values, 'profile') ||
        !Number.isInteger(values.profile) ||
        values.profile < 1 ||
        values.profile > 5
      )
        return Promise.reject(
          this.fail('invalid-value', 'Invalid Darmoshark profile selection.', {
            keepSession: true,
            setting: 'settingGroup'
          })
        );
      return this.switchProfile(values.profile - 1, consent);
    }
    return this.change({ kind: 'group', id, values }, consent);
  }
  setButtonAction(
    button: number,
    actionId: string,
    consent?: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    return this.change({ kind: 'button', button, actionId }, consent);
  }
  setKeyboardBinding(
    button: number,
    binding: DeviceKeyboardBinding,
    consent?: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    return this.change({ kind: 'keyboard', button, binding }, consent);
  }
  setMacroBinding(
    button: number,
    binding: DeviceMacroBinding,
    consent?: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    return this.change({ kind: 'macro-binding', button, binding }, consent);
  }
}
export function createDarmosharkSession(device: HidDevice, options: MouseSessionOptions = {}): MouseSession {
  const candidate = device && getDarmosharkCandidate(device.vendorId, device.productId),
    endpoint = requireTransport(device, ['output', 'input']);
  if (!candidate || !getDarmosharkTransport(device) || !endpoint)
    throw new DeviceError(
      'unsupported',
      'No supported Darmoshark wired configuration interface matches this device.'
    );
  return new Session(endpoint, candidate, options);
}
