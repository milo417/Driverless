'use client';

import { useId } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { MouseCapabilities, MouseConfig } from '@/lib/mouse-config';
import {
  ChoiceField,
  NumberField,
  SettingRow,
  SettingSection,
  ToggleField,
  useControlText
} from './primitives';

export function DpiSettings({
  config,
  capabilities,
  onChange
}: {
  config: MouseConfig['dpi'];
  capabilities: MouseCapabilities['dpi'];
  onChange: (dpi: MouseConfig['dpi']) => void;
}) {
  const l = useControlText();
  const prefix = useId();
  const { min, max, step } = capabilities.range;
  function removeStage(index: number) {
    if (config.stages.length <= 1) return;
    const stages = config.stages.filter((_, stage) => stage !== index);
    const activeStage =
      config.activeStage > index ? config.activeStage - 1 : Math.min(config.activeStage, stages.length - 1);
    onChange({ stages, activeStage });
  }
  return (
    <SettingSection
      title="DPI"
      description={l(
        '设置指针灵敏度，选择当前档位。下面的范围与档位数量为演示参数。',
        'Set pointer sensitivity and choose the active stage. The ranges and stage count below are demo parameters.'
      )}
    >
      <fieldset className="mc-fieldset" disabled={capabilities.access !== 'editable'}>
        <div className="mc-dpi-heading">
          <span>{l('当前档位', 'Active stage')}</span>
          <span>
            {l(
              `范围 ${min.toLocaleString()}–${max.toLocaleString()} / 步进 ${step}`,
              `Range ${min.toLocaleString()}–${max.toLocaleString()} / Step ${step}`
            )}
          </span>
        </div>
        <div className="mc-dpi-stages" role="group" aria-label={l('DPI 档位', 'DPI stages')}>
          {config.stages.map((value, index) => (
            <div className={`mc-dpi-stage${config.activeStage === index ? ' is-active' : ''}`} key={index}>
              <label className="mc-stage-choice">
                <input
                  name={`${prefix}-stage`}
                  type="radio"
                  checked={config.activeStage === index}
                  onChange={() => onChange({ ...config, activeStage: index })}
                />
                <span>{l(`档位 ${index + 1}`, `Stage ${index + 1}`)}</span>
              </label>
              <NumberField
                label={l(`档位 ${index + 1} DPI`, `Stage ${index + 1} DPI`)}
                value={value}
                min={min}
                max={max}
                step={step}
                onChange={dpi =>
                  onChange({
                    ...config,
                    stages: config.stages.map((current, stage) => (stage === index ? dpi : current))
                  })
                }
              />
              <button
                className="mc-icon-button"
                type="button"
                onClick={() => removeStage(index)}
                disabled={config.stages.length <= 1}
                aria-label={l(`删除档位 ${index + 1}`, `Remove stage ${index + 1}`)}
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </div>
        <div className="mc-dpi-bottom">
          <button
            className="mc-button"
            type="button"
            disabled={config.stages.length >= capabilities.maxStages}
            onClick={() =>
              onChange({
                ...config,
                stages: [
                  ...config.stages,
                  Math.min(
                    max,
                    Math.max(
                      min,
                      Number.isFinite(config.stages[config.stages.length - 1])
                        ? config.stages[config.stages.length - 1]
                        : 800
                    )
                  )
                ]
              })
            }
          >
            <Plus size={16} />
            {l('添加档位', 'Add stage')}
          </button>
          <span className="mc-muted">
            {config.stages.length} / {capabilities.maxStages} {l('个档位', 'stages')}
          </span>
        </div>
      </fieldset>
    </SettingSection>
  );
}

export function SensorSettings({
  config,
  capabilities,
  onChange
}: {
  config: MouseConfig;
  capabilities: MouseCapabilities;
  onChange: (patch: Partial<MouseConfig>) => void;
}) {
  const l = useControlText();
  return (
    <SettingSection title={l('性能与传感器', 'Performance and sensor')}>
      <SettingRow
        title={l('回报率', 'Polling rate')}
        description={l(
          '每秒向电脑发送的数据次数。高回报率需要相应的鼠标、接收器与固件支持。',
          'Reports sent to the computer each second. Higher rates require a compatible mouse, receiver and firmware.'
        )}
      >
        <ChoiceField
          label={l('回报频率', 'Report frequency')}
          value={String(config.pollingRate)}
          options={capabilities.pollingRate.options.map(value => ({
            value: String(value),
            label: `${value.toLocaleString()} Hz`
          }))}
          onChange={value => onChange({ pollingRate: Number(value) })}
          disabled={capabilities.pollingRate.access !== 'editable'}
        />
      </SettingRow>
      <SettingRow
        title={l('抬升高度 / LOD', 'Lift-off distance / LOD')}
        description={l(
          '鼠标抬起后停止追踪的位置。高低档位不等于所有传感器都有相同的毫米数。',
          'When tracking stops as the mouse lifts. A level does not mean the same millimeters across sensors.'
        )}
      >
        <ChoiceField
          label={l('追踪停止高度', 'Tracking cutoff')}
          value={config.lod}
          options={capabilities.lod.options.map(value => ({
            value,
            label: value === 'low' ? l('低', 'Low') : value === 'medium' ? l('中', 'Medium') : l('高', 'High')
          }))}
          onChange={lod => onChange({ lod })}
          disabled={capabilities.lod.access !== 'editable'}
        />
      </SettingRow>
      <SettingRow
        title="Motion Sync"
        description={l(
          '协调传感器采样与数据上报。实际表现由固件实现决定。',
          'Coordinates sensor samples with reports. Behavior depends on firmware implementation.'
        )}
      >
        <ToggleField
          label={l('启用 Motion Sync', 'Enable Motion Sync')}
          checked={config.motionSync}
          onChange={motionSync => onChange({ motionSync })}
          disabled={capabilities.motionSync.access !== 'editable'}
        />
      </SettingRow>
      <SettingRow
        title={l('直线修正', 'Angle snapping')}
        description={l(
          '将接近直线的移动修正为直线。',
          'Adjusts nearly straight movement toward a straight line.'
        )}
      >
        <ToggleField
          label={l('启用直线修正', 'Enable angle snapping')}
          checked={config.angleSnapping}
          onChange={angleSnapping => onChange({ angleSnapping })}
          disabled={capabilities.angleSnapping.access !== 'editable'}
        />
      </SettingRow>
      <SettingRow
        title={l('按键去抖', 'Click debounce')}
        description={l(
          '过滤机械开关的信号抖动。实际范围取决于开关和固件，这里仅演示设置。',
          'Filters mechanical switch bounce. Real ranges depend on switches and firmware; this setting is a demo.'
        )}
      >
        <NumberField
          label={l('去抖时间', 'Debounce time')}
          value={config.debounceMs}
          {...capabilities.debounce.range}
          unit="ms"
          onChange={debounceMs => onChange({ debounceMs })}
          disabled={capabilities.debounce.access !== 'editable'}
        />
      </SettingRow>
    </SettingSection>
  );
}
