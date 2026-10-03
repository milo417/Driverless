import type { DeviceSettingGroup } from './settings-types';
import type { NapeSnapshot } from './nape-codec';
import {
  NAPE_BINDING_COMMAND,
  NAPE_BUTTON_IDS,
  encodeNapeEncoder,
  encodeNapeGestures,
  encodeNapeKey
} from './nape-bindings-codec';

const LABELS: Record<number, { zh: string; en: string }> = {
  0: { zh: '禁用', en: 'Disabled' },
  1: { zh: '透传', en: 'Pass through' },
  209: { zh: '左键', en: 'Left click' },
  210: { zh: '右键', en: 'Right click' },
  211: { zh: '中键', en: 'Middle click' },
  212: { zh: '后退', en: 'Back' },
  213: { zh: '前进', en: 'Forward' },
  214: { zh: '鼠标按键 6', en: 'Mouse button 6' },
  215: { zh: '鼠标按键 7', en: 'Mouse button 7' },
  216: { zh: '鼠标按键 8', en: 'Mouse button 8' },
  217: { zh: '向上滚动', en: 'Scroll up' },
  218: { zh: '向下滚动', en: 'Scroll down' },
  219: { zh: '向左滚动', en: 'Scroll left' },
  220: { zh: '向右滚动', en: 'Scroll right' }
};
const DIRECTIONS = ['up', 'down', 'left', 'right'] as const;
const DIRECTION_LABELS = [
  { zh: '上', en: 'Up' },
  { zh: '下', en: 'Down' },
  { zh: '左', en: 'Left' },
  { zh: '右', en: 'Right' }
];
const MOUSE_CODES = [0, 209, 210, 211, 212, 213, 214, 215, 216, 217, 218, 219, 220];

function field(
  key: string,
  current: number,
  label: { zh: string; en: string },
  passThrough = false,
  locked = false
): DeviceSettingGroup['fields'][number] {
  const options = locked ? [current] : [...MOUSE_CODES, ...(passThrough ? [1] : [])];
  if (!options.includes(current)) options.push(current);
  const optionLabels = Object.fromEntries(
    options.map(value => [
      value,
      LABELS[value] ?? {
        zh: `保留已存值 0x${value.toString(16).padStart(4, '0')}`,
        en: `Keep saved 0x${value.toString(16).padStart(4, '0')}`
      }
    ])
  );
  return { key, label, kind: 'number', current, options, optionLabels };
}

export function napeBindingGroups(snapshot: NapeSnapshot): DeviceSettingGroup[] {
  const groups: DeviceSettingGroup[] = [];
  const target = snapshot.currentLayer;
  const keys = snapshot.buttonKeymaps?.[target - 1];
  if (keys) {
    const leftCount = keys.slice(0, 6).filter(value => value === 209).length;
    NAPE_BUTTON_IDS.forEach((id, column) => {
      const locked = keys[column] === 209 && leftCount === 1;
      groups.push({
        id: `nape-button-${id}`,
        section: 'buttons',
        label: { zh: `按键 ${id}（第 ${target} 层）`, en: `Button ${id} (layer ${target})` },
        ...(locked
          ? {
              description: {
                zh: '保留本层最后一个已明确设置的左键。',
                en: 'Keep the last explicit left-click button in this layer.'
              }
            }
          : {}),
        fields: [
          field(
            'code',
            keys[column],
            { zh: `按键 ${id} 功能`, en: `Button ${id} action` },
            target > 1,
            locked
          )
        ]
      });
    });
  }
  snapshot.encoderKeymaps?.[target - 1]?.forEach((value, direction) => {
    const name = direction === 0 ? 'ccw' : 'cw';
    const label =
      direction === 0
        ? { zh: '旋钮逆时针', en: 'Knob counterclockwise' }
        : { zh: '旋钮顺时针', en: 'Knob clockwise' };
    groups.push({
      id: `nape-encoder-${name}`,
      section: 'buttons',
      label: { zh: `${label.zh}（第 ${target} 层）`, en: `${label.en} (layer ${target})` },
      fields: [field('code', value, label, target > 1)]
    });
  });
  if (snapshot.gestures)
    groups.push({
      id: 'nape-gestures',
      section: 'buttons',
      draftScope: 'device',
      label: { zh: '四向手势映射', en: 'Four-direction gesture mappings' },
      description: {
        zh: '保存全局手势动作；保留现有的手势触发方式。',
        en: 'Save global gesture actions without changing gesture activation.'
      },
      fields: DIRECTIONS.map((key, index) => field(key, snapshot.gestures![index], DIRECTION_LABELS[index]))
    });
  return groups;
}

export function napeBindingPlan(
  snapshot: NapeSnapshot,
  id: string,
  values: Record<string, number>
): {
  packet: Uint8Array<ArrayBuffer>;
  expected: NapeSnapshot;
  ack: { command: number; subcommand?: number; matches?: (data: Uint8Array) => boolean };
} {
  const group = napeBindingGroups(snapshot).find(candidate => candidate.id === id);
  if (
    !group ||
    !values ||
    typeof values !== 'object' ||
    Array.isArray(values) ||
    Object.keys(values).length !== group.fields.length ||
    !group.fields.every(
      item =>
        Object.hasOwn(values, item.key) &&
        Number.isInteger(values[item.key]) &&
        item.options!.includes(values[item.key])
    )
  ) {
    throw new Error('Unsupported Nape binding or unavailable saved mapping.');
  }
  const expected = structuredClone(snapshot);
  const layer = snapshot.currentLayer;
  const column = NAPE_BUTTON_IDS.findIndex(button => id === `nape-button-${button}`);
  if (column >= 0) {
    expected.buttonKeymaps![layer - 1][column] = values.code;
    return {
      packet: encodeNapeKey(layer, column, values.code),
      expected,
      ack: { command: NAPE_BINDING_COMMAND.keySet }
    };
  }
  if (id === 'nape-encoder-ccw' || id === 'nape-encoder-cw') {
    const direction = id === 'nape-encoder-ccw' ? 0 : 1;
    expected.encoderKeymaps![layer - 1][direction] = values.code;
    return {
      packet: encodeNapeEncoder(layer, direction, values.code),
      expected,
      ack: { command: NAPE_BINDING_COMMAND.encoderSet, matches: data => data[3] === direction }
    };
  }
  expected.gestures = DIRECTIONS.map(key => values[key]);
  return {
    packet: encodeNapeGestures(expected.gestures),
    expected,
    ack: { command: 0xa7, subcommand: NAPE_BINDING_COMMAND.gestureSet }
  };
}
