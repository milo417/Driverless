'use client';

import { Battery, Info, LoaderCircle, RefreshCw, Usb } from 'lucide-react';
import type { DeviceRuntimeState, RuntimeAdapterMatch } from '@/lib/hid-client';
import { useI18n } from '@/lib/i18n';
import type { HostEvent, HostOperation, HostSnapshot, OperationRecord } from '@/lib/device-app/session-host';
import { observeWriteProgress, type DeviceWritePhase } from '@/lib/protocols/write-progress';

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
  context: () => { alive: boolean; generation: number; session: EventTarget | null; operation: HostOperation | null },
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

/** Status line text for the host's latest event. */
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

interface HardwareSessionStatusProps {
  adapter: RuntimeAdapterMatch | null;
  connected: boolean;
  operation: HostOperation | null;
  writePhase: DeviceWritePhase | null;
  sessionClosed: boolean;
  error: string;
  notice: string;
  driverLoadFailed: boolean;
  awayResult?: OperationRecord;
  currentReadback: DeviceRuntimeState | null;
  readbackStale: boolean;
  onRead: () => void;
  onRetry: () => void;
  onDismissOutcome: () => void;
}

export function HardwareSessionStatus({
  adapter, connected, operation, writePhase, sessionClosed, error, notice,
  driverLoadFailed, awayResult, currentReadback, readbackStale, onRead, onRetry, onDismissOutcome,
}: HardwareSessionStatusProps) {
  const { locale, t } = useI18n();
  const l = (zh: string, en: string) => locale === 'en' ? en : zh;
  const busy = operation !== null;
  const connection = currentReadback?.connection ?? adapter?.connection;
  const telemetry = currentReadback?.telemetry;
  let statusText;
  if (busy) {
    const progress = operation === 'write'
      ? hardwareSessionPhaseLabel(writePhase ?? 'applying', locale)
      : operation === 'close' ? l('正在断开…', 'Disconnecting…') : l('正在读取设置…', 'Reading settings…');
    statusText = <><LoaderCircle size={15} className="animate-spin"/>{progress}</>;
  } else if (error) {
    statusText = <>{t(error)}{notice && <> {notice}</>}</>;
  } else if (!connected) {
    statusText = l('USB 设备已断开，设置操作已停止。', 'The USB device disconnected. Settings operations stopped.');
  } else {
    statusText = notice || l('配置连接已停止。', 'Configuration connection stopped.');
  }

  return <>
    {(busy || !connected || sessionClosed || error || notice) && <div className="hs-statusbar" aria-live="polite">
      <p className={error ? 'hs-error hs-error-visible' : undefined} role={error ? 'alert' : 'status'}>{statusText}</p>
      {adapter && connected && !busy && (sessionClosed || error) && <button type="button" className="mc-button" onClick={onRetry}>
        <RefreshCw size={15}/>{driverLoadFailed ? l('重新载入页面', 'Reload page') : l('重新读取', 'Read again')}
      </button>}
    </div>}
    {awayResult && <div className="hs-away-result" role="status" data-away-result={awayResult.outcome.kind}>
      <p>{awayOutcomeText(awayResult, locale)}</p>
      <button type="button" className="device-text-action" onClick={onDismissOutcome}>{l('知道了', 'Dismiss')}</button>
    </div>}
    {connected && !adapter && <div className="hs-unsupported" role="status">
      <Info size={18}/>
      <div>
        <h4>{l('当前接口没有可用的设置适配器', 'No settings adapter is available for this interface')}</h4>
        <p>{l('USB 设备已选择，但 Driverless 无法读取此接口的设置。控件会保持无法使用；可以尝试该设备的其他 USB 接口、接收器或有线连接。', 'The USB device is selected, but Driverless cannot read settings from this interface. Controls remain unavailable; try another USB interface, receiver, or cable connection for this device.')}</p>
      </div>
    </div>}
    {currentReadback && <div className="hs-devicebar">
      <div className="hs-devicebar-values">
        <span><Usb size={15}/>{connection === 'receiver' ? l('USB 接收器', 'USB receiver') : connection === 'wired' ? l('有线连接', 'Wired connection') : l('USB 连接', 'USB connection')}</span>
        {telemetry?.batteryPercent != null && <span><Battery size={16}/>{telemetry.batteryPercent}%{telemetry.charging ? l(' · 充电中', ' · Charging') : ''}</span>}
      </div>
      <button type="button" className="device-text-action" disabled={busy} onClick={onRead}>
        <RefreshCw size={14}/>{l('刷新设置', 'Refresh settings')}
      </button>
    </div>}
    {readbackStale && <p className="hs-stale-readback" role="status">{l('以下保留上次成功读取的设置，尚未确认设备当前值。重新读取后可继续修改。', 'The settings below are from the last successful read. Current device values are unconfirmed. Read again before making changes.')}</p>}
  </>;
}
