import type { DeviceSettingGroup } from './settings-types';
import { aeroxCommand, aeroxReply, type AeroxConfig, type AeroxEdit } from './steelseries-aerox-codec';

export const AEROX3_REACTIVE_GROUP = 'steelseries-aerox3-reactive';
const FIELDS = ['enabled', 'randomColor', 'component1', 'component2', 'component3'] as const;

export function decodeAeroxReactive(reply: Uint8Array): Uint8Array<ArrayBuffer> {
  return aeroxReply(reply, 0xa6, 5);
}
function validReactive(bytes: Uint8Array): boolean {
  return bytes instanceof Uint8Array && bytes.length === 5 && bytes[0] <= 1 && bytes[1] <= 1;
}
export function aeroxReactiveGroup(bytes: Uint8Array): DeviceSettingGroup | null {
  if (!validReactive(bytes)) return null;
  return {
    id: AEROX3_REACTIVE_GROUP,
    section: 'lighting',
    label: { zh: 'Aerox 反应式灯效', en: 'Aerox reactive lighting' },
    description: {
      zh: '按键触发的颜色叠加，保留基础灯效模式。三个原生颜色分量的 RGB 对应尚未确认。随机模式保留固定颜色；新颜色用于后续触发。亮度为零时不可见。',
      en: 'Button-triggered color overlay; the base lighting mode is preserved. RGB channel order for the three native components is unverified. Random mode retains the fixed color. New colors apply to later triggers. Zero brightness hides the effect.'
    },
    fields: [
      {
        key: 'enabled',
        label: { zh: '自定义反应式灯效', en: 'Custom reactive lighting' },
        kind: 'boolean',
        current: bytes[0]
      },
      {
        key: 'randomColor',
        label: { zh: '随机颜色', en: 'Random color' },
        kind: 'boolean',
        current: bytes[1]
      },
      ...FIELDS.slice(2).map((key, index) => ({
        key,
        label: { zh: `原生颜色分量 ${index + 1}`, en: `Native color component ${index + 1}` },
        kind: 'number' as const,
        current: bytes[index + 2],
        min: 0,
        max: 255,
        step: 1
      }))
    ]
  };
}
export function encodeAeroxReactive(config: AeroxConfig, values: Record<string, number>): AeroxEdit {
  if (!validReactive(config.reactive)) throw new Error('Read valid Aerox reactive settings before editing.');
  if (
    !values ||
    Object.keys(values).length !== FIELDS.length ||
    !FIELDS.every(key => Object.hasOwn(values, key))
  )
    throw new Error('Aerox reactive lighting requires all five fields.');
  const fields = FIELDS.map(key => values[key]);
  if (fields.some((value, index) => !Number.isInteger(value) || value < 0 || value > (index < 2 ? 1 : 255)))
    throw new Error('Invalid Aerox reactive flag or native color component.');
  const reactive = Uint8Array.from(fields);
  // Command 26 does not change the unread default-mode flag.
  return { frame: aeroxCommand(0x26, ...reactive), expected: { ...structuredClone(config), reactive } };
}
