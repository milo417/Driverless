import type { DeviceRuntimeState, RuntimeAdapterMatch } from './runtime';
import type { DeviceSettingGroup } from './settings-types';
import { SCYROX_SLEEP_CODES, scyroxLod, type ScyroxModel } from './scyrox-candidates';
import {
  SCYROX_ADDRESS as A,
  scyroxScalar,
  scyroxAngleTune,
  scyroxStageCountOptions,
  scyroxDpiColor,
  scyroxDpiEffect,
  scyroxDpiValues,
  type ScyroxSnapshot
} from './scyrox-codec';
import {
  SCYROX_BUTTON_ACTIONS,
  SCYROX_MEDIA_ACTIONS,
  SCYROX_KEYBOARD_USAGES,
  SCYROX_KEYBOARD_MODIFIERS,
  scyroxButtonRecord,
  scyroxButtonCurrent,
  scyroxButtonKeepsLeft
} from './scyrox-button-codec';
import { scyroxMacroBinding, scyroxMacroCapabilities } from './scyrox-macro-codec';

export interface ScyroxStateContext {
  model: ScyroxModel;
  match: Pick<RuntimeAdapterMatch, 'adapterId' | 'connection'>;
  mid: number;
  maxRate: number;
  information?: { batteryPercent?: number; charging?: boolean; firmware?: string };
  informationIssues?: NonNullable<DeviceRuntimeState['featureIssues']>;
}
/** Pure capability projection, shared by the session and the local simulation. */
export function scyroxRuntimeState(
  snapshot: ScyroxSnapshot,
  context: ScyroxStateContext
): DeviceRuntimeState {
  const { model, match, mid, maxRate, information, informationIssues = [] } = context,
    scalar = (address: number) => scyroxScalar(snapshot, address),
    stages = snapshot.stages;
  const lod = scyroxLod(model),
    lodValue = lod.find(([, code]) => code === scalar(A.lod))?.[0];
  const debounce = scalar(A.debounce),
    motion = scalar(A.motion),
    angle = scalar(A.angle),
    sleep = scalar(A.sleep),
    groups: DeviceSettingGroup[] = [];
  const booleanGroup = (id: string, zh: string, en: string, address: number, available = true) => {
    const current = scalar(address);
    if (available && current !== undefined && [0, 1].includes(current))
      groups.push({
        id,
        label: { zh, en },
        section: 'performance',
        fields: [
          {
            key: 'enabled',
            label: { zh: '启用', en: 'Enabled' },
            kind: 'boolean',
            current,
            options: [0, 1]
          }
        ]
      });
  };
  booleanGroup('rippleControl', '波纹修正', 'Ripple control', A.ripple);
  booleanGroup('competitiveMode', '竞技模式', 'Competitive mode', A.competitive);
  booleanGroup('scanning20k', '20K 扫描', '20K scanning', A.scanning20k, scalar(A.competitive) === 1);
  const sensorMode = scalar(A.sensorMode);
  if (
    match.connection === 'receiver' &&
    snapshot.rate !== null &&
    snapshot.rate < 2000 &&
    scalar(A.fps20k) === 0 &&
    sensorMode !== undefined &&
    [0, 1].includes(sensorMode)
  )
    groups.push({
      id: 'sensorMode',
      label: { zh: '传感器模式', en: 'Sensor mode' },
      section: 'performance',
      fields: [
        {
          key: 'mode',
          label: { zh: '模式', en: 'Mode' },
          kind: 'number',
          current: sensorMode,
          options: [0, 1],
          optionLabels: { 0: { zh: '普通', en: 'LP' }, 1: { zh: '高性能', en: 'HP' } }
        }
      ]
    });
  const tuning = scyroxAngleTune(snapshot),
    counts = scyroxStageCountOptions(snapshot, model);
  if (tuning)
    groups.push({
      id: 'angleTune',
      label: { zh: '角度调整', en: 'Angle adjustment' },
      section: 'performance',
      description: tuning.enabled
        ? {
            zh: '调整当前已启用的角度，保存后独立回读确认。',
            en: 'Adjust the enabled angle and verify it with independent readback.'
          }
        : {
            zh: '显示已存储角度。保存一个不同的角度会先启用角度调整，再保存新值。',
            en: 'Shows the stored angle. Saving a different angle enables adjustment before storing the new value.'
          },
      fields: [
        {
          key: 'degrees',
          label: { zh: '角度（°）', en: 'Angle (°)' },
          kind: 'number',
          current: tuning.degrees,
          min: -30,
          max: 30,
          step: 1,
          options: Array.from({ length: 61 }, (_, index) => index - 30)
        }
      ]
    });
  if (snapshot.stagesUsable && counts.includes(snapshot.count))
    groups.push({
      id: 'stageCount',
      label: { zh: '启用的 DPI 档数', en: 'Enabled DPI stages' },
      section: 'performance',
      description: {
        zh: '只启用已读取且有效的存储档位。减少档数前，请先选择要保留的活动档位；其他档位内容保持不变。',
        en: 'Enable only valid stored stages. Select a retained active stage before reducing the count; other stored values stay unchanged.'
      },
      fields: [
        {
          key: 'count',
          label: { zh: '档数', en: 'Stage count' },
          kind: 'number',
          current: snapshot.count,
          min: 1,
          max: 5,
          step: 1,
          options: counts
        }
      ]
    });
  for (let stage = 1; stage <= 5; stage++) {
    const color = scyroxDpiColor(snapshot, stage);
    if (color)
      groups.push({
        id: `dpiColor:${stage}`,
        label: { zh: `DPI 档位 ${stage} 颜色`, en: `DPI stage ${stage} color` },
        section: 'lighting',
        color: { r: 'r', g: 'g', b: 'b' },
        description: {
          zh: '修改已保存的档位颜色，不启用档位或切换灯效。',
          en: 'Save the stage color without enabling a stage or changing the lighting mode.'
        },
        fields: (['r', 'g', 'b'] as const).map(key => ({
          key,
          label: { zh: key.toUpperCase(), en: key.toUpperCase() },
          kind: 'number',
          current: color[key],
          min: 0,
          max: 255,
          step: 1
        }))
      });
  }
  const effect = scyroxDpiEffect(snapshot);
  if (effect.mode !== undefined)
    groups.push({
      id: 'dpiEffectMode',
      label: { zh: 'DPI 指示灯模式', en: 'DPI indicator mode' },
      section: 'lighting',
      description: {
        zh: '关闭保留已存模式；启用时先保存模式，再开启指示灯。',
        en: 'Off retains the stored mode. Enabling stores the mode before turning on the indicator.'
      },
      fields: [
        {
          key: 'mode',
          label: { zh: '灯效模式', en: 'Effect mode' },
          kind: 'number',
          current: effect.mode,
          options: [0, 1, 2],
          optionLabels: {
            0: { zh: '关闭', en: 'Off' },
            1: { zh: '常亮', en: 'Steady' },
            2: { zh: '呼吸', en: 'Breathing' }
          }
        }
      ]
    });
  if (effect.brightness !== undefined)
    groups.push({
      id: 'dpiEffectBrightness',
      label: { zh: 'DPI 指示灯亮度', en: 'DPI indicator brightness' },
      section: 'lighting',
      description: {
        zh: '修改存储亮度档位，不改变灯效或开启状态。',
        en: 'Edit the stored brightness level without changing the mode or enabling the light.'
      },
      fields: [
        {
          key: 'level',
          label: { zh: '亮度档位', en: 'Brightness level' },
          kind: 'number',
          current: effect.brightness,
          options: Array.from({ length: 10 }, (_, index) => index + 1)
        }
      ]
    });
  if (effect.speed !== undefined)
    groups.push({
      id: 'dpiEffectSpeed',
      label: { zh: 'DPI 指示灯速度', en: 'DPI indicator speed' },
      section: 'lighting',
      description: {
        zh: '保存原厂滑块的速度档位，不改变灯效或开启状态。',
        en: 'Save a native slider speed level without changing the mode or enabling the light.'
      },
      fields: [
        {
          key: 'level',
          label: { zh: '速度档位', en: 'Speed level' },
          kind: 'number',
          current: effect.speed,
          options: [1, 2, 3, 4, 5]
        }
      ]
    });
  const values = model.sensor === '3955' ? scyroxDpiValues(model) : undefined;
  const readIssues: NonNullable<DeviceRuntimeState['featureIssues']> = snapshot.issues.map(issue => ({
    feature: issue.field === 'polling-rate' ? ('polling-rate' as const) : ('dpi' as const),
    kind: 'limitation' as const,
    label:
      issue.field === 'polling-rate'
        ? { zh: '回报率暂不可读', en: 'Polling rate unreadable' }
        : { zh: 'DPI 档位暂不可读', en: 'DPI stages unreadable' },
    message: `Scyrox ${issue.field}${issue.stage === undefined ? '' : ` (stage ${issue.stage})`}: ${issue.reason}`
  }));
  const state: DeviceRuntimeState = {
    adapterId: match.adapterId,
    model: model.sensor === '3950' ? model.model : `${model.model} (MID ${mid})`,
    connection: match.connection,
    protocolVersion: `Scyrox EEPROM report 8 / PAW${model.sensor}`,
    settingsTarget: `CID 62 / MID ${mid} / ${snapshot.profile === null ? 'fixed profile' : `profile ${snapshot.profile}`}`,
    hardwareVerified: false,
    // Every write re-decodes the whole snapshot strictly, so one undecoded field stops all of them.
    writeMode: snapshot.issues.length ? 'read-only' : 'experimental-device',
    // Withheld whole rather than shortened: a partial list would read as if a later
    // stage's value belonged to an earlier stage number.
    ...(snapshot.stagesUsable
      ? {
          dpi: {
            current: stages[snapshot.active].x,
            min: model.sensor === '3950' ? 50 : 1,
            max: model.maxDpi,
            step: model.sensor === '3950' ? 50 : 1,
            axes: 'xy',
            editableStages: stages.map((_, i) => i + 1),
            ...(values ? { values } : {})
          },
          activeDpiStage: { current: snapshot.active + 1, options: stages.map((_, i) => i + 1) }
        }
      : {}),
    ...(snapshot.rate === null
      ? {}
      : {
          pollingRate: {
            current: snapshot.rate,
            options: [125, 250, 500, 1000, 2000, 4000, 8000].filter(value => value <= maxRate)
          }
        }),
    ...(lodValue !== undefined
      ? { liftOffDistance: { current: lodValue, options: lod.map(([mm]) => mm) } }
      : {}),
    ...(debounce !== undefined && debounce <= model.maxDebounce
      ? { debounce: { current: debounce, min: 0, max: model.maxDebounce, step: 1 } }
      : {}),
    ...(motion !== undefined && [0, 1].includes(motion) ? { motionSync: { current: motion === 1 } } : {}),
    ...(angle !== undefined && [0, 1].includes(angle) ? { angleSnapping: { current: angle === 1 } } : {}),
    ...(sleep !== undefined && sleep === scalar(A.performance) && SCYROX_SLEEP_CODES.includes(sleep)
      ? {
          sleepTimeout: {
            current: sleep / 6,
            min: 1 / 6,
            max: 30,
            step: 1 / 6,
            values: SCYROX_SLEEP_CODES.map(code => code / 6)
          }
        }
      : {}),
    ...(groups.length ? { settingGroups: groups } : {}),
    ...(readIssues.length || informationIssues.length
      ? { featureIssues: [...structuredClone(informationIssues), ...readIssues] }
      : {}),
    telemetry: {
      ...information,
      ...(snapshot.stagesUsable
        ? {
            dpiX: stages[snapshot.active].x,
            dpiY: stages[snapshot.active].y,
            dpiStages: stages,
            activeStage: snapshot.active + 1
          }
        : {}),
      ...(snapshot.rate === null ? {} : { pollingRateHz: snapshot.rate }),
      ...(snapshot.profile === null ? {} : { activeProfile: snapshot.profile }),
      ...(sleep === undefined ? {} : { sleepTimeoutSeconds: sleep * 10 })
    }
  };
  state.buttonActions = {
    actions: [
      ...SCYROX_BUTTON_ACTIONS.map(({ id, label, category }) => ({ id, label: { ...label }, category })),
      ...SCYROX_MEDIA_ACTIONS.map(({ id, label, category }) => ({ id, label: { ...label }, category })),
      {
        id: 'keyboard.combo',
        label: { zh: '键盘按键 / 组合键', en: 'Keyboard key / shortcut' },
        category: 'keyboard'
      },
      { id: 'macro.binding', label: { zh: '宏', en: 'Macro' }, category: 'macro' }
    ],
    keyboard: {
      actionId: 'keyboard.combo',
      usages: structuredClone([...SCYROX_KEYBOARD_USAGES]),
      modifierMask: 15,
      modifierOptions: [...SCYROX_KEYBOARD_MODIFIERS]
    },
    macro: { actionId: 'macro.binding', modes: ['repeat', 'hold', 'toggle'] },
    buttons: Array.from({ length: 6 }, (_, index) => {
      const id = index + 1,
        record = scyroxButtonRecord(snapshot.config, id)!,
        current = scyroxButtonCurrent(snapshot.config, snapshot.shortcuts, id);
      const options = record.valid
        ? SCYROX_BUTTON_ACTIONS.filter(action =>
            scyroxButtonKeepsLeft(snapshot.config, id, action.type, action.value)
          ).map(action => action.id)
        : [];
      if (record.valid && scyroxButtonKeepsLeft(snapshot.config, id, 5, 0))
        options.push(...SCYROX_MEDIA_ACTIONS.map(row => row.id), 'keyboard.combo', 'macro.binding');
      const macro = scyroxMacroBinding(snapshot.config, id);
      return {
        id,
        ...current,
        ...(macro ? { current: 'macro.binding', macro } : {}),
        options,
        macroSlots: [id]
      };
    })
  };
  state.macros = scyroxMacroCapabilities(snapshot.macros, snapshot.config);
  state.telemetry!.buttonAssignments = Array.from({ length: 6 }, (_, index) => {
    const row = scyroxButtonRecord(snapshot.config, index + 1)!;
    return { id: index + 1, type: row.type, data: Array.from(row.raw.slice(1, 3)) };
  });
  return state;
}
