"use client";

import { useEffect, useId, useMemo, useState, useSyncExternalStore } from 'react';
import { useI18n } from '@/lib/i18n';
import { loadMouseSessionFactory, matchRuntimeAdapter, type HidDevice } from '@/lib/hid-client';
import { deviceHostFor, type DeviceSessionHost } from '@/lib/device-app/session-host';
import { applyCurrentDpi, currentDpi, currentDpiBaseline } from '@/lib/device-app/current-dpi';
import { dpiDomainContains } from '@/lib/protocols/dpi-operations';
import { canDispatchHardwareWrite } from '@/lib/protocols/control-actions';

export function CurrentMouseDpi({ device, connected }: { device: HidDevice; connected: boolean }) {
  const { locale } = useI18n();
  const host = useMemo(() => matchRuntimeAdapter(device)
    ? deviceHostFor(device, { load: target => loadMouseSessionFactory(target, { confirmRead: true }) }) : null, [device]);
  if (!connected || !host) {
    const en = locale === 'en';
    const event = host?.getSnapshot().event;
    let message = en ? 'Driverless cannot read DPI from this mouse interface.' : 'Driverless 暂时无法从这个鼠标接口读取 DPI。';
    if (!connected) message = event && 'interruptedWrite' in event && event.interruptedWrite
      ? en ? 'Mouse disconnected before the change was confirmed. Reconnect to check its DPI.' : '鼠标在回读确认前断开了。请重新连接，核对当前 DPI。'
      : en ? 'Mouse disconnected. Reconnect to read its DPI.' : '鼠标已断开，重新连接后可读取 DPI。';
    return <section className="current-dpi"><p className="current-dpi__status" role="status">{message}</p></section>;
  }
  return <ConnectedDpi host={host}/>;
}

function ConnectedDpi({ host }: { host: DeviceSessionHost }) {
  const { locale } = useI18n();
  const l = (zh: string, en: string) => locale === 'en' ? en : zh;
  const id = useId();
  const snapshot = useSyncExternalStore(host.subscribe, host.getSnapshot, host.getSnapshot);
  const { phase, event, sessionId, state } = snapshot;
  const [draft, setDraft] = useState<{ baseline: string; raw: string }>();
  const [confirmed, setConfirmed] = useState<typeof state>(null);

  useEffect(() => {
    const stop = host.observe();
    const timer = setTimeout(() => {
      const phase = host.getSnapshot().phase;
      if (phase.kind === 'idle' || phase.kind === 'closed' && (phase.by === 'released' || host.reviveAfterUnplug())) {
        host.reclaim();
        void host.refresh();
      }
    }, 0);
    return () => { stop(); clearTimeout(timer); };
  }, [host]);

  const ready = phase.kind === 'ready';
  const writing = phase.kind === 'busy' && phase.operation === 'write';
  const reading = phase.kind === 'idle' || phase.kind === 'busy' && !writing;
  const observed = state ? currentDpi(state) : {};
  const baseline = state ? currentDpiBaseline(state, sessionId) : '';
  const raw = draft?.baseline === baseline ? draft.raw : String(observed.x ?? '');
  const value = Number(raw);
  const domain = observed.domain;
  const canEdit = !!state && !!domain && observed.x !== undefined && (observed.offer ? !!host.activeSession?.dpiOperations : typeof host.activeSession?.setDpi === 'function');
  const valid = !!domain && /^\d+$/.test(raw) && dpiDomainContains(domain, value);
  const changed = value !== observed.x || observed.axes === 'xy' && observed.y !== undefined && value !== observed.y;
  const canApply = ready && valid && changed && !!draft && draft.baseline === baseline && canEdit
    && (observed.offer || canDispatchHardwareWrite(state, host.activeSession, 'dpi', value));
  const interrupted = event && 'interruptedWrite' in event && event.interruptedWrite;
  const loadFailed = event?.kind === 'failed' && (event.cause as { code?: string } | null)?.code === 'MOUSE_DRIVER_LOAD_FAILED';
  let status: string;
  if (reading) status = l('正在从鼠标读取 DPI…', 'Reading DPI from the mouse…');
  else if (writing) status = l('正在应用并读取鼠标确认…', 'Applying DPI and checking the mouse…');
  else if (event?.kind === 'failed' && event.conflict) status = l('当前档位或 DPI 已改变。请重新读取，再确认要应用的值。', 'The active setting changed. Read again and review the new value.');
  else if (interrupted || event?.kind === 'failed' && event.operation === 'write') status = l('未能确认写入结果。请重新读取鼠标的当前 DPI。', 'The change could not be confirmed. Read the mouse again to check its DPI.');
  else if (loadFailed) status = l('无法加载鼠标驱动。请重新载入页面，再连接鼠标。', 'The mouse driver could not load. Reload the page and reconnect.');
  else if (!ready) status = l('无法读取鼠标。请检查连接后重试。', 'Could not read the mouse. Check the connection and try again.');
  else if (observed.x === undefined && observed.y === undefined) status = l('鼠标未报告可确认的当前 DPI。', 'The mouse did not report a current DPI.');
  else if (!canEdit) status = l('这是鼠标报告的配置值，仅供查看。', 'This is the configured DPI reported by the mouse. It is read-only.');
  else if (state === confirmed) {
    const x = observed.x!.toLocaleString(locale);
    const reading = observed.y !== undefined && observed.y !== observed.x ? `X ${x} / Y ${observed.y.toLocaleString(locale)}` : x;
    status = l(`已从鼠标回读确认 ${reading} DPI。`, `Mouse confirmed ${reading} DPI.`);
  } else status = '';

  async function apply() {
    if (!canApply || !state || host.getSnapshot() !== snapshot) return;
    const result = await host.write({ kind: 'dpi', value }, session => applyCurrentDpi(state, session, value, () => host.activeSession === session && host.writing));
    if (result?.record.outcome.kind === 'confirmed') setConfirmed(result.state);
  }

  const showReading = (ready || writing) && (observed.x !== undefined || observed.y !== undefined);
  const invalid = draft?.baseline === baseline && !valid;
  const limits = domain?.kind === 'grid' ? l(`${domain.min.toLocaleString(locale)}–${domain.max.toLocaleString(locale)} DPI，每 ${domain.step} 一档。`,
    `${domain.min.toLocaleString(locale)}–${domain.max.toLocaleString(locale)} DPI, in steps of ${domain.step}.`) : undefined;
  const values = domain?.kind === 'values' ? domain.values : undefined;
  return <section className="current-dpi" aria-label={l('鼠标灵敏度', 'Mouse sensitivity')}>
    <h2 className="current-dpi__label">{state && !canEdit && showReading ? l('设备报告的 DPI', 'Reported DPI') : l('当前 DPI', 'Current DPI')}</h2>
    {showReading && <div className="current-dpi__reading"><strong>{observed.x === undefined ? 'Y ' : ''}{(observed.x ?? observed.y)!.toLocaleString(locale)}</strong><span>DPI</span>
      {observed.x !== undefined && observed.y !== undefined && observed.y !== observed.x && <small>{l('X 轴', 'X axis')} · Y {observed.y.toLocaleString(locale)} DPI</small>}
    </div>}
    {(ready || writing) && canEdit && state?.dpi?.softwareControlTarget && <p className="current-dpi__hint">{l('应用 DPI 会从板载配置切换到软件控制。', 'Applying DPI switches this mouse from its onboard profile to software control.')}</p>}
    {(ready || writing) && canEdit && <form className="current-dpi__form" onSubmit={event => { event.preventDefault(); void apply(); }}>
      <label htmlFor={id}>{observed.axes === 'x' ? l('新 DPI（X 轴）', 'New DPI (X axis)') : observed.axes === 'xy' && observed.x !== observed.y && observed.y !== undefined ? l('新 DPI（X 和 Y 轴）', 'New DPI (both axes)') : l('新 DPI', 'New DPI')}</label>
      {values && values.length <= 40 ? <select className="current-dpi__input" id={id} disabled={!ready} value={raw} onChange={event => setDraft({ baseline, raw: event.target.value })}>
        {!values.includes(observed.x!) && <option value={observed.x!} disabled>{observed.x}</option>}
        {values.map(option => <option key={option} value={option}>{option}</option>)}
      </select> : <input className="current-dpi__input" id={id} type="number" inputMode="numeric" min={domain?.kind === 'grid' ? domain.min : undefined} max={domain?.kind === 'grid' ? domain.max : undefined} step={domain?.kind === 'grid' && (domain.min - domain.origin) % domain.step === 0 ? domain.step : 'any'} value={raw} disabled={!ready}
        aria-invalid={invalid || undefined} aria-describedby={limits || invalid || values ? `${id}-hint` : undefined} list={values ? `${id}-values` : undefined}
        onChange={event => setDraft({ baseline, raw: event.target.value })}/>}
      <button className="current-dpi__apply" type="submit" disabled={!canApply}>{l('应用 DPI', 'Apply DPI')}</button>
      {values && values.length > 40 && <datalist id={`${id}-values`}>{values.map(option => <option key={option} value={option}/>)}</datalist>}
      {(limits || invalid || values && values.length > 40) && <p className="current-dpi__hint" id={`${id}-hint`}>{invalid ? l('请输入鼠标支持的 DPI 值。', 'Enter a DPI value supported by this mouse.') : ''} {limits ?? (values ? l('从鼠标支持的 DPI 中选择。', 'Choose one of the DPI values supported by the mouse.') : '')}</p>}
    </form>}
    <p role="status" className="current-dpi__status">{status}</p>
    {phase.kind !== 'busy' && phase.kind !== 'idle' && <button className="current-dpi__retry" type="button" onClick={() => loadFailed ? window.location.reload() : void host.refresh()}>{loadFailed ? l('重新载入页面', 'Reload page') : l('重新读取 DPI', 'Read DPI again')}</button>}
  </section>;
}
