'use client';

import { useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check, Download, ExternalLink, RotateCcw } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import {
  CAPABILITY_DESCRIPTIONS,
  CAPABILITY_GROUPS,
  MOUSE_PROFILES,
  cloneMouseConfig,
  createDemoConfig,
  diffMouseConfig,
  getProfileCapabilities,
  validateMouseConfig,
  type CapabilityGroup,
  type MouseConfig,
  type MouseProfileId
} from '@/lib/mouse-config';
import { ButtonMapping } from './button-mapping';
import { DpiSettings, SensorSettings } from './performance';
import { LightingSettings, PowerSettings } from './lighting-power';
import { MacroEditor } from './macro-editor';
import { ChoiceField, SettingSection, useControlText } from './primitives';
import './mouse-controls.css';
import './hardware-settings.css';

type ControlTab = 'performance' | 'buttons' | 'macros' | 'lighting' | 'power' | 'config';
export type MouseControlsProps = { deviceTools?: ReactNode };

const groupTab: Record<CapabilityGroup, ControlTab> = {
  dpi: 'performance',
  pollingRate: 'performance',
  lod: 'performance',
  motionSync: 'performance',
  angleSnapping: 'performance',
  debounce: 'performance',
  buttons: 'buttons',
  macros: 'macros',
  lighting: 'lighting',
  power: 'power'
};

/** The configuration demo: a local sandbox that never opens a device or sends HID reports. */
export function MouseControls({ deviceTools }: MouseControlsProps) {
  const { locale } = useI18n();
  const l = useControlText();
  const prefix = useId();
  const [selectedProfile, setSelectedProfile] = useState<MouseProfileId>('demo');
  const [config, setConfig] = useState<MouseConfig>(createDemoConfig);
  const [baseline, setBaseline] = useState<MouseConfig>(createDemoConfig);
  const [tab, setTab] = useState<ControlTab>('performance');
  const [notice, setNotice] = useState<'applied' | 'undone' | 'defaults' | 'macro-deleted' | ''>('');
  const tabButtons = useRef<Partial<Record<ControlTab, HTMLButtonElement | null>>>({});
  const capabilities = useMemo(() => getProfileCapabilities(selectedProfile), [selectedProfile]);
  const profile = MOUSE_PROFILES.find(item => item.id === selectedProfile);
  const editable = selectedProfile === 'demo';
  const changes = useMemo(
    () => (editable ? diffMouseConfig(baseline, config) : []),
    [editable, baseline, config]
  );
  const issues = useMemo(
    () => (editable ? validateMouseConfig(config, capabilities) : []),
    [editable, config, capabilities]
  );
  const tabs: { id: ControlTab; label: string }[] = [
    { id: 'performance', label: l('性能', 'Performance') },
    { id: 'buttons', label: l('按键', 'Buttons') },
    { id: 'macros', label: l('宏', 'Macros') },
    { id: 'lighting', label: l('灯光', 'Lighting') },
    { id: 'power', label: l('电源', 'Power') },
    { id: 'config', label: l('其他设置', 'Other settings') }
  ];
  const applyPatch = (patch: Partial<MouseConfig>) => {
    if (editable) {
      setConfig(previous => ({ ...previous, ...patch }));
      setNotice('');
    }
  };
  const notices = {
    applied: l(
      '已应用到本页演示。鼠标设置没有改变，刷新页面后演示会重置。',
      'Applied to this page’s demo. Your mouse has not changed. The demo resets when you refresh.'
    ),
    undone: l('已撤销尚未应用的修改。', 'Unapplied changes reverted.'),
    defaults: l(
      '已载入演示默认值，点击「应用到演示」保存到本页。',
      'Demo defaults loaded. Choose Apply to demo to save them on this page.'
    ),
    'macro-deleted': l(
      '宏已删除。引用它的按键已恢复演示默认操作。',
      'Macro deleted. Buttons that used it have returned to their demo default actions.'
    )
  };
  function applyDemo() {
    if (!editable || !changes.length || validateMouseConfig(config, capabilities).length) return;
    setBaseline(cloneMouseConfig(config));
    setNotice('applied');
  }
  function deleteMacro(id: string) {
    if (!editable) return;
    const buttons = { ...config.buttons };
    const defaults = createDemoConfig().buttons;
    for (const button of capabilities.buttons.ids)
      if (buttons[button].type === 'macro' && buttons[button].macroId === id)
        buttons[button] = defaults[button];
    applyPatch({ macros: config.macros.filter(macro => macro.id !== id), buttons });
    setNotice('macro-deleted');
  }
  function exportDemo() {
    if (!editable || issues.length) return;
    const blob = new Blob(
      [
        JSON.stringify(
          { format: 'driverless-demo', version: 1, demo: true, deviceWrite: false, config },
          null,
          2
        )
      ],
      { type: 'application/json' }
    );
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'driverless-demo-config.json';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }
  const detailLabels: Record<string, string> = {
    stages: l('档位', 'Stages'),
    activeStage: l('当前档位', 'Active stage'),
    pollingRate: l('回报率', 'Polling rate'),
    lod: l('抬升高度', 'Lift-off distance'),
    motionSync: 'Motion Sync',
    angleSnapping: l('直线修正', 'Angle snapping'),
    debounceMs: l('去抖时间', 'Debounce time'),
    macros: l('动作列表', 'Action lists'),
    mode: l('效果', 'Effect'),
    color: l('颜色', 'Color'),
    brightness: l('亮度', 'Brightness'),
    speed: l('速度', 'Speed'),
    sleepMinutes: l('休眠分钟数', 'Sleep minutes'),
    lowPowerPercent: l('低电量阈值', 'Low-battery threshold'),
    type: l('操作类型', 'Action type'),
    action: l('操作', 'Action'),
    key: l('按键', 'Key'),
    modifiers: l('组合键', 'Modifiers'),
    macroId: l('分配的宏', 'Assigned macro'),
    left: l('左键', 'Left'),
    right: l('右键', 'Right'),
    middle: l('中键', 'Middle'),
    back: l('后退', 'Back'),
    forward: l('前进', 'Forward'),
    dpi: 'DPI'
  };
  const valueLabels: Record<string, string> = {
    low: l('低', 'Low'),
    medium: l('中', 'Medium'),
    high: l('高', 'High'),
    off: l('关闭', 'Off'),
    static: l('常亮', 'Static'),
    breathing: l('呼吸', 'Breathing'),
    spectrum: l('色彩循环', 'Color cycle'),
    mouse: l('鼠标操作', 'Mouse action'),
    keyboard: l('快捷键', 'Shortcut'),
    media: l('媒体控制', 'Media control'),
    macro: l('宏', 'Macro'),
    disabled: l('禁用', 'Disabled'),
    cycle: l('循环档位', 'Cycle stages'),
    up: l('提高一档', 'Next higher stage'),
    down: l('降低一档', 'Next lower stage'),
    'play-pause': l('播放 / 暂停', 'Play / pause'),
    next: l('下一曲', 'Next track'),
    previous: l('上一曲', 'Previous track'),
    'volume-up': l('增大音量', 'Volume up'),
    'volume-down': l('减小音量', 'Volume down'),
    mute: l('静音', 'Mute')
  };
  function describeValue(value: unknown): string {
    if (typeof value === 'boolean') return value ? l('开启', 'On') : l('关闭', 'Off');
    if (typeof value === 'number') return Number.isFinite(value) ? String(value) : l('未填写', 'Empty');
    if (typeof value === 'string')
      return (
        valueLabels[value] ||
        detailLabels[value] ||
        config.macros.find(macro => macro.id === value)?.name ||
        value
      );
    if (value === undefined || value === null) return '—';
    if (Array.isArray(value)) {
      if (value.length && typeof value[0] === 'object')
        return (value as MouseConfig['macros'])
          .map(
            macro =>
              `${macro.name} × ${macro.repeat}\n${macro.events.map(event => (event.type === 'delay' ? `${event.ms} ms` : `${'key' in event ? event.key : describeValue(event.button)} ${event.type.endsWith('down') ? '↓' : '↑'}`)).join(' → ')}`
          )
          .join('\n\n');
      return value.map(describeValue).join(', ') || l('无', 'None');
    }
    return JSON.stringify(value);
  }
  function describeChangeValue(path: string, value: unknown): string {
    if (path === 'dpi.activeStage' && typeof value === 'number')
      return l(`档位 ${value + 1}`, `Stage ${value + 1}`);
    return describeValue(value);
  }
  return (
    <section
      className="mouse-controls hardware-controls mc-demo"
      aria-label={l('鼠标设置', 'Mouse settings')}
    >
      <div className="mc-context">
        <ChoiceField
          label={l('演示内容', 'Demo content')}
          value={selectedProfile}
          options={MOUSE_PROFILES.map(item => ({ value: item.id, label: item.name[locale] }))}
          onChange={next => {
            setSelectedProfile(next);
            setNotice('');
          }}
        />
      </div>
      {!editable ? (
        <div className="mc-readonly">
          <div className="mc-readonly-heading">
            <p>
              {l(
                '这是待验证设备的能力清单。切换到「完整功能演示」可试用所有控件。',
                'This is a checklist for an unverified device. Choose Full feature demo to try the controls.'
              )}
            </p>
          </div>
          <dl className="mc-support-list">
            {CAPABILITY_GROUPS.map(group => (
              <div key={group}>
                <dt>{CAPABILITY_DESCRIPTIONS[group].label[locale]}</dt>
                <dd>
                  <span>{l('待实机验证', 'Hardware verification needed')}</span>
                  <p>
                    {capabilities[group].reason?.[locale] &&
                    capabilities[group].reason?.[locale] !== profile?.note[locale]
                      ? capabilities[group].reason?.[locale]
                      : CAPABILITY_DESCRIPTIONS[group].description[locale]}
                  </p>
                </dd>
              </div>
            ))}
          </dl>
          {profile && profile.sources.length > 0 && (
            <div className="mc-sources">
              <span>{l('已有资料', 'Available sources')}</span>
              {profile.sources.map(source => (
                <a key={source.url} href={source.url} target="_blank" rel="noreferrer">
                  {source.title}
                  <ExternalLink size={14} />
                </a>
              ))}
            </div>
          )}
        </div>
      ) : (
        <>
          <div
            className="mc-tabs"
            role="tablist"
            aria-orientation="vertical"
            aria-label={l('设置分类', 'Settings categories')}
          >
            {tabs.map((item, index) => (
              <button
                key={item.id}
                ref={element => {
                  tabButtons.current[item.id] = element;
                }}
                type="button"
                id={`${prefix}-tab-${item.id}`}
                role="tab"
                aria-controls={`${prefix}-panel-${item.id}`}
                aria-selected={tab === item.id}
                tabIndex={tab === item.id ? 0 : -1}
                onClick={() => setTab(item.id)}
                onKeyDown={event => {
                  let next = index;
                  if (event.key === 'ArrowRight' || event.key === 'ArrowDown')
                    next = (index + 1) % tabs.length;
                  else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp')
                    next = (index - 1 + tabs.length) % tabs.length;
                  else if (event.key === 'Home') next = 0;
                  else if (event.key === 'End') next = tabs.length - 1;
                  else return;
                  event.preventDefault();
                  setTab(tabs[next].id);
                  tabButtons.current[tabs[next].id]?.focus();
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div
            className="mc-tab-panel"
            data-section={tab}
            id={`${prefix}-panel-${tab}`}
            role="tabpanel"
            aria-labelledby={`${prefix}-tab-${tab}`}
            tabIndex={0}
          >
            {tab === 'performance' && (
              <>
                <DpiSettings
                  config={config.dpi}
                  capabilities={capabilities.dpi}
                  onChange={dpi => applyPatch({ dpi })}
                />
                <SensorSettings config={config} capabilities={capabilities} onChange={applyPatch} />
              </>
            )}
            {tab === 'buttons' && (
              <ButtonMapping
                config={config}
                capabilities={capabilities.buttons}
                onChange={buttons => applyPatch({ buttons })}
              />
            )}
            {tab === 'macros' && (
              <MacroEditor
                macros={config.macros}
                onChange={macros => applyPatch({ macros })}
                onDelete={deleteMacro}
                maxMacros={capabilities.macros.maxMacros}
                maxEvents={capabilities.macros.maxEvents}
                maxDelayMs={capabilities.macros.delayRange.max}
                maxRepeat={capabilities.macros.maxRepeat}
              />
            )}
            {tab === 'lighting' && (
              <LightingSettings
                config={config.lighting}
                capabilities={capabilities.lighting}
                onChange={lighting => applyPatch({ lighting })}
              />
            )}
            {tab === 'power' && (
              <PowerSettings
                config={config.power}
                capabilities={capabilities.power}
                onChange={power => applyPatch({ power })}
              />
            )}
            {tab === 'config' && (
              <>
                <SettingSection
                  title={l('配置预览', 'Configuration preview')}
                  description={l(
                    '检查尚未应用的修改。演示配置只存在于当前页面，不会写入鼠标或设备库。',
                    'Review unapplied changes. Demo configuration exists on this page only and is never sent to a mouse or the device catalog.'
                  )}
                >
                  {changes.length ? (
                    <div className="mc-changes">
                      <table>
                        <thead>
                          <tr>
                            <th>{l('设置', 'Setting')}</th>
                            <th>{l('已应用', 'Applied')}</th>
                            <th>{l('修改后', 'Draft')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {changes.map(change => (
                            <tr key={change.path}>
                              <th scope="row">
                                <span>{CAPABILITY_DESCRIPTIONS[change.group].label[locale]}</span>
                                <span className="mc-change-detail">
                                  {change.path
                                    .split('.')
                                    .slice(1)
                                    .map(part => detailLabels[part] || part)
                                    .join(' / ')}
                                </span>
                              </th>
                              <td>{describeChangeValue(change.path, change.before)}</td>
                              <td>{describeChangeValue(change.path, change.after)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="mc-empty">{l('没有尚未应用的修改。', 'No unapplied changes.')}</p>
                  )}
                  <div className="mc-config-actions">
                    <button
                      type="button"
                      className="mc-button"
                      onClick={exportDemo}
                      disabled={issues.length > 0}
                    >
                      <Download size={16} />
                      {l('导出演示配置', 'Export demo config')}
                    </button>
                    <button
                      type="button"
                      className="mc-button"
                      onClick={() => {
                        setConfig(createDemoConfig());
                        setNotice('defaults');
                      }}
                    >
                      <RotateCcw size={16} />
                      {l('恢复演示默认值', 'Restore demo defaults')}
                    </button>
                  </div>
                  <details className="mc-json">
                    <summary>{l('查看完整 JSON', 'View full JSON')}</summary>
                    <pre>{JSON.stringify({ demo: true, deviceWrite: false, config }, null, 2)}</pre>
                  </details>
                </SettingSection>
                {deviceTools}
              </>
            )}
          </div>
          {tabs
            .filter(item => item.id !== tab)
            .map(item => (
              <div
                key={item.id}
                hidden
                id={`${prefix}-panel-${item.id}`}
                role="tabpanel"
                aria-labelledby={`${prefix}-tab-${item.id}`}
              />
            ))}
          {issues.length > 0 && (
            <div className="mc-validation" role="status">
              <p>{l('完成以下修改后再应用：', 'Resolve these items before applying:')}</p>
              <ul>
                {issues.map((issue, index) => (
                  <li key={`${issue.path}-${index}`}>
                    <button
                      type="button"
                      onClick={() => {
                        setTab(groupTab[issue.group]);
                        tabButtons.current[groupTab[issue.group]]?.focus();
                      }}
                    >
                      {CAPABILITY_DESCRIPTIONS[issue.group].label[locale]}
                    </button>
                    <span>{issue.message[locale]}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {tab === 'config' && (
            <div className="mc-savebar">
              <p>
                {changes.length
                  ? l(`${changes.length} 处修改未应用`, `${changes.length} unapplied changes`)
                  : l('演示配置已同步', 'Demo configuration up to date')}
              </p>
              <div>
                <button
                  type="button"
                  className="mc-button"
                  disabled={!changes.length}
                  onClick={() => {
                    setConfig(cloneMouseConfig(baseline));
                    setNotice('undone');
                  }}
                >
                  <RotateCcw size={16} />
                  {l('撤销修改', 'Revert changes')}
                </button>
                <button
                  type="button"
                  className="mc-button mc-button-primary"
                  disabled={!changes.length || issues.length > 0}
                  onClick={applyDemo}
                >
                  <Check size={16} />
                  {l('应用到演示', 'Apply to demo')}
                </button>
              </div>
            </div>
          )}
          {notice && (
            <p className="mc-save-notice" role="status" aria-live="polite">
              {notices[notice]}
            </p>
          )}
        </>
      )}
    </section>
  );
}

export { DpiSettings, SensorSettings } from './performance';
export { ButtonMapping } from './button-mapping';
export { MacroEditor } from './macro-editor';
export { LightingSettings, PowerSettings } from './lighting-power';
