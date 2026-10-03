'use client';

import type { WriteResult } from '@/lib/protocols/write-result';

import { MouseDeviceLayout } from '@/components/panel/mouse-device-layout';

import { useId, useRef, useState, type ReactNode } from 'react';
import { Battery, Check, Info, ListOrdered, MousePointer2, Palette, SlidersHorizontal } from 'lucide-react';
import type { DeviceRuntimeState } from '@/lib/hid';
import { canApplyHardwareValue, type HardwareWriteKind } from '@/lib/protocols/control-actions';
import { ChoiceButtons, SettingRow, SettingSection, useControlText } from './primitives';
import type { HardwareCommand } from '@/lib/protocols/hardware-commands';
import {
  ButtonActionsControl,
  DpiColorsControl,
  DpiTableControl,
  SettingGroupControl
} from './hardware-settings';
import type { MacroDraftCache } from '@/lib/protocols/macro-drafts';
import { HardwareMacrosControl, MacroDraftDownloads } from './hardware-macros';
import { DpiControls } from './hardware-dpi';
import { DpiDraftArchive } from './dpi-draft-ui';
import type { DpiDraftStore } from '@/lib/protocols/dpi-drafts';
import type { DpiOperationRequest } from '@/lib/protocols/dpi-operations';
import type { ButtonDraftCache } from '@/lib/protocols/button-drafts';
import { useSettingDraft, SettingDraftReview } from './setting-draft-ui';
import type { SettingDraftCache } from '@/lib/protocols/setting-drafts';
import './mouse-controls.css';

export type HardwareControlTab = 'performance' | 'buttons' | 'macros' | 'lighting' | 'power' | 'config';

function Unavailable({ children }: { children?: ReactNode }) {
  const l = useControlText();
  return <span className="hc-unavailable">{children || l('无法使用', 'Unavailable')}</span>;
}

function EmptyToggle({ label }: { label: string }) {
  const id = useId();
  const l = useControlText();
  return (
    <label className="mc-check hc-empty-toggle" htmlFor={id}>
      <input
        id={id}
        type="checkbox"
        aria-checked="mixed"
        ref={element => {
          if (element) element.indeterminate = true;
        }}
        disabled
      />
      <span>{label}</span>
      <Unavailable>{l('无法使用', 'Unavailable')}</Unavailable>
    </label>
  );
}

function ToggleControl({
  state,
  enabled,
  kind,
  onApply
}: {
  state: DeviceRuntimeState;
  enabled: boolean;
  kind: 'motionSync' | 'angleSnapping';
  onApply: HardwareControlsProps['onApply'];
}) {
  const l = useControlText();
  const id = useId();
  const current = state[kind]?.current;
  const label =
    kind === 'motionSync'
      ? l('启用 Motion Sync', 'Enable Motion Sync')
      : l('启用直线修正', 'Enable angle snapping');
  if (typeof current !== 'boolean') return <EmptyToggle label={label} />;
  const editable = enabled && canApplyHardwareValue(state, kind, current ? 0 : 1);
  return (
    <label className="mc-check" htmlFor={id}>
      <input
        id={id}
        type="checkbox"
        role="switch"
        aria-label={label}
        checked={current}
        aria-checked={current}
        disabled={!editable}
        title={l('点击即应用', 'Click to apply')}
        onChange={event => {
          const value = event.target.checked ? 1 : 0;
          if (editable && canApplyHardwareValue(state, kind, value) && value !== Number(current))
            onApply(kind, value);
        }}
      />
      <span>{current ? l('开', 'On') : l('关', 'Off')}</span>
    </label>
  );
}

function SensorControl({
  state,
  enabled,
  kind,
  onApply,
  settingDraftCache,
  sessionId
}: {
  state: DeviceRuntimeState;
  enabled: boolean;
  kind: 'liftOffDistance' | 'debounce' | 'angleTuning' | 'sleepTimeout';
  onApply: HardwareControlsProps['onApply'];
  settingDraftCache: SettingDraftCache;
  sessionId: string;
}) {
  const l = useControlText();
  const id = useId();
  const capability = state[kind];
  const current = capability?.current;
  const pending = useSettingDraft(
    settingDraftCache,
    `sensor:${kind}`,
    state,
    sessionId,
    current === undefined ? '' : String(current)
  );
  const draft = pending.value,
    setDraft = pending.edit;
  const editable = enabled && !!capability && state.writeMode !== 'read-only';
  const valid = draft.trim() !== '' && canApplyHardwareValue(state, kind, Number(draft));
  const label =
    kind === 'liftOffDistance'
      ? state.liftOffDistance?.levels
        ? l('停止追踪等级', 'Tracking cutoff level')
        : l('标称停止高度', 'Nominal tracking cutoff')
      : kind === 'debounce'
        ? l('去抖时间', 'Debounce time')
        : kind === 'angleTuning'
          ? l('调整角度', 'Adjustment angle')
          : l('闲置时间', 'Idle time');
  const applyLabel =
    kind === 'liftOffDistance'
      ? l('应用 LOD', 'Apply LOD')
      : kind === 'debounce'
        ? l('应用去抖', 'Apply debounce')
        : kind === 'angleTuning'
          ? l('应用角度', 'Apply angle')
          : l('应用休眠时间', 'Apply sleep timeout');
  const range = kind === 'liftOffDistance' ? undefined : state[kind];
  const unit = kind === 'angleTuning' ? '°' : kind === 'sleepTimeout' ? l('分钟', 'min') : 'ms';
  const discreteValues =
    kind === 'sleepTimeout'
      ? state.sleepTimeout?.values
      : kind === 'debounce'
        ? state.debounce?.values
        : undefined;
  const lodLabel = (value: number) => {
    const levels = state.liftOffDistance?.levels;
    if (!levels) return `${value} mm`;
    const labels = {
      'ultra-low': l('超低', 'Ultra low'),
      low: l('低', 'Low'),
      medium: l('中', 'Medium'),
      high: l('高', 'High')
    };
    return labels[levels[value]] ?? l('无法使用', 'Unavailable');
  };
  const options =
    kind === 'liftOffDistance'
      ? state.liftOffDistance?.options.map(value => ({ value, label: lodLabel(value) }))
      : discreteValues?.map(value => ({
          value,
          label:
            kind === 'debounce'
              ? `${value} ms`
              : value === 0
                ? l('关闭', 'Off')
                : !Number.isInteger(value)
                  ? `${Math.round(value * 60)} ${l('秒', 'sec')}`
                  : `${value} ${l('分钟', 'min')}`
        }));
  const observedSleep = state.telemetry?.sleepTimeoutSeconds;
  // Readable raw seconds do not imply a supported minute-based setter.
  const hasObservedSleep =
    kind === 'sleepTimeout' &&
    !capability &&
    (observedSleep === null ||
      (typeof observedSleep === 'number' && Number.isFinite(observedSleep) && observedSleep >= 0));
  if (options)
    return (
      <ChoiceButtons
        label={label}
        value={current ?? -1}
        options={options}
        disabled={!editable}
        onChange={value => {
          if (canApplyHardwareValue(state, kind, value)) void onApply(kind, value);
        }}
      />
    );
  async function apply() {
    if (!editable || !valid || pending.conflict || Number(draft) === current) return;
    const next = await onApply(kind, Number(draft));
    if (next) pending.confirm(next.state, next.state[kind]?.current === Number(draft));
  }
  return (
    <div>
      <div className="hc-polling-control">
        <div className="mc-field">
          <div className="mc-number-wrap">
            <input
              id={id}
              aria-label={label}
              type="number"
              min={range?.min}
              max={range?.max}
              step={range?.step}
              value={draft}
              placeholder="—"
              disabled={!editable}
              aria-invalid={(editable && draft !== '' && !valid) || undefined}
              onChange={event => setDraft(event.target.value)}
            />
            <span>{unit}</span>
          </div>
        </div>
        <button
          type="button"
          aria-label={applyLabel}
          className="mc-button mc-button-primary"
          disabled={!editable || !valid || pending.conflict || Number(draft) === current}
          onClick={() => void apply()}
        >
          {l('保存', 'Save')}
        </button>
        {!capability && <Unavailable>{hasObservedSleep ? l('只读', 'Read-only') : undefined}</Unavailable>}
        {hasObservedSleep && (
          <span className="mc-muted">
            {observedSleep === null ? l('关闭', 'Off') : `${observedSleep} ${l('秒', 'sec')}`}
          </span>
        )}
      </div>
      <SettingDraftReview draft={pending} state={state} enabled={editable} />
    </div>
  );
}

function ButtonMappingControl({
  state,
  enabled,
  button,
  name,
  onApply,
  settingDraftCache,
  sessionId
}: {
  state: DeviceRuntimeState;
  enabled: boolean;
  button: number;
  name: string;
  onApply: HardwareControlsProps['onApply'];
  settingDraftCache: SettingDraftCache;
  sessionId: string;
}) {
  const l = useControlText();
  const id = useId();
  const matches = state.buttonMappings?.buttons.filter(mapping => mapping.id === button);
  const mapping = matches?.length === 1 ? matches[0] : undefined;
  const known =
    mapping &&
    Number.isInteger(mapping.current) &&
    mapping.current >= 1 &&
    mapping.current <= 5 &&
    mapping.options.includes(mapping.current);
  const current = known ? mapping.current : undefined;
  const pending = useSettingDraft(
    settingDraftCache,
    `mapping:${button}`,
    state,
    sessionId,
    current === undefined ? '' : String(current)
  );
  const draft = pending.value,
    setDraft = pending.edit;
  const editable = enabled && current !== undefined && state.writeMode !== 'read-only';
  const actions = [
    l('左键', 'Left click'),
    l('右键', 'Right click'),
    l('中键', 'Middle click'),
    l('后退', 'Back'),
    l('前进', 'Forward')
  ];
  const options = known
    ? [...new Set(mapping.options)].filter(value => Number.isInteger(value) && value >= 1 && value <= 5)
    : [];
  const valid = draft !== '' && canApplyHardwareValue(state, 'buttonMapping', Number(draft), button);
  async function apply() {
    if (!editable || !valid || pending.conflict || Number(draft) === current) return;
    const next = await onApply('buttonMapping', Number(draft), button);
    if (next)
      pending.confirm(
        next.state,
        next.state.buttonMappings?.buttons.find(item => item.id === button)?.current === Number(draft)
      );
  }
  return (
    <div>
      <div className="hc-polling-control">
        <div className="mc-field">
          <label htmlFor={id}>{l(`${name}动作`, `${name} action`)}</label>
          <select
            id={id}
            aria-label={l(`${name}动作`, `${name} action`)}
            value={draft}
            disabled={!editable}
            onChange={event => setDraft(event.target.value)}
          >
            {options.length ? (
              options.map(value => (
                <option key={value} value={value}>
                  {actions[value - 1]}
                </option>
              ))
            ) : (
              <option value="">{l('无法使用', 'Unavailable')}</option>
            )}
          </select>
        </div>
        <button
          type="button"
          className="mc-button mc-button-primary"
          disabled={!editable || !valid || pending.conflict || Number(draft) === current}
          onClick={() => void apply()}
        >
          <Check size={16} />
          {l(`应用${name}`, `Apply ${name}`)}
        </button>
        {!known && <Unavailable />}
      </div>
      <SettingDraftReview draft={pending} state={state} enabled={editable} />
    </div>
  );
}

function PollingControl({
  state,
  enabled,
  onApply
}: {
  state: DeviceRuntimeState;
  enabled: boolean;
  onApply: (value: number) => void;
}) {
  const l = useControlText();
  const current = state.pollingRate?.current ?? state.telemetry?.pollingRateHz;
  const editable = enabled && !!state.pollingRate && state.writeMode !== 'read-only';
  const options = state.pollingRate?.options ?? (current === undefined ? [] : [current]);
  return options.length ? (
    <ChoiceButtons
      label={l('回报率', 'Polling rate')}
      value={current ?? -1}
      options={options.map(value => ({ value, label: `${value.toLocaleString()} Hz` }))}
      disabled={!editable}
      onChange={value => {
        if (canApplyHardwareValue(state, 'pollingRate', value)) onApply(value);
      }}
    />
  ) : (
    <Unavailable />
  );
}

/** The drafts and session id come from the caller, keyed per device, so drafts outlive a reconnect. */
export interface HardwareControlsProps {
  buttonDraftCache: ButtonDraftCache;
  settingDraftCache: SettingDraftCache;
  macroDraftCache: MacroDraftCache;
  dpiDraftStore: DpiDraftStore;
  dpiSessionId: string;
  state: DeviceRuntimeState | null;
  connected: boolean;
  readbackStale?: boolean;
  busy?: boolean;
  onApply: (
    kind: HardwareWriteKind,
    value: number,
    stage?: number
  ) => void | Promise<WriteResult | undefined>;
  onApplyDpi: (request: DpiOperationRequest) => Promise<WriteResult | undefined>;
  /** Invoke onAccepted after session acceptance, before publishing the next state can remount controls. */
  onApplyCommand: (
    command: HardwareCommand,
    onAccepted?: (next: WriteResult) => void
  ) => void | Promise<WriteResult | undefined>;
  initialTab?: HardwareControlTab;
  deviceTools?: ReactNode;
}

/** Settings and navigation come from the connected device's reported capabilities. */
export function HardwareControls(props: HardwareControlsProps) {
  const actual = props.connected || props.readbackStale ? props.state : null;
  return (
    <>
      <HardwareControlsBody key={props.state?.settingsTarget} {...props} />
      <DpiDraftArchive store={props.dpiDraftStore} state={actual} sessionId={props.dpiSessionId} />
    </>
  );
}

function HardwareControlsBody({
  state,
  connected,
  readbackStale = false,
  busy = false,
  onApply,
  onApplyCommand,
  initialTab = 'performance',
  macroDraftCache,
  buttonDraftCache,
  settingDraftCache,
  dpiDraftStore,
  dpiSessionId,
  onApplyDpi,
  deviceTools
}: HardwareControlsProps) {
  const l = useControlText();
  const prefix = useId();
  const [tab, setTab] = useState<HardwareControlTab>(initialTab);
  const [dpiDraftDirty, setDpiDraftDirty] = useState(false);
  const tabButtons = useRef<Partial<Record<HardwareControlTab, HTMLButtonElement | null>>>({});
  const actual = connected || readbackStale ? state : null;
  const enabled = connected && !readbackStale && !busy;
  const telemetry = actual?.telemetry;
  const groups = actual?.settingGroups ?? [];
  const hasScalarSleep =
    !!(actual?.sleepTimeout || telemetry?.sleepTimeoutSeconds !== undefined) &&
    !groups.some(group => group.section === 'power' && group.replaces === 'sleepTimeout');
  const currentDpi = actual?.dpiControl ? telemetry?.dpiX : (actual?.dpi?.current ?? telemetry?.dpiX);
  const hasDpi = actual?.dpiControl
    ? !!(actual.dpiControl.observed || telemetry?.dpiStages?.length || telemetry?.dpiX !== undefined)
    : !!(
        actual?.dpi ||
        actual?.dpiStageControls ||
        telemetry?.dpiStages?.length ||
        telemetry?.dpiX !== undefined
      );
  const hasSensor = !!(
    actual?.pollingRate ||
    telemetry?.pollingRateHz !== undefined ||
    actual?.liftOffDistance ||
    actual?.motionSync ||
    actual?.angleSnapping ||
    actual?.angleTuning ||
    actual?.debounce
  );
  const hasIssue = (feature: NonNullable<DeviceRuntimeState['featureIssues']>[number]['feature']) =>
    actual?.featureIssues?.some(issue => issue.feature === feature);
  const featureNotices = (feature: string) => {
    const name =
      feature === 'dpi'
        ? 'DPI'
        : feature === 'polling-rate'
          ? l('回报率', 'Polling rate')
          : feature === 'profile'
            ? l('当前配置', 'Active profile')
            : feature === 'sensor'
              ? l('传感器', 'Sensor')
              : feature === 'lighting'
                ? l('灯光', 'Lighting')
                : undefined;
    const unavailable = name
      ? l(
          `${name}读取失败，请在其他设置中重新读取设备。`,
          `${name} could not be read. Refresh the device in Other settings.`
        )
      : l(
          '部分设置读取失败，请在其他设置中重新读取设备。',
          'Some settings could not be read. Refresh the device in Other settings.'
        );
    return [
      ...new Set(
        actual?.featureIssues
          ?.filter(issue => issue.feature === feature)
          .map(issue => (issue.kind === 'limitation' ? l(issue.label.zh, issue.label.en) : unavailable))
      )
    ].map(message => (
      <p key={message} data-feature-issue={feature} className="hc-controls-empty">
        {message}
      </p>
    ));
  };
  const tabs: { id: HardwareControlTab; label: string; icon: ReactNode }[] = [];
  if (
    hasDpi ||
    hasSensor ||
    hasIssue('dpi') ||
    hasIssue('polling-rate') ||
    hasIssue('sensor') ||
    groups.some(group => group.section === 'performance')
  )
    tabs.push({ id: 'performance', label: l('性能', 'Performance'), icon: <SlidersHorizontal size={17} /> });
  if (
    hasIssue('buttons') ||
    actual?.buttonActions ||
    actual?.buttonMappings ||
    groups.some(group => group.section === 'buttons')
  )
    tabs.push({ id: 'buttons', label: l('按键', 'Buttons'), icon: <MousePointer2 size={17} /> });
  if (actual?.macros?.slots.length || hasIssue('macros'))
    tabs.push({ id: 'macros', label: l('宏', 'Macros'), icon: <ListOrdered size={17} /> });
  if (
    hasIssue('lighting') ||
    actual?.dpiColors?.colors.length ||
    groups.some(group => group.section === 'lighting')
  )
    tabs.push({ id: 'lighting', label: l('灯光', 'Lighting'), icon: <Palette size={17} /> });
  if (
    hasIssue('power') ||
    actual?.sleepTimeout ||
    telemetry?.sleepTimeoutSeconds !== undefined ||
    telemetry?.batteryPercent != null ||
    groups.some(group => group.section === 'power')
  )
    tabs.push({ id: 'power', label: l('电源', 'Power'), icon: <Battery size={17} /> });
  if (actual) tabs.push({ id: 'config', label: l('其他设置', 'Other settings'), icon: <Info size={17} /> });
  const selected = tabs.some(item => item.id === tab) ? tab : tabs[0]?.id;
  const pollingKey = JSON.stringify([actual?.pollingRate, telemetry?.pollingRateHz]);

  if (!actual)
    return (
      <div className="mouse-controls hardware-controls" data-hardware-controls="true" data-empty="true">
        <p className="hc-controls-empty">
          {l('读取设备后，将显示可用设置。', 'Available settings appear after the device is read.')}
        </p>
        <MacroDraftDownloads cache={macroDraftCache} />
        {deviceTools && (
          <details className="device-tools-only">
            <summary>{l('其他设置', 'Other settings')}</summary>
            {deviceTools}
          </details>
        )}
      </div>
    );

  const sectionGroups = (section: 'performance' | 'buttons' | 'power' | 'lighting') => (
    <div className="hc-setting-group-grid">
      {groups
        .filter(group => group.section === section)
        .map(group => {
          const blockedByDraft = dpiDraftDirty && actual.dpiTable?.modeGroupId === group.id;
          return (
            <SettingGroupControl
              key={group.id}
              state={actual}
              group={group}
              settingDraftCache={settingDraftCache}
              sessionId={dpiSessionId}
              enabled={enabled && !blockedByDraft}
              onApply={onApplyCommand}
              disabledReason={
                blockedByDraft
                  ? l(
                      'DPI 修改尚未保存，请先应用或取消修改。',
                      'Apply or discard the unsaved DPI changes first.'
                    )
                  : undefined
              }
            />
          );
        })}
    </div>
  );

  return (
    <div
      className="mouse-controls hardware-controls"
      data-hardware-controls="true"
      data-readback-stale={readbackStale || undefined}
      aria-label={readbackStale ? l('上次读取的设置', 'Last read settings') : undefined}
    >
      {connected && !readbackStale && actual.writeMode === 'read-only' && (
        <p className="hc-controls-empty">
          {l('本次会话为只读，无法修改设置。', 'This session is read-only. Changes are disabled.')}
        </p>
      )}
      <div
        className="mc-tabs"
        role="tablist"
        aria-orientation="horizontal"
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
            aria-selected={selected === item.id}
            tabIndex={selected === item.id ? 0 : -1}
            onClick={() => setTab(item.id)}
            onKeyDown={event => {
              let next = index;
              if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
              else if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
              else if (event.key === 'Home') next = 0;
              else if (event.key === 'End') next = tabs.length - 1;
              else return;
              event.preventDefault();
              setTab(tabs[next].id);
              tabButtons.current[tabs[next].id]?.focus();
            }}
          >
            {item.icon}
            {item.label}
          </button>
        ))}
      </div>
      <MouseDeviceLayout model={actual.model}>
        {tabs.map(item => (
          <div
            key={item.id}
            hidden={selected !== item.id}
            className="mc-tab-panel"
            data-section={item.id}
            id={`${prefix}-panel-${item.id}`}
            role="tabpanel"
            aria-labelledby={`${prefix}-tab-${item.id}`}
            tabIndex={0}
          >
            {featureNotices(item.id)}
            {item.id === 'performance' && (
              <>
                {featureNotices('dpi')}
                {featureNotices('polling-rate')}
                {featureNotices('sensor')}
                {hasDpi &&
                  (!actual.dpiControl && actual.dpiTable && telemetry?.dpiStages?.length ? (
                    <DpiTableControl
                      state={actual}
                      enabled={enabled}
                      onApply={onApplyCommand}
                      onApplyValue={onApply}
                      onDraftChange={setDpiDraftDirty}
                      store={dpiDraftStore}
                      sessionId={dpiSessionId}
                      fresh={!readbackStale}
                    />
                  ) : (
                    <DpiControls
                      state={actual}
                      enabled={enabled}
                      fresh={!readbackStale}
                      onApply={onApply}
                      onApplyDpi={onApplyDpi}
                      store={dpiDraftStore}
                      sessionId={dpiSessionId}
                    />
                  ))}
                {hasSensor && (
                  <div className="mc-sensor-grid">
                    {(actual.pollingRate || telemetry?.pollingRateHz !== undefined) && (
                      <SettingRow
                        title={l('回报率', 'Polling rate')}
                        description={l(
                          '每秒向电脑发送的数据次数。',
                          'Reports sent to the computer each second.'
                        )}
                      >
                        <PollingControl
                          key={pollingKey}
                          state={actual}
                          enabled={enabled}
                          onApply={value => onApply('pollingRate', value)}
                        />
                      </SettingRow>
                    )}
                    {actual.liftOffDistance && (
                      <SettingRow title={l('抬升高度 / LOD', 'Lift-off distance / LOD')}>
                        <SensorControl
                          state={actual}
                          enabled={enabled}
                          kind="liftOffDistance"
                          onApply={onApply}
                          settingDraftCache={settingDraftCache}
                          sessionId={dpiSessionId}
                        />
                      </SettingRow>
                    )}
                    {actual.motionSync && (
                      <SettingRow
                        title="Motion Sync"
                        description={l(
                          '协调传感器采样与数据上报。',
                          'Coordinates sensor samples with reports.'
                        )}
                      >
                        <ToggleControl state={actual} enabled={enabled} kind="motionSync" onApply={onApply} />
                      </SettingRow>
                    )}
                    {actual.angleSnapping && (
                      <SettingRow
                        title={l('直线修正', 'Angle snapping')}
                        description={l(
                          '将接近直线的移动修正为直线。',
                          'Adjusts nearly straight movement toward a straight line.'
                        )}
                      >
                        <ToggleControl
                          state={actual}
                          enabled={enabled}
                          kind="angleSnapping"
                          onApply={onApply}
                        />
                      </SettingRow>
                    )}
                    {actual.angleTuning && (
                      <SettingRow title={l('角度调整', 'Angle tuning')}>
                        <SensorControl
                          state={actual}
                          enabled={enabled}
                          kind="angleTuning"
                          onApply={onApply}
                          settingDraftCache={settingDraftCache}
                          sessionId={dpiSessionId}
                        />
                      </SettingRow>
                    )}
                    {actual.debounce && (
                      <SettingRow title={l('按键去抖', 'Click debounce')}>
                        <SensorControl
                          state={actual}
                          enabled={enabled}
                          kind="debounce"
                          onApply={onApply}
                          settingDraftCache={settingDraftCache}
                          sessionId={dpiSessionId}
                        />
                      </SettingRow>
                    )}
                  </div>
                )}
                {sectionGroups('performance')}
              </>
            )}
            {item.id === 'buttons' && (
              <>
                {actual.buttonActions ? (
                  <ButtonActionsControl
                    state={actual}
                    enabled={enabled}
                    onApply={onApplyCommand}
                    cache={buttonDraftCache}
                    sessionId={dpiSessionId}
                  />
                ) : (
                  actual.buttonMappings && (
                    <SettingSection
                      title={l('按键映射', 'Button mapping')}
                      description={l(
                        '逐个选择动作并应用。请保留一个左键；更改左键前，先把其他按键设为左键。',
                        'Choose and apply each action. Keep one left-click action; assign it to another button before changing the last one.'
                      )}
                    >
                      {[
                        l('左键', 'Left button'),
                        l('右键', 'Right button'),
                        l('中键', 'Middle button'),
                        l('侧后键', 'Rear side button'),
                        l('侧前键', 'Front side button')
                      ].map((name, index) => (
                        <SettingRow key={index} title={name}>
                          <ButtonMappingControl
                            state={actual}
                            enabled={enabled}
                            button={index + 1}
                            name={name}
                            onApply={onApply}
                            settingDraftCache={settingDraftCache}
                            sessionId={dpiSessionId}
                          />
                        </SettingRow>
                      ))}
                    </SettingSection>
                  )
                )}
                {sectionGroups('buttons')}
              </>
            )}
            {item.id === 'lighting' && (
              <>
                {actual.dpiColors?.colors.length ? (
                  <DpiColorsControl
                    state={actual}
                    enabled={enabled}
                    onApply={onApplyCommand}
                    settingDraftCache={settingDraftCache}
                    sessionId={dpiSessionId}
                  />
                ) : null}
                {sectionGroups('lighting')}
              </>
            )}
            {item.id === 'macros' && actual.macros && (
              <HardwareMacrosControl
                state={actual}
                enabled={enabled}
                onApply={onApplyCommand}
                cache={macroDraftCache}
                sessionId={dpiSessionId}
              />
            )}
            {item.id === 'power' && (
              <>
                {(telemetry?.batteryPercent != null || hasScalarSleep) && (
                  <SettingSection title={l('电源管理', 'Power management')}>
                    {telemetry?.batteryPercent != null && (
                      <SettingRow title={l('当前电量', 'Current battery')}>
                        <p className="hc-read-value">
                          {telemetry.batteryPercent}%{telemetry.charging ? l(' · 充电中', ' · Charging') : ''}
                        </p>
                      </SettingRow>
                    )}
                    {hasScalarSleep && (
                      <SettingRow
                        title={l('自动休眠', 'Automatic sleep')}
                        description={l('鼠标持续闲置后进入休眠。', 'Sleep after the mouse has been idle.')}
                      >
                        <SensorControl
                          state={actual}
                          enabled={enabled}
                          kind="sleepTimeout"
                          onApply={onApply}
                          settingDraftCache={settingDraftCache}
                          sessionId={dpiSessionId}
                        />
                      </SettingRow>
                    )}
                  </SettingSection>
                )}
                {sectionGroups('power')}
              </>
            )}
            {item.id === 'config' && (
              <>
                {featureNotices('profile')}
                <SettingSection title={l('设备信息', 'Device information')}>
                  <dl className="hc-config-values">
                    <div>
                      <dt>{l('型号', 'Model')}</dt>
                      <dd>{actual.model}</dd>
                    </div>
                    {currentDpi !== undefined && (
                      <div>
                        <dt>DPI</dt>
                        <dd>{currentDpi}</dd>
                      </div>
                    )}
                    {(actual.pollingRate?.current ?? telemetry?.pollingRateHz) !== undefined && (
                      <div>
                        <dt>{l('回报率', 'Polling rate')}</dt>
                        <dd>{actual.pollingRate?.current ?? telemetry?.pollingRateHz} Hz</dd>
                      </div>
                    )}
                    {telemetry?.activeProfile !== undefined && (
                      <div>
                        <dt>{l('配置编号', 'Profile number')}</dt>
                        <dd>{telemetry.activeProfile}</dd>
                      </div>
                    )}
                    {telemetry?.firmware && (
                      <div>
                        <dt>{l('固件版本', 'Firmware version')}</dt>
                        <dd>{telemetry.firmware}</dd>
                      </div>
                    )}
                  </dl>
                </SettingSection>
                {deviceTools}
              </>
            )}
          </div>
        ))}
      </MouseDeviceLayout>
      {!actual.macros?.slots.length && <MacroDraftDownloads cache={macroDraftCache} />}
    </div>
  );
}
