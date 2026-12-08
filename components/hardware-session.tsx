"use client";

import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n';
import { loadMouseSessionFactory, matchRuntimeAdapter, type DeviceRuntimeState, type DeviceSnapshot, type HidDevice, type MouseSession } from '@/lib/hid-client';
import { HardwareControls } from '@/components/mouse-controls/hardware-controls';
import { ProfileTransfer } from '@/components/mouse-controls/profile-transfer';
import { canDispatchDpiOperation, canDispatchHardwareWrite, performDpiOperation, performHardwareWrite, type HardwareWriteKind } from '@/lib/protocols/control-actions';
import { DpiOperationConflict, type DpiOperationRequest } from '@/lib/protocols/dpi-operations';
import { retainedDpiDraftsFor } from '@/lib/protocols/dpi-drafts';
import { retainedButtonDraftsFor } from '@/lib/protocols/button-drafts';
import { retainedSettingDraftsFor } from '@/lib/protocols/setting-drafts';
import { canDispatchHardwareCommand, performHardwareCommand, type HardwareCommand } from '@/lib/protocols/hardware-commands';
import { confirmMacroDraftWrite, retainedMacroDraftsFor } from '@/lib/protocols/macro-drafts';
import { deviceHostFor, type HostSnapshot, type OperationLabel } from '@/lib/device-app/session-host';
import { HardwareSessionStatus, hostEventText, hostStatusPhase, type HardwareSessionPhase } from './hardware-session-status';
import { TechnicalSessionTools, type SupportMatch } from './hardware-session-tools';
import './hardware-session.css';

export { performHardwareWrite } from '@/lib/protocols/control-actions';
export { awayOutcomeText, hardwareSessionErrorMessage, hardwareSessionPhaseLabel, hostEventText, hostStatusPhase, observeHardwareWriteProgress, type HardwareSessionPhase } from './hardware-session-status';
export { ReadOnlyTelemetry, type SupportMatch } from './hardware-session-tools';

const EMPTY_HOST: HostSnapshot = { phase: { kind: 'idle' }, state: null, sessionId: 'unread', event: null, outcomes: [] };
const noHostSubscription = () => () => {};
const emptyHostSnapshot = () => EMPTY_HOST;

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
  const { locale } = useI18n();
  const l = (zh: string, en: string) => locale === 'en' ? en : zh;
  const adapter = useMemo(() => matchRuntimeAdapter(device), [device]);
  // The session belongs to the device host, not to this view. Unmounting this
  // component (another tab, another interface, a catalog connect) keeps it.
  const host = useMemo(() => adapter ? deviceHostFor(device, { load: target => loadMouseSessionFactory(target, { confirmRead: true }) }) : null, [adapter, device]);
  const hostSnapshot = useSyncExternalStore(host?.subscribe ?? noHostSubscription, host?.getSnapshot ?? emptyHostSnapshot, host?.getSnapshot ?? emptyHostSnapshot);
  const macroDraftCache = useMemo(() => retainedMacroDraftsFor(device), [device]);
  const dpiDraftStore = useMemo(() => retainedDpiDraftsFor(device), [device]);
  const buttonDraftCache = useMemo(() => retainedButtonDraftsFor(device), [device]);
  const settingDraftCache = useMemo(() => retainedSettingDraftsFor(device), [device]);
  const [dpiTargetError, setDpiTargetError] = useState('');
  const phase = hostSnapshot.phase;
  const operation = phase.kind === 'busy' ? phase.operation : null;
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
  const readbackCurrent = available && !readbackStale;
  const awayResult = visible ? hostSnapshot.outcomes.find(record => !record.seen && record.settledWhileUnobserved) : undefined;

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
    // Apply (or the explicit stage activation button) is the write instruction.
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

  const retryRead = driverLoadFailed ? () => window.location.reload() : readSettings;

  return <section className="hardware-session" aria-label={l('鼠标设置', 'Mouse settings')} data-hardware-session="true">
    <HardwareSessionStatus
      adapter={adapter}
      connected={connected}
      operation={operation}
      writePhase={writePhase}
      sessionClosed={sessionClosed}
      error={error}
      notice={notice}
      driverLoadFailed={driverLoadFailed}
      awayResult={awayResult}
      currentReadback={readbackCurrent ? state : null}
      readbackStale={readbackStale}
      onRead={readSettings}
      onRetry={retryRead}
      onDismissOutcome={() => host?.markSeen()}
    />
    <HardwareControls
      state={state}
      connected={available}
      readbackStale={readbackStale}
      busy={busy}
      onApply={applySetting}
      onApplyDpi={applyDpi}
      onApplyCommand={applyCommand}
      navigation="sidebar"
      macroDraftCache={macroDraftCache}
      buttonDraftCache={buttonDraftCache}
      settingDraftCache={settingDraftCache}
      dpiDraftStore={dpiDraftStore}
      dpiSessionId={dpiSessionId}
      deviceTools={<>
        {adapter && state && <ProfileTransfer
          device={device}
          state={state}
          sessionId={dpiSessionId}
          fresh={readbackCurrent && phase.kind === 'ready'}
          enabled={readbackCurrent && !busy}
          session={host?.activeSession ?? null}
          vendorId={snapshot.vendorId}
          productId={snapshot.productId}
          dpiDraftStore={dpiDraftStore}
          settingDraftCache={settingDraftCache}
          onApply={applySetting}
          onApplyDpi={applyDpi}
        />}
        <TechnicalSessionTools
          device={device}
          snapshot={snapshot}
          reportedSupport={reportedSupport}
          adapter={adapter}
          state={state}
          connected={connected}
          operation={operation}
          readbackCurrent={readbackCurrent}
          driverLoadFailed={driverLoadFailed}
          onRead={retryRead}
          onClose={closeSession}
        />
        {deviceTools}
      </>}
    />
  </section>;
}
