"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Battery, CheckCircle2, Download, ExternalLink, Info, LoaderCircle, RefreshCw, Search, Unplug, Usb } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { useI18n } from '@/lib/i18n';
import { api, loadMouseSessionFactory, downloadJson, matchRuntimeAdapter, type DeviceRuntimeState, type DeviceSnapshot, type HidDevice, type MouseSession } from '@/lib/hid-client';
import { HardwareControls } from '@/components/mouse-controls/hardware-controls';
import { ProfileTransfer } from '@/components/mouse-controls/profile-transfer';
import { canDispatchDpiOperation, canDispatchHardwareWrite, performDpiOperation, performHardwareWrite, type HardwareWriteKind } from '@/lib/protocols/control-actions';
import { DpiOperationConflict, type DpiOperationRequest } from '@/lib/protocols/dpi-operations';
import { retainedDpiDraftsFor } from '@/lib/protocols/dpi-drafts';
import { retainedButtonDraftsFor } from '@/lib/protocols/button-drafts';
import { retainedSettingDraftsFor } from '@/lib/protocols/setting-drafts';
import { canDispatchHardwareCommand, performHardwareCommand, type HardwareCommand } from '@/lib/protocols/hardware-commands';
import { confirmMacroDraftWrite, retainedMacroDraftsFor } from '@/lib/protocols/macro-drafts';
import { observeWriteProgress, type DeviceWritePhase } from '@/lib/protocols/write-progress';
import { deviceHostFor, type HostEvent, type HostSnapshot, type OperationLabel, type OperationRecord } from '@/lib/device-app/session-host';
import './hardware-session.css';

export { performHardwareWrite } from '@/lib/protocols/control-actions';

export interface SupportMatch {
  fingerprint: string;
  status: string;
  knownDescriptor: boolean;
  registryStatus?: string | null;
  candidates: Array<{ sourceId: string; id: string; brand: string; model: string; protocol: string; sourceUrl: string; upstreamStatus: string }>;
}

type Operation = 'connect' | 'read' | 'write' | 'close' | null;
export type HardwareSessionPhase = 'usb-selected' | 'reading' | 'ready' | 'applying' | 'unsupported' | 'failed' | 'closing' | 'closed' | DeviceWritePhase;

export function hardwareSessionPhaseLabel(phase: HardwareSessionPhase, locale: 'zh' | 'en'): string {
  const labels:Record<HardwareSessionPhase,readonly [string,string]> = {
    'usb-selected':['USB 已选择','USB selected'],
    reading:['正在读取设置','Reading settings'],
    ready:['设置读取成功','Settings ready'],
    applying:['正在应用设置','Applying settings'],
    checking:['检查当前设置','Checking current settings'],
    sending:['发送修改','Sending changes'],
    verifying:['回读确认','Verifying readback'],
    unsupported:['当前接口未适配','Interface not adapted'],
    failed:['设置操作未完成','Settings operation failed'],
    closing:['正在关闭设置会话','Closing settings session'],
    closed:['设置会话已关闭','Settings session closed'],
  };
  return labels[phase][locale === 'en' ? 1 : 0];
}

export function observeHardwareWriteProgress(
  current: EventTarget,
  token: number,
  context: () => { alive: boolean; generation: number; session: EventTarget | null; operation: Operation },
  onPhase: (phase: DeviceWritePhase) => void,
): () => void {
  let active = true;
  const stop = observeWriteProgress(current, phase => {
    const now = context();
    if (active && now.alive && now.generation === token && now.session === current && now.operation === 'write') onPhase(phase);
  });
  return () => { active = false; stop(); };
}

export function hardwareSessionErrorMessage(cause: unknown, locale: 'zh' | 'en'): string {
  const en = locale === 'en';
  const error = cause as { code?: string; setting?: string; expected?: unknown; observed?: unknown } | null;
  if (error?.code === 'FINALMOUSE_READBACK_MISMATCH' && typeof error.expected === 'number' && typeof error.observed === 'number') {
    const setting = error.setting === 'dpi' ? 'DPI' : error.setting === 'polling-rate' ? en ? 'Polling rate' : '回报率' : null;
    if (setting) {
      const unit = error.setting === 'polling-rate' ? ' Hz' : '';
      return en ? `${setting} readback is unconfirmed: requested ${error.expected}${unit}, device returned ${error.observed}${unit}. Read again to check the current value.`
        : `${setting} 回读未确认：目标 ${error.expected}${unit}，设备返回 ${error.observed}${unit}。请重新读取确认当前值。`;
    }
  }
  if (error?.code === 'MOUSE_DRIVER_LOAD_FAILED') return en ? 'The mouse driver could not be loaded. Check your connection, then reload this page and select the device again. Reloading clears drafts on this page; record any changes you need first.' : '鼠标驱动未能加载。请检查网络后重新载入页面，再选择设备。重新载入会清除本页草稿，请先记下需要保留的修改。';
  if (error?.code === 'OVERLAPPING_INTERFACE_OPEN') return en ? 'Another selection of this device could not close its connection. Read again to retry closing it.' : '该设备的另一个接口连接未能关闭。请重新读取，会先重试关闭旧连接。';
  const message = cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : '';
  if (message === 'Finalmouse setting readback mismatch.') return en ? 'The device returned a different setting value. Read again to confirm.' : '设备返回的设置值与目标不一致，请重新读取确认。';
  return message || (en ? 'The operation did not finish. Please retry.' : '操作未完成，请重试。');
}

function sourceLink(value: string) {
  try { const url = new URL(value); return url.protocol === 'https:' ? url.href : null; } catch { return null; }
}

export function ReadOnlyTelemetry({ telemetry, readOnly = true }: {
  readOnly?: boolean;
  telemetry: NonNullable<DeviceRuntimeState['telemetry']>;
}) {
  const { locale } = useI18n();
  const l = (zh: string, en: string) => locale === 'en' ? en : zh;
  return <>
    <dl className="hs-telemetry">
      {telemetry.dpiX !== undefined && telemetry.dpiY !== undefined &&
        <div><dt>DPI X / Y</dt><dd>{telemetry.dpiX} / {telemetry.dpiY}</dd></div>}
      {telemetry.dpiX !== undefined && telemetry.dpiY === undefined &&
        <div><dt>DPI X</dt><dd>{telemetry.dpiX}</dd></div>}
      {telemetry.dpiX === undefined && telemetry.dpiY !== undefined &&
        <div><dt>DPI Y</dt><dd>{telemetry.dpiY}</dd></div>}
      {telemetry.pollingRateHz !== undefined &&
        <div><dt>{l('回报率', 'Polling rate')}</dt><dd>{telemetry.pollingRateHz} Hz</dd></div>}
      {telemetry.batteryPercent != null &&
        <div><dt>{l('电量', 'Battery')}</dt><dd>{telemetry.batteryPercent}%{telemetry.charging ? l(' / 充电中', ' / Charging') : ''}</dd></div>}
      {telemetry.batteryPercent === null &&
        <div><dt>{l('电量', 'Battery')}</dt><dd>{l('设备尚未提供', 'Not yet reported')}</dd></div>}
      {telemetry.firmware !== undefined &&
        <div><dt>{l('固件', 'Firmware')}</dt><dd>{telemetry.firmware}</dd></div>}
      {telemetry.sleepTimeoutSeconds !== undefined &&
        <div><dt>{l('自动休眠', 'Automatic sleep')}</dt><dd>{telemetry.sleepTimeoutSeconds === null ? l('关闭', 'Off') : `${telemetry.sleepTimeoutSeconds} ${l('秒', 'seconds')}`}</dd></div>}
      {telemetry.activeProfile !== undefined &&
        <div><dt>{l('配置', 'Profile')}</dt><dd>{telemetry.activeProfile}</dd></div>}
      {telemetry.activeStage !== undefined &&
        <div><dt>{l('活动档位', 'Active stage')}</dt><dd>{telemetry.activeStage}</dd></div>}
    </dl>
    <p className="hs-notice">{readOnly ? l('以上为只读回读值，本适配器不开放修改。', 'Readback values only. This adapter does not enable changes.') : l('设置显示设备回读结果。', 'Settings show the values read back from the device.')}</p>
    {telemetry.dpiStages && <div className="hs-stage-table"><table>
      <caption>{l('设备返回的 DPI 档位', 'DPI stages returned by the device')}</caption>
      <thead><tr><th>{l('档位', 'Stage')}</th><th>X</th><th>Y</th></tr></thead>
      <tbody>{telemetry.dpiStages.map((stage, index) => <tr key={index}>
        <th scope="row">{index + 1}{index + 1 === telemetry.activeStage ? ' ✓' : ''}</th>
        <td>{stage.x}</td><td>{stage.y}</td>
      </tr>)}</tbody>
    </table></div>}
  </>;
}

const EMPTY_HOST: HostSnapshot = { phase: { kind: 'idle' }, state: null, sessionId: 'unread', event: null, outcomes: [] };
const noHostSubscription = () => () => {};
const emptyHostSnapshot = () => EMPTY_HOST;

/** Status line text for the host's latest event. The wording is unchanged from the view-owned session. */
export function hostEventText(event: HostEvent | null, locale: 'zh' | 'en'): { error: string; notice: string } {
  const l = (zh: string, en: string) => locale === 'en' ? en : zh;
  if (!event) return { error: '', notice: '' };
  switch (event.kind) {
    case 'failed':
      return {
        error: hardwareSessionErrorMessage(event.cause, locale),
        // Only the proven pre-write DPI conflict is reported as "not written".
        notice: event.conflict
          ? l('设备设置已改变，本次尚未写入。请重新读取并确认草稿。', 'Device settings changed before this edit was written. Read again and review your draft.')
          : event.operation === 'write'
            ? l('设置操作未完成，请重新读取设备确认当前值。设备可能已改变。', 'The settings operation did not finish. The device may have changed. Read it again to check its current values.')
            : '',
      };
    case 'session-ended': {
      const detail = event.detail as { reason?: string; error?: Error } | Error | undefined;
      const reason = detail instanceof Error ? detail : detail?.error ?? detail?.reason ?? l('连接已停止，请重试。', 'The connection stopped. Please retry.');
      return {
        error: hardwareSessionErrorMessage(reason, locale),
        notice: event.interruptedWrite ? l('设置操作未完成，请重新连接并读取设备确认当前值。设备可能已改变。', 'The settings operation did not finish. The device may have changed. Reconnect and read it to check its current values.') : '',
      };
    }
    case 'closed':
      return { error: '', notice: event.interruptedWrite ? l('会话已停止，写入可能已经生效。请重新读取确认。', 'Session stopped. The write may have taken effect. Read again to confirm.') : '' };
    case 'close-failed':
      return {
        error: event.cause instanceof Error ? event.cause.message : l('连接未能关闭，请重试。', 'The connection could not close. Please retry.'),
        notice: l('连接未能关闭，重新读取会先重试关闭旧连接。', 'The connection could not close. Read again to retry closing it before reconnecting.'),
      };
    case 'unplugged':
      return { error: '', notice: '' };
  }
}

/** The phase the device panel shows for a host snapshot. */
export function hostStatusPhase(snapshot: HostSnapshot, adapterFound: boolean): HardwareSessionPhase {
  const { phase, event } = snapshot;
  switch (phase.kind) {
    case 'idle': return adapterFound ? 'usb-selected' : 'unsupported';
    case 'busy': return phase.operation === 'write' ? phase.step ?? 'applying' : phase.operation === 'close' ? 'closing' : 'reading';
    case 'ready': return 'ready';
    case 'needs-read': return 'failed';
    case 'closed':
      if (event?.kind === 'close-failed') return 'failed';
      return phase.by === 'user' || phase.by === 'released' || phase.by === 'unplugged' ? 'closed' : 'failed';
  }
}

const OPERATION_NAMES: Record<string, readonly [string, string]> = {
  dpi: ['DPI', 'DPI'], pollingRate: ['回报率', 'Polling rate'], liftOffDistance: ['抬升距离', 'Lift-off distance'],
  debounce: ['按键去抖', 'Debounce'], activeDpiStage: ['活动档位', 'Active stage'], dpiStage: ['DPI 档位', 'DPI stage'],
  motionSync: ['Motion Sync', 'Motion Sync'], angleSnapping: ['角度吸附', 'Angle snapping'], angleTuning: ['角度校正', 'Angle tuning'],
  sleepTimeout: ['自动休眠', 'Automatic sleep'], buttonMapping: ['按键映射', 'Button mapping'], settingGroup: ['设置', 'Settings'],
  dpiTable: ['DPI 档位表', 'DPI stage table'], dpiColor: ['档位颜色', 'Stage color'], buttonAction: ['按键功能', 'Button action'],
  keyboardBinding: ['按键绑定', 'Key binding'], buttonParameters: ['按键参数', 'Button parameters'], macro: ['宏', 'Macro'],
  deleteMacro: ['删除宏', 'Delete macro'], macroBinding: ['宏绑定', 'Macro binding'],
};

/** One sentence for a write that settled while the device page was not visible. */
export function awayOutcomeText(record: OperationRecord, locale: 'zh' | 'en'): string {
  const en = locale === 'en';
  const name = OPERATION_NAMES[record.label.kind]?.[en ? 1 : 0] ?? (en ? 'Setting' : '设置');
  const stage = record.label.stage === undefined ? '' : en ? ` (stage ${record.label.stage})` : `（档位 ${record.label.stage}）`;
  const value = record.label.value === undefined ? '' : ` ${record.label.value}`;
  const subject = `${name}${stage}${value}`;
  if (record.outcome.kind === 'confirmed') return en ? `While you were away, ${subject} was written.` : `你离开设备页时，${subject} 已写入。`;
  if (record.outcome.kind === 'conflict') return en ? `While you were away, ${subject} was not written: the device settings had changed. Read again and review your draft.` : `你离开设备页时，${subject} 未写入：设备设置已改变。请重新读取并确认草稿。`;
  return en ? `While you were away, ${subject} did not finish. The device may have changed. Read it again to check its current values.` : `你离开设备页时，${subject} 未完成，设备可能已改变。请重新读取确认当前值。`;
}

export function HardwareSession({ device, snapshot, connected, reportedSupport, onStatusChange, deviceTools, visible = true }: {
  device: HidDevice;
  snapshot: DeviceSnapshot;
  connected: boolean;
  reportedSupport: SupportMatch | null;
  onStatusChange: (phase: HardwareSessionPhase) => void;
  deviceTools?: ReactNode;
  /** False while the device page is hidden. The session keeps running either way. */
  visible?: boolean;
}) {
  const { locale, t } = useI18n();
  const l = useCallback((zh: string, en: string) => locale === 'en' ? en : zh, [locale]);
  const id = useId();
  const adapter = useMemo(() => matchRuntimeAdapter(device), [device]);
  // The session belongs to the device host, not to this view. Unmounting this
  // component (another tab, another interface, a catalog connect) keeps it.
  const host = useMemo(() => adapter ? deviceHostFor(device, { load: target => loadMouseSessionFactory(target, { confirmRead: true }) }) : null, [adapter, device]);
  const hostSnapshot = useSyncExternalStore(host?.subscribe ?? noHostSubscription, host?.getSnapshot ?? emptyHostSnapshot, host?.getSnapshot ?? emptyHostSnapshot);
  const macroDraftCache = useMemo(() => retainedMacroDraftsFor(device), [device]);
  const dpiDraftStore = useMemo(() => retainedDpiDraftsFor(device), [device]);
  const buttonDraftCache = useMemo(() => retainedButtonDraftsFor(device), [device]);
  const settingDraftCache = useMemo(() => retainedSettingDraftsFor(device), [device]);
  const alive = useRef(true);
  const [lookupConsent, setLookupConsent] = useState(false);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [lookup, setLookup] = useState<SupportMatch | null>(null);
  const [dpiTargetError, setDpiTargetError] = useState('');
  const lookupRequest = useRef(0);
  const lookupLock = useRef(false);
  const support = reportedSupport || lookup;
  const phase = hostSnapshot.phase;
  const operation: Operation = phase.kind === 'busy' ? phase.operation : null;
  const writePhase = phase.kind === 'busy' && phase.operation === 'write' ? phase.step : null;
  const state = hostSnapshot.state;
  const dpiSessionId = hostSnapshot.sessionId;
  const sessionClosed = phase.kind === 'closed';
  const eventText = hostEventText(hostSnapshot.event, locale);
  const error = eventText.error || dpiTargetError;
  const driverLoadFailed = hostSnapshot.event?.kind === 'failed' && (hostSnapshot.event.cause as { code?: unknown } | null)?.code === 'MOUSE_DRIVER_LOAD_FAILED';
  const notice = eventText.notice;
  const available = connected && !sessionClosed && !!adapter;
  const busy = operation !== null;
  const readbackStale = !!state && (!available || !!error || operation === 'connect');
  const awayResult = visible ? hostSnapshot.outcomes.find(record => !record.seen && record.settledWhileUnobserved) : undefined;

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; lookupRequest.current += 1; };
  }, [device]);

  useEffect(() => {
    // The panel ignores phases for a disconnected selection.
    if (connected) onStatusChange(hostStatusPhase(hostSnapshot, !!adapter));
  }, [adapter, connected, hostSnapshot, onStatusChange]);

  useEffect(() => host && visible ? host.observe() : undefined, [host, visible]);

  useEffect(() => {
    // The parent only mounts this after Connect / Restore chose an authorized
    // interface. Never enumerate or probe other devices to populate the UI.
    // A host that already holds a session (another tab, an earlier mount) is reused as is.
    if (!host || !connected) return;
    const timer = setTimeout(() => {
      if (host.reviveAfterUnplug() || host.getSnapshot().phase.kind === 'idle') void host.connect();
    }, 0);
    return () => clearTimeout(timer);
  }, [host, connected]);

  /** Run one write through the host and hand the published state back to the control that asked. */
  async function write(label: OperationLabel, action: (current: MouseSession) => Promise<DeviceRuntimeState>): Promise<DeviceRuntimeState | undefined> {
    if (!host) return undefined;
    setDpiTargetError('');
    host.markSeen();
    const result = await host.write(label, action);
    return result?.record.outcome.kind === 'confirmed' ? result.state ?? undefined : undefined;
  }

  function closeSession() {
    void host?.close();
  }

  function readSettings() {
    setDpiTargetError('');
    void host?.refresh();
  }

  function applySetting(kind: HardwareWriteKind, value: number, stage?: number) {
    const current = host?.activeSession ?? null;
    if (busy || !available || !current || !canDispatchHardwareWrite(state, current, kind, value, stage)) return;
    // Apply (or the explicitly labelled stage radio) is the write instruction.
    // Every operation uses the host's single-flight lock and the session's readback path.
    return write({ kind, value, ...(stage === undefined ? {} : { stage }) }, session => performHardwareWrite(session, kind, value, stage));
  }

  async function applyDpi(request: DpiOperationRequest) {
    const current = host?.activeSession ?? null;
    if (busy || !available || readbackStale || !current) return;
    if (!canDispatchDpiOperation(state, current, request)) {
      setDpiTargetError(l('DPI 编辑目标或设置已改变，请重新读取并确认草稿。', 'The DPI target or settings changed. Read again and review your draft.'));
      return;
    }
    const captured = structuredClone(request);
    return write({ kind: 'dpi' }, async session => {
      const result = await performDpiOperation(session, captured);
      if (result.kind === 'conflict') throw new DpiOperationConflict(result.reason);
      if (result.kind !== 'confirmed') throw new Error(result.kind === 'uncertain'
        ? l(`DPI 结果未确认，设备可能已改变。${result.reason}`, `DPI is unconfirmed; the device may have changed. ${result.reason}`) : result.reason);
      return result.state;
    });
  }

  async function applyCommand(command: HardwareCommand) {
    const current = host?.activeSession ?? null;
    if (busy || !available || !current || !canDispatchHardwareCommand(state, current, command)) return;
    // Structured multi-field writes use the same single-flight lifecycle and
    // readback path as scalar controls.
    const captured = structuredClone(command);
    const sessionId = dpiSessionId;
    const next = await write({ kind: captured.kind }, session => performHardwareCommand(session, captured));
    if (next) confirmMacroDraftWrite(macroDraftCache, captured, next, sessionId);
    return next;
  }

  async function findCandidates() {
    if (!lookupConsent || lookupLock.current) return;
    lookupLock.current = true;
    const token = ++lookupRequest.current;
    setLookupBusy(true);
    setLookupError('');
    try {
      const result = await api<SupportMatch>('/support/match', { method: 'POST', body: JSON.stringify({
        schemaVersion: 1, consentVersion: 'support-lookup-v1', consent: true,
        device: { vendorId: snapshot.vendorId, productId: snapshot.productId, collections: snapshot.collections },
      }) });
      if (alive.current && token === lookupRequest.current) setLookup(result);
    } catch (cause) {
      if (alive.current && token === lookupRequest.current) setLookupError(cause instanceof Error ? cause.message : l('查询失败，请重试。', 'Lookup failed. Please try again.'));
    } finally {
      if (alive.current && token === lookupRequest.current) { lookupLock.current = false; setLookupBusy(false); }
    }
  }

  return <section className="hardware-session" aria-label={l('鼠标设置', 'Mouse settings')} data-hardware-session="true">
    {(busy || !connected || sessionClosed || error || notice) && <div className="hs-statusbar" aria-live="polite">
      <p className={error ? 'hs-error hs-error-visible' : undefined} role={error ? 'alert' : 'status'}>{busy ? <><LoaderCircle size={15} className="animate-spin"/>{operation === 'write' ? hardwareSessionPhaseLabel(writePhase ?? 'applying', locale) : operation === 'close' ? l('正在断开…', 'Disconnecting…') : l('正在读取设置…', 'Reading settings…')}</> : error ? <>{t(error)}{notice && <> {notice}</>}</> : !connected ? l('USB 设备已断开，设置操作已停止。', 'The USB device disconnected. Settings operations stopped.') : notice || l('配置连接已停止。', 'Configuration connection stopped.')}</p>
      {adapter && connected && !busy && (sessionClosed || error) && <button type="button" className="mc-button" onClick={driverLoadFailed ? () => window.location.reload() : readSettings}><RefreshCw size={15}/>{driverLoadFailed ? l('重新载入页面', 'Reload page') : l('重新读取', 'Read again')}</button>}
    </div>}
    {awayResult && <div className="hs-away-result" role="status" data-away-result={awayResult.outcome.kind}>
      <p>{awayOutcomeText(awayResult, locale)}</p>
      <button type="button" className="device-text-action" onClick={() => host?.markSeen()}>{l('知道了', 'Dismiss')}</button>
    </div>}
    {connected && !adapter && <div className="hs-unsupported" role="status"><Info size={18}/><div><h4>{l('当前接口没有可用的设置适配器', 'No settings adapter is available for this interface')}</h4><p>{l('USB 设备已选择，但 Driverless 无法读取此接口的设置。控件会保持无法使用；可以尝试该设备的其他 USB 接口、接收器或有线连接。', 'The USB device is selected, but Driverless cannot read settings from this interface. Controls remain unavailable; try another USB interface, receiver, or cable connection for this device.')}</p></div></div>}
    {available && state && !readbackStale && <div className="hs-devicebar">
      <div className="hs-devicebar-values"><span><Usb size={15}/>{(state.connection ?? adapter?.connection) === 'receiver' ? l('USB 接收器', 'USB receiver') : (state.connection ?? adapter?.connection) === 'wired' ? l('有线连接', 'Wired connection') : l('USB 连接', 'USB connection')}</span>{state.telemetry?.batteryPercent != null && <span><Battery size={16}/>{state.telemetry.batteryPercent}%{state.telemetry.charging ? l(' · 充电中', ' · Charging') : ''}</span>}</div>
      <button type="button" className="device-text-action" disabled={busy} onClick={readSettings}><RefreshCw size={14}/>{l('刷新设置', 'Refresh settings')}</button>
    </div>}
    {readbackStale && <p className="hs-stale-readback" role="status">{l('以下保留上次成功读取的设置，尚未确认设备当前值。重新读取后可继续修改。', 'The settings below are from the last successful read. Current device values are unconfirmed. Read again before making changes.')}</p>}
    <HardwareControls state={state} connected={available} readbackStale={readbackStale} busy={busy} onApply={applySetting} onApplyDpi={applyDpi} onApplyCommand={applyCommand} navigation="sidebar" macroDraftCache={macroDraftCache} buttonDraftCache={buttonDraftCache} settingDraftCache={settingDraftCache} dpiDraftStore={dpiDraftStore} dpiSessionId={dpiSessionId} deviceTools={<>
{adapter && state && <ProfileTransfer device={device} state={state} sessionId={dpiSessionId}
      fresh={available && !readbackStale && phase.kind === 'ready'} enabled={available && !busy && !readbackStale}
      session={host?.activeSession ?? null} vendorId={snapshot.vendorId} productId={snapshot.productId}
      dpiDraftStore={dpiDraftStore} settingDraftCache={settingDraftCache} onApply={applySetting} onApplyDpi={applyDpi}/>}
<details className="hs-technical">
      <summary>{l('会话、回读与导出', 'Session, readback and export')}</summary>
      <div className="hs-technical-body">
        {adapter && <>
          <dl className="hs-identity"><div><dt>{l('适配器', 'Adapter')}</dt><dd><code>{adapter.adapterId}</code></dd></div><div><dt>{l('连接方式', 'Connection')}</dt><dd>{(state?.connection ?? adapter.connection) === 'receiver' ? l('接收器', 'Receiver') : (state?.connection ?? adapter.connection) === 'wired' ? l('有线', 'Wired') : l('未知', 'Unknown')}</dd></div><div><dt>{l('读写范围', 'Control scope')}</dt><dd>{(state?.writeMode ?? adapter.writeMode) === 'read-only' ? l('只读', 'Read only') : (state?.writeMode ?? adapter.writeMode) === 'experimental-device' ? l('设备当前配置', 'Current device configuration') : l('当前活动会话', 'Active session')}</dd></div></dl>
          <div className="hs-toolbar"><Button variant="outline" disabled={!connected || busy} onClick={driverLoadFailed ? () => window.location.reload() : readSettings}><RefreshCw/>{driverLoadFailed ? l('重新载入页面', 'Reload page') : l('重新读取设置', 'Read settings again')}</Button>{(state || busy) && <Button variant="outline" onClick={closeSession} disabled={operation === 'close'}><Unplug/>{busy ? l('取消并关闭', 'Cancel and close') : l('关闭会话', 'Close session')}</Button>}</div>
        </>}
        {state && available && !readbackStale && <div className="hs-readback" aria-label={l('设备回读值', 'Device readback values')}>
          <p className="hs-readback-caption"><CheckCircle2 size={15}/>{l('本次设备响应', 'Current device response')}<span>{state.protocolVersion}</span></p>
          {state.telemetry && <ReadOnlyTelemetry telemetry={state.telemetry} readOnly={state.writeMode === 'read-only'}/>}
          <Button variant="outline" disabled={busy} onClick={() => downloadJson({ schemaVersion: 1, evidenceKind: 'user-readback-unreviewed', observedAt: new Date().toISOString(), device: { vendorId: snapshot.vendorId, productId: snapshot.productId, collections: snapshot.collections }, state }, 'driverless-readback.json')}><Download/>{l('导出本次回读证据', 'Export this readback')}</Button>
        </div>}
        {!!adapter?.evidence.length && <details className="hs-evidence"><summary>{l('协议来源与适配范围', 'Protocol sources and scope')}</summary><p>{l('来源资料与当前设备的实机验证分别记录。', 'Source evidence and validation of this device are recorded separately.')}</p>{adapter.evidence.map((source, index) => { const url = sourceLink(source); return url ? <a key={source} href={url} target="_blank" rel="noreferrer">{l('协议来源', 'Protocol source')} {index + 1}<ExternalLink size={13}/></a> : <p key={source}>{source}</p>; })}</details>}
    <details className="hs-pairing"><summary>{l('接收器对码与连接帮助', 'Receiver pairing and connection help')}</summary><p>{l('浏览器授权只允许网站访问 HID 接口，不会把鼠标与接收器配对。本版本没有经过实机验证的对码适配器，因此对码命令保持关闭。', 'Browser permission grants access to a HID interface. It does not pair a mouse with its receiver. This version has no hardware-verified pairing adapter, so pairing commands remain disabled.')}</p><ol><li>{l('确认鼠标与接收器属于相同品牌、型号和无线代际。', 'Confirm the mouse and receiver share the correct brand, model and wireless generation.')}</li><li>{l('优先使用厂商官方配对工具，或用 USB 数据线接入鼠标。', 'Use the manufacturer’s official pairing tool, or connect the mouse with a USB data cable.')}</li><li>{l('完成后关闭厂商工具，回到本页重新选择设备。共用 VID:PID 的接收器仍需核验内部型号。', 'Close the vendor tool afterward and select the device again here. Receivers with shared VID:PID values still require internal model verification.')}</li></ol><div className="hs-pairing-tools"><a href="https://support.logi.com/hc/en-us/articles/4410826049303-Using-the-Device-Pairing-Tool-in-G-HUB" target="_blank" rel="noreferrer">Logitech LIGHTSPEED / G HUB<ExternalLink size={13}/></a><a href="https://logiwebconnect.com/" target="_blank" rel="noreferrer">Logitech Bolt / Web Connect<ExternalLink size={13}/></a><a href="https://bbb.pulsar.gg/" target="_blank" rel="noreferrer">Pulsar Bibimbap<ExternalLink size={13}/></a></div><p>{l('Bolt 工具不适用于 LIGHTSPEED；Bibimbap 仅适用于官网明确列出的型号。请先在对应官网核对兼容性。', 'The Bolt tool does not support LIGHTSPEED. Bibimbap is limited to models explicitly listed by its official site. Verify compatibility there first.')}</p></details>

    <section className="hs-support" aria-labelledby={`${id}-support-title`}>
      <h4 id={`${id}-support-title`}>{l('查询型号', 'Model lookup')}</h4>
      {support ? <><p className="hs-support-summary">{support.knownDescriptor ? l('数据库中已有相同描述指纹。', 'The database already contains this descriptor fingerprint.') : l('当前描述指纹尚未归入已知记录。', 'This descriptor fingerprint has not yet been grouped into a known record.')} {support.candidates.length ? l('以下是 USB 编号相符的候选资料，不能作为开启控制的依据。', 'These catalog candidates share USB IDs. They do not authorize hardware controls.') : l('暂未找到 USB 编号匹配的目录候选，可通过上方「贡献设备资料」加入研究队列。', 'No catalog candidates match these USB IDs yet. Use Share device details above to join the research queue.')}</p>{!!support.candidates.length && <ul className="hs-candidates">{support.candidates.map(candidate => { const url = sourceLink(candidate.sourceUrl); return <li key={`${candidate.sourceId}:${candidate.id}`}><div><strong>{candidate.brand} {candidate.model}</strong><span>{candidate.protocol} / {l('目录线索，未授权控制', 'Catalog hint, controls not authorized')}</span></div>{url && <a href={url} target="_blank" rel="noreferrer" aria-label={`${l('查看来源', 'View source')}: ${candidate.model}`}><ExternalLink size={15}/></a>}</li>; })}</ul>}<p className="hs-support-fingerprint"><span>{l('结构指纹', 'Descriptor fingerprint')}</span><code>{support.fingerprint}</code></p></> : <><p>{l('查询仅上传 USB 编号和 HID 报告格式，不包含设备名、序列号、按键或移动数据。查询本身不会创建上报；贡献资料需要另行确认。', 'Lookup sends only USB IDs and HID report formats. It excludes device names, serial numbers, button presses and movement. Lookup does not create a report; contributing one requires separate confirmation.')}</p><div className="hs-consent"><Checkbox id={`${id}-lookup-consent`} checked={lookupConsent} onCheckedChange={value => setLookupConsent(value === true)} disabled={lookupBusy}/><Label htmlFor={`${id}-lookup-consent`}>{l('同意发送这些描述信息进行兼容性查询', 'I agree to send these descriptors for compatibility lookup')}</Label></div><Button variant="outline" onClick={() => void findCandidates()} disabled={!lookupConsent || lookupBusy}>{lookupBusy ? <LoaderCircle className="animate-spin"/> : <Search/>}{lookupBusy ? l('查询中', 'Looking up') : l('查询候选型号', 'Find candidate models')}</Button></>}
      {lookupError && <p className="hs-error" role="alert">{t(lookupError)}</p>}
    </section>

      </div>
    </details>
{deviceTools}</>}/>


  </section>;
}
