'use client';

import { useId } from 'react';
import type { LightingMode, MouseCapabilities, MouseConfig } from '@/lib/mouse-config';
import {
  ChoiceField,
  NumberField,
  RangeField,
  SettingRow,
  SettingSection,
  useControlText
} from './primitives';

export function LightingSettings({
  config,
  capabilities,
  onChange
}: {
  config: MouseConfig['lighting'];
  capabilities: MouseCapabilities['lighting'];
  onChange: (lighting: MouseConfig['lighting']) => void;
}) {
  const l = useControlText();
  const id = useId();
  const names: Record<LightingMode, string> = {
    off: l('关闭', 'Off'),
    static: l('常亮', 'Static'),
    breathing: l('呼吸', 'Breathing'),
    spectrum: l('色彩循环', 'Color cycle')
  };
  const disabled = capabilities.access !== 'editable';
  const hasColor = config.mode === 'static' || config.mode === 'breathing';
  const validColor = /^#[0-9a-f]{6}$/i.test(config.color);
  const hasSpeed = config.mode === 'breathing' || config.mode === 'spectrum';
  return (
    <SettingSection
      title={l('灯光', 'Lighting')}
      description={l(
        '演示可编程 RGB 灯区。设备状态灯、接收器灯与鼠标 RGB 灯区需要分别适配。',
        'Demo of a programmable RGB zone. Device indicators, receiver LEDs and mouse RGB zones need separate support.'
      )}
    >
      <SettingRow title={l('灯光效果', 'Lighting effect')}>
        <ChoiceField
          label={l('效果', 'Effect')}
          value={config.mode}
          options={capabilities.modes.map(value => ({ value, label: names[value] }))}
          onChange={mode => onChange({ ...config, mode })}
          disabled={disabled}
        />
      </SettingRow>
      <SettingRow
        title={l('颜色', 'Color')}
        description={l('常亮与呼吸效果使用单色。', 'Static and breathing effects use a single color.')}
      >
        <div className="mc-color-fields">
          <div className="mc-field">
            <label htmlFor={`${id}-color`}>{l('选择颜色', 'Pick color')}</label>
            <input
              type="color"
              id={`${id}-color`}
              value={validColor ? config.color : '#000000'}
              onChange={event => onChange({ ...config, color: event.target.value })}
              disabled={disabled || !hasColor}
            />
          </div>
          <div className="mc-field">
            <label htmlFor={`${id}-hex`}>{l('十六进制', 'Hex value')}</label>
            <input
              id={`${id}-hex`}
              value={config.color}
              maxLength={7}
              spellCheck={false}
              autoComplete="off"
              onChange={event => onChange({ ...config, color: event.target.value })}
              aria-invalid={!validColor || undefined}
              disabled={disabled || (!hasColor && validColor)}
            />
          </div>
        </div>
      </SettingRow>
      <SettingRow title={l('亮度', 'Brightness')}>
        <RangeField
          label={l('灯区亮度', 'Zone brightness')}
          value={config.brightness}
          {...capabilities.brightnessRange}
          unit="%"
          onChange={brightness => onChange({ ...config, brightness })}
          disabled={disabled || config.mode === 'off'}
        />
      </SettingRow>
      <SettingRow title={l('效果速度', 'Effect speed')}>
        <RangeField
          label={l('速度档位', 'Speed level')}
          value={config.speed}
          {...capabilities.speedRange}
          onChange={speed => onChange({ ...config, speed })}
          disabled={disabled || !hasSpeed}
        />
      </SettingRow>
    </SettingSection>
  );
}

export function PowerSettings({
  config,
  capabilities,
  onChange
}: {
  config: MouseConfig['power'];
  capabilities: MouseCapabilities['power'];
  onChange: (power: MouseConfig['power']) => void;
}) {
  const l = useControlText();
  return (
    <SettingSection
      title={l('电源管理', 'Power management')}
      description={l(
        '休眠时间和低电量阈值是演示参数。实际可调选项由设备固件决定。',
        'Sleep time and the low-battery threshold are demo parameters. Available options depend on device firmware.'
      )}
    >
      <SettingRow
        title={l('自动休眠', 'Automatic sleep')}
        description={l('鼠标持续闲置后进入休眠。', 'Sleep after the mouse has been idle.')}
      >
        <NumberField
          label={l('闲置时间', 'Idle time')}
          value={config.sleepMinutes}
          {...capabilities.sleepRange}
          unit={l('分钟', 'min')}
          onChange={sleepMinutes => onChange({ ...config, sleepMinutes })}
          disabled={capabilities.access !== 'editable'}
        />
      </SettingRow>
      <SettingRow
        title={l('低电量阈值', 'Low-battery threshold')}
        description={l(
          '电量低于这个百分比时进入设备支持的低电量状态。演示不显示虚构的剩余电量。',
          'Threshold for a device-supported low-battery state. The demo does not invent a remaining battery level.'
        )}
      >
        <NumberField
          label={l('电量百分比', 'Battery percentage')}
          value={config.lowPowerPercent}
          {...capabilities.lowPowerRange}
          unit="%"
          onChange={lowPowerPercent => onChange({ ...config, lowPowerPercent })}
          disabled={capabilities.access !== 'editable'}
        />
      </SettingRow>
    </SettingSection>
  );
}
