import type { DeviceSettingGroup } from './settings-types';
import { corsairPacket, corsairStageWrite, validCorsairDpi, type CorsairStage } from './corsair-codec';

// NIGHTSWORD 5.34.1 metadata declares three numbered stages, plus Sniper.
export const CORSAIR_NUMBERED_STAGES = [1, 2, 3] as const;
interface DpiSnapshot {
  mask: number;
  active: number;
  current: { x: number; y: number };
  stages: CorsairStage[];
}
export type CorsairDpiEdit =
  { kind: 'enabled'; flags: number[] } | { kind: 'axes'; slot: number; x: number; y: number };
const initialized = (stage: CorsairStage) => validCorsairDpi(stage.x) && validCorsairDpi(stage.y);

export function parseCorsairDpiEdit(id: string, values: Record<string, number>): CorsairDpiEdit | undefined {
  const axes = /^corsair-dpi-([1-3])-axes$/.exec(id);
  if (id !== 'corsair-dpi-enabled' && !axes) return undefined;
  const keys = axes ? ['x', 'y'] : ['stage1', 'stage2', 'stage3'];
  if (
    !values ||
    Object.getPrototypeOf(values) !== Object.prototype ||
    Reflect.ownKeys(values).length !== keys.length ||
    !keys.every(key => Object.hasOwn(values, key))
  )
    throw new Error('Provide the complete Corsair DPI setting.');
  const numbers = keys.map(key => values[key]);
  if (axes) {
    if (!numbers.every(validCorsairDpi))
      throw new Error('Corsair X and Y DPI must be integers from 100 to 18000.');
    return { kind: 'axes', slot: Number(axes[1]), x: numbers[0], y: numbers[1] };
  }
  if (!numbers.every(value => value === 0 || value === 1))
    throw new Error('Corsair stage enable flags must be 0 or 1.');
  return { kind: 'enabled', flags: numbers };
}

export function applyCorsairDpiEdit(snapshot: DpiSnapshot, edit: CorsairDpiEdit): Uint8Array<ArrayBuffer> {
  if (edit.kind === 'axes') {
    if (!(snapshot.mask & (1 << edit.slot)))
      throw new Error('Enable this Corsair stage before editing its axes.');
    const next = { ...snapshot.stages[edit.slot], x: edit.x, y: edit.y };
    snapshot.stages[edit.slot] = next;
    if (snapshot.active === edit.slot) snapshot.current = { x: next.x, y: next.y };
    return corsairStageWrite(edit.slot, next);
  }
  let mask = snapshot.mask & ~0x0e;
  for (const slot of CORSAIR_NUMBERED_STAGES) {
    if (!edit.flags[slot - 1]) continue;
    if (!initialized(snapshot.stages[slot]))
      throw new Error(
        'The Corsair stage has no valid stored DPI. Initialize it in iCUE before enabling it here.'
      );
    mask |= 1 << slot;
  }
  if (!(mask & 0x0e)) throw new Error('Keep at least one numbered Corsair stage enabled.');
  if (!(mask & (1 << snapshot.active)))
    throw new Error('Select a retained Corsair stage before disabling the current stage.');
  snapshot.mask = mask;
  return corsairPacket(true, 0x13, 5, [mask]);
}

export function corsairDpiSettingGroups(snapshot: DpiSnapshot): DeviceSettingGroup[] {
  const groups: DeviceSettingGroup[] = [
    {
      id: 'corsair-dpi-enabled',
      section: 'performance',
      label: { zh: 'DPI 档位启用表', en: 'Enabled DPI stages' },
      description: {
        zh: '完整应用普通档位 1 至 3 的启用状态。至少保留一档；关闭当前档位前请先切换。未初始化的档位需先在 iCUE 配置。Sniper 和其余槽位保持不变，仅作用于当前运行配置。',
        en: 'Apply the complete enable table for numbered stages 1 to 3. Keep at least one stage; switch before disabling the current stage. Initialize empty stages in iCUE first. Sniper and other slots are unchanged. Live configuration only.'
      },
      fields: CORSAIR_NUMBERED_STAGES.map(slot => ({
        key: `stage${slot}`,
        kind: 'boolean',
        label: { zh: `启用档位 ${slot}`, en: `Enable stage ${slot}` },
        current: Number(!!(snapshot.mask & (1 << slot))),
        options: snapshot.active === slot ? [1] : initialized(snapshot.stages[slot]) ? [0, 1] : [0]
      }))
    }
  ];
  for (const slot of CORSAIR_NUMBERED_STAGES) {
    if (!(snapshot.mask & (1 << slot))) continue;
    const stage = snapshot.stages[slot];
    groups.push({
      id: `corsair-dpi-${slot}-axes`,
      section: 'performance',
      label: { zh: `档位 ${slot} 独立 X/Y DPI`, en: `Stage ${slot} independent X/Y DPI` },
      description: {
        zh: 'X 与 Y 一起应用，保留该档指示灯颜色、Sniper 和其他档位。仅修改当前运行配置，不写入板载配置。',
        en: 'Apply X and Y together, preserving this stage color, Sniper and other stages. Live configuration only; onboard profiles are unchanged.'
      },
      fields: (['x', 'y'] as const).map(axis => ({
        key: axis,
        kind: 'number',
        label: { zh: `${axis.toUpperCase()} 轴 DPI`, en: `${axis.toUpperCase()} axis DPI` },
        current: stage[axis],
        min: 100,
        max: 18000,
        step: 1
      }))
    });
  }
  return groups;
}
