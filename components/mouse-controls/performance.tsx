"use client";

import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { DpiStagePicker } from './dpi-stage-picker';
import type { MouseCapabilities, MouseConfig } from '@/lib/mouse-config';
import { ChoiceButtons, NumberField, SettingRow, SettingSection, ToggleField, useControlText } from './primitives';

export function DpiSettings({ config, capabilities, onChange }: { config: MouseConfig['dpi']; capabilities: MouseCapabilities['dpi']; onChange: (dpi: MouseConfig['dpi']) => void }) {
  const l = useControlText();
  const { min, max, step } = capabilities.range;
  const [draft, setDraft] = useState<{ stage: number; raw: string }>();
  const selected = config.activeStage;
  const raw = draft?.stage === selected ? draft.raw : String(config.stages[selected]);
  const value = Number(raw);
  const editable = capabilities.access === 'editable';
  const valid = !!raw.trim() && Number.isFinite(value) && value >= min && value <= max && (value - min) % step === 0;
  return <SettingSection title="DPI" aside={`${min.toLocaleString()}–${max.toLocaleString()}`}>
    <div className="mc-dpi-workspace">
      <DpiStagePicker stages={config.stages.map((x, index) => ({ stage: index + 1, x }))} selected={selected + 1} active={selected + 1} disabled={!editable} onSelect={stage => { setDraft(undefined); onChange({ ...config, activeStage: stage - 1 }); }}/>
      <div className="mc-dpi-editor"><NumberField label={l('X / Y 轴', 'X / Y axes')} value={raw.trim() ? value : NaN} min={min} max={max} step={step} disabled={!editable} onChange={value => setDraft({ stage: selected, raw: Number.isFinite(value) ? String(value) : '' })}/>
        <div className="mc-dpi-editor-actions"><button type="button" className="mc-button mc-button-primary" disabled={!editable || !valid || value === config.stages[selected]} onClick={() => { onChange({ ...config, stages: config.stages.map((current, index) => index === selected ? value : current) }); setDraft(undefined); }}>{l('保存', 'Save')}</button></div>
      </div>
    </div>
    <div className="mc-stage-tools"><button className="mc-button" type="button" disabled={!editable || config.stages.length >= capabilities.maxStages} onClick={() => onChange({ ...config, stages: [...config.stages, config.stages.at(-1) ?? 800] })}><Plus size={14}/>{l('添加档位', 'Add stage')}</button>
      <button className="mc-button" type="button" disabled={!editable || config.stages.length <= 1 || selected === config.stages.length - 1} onClick={() => onChange({ ...config, stages: config.stages.slice(0, -1) })}><Trash2 size={14}/>{l('删除末档', 'Remove last')}</button><span>{config.stages.length} / {capabilities.maxStages}</span>
    </div>
  </SettingSection>;
}

export function SensorSettings({ config, capabilities, onChange }: { config: MouseConfig; capabilities: MouseCapabilities; onChange: (patch: Partial<MouseConfig>) => void }) {
  const l = useControlText();
  return <div className="mc-sensor-grid">
    <SettingRow title={l('回报率', 'Polling rate')} description={l('每秒向电脑发送的数据次数。高回报率需要相应的鼠标、接收器与固件支持。', 'Reports sent to the computer each second. Higher rates require a compatible mouse, receiver and firmware.')}><ChoiceButtons label={l('回报率', 'Polling rate')} value={String(config.pollingRate)} options={capabilities.pollingRate.options.map(value => ({ value: String(value), label: `${value.toLocaleString()} Hz` }))} onChange={value => onChange({ pollingRate: Number(value) })} disabled={capabilities.pollingRate.access !== 'editable'}/></SettingRow>
    <SettingRow title={l('抬升高度 / LOD', 'Lift-off distance / LOD')} description={l('鼠标抬起后停止追踪的位置。高低档位不等于所有传感器都有相同的毫米数。', 'When tracking stops as the mouse lifts. A level does not mean the same millimeters across sensors.')}><ChoiceButtons label={l('LOD', 'LOD')} value={config.lod} options={capabilities.lod.options.map(value => ({ value, label: value === 'low' ? l('低', 'Low') : value === 'medium' ? l('中', 'Medium') : l('高', 'High') }))} onChange={lod => onChange({ lod })} disabled={capabilities.lod.access !== 'editable'}/></SettingRow>
    <SettingRow title="Motion Sync" description={l('协调传感器采样与数据上报。实际表现由固件实现决定。', 'Coordinates sensor samples with reports. Behavior depends on firmware implementation.')}><ToggleField compact label={l('启用 Motion Sync', 'Enable Motion Sync')} checked={config.motionSync} onChange={motionSync => onChange({ motionSync })} disabled={capabilities.motionSync.access !== 'editable'}/></SettingRow>
    <SettingRow title={l('直线修正', 'Angle snapping')} description={l('将接近直线的移动修正为直线。', 'Adjusts nearly straight movement toward a straight line.')}><ToggleField compact label={l('启用直线修正', 'Enable angle snapping')} checked={config.angleSnapping} onChange={angleSnapping => onChange({ angleSnapping })} disabled={capabilities.angleSnapping.access !== 'editable'}/></SettingRow>
    <SettingRow title={l('按键去抖', 'Click debounce')} description={l('过滤机械开关的信号抖动。实际范围取决于开关和固件，这里仅演示设置。', 'Filters mechanical switch bounce. Real ranges depend on switches and firmware; this setting is a demo.')}><NumberField label={l('去抖时间', 'Debounce time')} value={config.debounceMs} {...capabilities.debounce.range} unit="ms" onChange={debounceMs => onChange({ debounceMs })} disabled={capabilities.debounce.access !== 'editable'}/></SettingRow>
  </div>;
}
