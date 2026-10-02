import type { DeviceRuntimeState } from './runtime';
import type { DeviceSettingGroup } from './settings-types';
import { endgameProfileDpiValues, type EndgameProfileCandidate } from './endgame-profile-candidates';
import type { EndgameProfileSnapshot } from './endgame-profile-codec';

const label = (zh: string, en: string) => ({ zh, en });
const definitions: [string, string, string, number][] = [
  ['left-click', '左键', 'Left click', 0],
  ['right-click', '右键', 'Right click', 1],
  ['middle-click', '中键', 'Middle click', 2],
  ['forward', '前进', 'Forward', 3],
  ['back', '后退', 'Back', 4],
  ['scroll-up', '向上滚动', 'Scroll up', 5],
  ['scroll-down', '向下滚动', 'Scroll down', 6],
  ['keyboard', '键盘组合键', 'Keyboard shortcut', 7],
  ['disabled', '禁用', 'Disabled', 8],
  ['dpi-cycle', '循环 DPI 档位', 'Cycle DPI stages', 9],
  ['dpi-up', '提高 DPI 档位', 'Next DPI stage', 10],
  ['dpi-down', '降低 DPI 档位', 'Previous DPI stage', 11],
  ['play-pause', '播放或暂停', 'Play or pause', 20],
  ['next-track', '下一首', 'Next track', 21],
  ['previous-track', '上一首', 'Previous track', 22],
  ['mute', '静音', 'Mute', 23],
  ['volume-up', '增大音量', 'Volume up', 24],
  ['volume-down', '降低音量', 'Volume down', 25],
  ['browser', '浏览器', 'Browser', 26],
  ['explorer', '文件管理器', 'File explorer', 27]
];
export const ENDGAME_PROFILE_KEYS = Array.from({ length: 41 }, (_, index) => {
  const usage = index + 4;
  const text =
    usage <= 29
      ? String.fromCharCode(65 + index)
      : usage <= 39
        ? String((usage - 29) % 10)
        : ['Enter', 'Escape', 'Backspace', 'Tab', 'Space'][usage - 40];
  return { usage, label: label(text, text) };
});
export function endgameProfileAction(id: string): number | undefined {
  return definitions.find(row => row[0] === id)?.[3];
}

export function endgameProfileState(
  snapshot: EndgameProfileSnapshot,
  candidate: EndgameProfileCandidate,
  firmware?: string
): DeviceRuntimeState {
  const { pages, stages, flags } = snapshot,
    base = pages[0];
  const values = endgameProfileDpiValues(candidate);
  const editable = stages.flatMap((stage, index) =>
    stage.recognized ? [{ stage: index + 1, value: stage.x }] : []
  );
  const stageAxes = Object.fromEntries(
    stages.map((stage, index) => [index + 1, stage.independent ? ('x' as const) : ('xy' as const)])
  );
  const active = stages[snapshot.activeStage];
  const selected = active?.recognized && active.enabled;
  const number = (
    key: string,
    zh: string,
    en: string,
    current: number
  ): DeviceSettingGroup['fields'][number] => ({
    key,
    label: label(zh, en),
    kind: 'number',
    current,
    min: 50,
    max: candidate.dpiMax,
    step: 50,
    options: values
  });
  const groups: DeviceSettingGroup[] = [];
  for (const [index, stage] of stages.entries()) {
    if (!stage.recognized) continue;
    const slot = index + 1;
    groups.push({
      id: `endgame-stage-${slot}-axes`,
      label: label(`档位 ${slot} 的 X/Y DPI`, `Stage ${slot} X/Y DPI`),
      section: 'performance',
      description: label(
        '不同的 X/Y 值会启用独立轴；启用状态和其他档位保持不变。',
        'Different X/Y values enable independent axes. Enabled slots and other stages stay unchanged.'
      ),
      fields: [number('x', 'X 轴 DPI', 'X-axis DPI', stage.x), number('y', 'Y 轴 DPI', 'Y-axis DPI', stage.y)]
    });
    const canDisable =
      index !== snapshot.activeStage && stages.some((item, i) => i !== index && item.enabled);
    const canSplit = stage.storedY >= 50 && stage.storedY <= candidate.dpiMax;
    groups.push({
      id: `endgame-stage-${slot}-mode`,
      label: label(`档位 ${slot} 的模式`, `Stage ${slot} mode`),
      section: 'performance',
      description: label(
        '切换轴模式会保留已存的 Y 值。停用当前档位前，请先选择其他档位。',
        'Axis mode changes preserve the stored Y value. Select another stage before disabling the active stage.'
      ),
      fields: [
        {
          key: 'enabled',
          label: label('启用档位', 'Enable stage'),
          kind: 'boolean',
          current: Number(stage.enabled),
          options: canDisable ? [0, 1] : [1]
        },
        {
          key: 'independent',
          label: label('独立 X/Y', 'Independent X/Y'),
          kind: 'boolean',
          current: Number(stage.independent),
          options: canSplit ? [0, 1] : [0]
        }
      ]
    });
  }
  for (const [id, zh, en, mask] of [
    ['motion-smooth', 'Motion Sync 平滑模式', 'Motion Sync Smooth', 32],
    ['ripple', '波纹控制', 'Ripple control', 64],
    ['slam', '抬起撞击点击过滤', 'Slam click filter', 32768]
  ] as const)
    groups.push({
      id: `endgame-${id}`,
      label: label(zh, en),
      section: 'performance',
      fields: [
        {
          key: 'enabled',
          label: label('启用', 'Enabled'),
          kind: 'boolean',
          current: Number(!!(flags & mask))
        }
      ]
    });
  const rgb = pages[6];
  if (candidate.rgb && [0, 1, 2, 4].includes(rgb[4]) && rgb[8] <= 100 && rgb[9] <= 100) {
    groups.push({
      id: 'endgame-rgb',
      label: label('外壳灯效', 'Case lighting'),
      section: 'lighting',
      color: { r: 'r', g: 'g', b: 'b' },
      fields: [
        {
          key: 'enabled',
          label: label('启用灯光', 'Enable lighting'),
          kind: 'boolean',
          current: Number(!!(flags & 4096))
        },
        {
          key: 'mode',
          label: label('效果', 'Effect'),
          kind: 'number',
          current: rgb[4],
          options: [0, 1, 2, 4],
          optionLabels: {
            0: label('关闭', 'Off'),
            1: label('常亮', 'Static'),
            2: label('呼吸', 'Breathing'),
            4: label('循环', 'Cycle')
          }
        },
        ...(['r', 'g', 'b'] as const).map((key, index) => ({
          key,
          label: label(key.toUpperCase(), key.toUpperCase()),
          kind: 'number' as const,
          current: rgb[5 + index],
          min: 0,
          max: 255,
          step: 1
        })),
        {
          key: 'brightness',
          label: label('亮度', 'Brightness'),
          kind: 'number',
          current: rgb[8],
          min: 0,
          max: 100,
          step: 1
        },
        {
          key: 'speed',
          label: label('速度', 'Speed'),
          kind: 'number',
          current: 100 - rgb[9],
          min: 0,
          max: 100,
          step: 1
        }
      ]
    });
  }
  const keys = new DataView(pages[1].buffer, pages[1].byteOffset, pages[1].byteLength);
  const actions = definitions.map(([id, zh, en]) => ({ id, label: label(zh, en) }));
  const buttons = Array.from({ length: 5 }, (_, i) => {
    const index = i + 2,
      action = base[39 + index],
      word = keys.getUint16(4 + index * 2, true);
    const keyboard =
      action === 7 && word >> 8 === 7 && ENDGAME_PROFILE_KEYS.some(key => key.usage === (word & 255));
    const current =
      action === 7 && !keyboard
        ? `raw-${action}-${word}`
        : (definitions.find(row => row[3] === action)?.[0] ?? `raw-${action}`);
    return {
      id: index + 1,
      label: [
        label('中键', 'Middle'),
        label('前进键', 'Forward'),
        label('后退键', 'Back'),
        label('滚轮向上', 'Wheel up'),
        label('滚轮向下', 'Wheel down')
      ][i],
      current,
      options: actions.map(action => action.id),
      ...(keyboard ? { keyboard: { usage: word & 255, modifiers: pages[1][18 + index] } } : {})
    };
  });
  return {
    adapterId: 'endgame-profile-config',
    model: candidate.model,
    connection: 'wired',
    protocolVersion: 'Endgame profile pages 51/52',
    hardwareVerified: false,
    writeMode: 'experimental-device',
    settingsTarget: `endgame:${candidate.productId}:${snapshot.profile}`,
    ...(editable.length
      ? {
          dpiStageControls: {
            min: 50,
            max: candidate.dpiMax,
            step: 50,
            values,
            stages: editable,
            axes: 'x',
            stageAxes
          }
        }
      : {}),
    ...(selected
      ? {
          dpi: {
            current: active.x,
            min: 50,
            max: candidate.dpiMax,
            step: 50,
            values,
            axes: active.independent ? 'x' : 'xy'
          },
          activeDpiStage: {
            current: snapshot.activeStage + 1,
            options: stages.flatMap((stage, index) => (stage.recognized && stage.enabled ? [index + 1] : []))
          }
        }
      : {}),
    ...(snapshot.polling
      ? { pollingRate: { ...snapshot.polling, options: [...snapshot.polling.options] } }
      : {}),
    ...(snapshot.lod === undefined ? {} : { liftOffDistance: { current: snapshot.lod, options: [1, 2] } }),
    angleSnapping: { current: !!(flags & 8) },
    settingGroups: groups,
    dpiColors: {
      colors: stages.map((_, index) => ({ r: base[27 + index], g: base[31 + index], b: base[35 + index] }))
    },
    buttonActions: {
      actions,
      keyboard: { actionId: 'keyboard', usages: ENDGAME_PROFILE_KEYS, modifierMask: 255 },
      buttons
    },
    telemetry: {
      ...(firmware ? { firmware } : {}),
      activeProfile: snapshot.profile + 1,
      activeStage: snapshot.activeStage + 1,
      dpiStages: stages.map(({ x, y }) => ({ x, y })),
      ...(active ? { dpiX: active.x, dpiY: active.y } : {}),
      buttonAssignments: Array.from({ length: 7 }, (_, index) => ({
        id: index + 1,
        type: base[39 + index],
        data: [pages[1][4 + index * 2], pages[1][5 + index * 2], pages[1][18 + index]]
      }))
    },
    featureIssues: stages.every(stage => stage.recognized)
      ? []
      : [
          {
            feature: 'dpi',
            kind: 'limitation',
            message: 'Some stored DPI slots have an unrecognized encoding.',
            label: label(
              '部分档位的原始编码尚未确认，其他配置仍可编辑。',
              'Some stored DPI encodings are unrecognized; other settings remain editable.'
            )
          }
        ]
  };
}
