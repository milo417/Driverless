'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useReducer, useState, type ReactNode } from 'react';
import {
  Battery,
  CheckCircle2,
  Download,
  ExternalLink,
  LoaderCircle,
  RefreshCw,
  Search,
  Unplug,
  Usb
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { useI18n } from '@/lib/i18n';
import { hardwareSessionPhaseLabel, type HardwareSessionPhase } from '@/lib/connect-flow';
import {
  api,
  downloadJson,
  type DeviceRuntimeState,
  type DeviceSnapshot,
  type MouseSession,
  type RuntimeAdapterMatch
} from '@/lib/hid';
import { HardwareControls, type HardwareControlsProps } from '@/components/mouse-controls/hardware-controls';
import { MacroDraftDownloads } from '@/components/mouse-controls/hardware-macros';
import {
  canDispatchDpiOperation,
  canDispatchHardwareWrite,
  performDpiOperation,
  performHardwareWrite,
  type HardwareWriteKind
} from '@/lib/protocols/control-actions';
import { DpiOperationConflict, type DpiOperationRequest } from '@/lib/protocols/dpi-operations';
import type { WriteResult } from '@/lib/protocols/write-result';
import { retainedDpiDraftsFor } from '@/lib/protocols/dpi-drafts';
import { retainedButtonDraftsFor } from '@/lib/protocols/button-drafts';
import { retainedSettingDraftsFor } from '@/lib/protocols/setting-drafts';
import { canDispatchHardwareCommand, performHardwareCommand } from '@/lib/protocols/hardware-commands';
import { confirmMacroDraftWrite, retainedMacroDraftsFor } from '@/lib/protocols/macro-drafts';
import { closeRetainedMouseSessions, retainedMouseSessionsFor } from '@/lib/protocols/session-cleanup';
import { deviceErrorData, type DeviceError } from '@/lib/protocols/core/device-error';
import { formatDeviceError } from '@/lib/protocols/core/error-text';
import { observeWriteProgress, type DeviceWritePhase } from '@/lib/protocols/write-progress';
import {
  sessionDiagnosticExport,
  sessionDiagnosticOutcome,
  type SessionDiagnosticOutcome
} from '@/lib/session-diagnostic';
import './hardware-session.css';

export interface SupportMatch {
  fingerprint: string;
  status: string;
  knownDescriptor: boolean;
  registryStatus?: string | null;
  candidates: Array<{
    sourceId: string;
    id: string;
    brand: string;
    model: string;
    protocol: string;
    sourceUrl: string;
    upstreamStatus: string;
  }>;
}

type Operation = 'connect' | 'read' | 'write' | 'close' | null;
export function observeHardwareWriteProgress(
  current: EventTarget,
  token: number,
  context: () => {
    generation: number;
    session: EventTarget | null;
    operation: Operation | 'unmounted';
  },
  onPhase: (phase: DeviceWritePhase) => void
): () => void {
  let active = true;
  const stop = observeWriteProgress(current, phase => {
    const now = context();
    if (active && now.generation === token && now.session === current && now.operation === 'write')
      onPhase(phase);
  });
  return () => {
    active = false;
    stop();
  };
}

/** A device error with a code shows its catalog sentence; any other error shows its own message. */
export function hardwareSessionErrorMessage(
  cause: unknown,
  locale: 'zh' | 'en',
  nativeAccess = false
): string {
  const en = locale === 'en';
  const data = deviceErrorData(cause);
  if (data && nativeAccess) {
    if (data.code === 'access-denied')
      return en
        ? 'The local companion could not open the selected native interface. Check its macOS permissions and other configuration apps, then pair again.'
        : '本地程序无法打开所选原生接口。请检查本地程序的 macOS 权限及其他配置程序，然后重新配对。';
    if (data.code === 'disconnected' || data.code === 'cancelled' || data.code === 'not-connected')
      return en
        ? 'The local Bridge session stopped. Pair and inspect an interface again to read current values.'
        : '本地 Bridge 会话已停止。请重新配对并检查接口以读取当前值。';
    if (data.code === 'timeout' || data.code === 'transport')
      return en
        ? 'The local companion connection did not finish. Current values are unconfirmed; pair again to read them.'
        : '本地程序连接未完成。当前设备值未经确认，请重新配对并读取。';
  }
  if (data) return formatDeviceError(data, locale);
  const message = cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : '';
  return message || (en ? 'The operation did not finish. Please retry.' : '操作未完成，请重试。');
}

/** The English diagnostic behind a catalog sentence, for the technical details. Empty when the message is already shown as is. */
export function hardwareSessionErrorDetail(cause: unknown): string {
  return deviceErrorData(cause)?.message ?? '';
}

/** Whether a failed operation may have changed the device. A device error knows; for any other error, only a write could have. */
export function hardwareSessionMayHaveChanged(cause: unknown, kind: Operation): boolean {
  return deviceErrorData(cause)?.mayHaveChanged ?? kind === 'write';
}

function sourceLink(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

export function ReadOnlyTelemetry({
  telemetry,
  readOnly = true
}: {
  readOnly?: boolean;
  telemetry: NonNullable<DeviceRuntimeState['telemetry']>;
}) {
  const { locale } = useI18n();
  const l = (zh: string, en: string) => (locale === 'en' ? en : zh);
  return (
    <>
      <dl className="hs-telemetry">
        {telemetry.dpiX !== undefined && telemetry.dpiY !== undefined && (
          <div>
            <dt>DPI X / Y</dt>
            <dd>
              {telemetry.dpiX} / {telemetry.dpiY}
            </dd>
          </div>
        )}
        {telemetry.dpiX !== undefined && telemetry.dpiY === undefined && (
          <div>
            <dt>DPI X</dt>
            <dd>{telemetry.dpiX}</dd>
          </div>
        )}
        {telemetry.pollingRateHz !== undefined && (
          <div>
            <dt>{l('回报率', 'Polling rate')}</dt>
            <dd>{telemetry.pollingRateHz} Hz</dd>
          </div>
        )}
        {telemetry.batteryPercent != null && (
          <div>
            <dt>{l('电量', 'Battery')}</dt>
            <dd>
              {telemetry.batteryPercent}%{telemetry.charging ? l(' / 充电中', ' / Charging') : ''}
            </dd>
          </div>
        )}
        {telemetry.batteryPercent === null && (
          <div>
            <dt>{l('电量', 'Battery')}</dt>
            <dd>{l('设备尚未提供', 'Not yet reported')}</dd>
          </div>
        )}
        {telemetry.firmware !== undefined && (
          <div>
            <dt>{l('固件', 'Firmware')}</dt>
            <dd>{telemetry.firmware}</dd>
          </div>
        )}
        {telemetry.sleepTimeoutSeconds !== undefined && (
          <div>
            <dt>{l('自动休眠', 'Automatic sleep')}</dt>
            <dd>
              {telemetry.sleepTimeoutSeconds === null
                ? l('关闭', 'Off')
                : `${telemetry.sleepTimeoutSeconds} ${l('秒', 'seconds')}`}
            </dd>
          </div>
        )}
        {telemetry.activeProfile !== undefined && (
          <div>
            <dt>{l('配置', 'Profile')}</dt>
            <dd>{telemetry.activeProfile}</dd>
          </div>
        )}
        {telemetry.activeStage !== undefined && (
          <div>
            <dt>{l('活动档位', 'Active stage')}</dt>
            <dd>{telemetry.activeStage}</dd>
          </div>
        )}
      </dl>
      <p className="hs-notice">
        {readOnly
          ? l(
              '以上为只读回读值，本适配器不开放修改。',
              'Readback values only. This adapter does not enable changes.'
            )
          : l('设置显示设备回读结果。', 'Settings show the values read back from the device.')}
      </p>
      {telemetry.dpiStages && (
        <div className="hs-stage-table">
          <table>
            <caption>{l('设备返回的 DPI 档位', 'DPI stages returned by the device')}</caption>
            <thead>
              <tr>
                <th>{l('档位', 'Stage')}</th>
                <th>X</th>
                <th>Y</th>
              </tr>
            </thead>
            <tbody>
              {telemetry.dpiStages.map((stage, index) => (
                <tr key={index}>
                  <th scope="row">
                    {index + 1}
                    {index + 1 === telemetry.activeStage ? ' ✓' : ''}
                  </th>
                  <td>{stage.x}</td>
                  <td>{stage.y}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/**
 * The notice for a write the session lost when it stopped. Its words are
 * chosen when it is shown, since the mouse may be unplugged only afterwards:
 * reconnect when it was, read again when it is still plugged in.
 */
const WRITE_CUT_OFF: unique symbol = Symbol('write cut off');

type SessionNotice = string | typeof WRITE_CUT_OFF;
type SessionProblem = { message: string; detail: string };
type SessionView = {
  owner: object;
  generation: number;
  readback: DeviceRuntimeState | null;
  diagnostic: { readAt: string | null; outcome: SessionDiagnosticOutcome | null };
} & (
  | { kind: 'idle' }
  | { kind: 'reading'; operation: 'connect' | 'read' }
  | { kind: 'writing'; phase: DeviceWritePhase | null }
  | { kind: 'closing'; readback: null; notice: string }
  | { kind: 'failed-open'; problem: SessionProblem; notice: string }
  | { kind: 'closed'; problem: SessionProblem | null; notice: SessionNotice }
);
type SessionViewAction =
  | { type: 'started'; operation: 'connect' | 'read' | 'write'; owner: object; generation: number }
  | { type: 'write-progress'; phase: DeviceWritePhase }
  | { type: 'readback-accepted'; readback: DeviceRuntimeState; readAt: string }
  | { type: 'conflict'; problem: SessionProblem; notice: string; outcome: SessionDiagnosticOutcome }
  | { type: 'failed'; problem: SessionProblem; notice: string; outcome: SessionDiagnosticOutcome }
  | {
      type: 'disconnected';
      problem: SessionProblem;
      interruptedWrite: boolean;
      generation: number;
      outcome: SessionDiagnosticOutcome;
    }
  | { type: 'invalid-offer'; message: string }
  | { type: 'close-started'; notice: string; generation: number; interruptedWrite: boolean }
  | { type: 'close-finished' }
  | { type: 'close-failed'; problem: SessionProblem; notice: string; outcome: SessionDiagnosticOutcome };

function initialSessionView(owner: object): SessionView {
  return { kind: 'idle', owner, generation: 0, readback: null, diagnostic: { readAt: null, outcome: null } };
}

function diagnosticAfterOutcome(view: SessionView, outcome: SessionDiagnosticOutcome) {
  return {
    ...view.diagnostic,
    outcome: {
      ...outcome,
      // Only a successful readback confirms what an interrupted write left on the mouse.
      mayHaveChanged: outcome.mayHaveChanged || view.diagnostic.outcome?.mayHaveChanged === true
    }
  };
}

function sessionViewReducer(view: SessionView, action: SessionViewAction): SessionView {
  const base = {
    owner: view.owner,
    generation: view.generation,
    readback: view.readback,
    diagnostic: view.diagnostic
  };
  switch (action.type) {
    case 'started': {
      const previous = view.owner === action.owner ? view : initialSessionView(action.owner);
      const next = {
        owner: previous.owner,
        generation: action.generation,
        readback: previous.readback,
        diagnostic: previous.diagnostic
      };
      return action.operation === 'write'
        ? { ...next, kind: 'writing', phase: null }
        : { ...next, kind: 'reading', operation: action.operation };
    }
    case 'write-progress':
      return view.kind === 'writing' ? { ...view, phase: action.phase } : view;
    case 'readback-accepted':
      return {
        ...base,
        kind: 'idle',
        readback: action.readback,
        diagnostic: { readAt: action.readAt, outcome: null }
      };
    case 'conflict':
      return {
        ...base,
        kind: 'failed-open',
        problem: action.problem,
        notice: action.notice,
        diagnostic: diagnosticAfterOutcome(view, action.outcome)
      };
    case 'failed':
      return {
        ...base,
        kind: 'closed',
        problem: action.problem,
        notice: action.notice,
        diagnostic: diagnosticAfterOutcome(view, action.outcome)
      };
    case 'disconnected':
      return {
        ...base,
        kind: 'closed',
        generation: action.generation,
        readback: view.readback,
        problem: action.problem,
        notice: action.interruptedWrite ? WRITE_CUT_OFF : '',
        diagnostic: diagnosticAfterOutcome(view, action.outcome)
      };
    case 'invalid-offer':
      return {
        ...base,
        kind: 'failed-open',
        readback: view.readback,
        problem: { message: action.message, detail: '' },
        notice: '',
        diagnostic: diagnosticAfterOutcome(
          view,
          sessionDiagnosticOutcome('write', 'invalid-offer', undefined, false)
        )
      };
    case 'close-started':
      return {
        ...base,
        kind: 'closing',
        generation: action.generation,
        readback: null,
        notice: action.notice,
        diagnostic: {
          readAt: null,
          outcome: sessionDiagnosticOutcome(
            'close',
            'closed',
            undefined,
            action.interruptedWrite || view.diagnostic.outcome?.mayHaveChanged === true
          )
        }
      };
    case 'close-finished':
      return view.kind === 'closing' ? { ...view, kind: 'closed', problem: null } : view;
    case 'close-failed':
      return {
        ...base,
        kind: 'closed',
        readback: null,
        problem: action.problem,
        notice: action.notice,
        diagnostic: diagnosticAfterOutcome(view, action.outcome)
      };
  }
}

export interface HardwareSelection {
  owner: object;
  createSession: () => MouseSession;
  access: 'webhid' | 'native';
  source?: 'native' | 'mock';
}

export function HardwareSession({
  selection,
  adapter,
  snapshot,
  connected,
  reportedSupport,
  onStatusChange,
  onReconnect,
  deviceTools
}: {
  selection: HardwareSelection;
  /** The driver that admitted the selected interface. */
  adapter: RuntimeAdapterMatch;
  snapshot: DeviceSnapshot;
  /** False when selection access is lost. Keep mounted to retain readback and drafts. */
  connected: boolean;
  reportedSupport: SupportMatch | null;
  onStatusChange: (phase: HardwareSessionPhase) => void;
  /** Opens the device chooser again after an unplug. */
  onReconnect?: () => void;
  deviceTools?: ReactNode;
}) {
  const { locale, t } = useI18n();
  const l = useCallback((zh: string, en: string) => (locale === 'en' ? en : zh), [locale]);
  const id = useId();
  const owner = selection.owner;
  const factory = useRef(selection.createSession);
  useEffect(() => {
    factory.current = selection.createSession;
  }, [selection.createSession]);
  const nativeAccess = selection.access === 'native';
  const session = useRef<MouseSession | null>(null);
  const macroDraftCache = useMemo(() => retainedMacroDraftsFor(owner), [owner]);
  const dpiDraftStore = useMemo(() => retainedDpiDraftsFor(owner), [owner]);
  const buttonDraftCache = useMemo(() => retainedButtonDraftsFor(owner), [owner]);
  const settingDraftCache = useMemo(() => retainedSettingDraftsFor(owner), [owner]);
  const sessionIdentity = useRef('unread');
  const [dpiSessionId, setDpiSessionId] = useState('unread');
  const closingSessions = useMemo(() => retainedMouseSessionsFor(owner), [owner]);
  const generation = useRef(0);
  // React dispatch is asynchronous; this ref admits one operation and blocks stale UI callbacks after unmount.
  const activeOperation = useRef<Operation | 'unmounted'>(null);
  const writeProgressCleanup = useRef<(() => void) | null>(null);
  const initialRead = useRef(false);
  const [storedView, dispatch] = useReducer(sessionViewReducer, owner, initialSessionView);
  // A different owner immediately hides evidence from the previous selection.
  const view = storedView.owner === owner ? storedView : initialSessionView(owner);
  const [lookupConsent, setLookupConsent] = useState(false);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [lookup, setLookup] = useState<SupportMatch | null>(null);
  const lookupRequest = useRef(0);
  const lookupLock = useRef(false);
  const support = reportedSupport || lookup;
  const state = view.readback;
  const operation: Operation =
    view.kind === 'reading'
      ? view.operation
      : view.kind === 'writing'
        ? 'write'
        : view.kind === 'closing'
          ? 'close'
          : null;
  const writePhase = view.kind === 'writing' ? view.phase : null;
  const sessionClosed = view.kind === 'closing' || view.kind === 'closed';
  const problem = view.kind === 'closed' || view.kind === 'failed-open' ? view.problem : null;
  const error = problem ? problem.message : '';
  const errorDetail = problem ? problem.detail : '';
  const notice = 'notice' in view ? view.notice : '';
  const available = connected && !sessionClosed;
  const busy = operation !== null;
  const readbackStale = !!state && (!available || !!error || operation === 'connect');
  const exportScope = useMemo(
    () => ({ owner, selection, snapshot, adapter, connected, view }),
    [owner, selection, snapshot, adapter, connected, view]
  );
  const activeExportScope = useRef<typeof exportScope | null>(null);

  useEffect(() => {
    activeExportScope.current = exportScope;
    return () => {
      activeExportScope.current = null;
    };
  }, [exportScope]);

  useEffect(() => {
    // This is the initial selection phase. Callback/dependency refreshes must
    // not replace the ready, applying, or failed phase of an existing session.
    if (!connected || initialRead.current) return;
    onStatusChange('usb-selected');
  }, [connected, onStatusChange]);

  useEffect(() => {
    activeOperation.current = null;
    initialRead.current = false;
    return () => {
      activeOperation.current = 'unmounted';
      generation.current += 1;
      lookupRequest.current += 1;
      writeProgressCleanup.current?.();
      writeProgressCleanup.current = null;
      const previous = session.current;
      session.current = null;
      if (previous) closingSessions.add(previous);
      previous?.cancel();
      void closeRetainedMouseSessions(closingSessions).catch(() => undefined);
    };
  }, [owner, closingSessions]);

  const handleDisconnect = useCallback(
    (current: MouseSession, event: Event) => {
      if (session.current !== current) return;
      const interruptedOperation = activeOperation.current;
      const interruptedWrite = activeOperation.current === 'write';
      writeProgressCleanup.current?.();
      writeProgressCleanup.current = null;
      generation.current += 1;
      activeOperation.current = null;
      closingSessions.add(current);
      session.current = null;
      const cause =
        (event as CustomEvent<DeviceError | undefined>).detail ??
        l('连接已停止，请重试。', 'The connection stopped. Please retry.');
      dispatch({
        type: 'disconnected',
        problem: {
          message: hardwareSessionErrorMessage(cause, locale, nativeAccess),
          detail: hardwareSessionErrorDetail(cause)
        },
        interruptedWrite,
        generation: generation.current,
        outcome: sessionDiagnosticOutcome(
          interruptedOperation === 'connect' ||
            interruptedOperation === 'read' ||
            interruptedOperation === 'write'
            ? interruptedOperation
            : 'disconnect',
          'disconnected',
          cause,
          interruptedWrite || hardwareSessionMayHaveChanged(cause, null)
        )
      });
      onStatusChange('failed');
    },
    [l, locale, nativeAccess, closingSessions, onStatusChange]
  );

  const run = useCallback(
    async <T,>(
      kind: Exclude<Operation, 'close' | null>,
      action: (current: MouseSession) => Promise<T>,
      accept: (result: T) => DeviceRuntimeState
    ) => {
      if (!connected || activeOperation.current !== null || (sessionClosed && kind !== 'connect')) return;
      activeOperation.current = kind;
      const token = ++generation.current;
      let stopObserving: (() => void) | undefined;
      dispatch({ type: 'started', operation: kind, owner, generation: token });
      onStatusChange(kind === 'write' ? 'applying' : 'reading');
      try {
        if (!session.current) {
          if (kind !== 'connect') throw new Error(l('请重新读取设备。', 'Read the device again.'));
          await closeRetainedMouseSessions(closingSessions);
          if (token !== generation.current) return;
          const current = factory.current();
          current.addEventListener('disconnect', event => handleDisconnect(current, event), { once: true });
          session.current = current;
          sessionIdentity.current = crypto.randomUUID();
        }
        const current = session.current;
        if (kind === 'write') {
          stopObserving = observeHardwareWriteProgress(
            current,
            token,
            () => ({
              generation: generation.current,
              session: session.current,
              operation: activeOperation.current
            }),
            phase => {
              dispatch({ type: 'write-progress', phase });
              onStatusChange(phase);
            }
          );
          writeProgressCleanup.current = stopObserving;
        }
        const next = await action(current);
        stopObserving?.();
        if (token !== generation.current) return;
        const readback = accept(next);
        dispatch({ type: 'readback-accepted', readback, readAt: new Date().toISOString() });
        setDpiSessionId(sessionIdentity.current);
        onStatusChange('ready');
        return next;
      } catch (cause) {
        stopObserving?.();
        if (token !== generation.current) return;
        const problem = {
          message: hardwareSessionErrorMessage(cause, locale, nativeAccess),
          detail: hardwareSessionErrorDetail(cause)
        };
        if (cause instanceof DpiOperationConflict) {
          dispatch({
            type: 'conflict',
            problem,
            outcome: sessionDiagnosticOutcome(kind, 'conflict', undefined, false),
            notice: l(
              '设备设置已改变，本次尚未写入。请重新读取并确认草稿。',
              'Device settings changed before this edit was written. Read again and review your draft.'
            )
          });
          onStatusChange('failed');
          return;
        }
        dispatch({
          type: 'failed',
          problem,
          outcome: sessionDiagnosticOutcome(
            kind,
            'failed',
            cause,
            hardwareSessionMayHaveChanged(cause, kind)
          ),
          notice: hardwareSessionMayHaveChanged(cause, kind)
            ? l(
                '设置操作未完成，请重新读取设备确认当前值。设备可能已改变。',
                'The settings operation did not finish. The device may have changed. Read it again to check its current values.'
              )
            : ''
        });
        onStatusChange('failed');
        // Detach before cancelling, so a cleanup event cannot replace the error.
        const previous = session.current;
        session.current = null;
        if (previous) closingSessions.add(previous);
        previous?.cancel();
      } finally {
        stopObserving?.();
        if (writeProgressCleanup.current === stopObserving) writeProgressCleanup.current = null;
        if (token === generation.current) activeOperation.current = null;
      }
    },
    [
      connected,
      owner,
      handleDisconnect,
      l,
      locale,
      nativeAccess,
      sessionClosed,
      closingSessions,
      onStatusChange
    ]
  );

  useEffect(() => {
    // The parent mounts after an explicit admitted selection. The injected
    // session connects only that selected interface.
    if (initialRead.current || !connected) return;
    const timer = setTimeout(() => {
      initialRead.current = true;
      void run(
        'connect',
        current => current.connect(),
        next => next
      );
    }, 0);
    return () => clearTimeout(timer);
  }, [connected, run]);

  async function closeSession() {
    if (activeOperation.current === 'close' || activeOperation.current === 'unmounted') return;
    const interruptedWrite = activeOperation.current === 'write';
    writeProgressCleanup.current?.();
    writeProgressCleanup.current = null;
    const token = ++generation.current;
    activeOperation.current = 'close';
    const previous = session.current;
    session.current = null;
    if (previous) closingSessions.add(previous);
    dispatch({
      type: 'close-started',
      generation: token,
      interruptedWrite,
      notice: interruptedWrite
        ? l(
            '会话已停止，写入可能已经生效。请重新读取确认。',
            'Session stopped. The write may have taken effect. Read again to confirm.'
          )
        : ''
    });
    onStatusChange('closing');
    try {
      await closeRetainedMouseSessions(closingSessions);
      if (generation.current === token) {
        dispatch({ type: 'close-finished' });
        onStatusChange('closed');
      }
    } catch (cause) {
      if (generation.current === token) {
        dispatch({
          type: 'close-failed',
          outcome: sessionDiagnosticOutcome('close', 'failed', cause),
          problem: {
            message:
              cause instanceof Error
                ? cause.message
                : l('连接未能关闭，请重试。', 'The connection could not close. Please retry.'),
            detail: ''
          },
          notice: l(
            '连接未能关闭，重新读取会先重试关闭旧连接。',
            'The connection could not close. Read again to retry closing it before reconnecting.'
          )
        });
        onStatusChange('failed');
      }
    } finally {
      if (generation.current === token) activeOperation.current = null;
    }
  }

  function applySetting(kind: HardwareWriteKind, value: number, stage?: number) {
    if (
      busy ||
      !available ||
      !session.current ||
      !canDispatchHardwareWrite(state, session.current, kind, value, stage)
    )
      return;
    // Apply (or the explicitly labelled stage radio) is the write instruction.
    // Every operation uses the same lock, cancellation and verified readback path.
    return run(
      'write',
      current => performHardwareWrite(current, kind, value, stage),
      result => result.state
    );
  }

  async function applyDpi(request: DpiOperationRequest) {
    if (activeOperation.current !== null || !available || readbackStale || !session.current) return;
    if (!canDispatchDpiOperation(state, session.current, request)) {
      dispatch({
        type: 'invalid-offer',
        message: l(
          'DPI 编辑目标或设置已改变，请重新读取并确认草稿。',
          'The DPI target or settings changed. Read again and review your draft.'
        )
      });
      return;
    }
    const captured = structuredClone(request);
    return run(
      'write',
      async current => {
        const result = await performDpiOperation(current, captured);
        if (result.kind === 'conflict') throw new DpiOperationConflict(result.reason);
        if (result.kind !== 'confirmed')
          throw new Error(
            result.kind === 'uncertain'
              ? l(
                  `DPI 结果未确认，设备可能已改变。${result.reason}`,
                  `DPI is unconfirmed; the device may have changed. ${result.reason}`
                )
              : result.reason
          );
        return result;
      },
      (result: WriteResult) => result.state
    );
  }

  function readSettings() {
    const reconnect = !session.current;
    void run(
      reconnect ? 'connect' : 'read',
      current => (reconnect ? current.connect() : current.read()),
      next => next
    );
  }

  const applyCommand: HardwareControlsProps['onApplyCommand'] = (command, onAccepted) => {
    if (
      busy ||
      !available ||
      !session.current ||
      !canDispatchHardwareCommand(state, session.current, command)
    )
      return;
    // Structured multi-field writes use the same serialized lifecycle and
    // verified readback path as scalar controls.
    const captured = structuredClone(command);
    return run(
      'write',
      current => performHardwareCommand(current, captured),
      next => {
        confirmMacroDraftWrite(macroDraftCache, captured, next.state, dpiSessionId);
        onAccepted?.(next);
        return next.state;
      }
    );
  };

  async function findCandidates() {
    if (activeOperation.current === 'unmounted' || !lookupConsent || lookupLock.current) return;
    lookupLock.current = true;
    const token = ++lookupRequest.current;
    setLookupBusy(true);
    setLookupError('');
    try {
      const result = await api<SupportMatch>('/support/match', {
        method: 'POST',
        body: JSON.stringify({
          schemaVersion: 1,
          consentVersion: 'support-lookup-v1',
          consent: true,
          device: {
            vendorId: snapshot.vendorId,
            productId: snapshot.productId,
            collections: snapshot.collections
          }
        })
      });
      if (token === lookupRequest.current) setLookup(result);
    } catch (cause) {
      if (token === lookupRequest.current)
        setLookupError(
          cause instanceof Error ? cause.message : l('查询失败，请重试。', 'Lookup failed. Please try again.')
        );
    } finally {
      if (token === lookupRequest.current) {
        lookupLock.current = false;
        setLookupBusy(false);
      }
    }
  }

  function downloadSessionDetails() {
    // A download must not revive IO or export an old callback's device/outcome after a retry or unmount.
    if (
      activeOperation.current !== null ||
      activeExportScope.current !== exportScope ||
      generation.current !== view.generation
    )
      return;
    downloadJson(
      {
        ...sessionDiagnosticExport({
          snapshot,
          adapter,
          phase: view.kind,
          connected,
          readback: state,
          readAt: view.diagnostic.readAt,
          outcome: view.diagnostic.outcome,
          exportedAt: new Date().toISOString()
        }),
        ...(nativeAccess
          ? {
              transport: 'native-bridge',
              source: selection.source,
              identityVerified: false,
              hardwareVerified: false
            }
          : {})
      },
      'driverless-session-diagnostic.json'
    );
  }

  // Access loss keeps the stale observation; a write it interrupted adds its notice.
  const unplugged = !connected;
  const shownNotice =
    notice !== WRITE_CUT_OFF
      ? notice
      : unplugged && !nativeAccess
        ? l(
            '断开时正在保存修改，这项修改可能已经写入鼠标。请重新连接并再次读取设置，确认鼠标当前的值。',
            'A change was being saved when the mouse disconnected, so it may already be on the mouse. Reconnect it and read the settings again to see what it holds.'
          )
        : l(
            '连接停止时正在保存修改，这项修改可能已经写入鼠标。请重新读取设置，确认鼠标当前的值。',
            'A change was being saved when the connection stopped, so it may already be on the mouse. Read the settings again to see what it holds.'
          );
  const statusText = unplugged ? (
    <>
      {nativeAccess
        ? l(
            '本地 Bridge 会话已停止，当前设备值未经确认。',
            'The local Bridge session stopped. Current device values are unconfirmed.'
          )
        : l('USB 设备已断开，设置操作已停止。', 'The USB device disconnected. Settings operations stopped.')}
      {shownNotice && (
        <>
          {' '}
          <strong className="hs-disconnect-notice">{shownNotice}</strong>
        </>
      )}
    </>
  ) : busy ? (
    <>
      <LoaderCircle size={15} className="animate-spin" />
      {operation === 'write'
        ? hardwareSessionPhaseLabel(writePhase ?? 'applying', locale)
        : operation === 'close'
          ? l('正在断开…', 'Disconnecting…')
          : l('正在读取设置…', 'Reading settings…')}
    </>
  ) : error ? (
    <>
      {t(error)}
      {shownNotice && <> {shownNotice}</>}
    </>
  ) : (
    shownNotice || l('配置连接已停止。', 'Configuration connection stopped.')
  );
  return (
    <section
      className="hardware-session"
      aria-label={l('鼠标设置', 'Mouse settings')}
      data-hardware-session="true"
    >
      {(busy || unplugged || sessionClosed || error || shownNotice) && (
        <div className="hs-statusbar" aria-live="polite" data-disconnected={unplugged || undefined}>
          <p
            className={error && !unplugged ? 'hs-error hs-error-visible' : undefined}
            role={(error && !unplugged) || (unplugged && shownNotice) ? 'alert' : 'status'}
          >
            {statusText}
          </p>
          {connected && !busy && (sessionClosed || error) && (
            <button
              type="button"
              className="mc-button"
              onClick={() =>
                void run(
                  'connect',
                  current => current.connect(),
                  next => next
                )
              }
            >
              <RefreshCw size={15} />
              {l('重新读取', 'Read again')}
            </button>
          )}
          {unplugged && onReconnect && (
            <button type="button" className="mc-button mc-button-primary" onClick={onReconnect}>
              <Usb size={15} />
              {l('重新连接', 'Reconnect')}
            </button>
          )}
        </div>
      )}
      {!busy && (unplugged || sessionClosed || error || readbackStale) && (
        <div className="hs-diagnostic">
          <p>
            {state && view.diagnostic.readAt
              ? l(
                  '包含上次成功读取的设置和会话结果。设备当前值尚未确认。',
                  'Includes the last successful read and the session result. Current device values are unconfirmed.'
                )
              : l(
                  '包含会话结果。没有可导出的保留设置。',
                  'Includes the session result. No retained settings are available.'
                )}{' '}
            {l('文件保存到你的电脑，不会上传。', 'Saves a file on your computer. Nothing is uploaded.')}
          </p>
          <Button variant="outline" onClick={downloadSessionDetails}>
            <Download />
            {l('下载会话信息', 'Download session details')}
          </Button>
        </div>
      )}
      {/* A new connection is a new HID device with no drafts: offer unsaved macros for download now. */}
      {unplugged && <MacroDraftDownloads cache={macroDraftCache} />}
      {available && state && !readbackStale && (
        <div className="hs-devicebar">
          <div className="hs-devicebar-values">
            <span>
              <Usb size={15} />
              {(state.connection ?? adapter.connection) === 'receiver'
                ? l('USB 接收器', 'USB receiver')
                : (state.connection ?? adapter.connection) === 'wired'
                  ? l('有线连接', 'Wired connection')
                  : l('USB 连接', 'USB connection')}
            </span>
            {state.telemetry?.batteryPercent != null && (
              <span>
                <Battery size={16} />
                {state.telemetry.batteryPercent}%
                {state.telemetry.charging ? l(' · 充电中', ' · Charging') : ''}
              </span>
            )}
            {state.telemetry?.activeProfile !== undefined && (
              <span>
                {l('配置编号', 'Profile number')} {state.telemetry.activeProfile}
              </span>
            )}
          </div>
          <button
            type="button"
            className="device-text-action"
            disabled={busy}
            onClick={() =>
              void run(
                'read',
                current => current.read(),
                next => next
              )
            }
          >
            <RefreshCw size={14} />
            {l('刷新设置', 'Refresh settings')}
          </button>
        </div>
      )}
      {readbackStale && (!unplugged || nativeAccess) && (
        <p className="hs-stale-readback" role="status">
          {l(
            '以下保留上次成功读取的设置，尚未确认设备当前值。重新读取后可继续修改。',
            'The settings below are from the last successful read. Current device values are unconfirmed. Read again before making changes.'
          )}
        </p>
      )}
      {(!unplugged || nativeAccess) && (
        <HardwareControls
          state={state}
          connected={available}
          readbackStale={readbackStale}
          busy={busy}
          onApply={applySetting}
          onApplyDpi={applyDpi}
          onApplyCommand={applyCommand}
          macroDraftCache={macroDraftCache}
          buttonDraftCache={buttonDraftCache}
          settingDraftCache={settingDraftCache}
          dpiDraftStore={dpiDraftStore}
          dpiSessionId={dpiSessionId}
          deviceTools={
            <>
              <details className="hs-technical">
                <summary>{l('会话、回读与导出', 'Session, readback and export')}</summary>
                <div className="hs-technical-body">
                  <dl className="hs-identity">
                    <div>
                      <dt>{l('适配器', 'Adapter')}</dt>
                      <dd>
                        <code>{adapter.adapterId}</code>
                      </dd>
                    </div>
                    <div>
                      <dt>{l('连接方式', 'Connection')}</dt>
                      <dd>
                        {(state?.connection ?? adapter.connection) === 'receiver'
                          ? l('接收器', 'Receiver')
                          : (state?.connection ?? adapter.connection) === 'wired'
                            ? l('有线', 'Wired')
                            : l('未知', 'Unknown')}
                      </dd>
                    </div>
                    <div>
                      <dt>{l('读写范围', 'Control scope')}</dt>
                      <dd>
                        {(state?.writeMode ?? adapter.writeMode) === 'read-only'
                          ? l('只读', 'Read only')
                          : (state?.writeMode ?? adapter.writeMode) === 'experimental-device'
                            ? l('设备当前配置', 'Current device configuration')
                            : l('当前活动会话', 'Active session')}
                      </dd>
                    </div>
                  </dl>
                  <div className="hs-toolbar">
                    <Button variant="outline" disabled={!connected || busy} onClick={readSettings}>
                      <RefreshCw />
                      {l('重新读取设置', 'Read settings again')}
                    </Button>
                    {(state || busy) && (
                      <Button
                        variant="outline"
                        onClick={() => void closeSession()}
                        disabled={operation === 'close'}
                      >
                        <Unplug />
                        {busy ? l('取消并关闭', 'Cancel and close') : l('关闭会话', 'Close session')}
                      </Button>
                    )}
                  </div>
                  {errorDetail && (
                    <p className="hs-error-detail">
                      <span>{l('技术信息', 'Technical details')}</span>
                      <code>{errorDetail}</code>
                    </p>
                  )}
                  {state && available && !readbackStale && (
                    <div className="hs-readback" aria-label={l('设备回读值', 'Device readback values')}>
                      <p className="hs-readback-caption">
                        <CheckCircle2 size={15} />
                        {l('本次设备响应', 'Current device response')}
                        <span>{state.protocolVersion}</span>
                      </p>
                      {state.telemetry && (
                        <ReadOnlyTelemetry
                          telemetry={state.telemetry}
                          readOnly={state.writeMode === 'read-only'}
                        />
                      )}
                      <Button
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          downloadJson(
                            {
                              schemaVersion: 1,
                              evidenceKind: 'user-readback-unreviewed',
                              ...(nativeAccess
                                ? {
                                    transport: 'native-bridge',
                                    source: selection.source,
                                    identityVerified: false,
                                    hardwareVerified: false
                                  }
                                : {}),
                              observedAt: new Date().toISOString(),
                              device: {
                                vendorId: snapshot.vendorId,
                                productId: snapshot.productId,
                                collections: snapshot.collections
                              },
                              state
                            },
                            'driverless-readback.json'
                          )
                        }
                      >
                        <Download />
                        {l('导出本次回读证据', 'Export this readback')}
                      </Button>
                    </div>
                  )}
                  {!!adapter.evidence.length && (
                    <details className="hs-evidence">
                      <summary>{l('协议来源与适配范围', 'Protocol sources and scope')}</summary>
                      <p>
                        {l(
                          '来源资料与当前设备的实机验证分别记录。',
                          'Source evidence and validation of this device are recorded separately.'
                        )}
                      </p>
                      {adapter.evidence.map((source, index) => {
                        const url = sourceLink(source);
                        return url ? (
                          <a key={source} href={url} target="_blank" rel="noreferrer">
                            {l('协议来源', 'Protocol source')} {index + 1}
                            <ExternalLink size={13} />
                          </a>
                        ) : (
                          <p key={source}>{source}</p>
                        );
                      })}
                    </details>
                  )}
                  <details className="hs-pairing">
                    <summary>{l('接收器对码与连接帮助', 'Receiver pairing and connection help')}</summary>
                    <p>
                      {l(
                        nativeAccess
                          ? '本地 Bridge 配对允许当前页面访问本地程序，不会将鼠标与接收器对码，也不代表写入同意。'
                          : '浏览器授权只允许网站访问 HID 接口，不会把鼠标与接收器配对。本版本没有经过实机验证的对码适配器，因此对码命令保持关闭。',
                        nativeAccess
                          ? 'Local Bridge pairing lets this page access the companion. It does not pair a mouse with a receiver or grant write consent.'
                          : 'Browser permission grants access to a HID interface. It does not pair a mouse with its receiver. This version has no hardware-verified pairing adapter, so pairing commands remain disabled.'
                      )}
                    </p>
                    <ol>
                      <li>
                        {l(
                          '确认鼠标与接收器属于相同品牌、型号和无线代际。',
                          'Confirm the mouse and receiver share the correct brand, model and wireless generation.'
                        )}
                      </li>
                      <li>
                        {l(
                          '优先使用厂商官方配对工具，或用 USB 数据线接入鼠标。',
                          'Use the manufacturer’s official pairing tool, or connect the mouse with a USB data cable.'
                        )}
                      </li>
                      <li>
                        {l(
                          '完成后关闭厂商工具，回到本页重新选择设备。共用 VID:PID 的接收器仍需核验内部型号。',
                          'Close the vendor tool afterward and select the device again here. Receivers with shared VID:PID values still require internal model verification.'
                        )}
                      </li>
                    </ol>
                    <div className="hs-pairing-tools">
                      <a
                        href="https://support.logi.com/hc/en-us/articles/4410826049303-Using-the-Device-Pairing-Tool-in-G-HUB"
                        target="_blank"
                        rel="noreferrer"
                      >
                        Logitech LIGHTSPEED / G HUB
                        <ExternalLink size={13} />
                      </a>
                      <a href="https://logiwebconnect.com/" target="_blank" rel="noreferrer">
                        Logitech Bolt / Web Connect
                        <ExternalLink size={13} />
                      </a>
                      <a href="https://bbb.pulsar.gg/" target="_blank" rel="noreferrer">
                        Pulsar Bibimbap
                        <ExternalLink size={13} />
                      </a>
                    </div>
                    <p>
                      {l(
                        'Bolt 工具不适用于 LIGHTSPEED；Bibimbap 仅适用于官网明确列出的型号。请先在对应官网核对兼容性。',
                        'The Bolt tool does not support LIGHTSPEED. Bibimbap is limited to models explicitly listed by its official site. Verify compatibility there first.'
                      )}
                    </p>
                  </details>

                  <section className="hs-support" aria-labelledby={`${id}-support-title`}>
                    <h4 id={`${id}-support-title`}>{l('查询型号', 'Model lookup')}</h4>
                    {support ? (
                      <>
                        <p className="hs-support-summary">
                          {support.knownDescriptor
                            ? l(
                                '数据库中已有相同描述指纹。',
                                'The database already contains this descriptor fingerprint.'
                              )
                            : l(
                                '当前描述指纹尚未归入已知记录。',
                                'This descriptor fingerprint has not yet been grouped into a known record.'
                              )}{' '}
                          {support.candidates.length
                            ? l(
                                '以下是 USB 编号相符的候选资料，不能作为开启控制的依据。',
                                'These catalog candidates share USB IDs. They do not authorize hardware controls.'
                              )
                            : l(
                                '暂未找到 USB 编号匹配的目录候选，可通过上方「贡献设备资料」加入研究队列。',
                                'No catalog candidates match these USB IDs yet. Use Share device details above to join the research queue.'
                              )}
                        </p>
                        {!!support.candidates.length && (
                          <ul className="hs-candidates">
                            {support.candidates.map(candidate => {
                              const url = sourceLink(candidate.sourceUrl);
                              return (
                                <li key={`${candidate.sourceId}:${candidate.id}`}>
                                  <div>
                                    <strong>
                                      {candidate.brand} {candidate.model}
                                    </strong>
                                    <span>
                                      {candidate.protocol} /{' '}
                                      {l('目录线索，未授权控制', 'Catalog hint, controls not authorized')}
                                    </span>
                                  </div>
                                  {url && (
                                    <a
                                      href={url}
                                      target="_blank"
                                      rel="noreferrer"
                                      aria-label={`${l('查看来源', 'View source')}: ${candidate.model}`}
                                    >
                                      <ExternalLink size={15} />
                                    </a>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        )}
                        <p className="hs-support-fingerprint">
                          <span>{l('结构指纹', 'Descriptor fingerprint')}</span>
                          <code>{support.fingerprint}</code>
                        </p>
                      </>
                    ) : (
                      <>
                        <p>
                          {l(
                            '查询仅上传 USB 编号和 HID 报告格式，不包含设备名、序列号、按键或移动数据。查询本身不会创建上报；贡献资料需要另行确认。',
                            'Lookup sends only USB IDs and HID report formats. It excludes device names, serial numbers, button presses and movement. Lookup does not create a report; contributing one requires separate confirmation.'
                          )}
                        </p>
                        <div className="hs-consent">
                          <Checkbox
                            id={`${id}-lookup-consent`}
                            checked={lookupConsent}
                            onCheckedChange={value => setLookupConsent(value === true)}
                            disabled={lookupBusy}
                          />
                          <Label htmlFor={`${id}-lookup-consent`}>
                            {l(
                              '同意发送这些描述信息进行兼容性查询',
                              'I agree to send these descriptors for compatibility lookup'
                            )}
                          </Label>
                        </div>
                        <Button
                          variant="outline"
                          onClick={() => void findCandidates()}
                          disabled={!lookupConsent || lookupBusy}
                        >
                          {lookupBusy ? <LoaderCircle className="animate-spin" /> : <Search />}
                          {lookupBusy
                            ? l('查询中', 'Looking up')
                            : l('查询候选型号', 'Find candidate models')}
                        </Button>
                      </>
                    )}
                    {lookupError && (
                      <p className="hs-error" role="alert">
                        {t(lookupError)}
                      </p>
                    )}
                  </section>
                </div>
              </details>
              {deviceTools}
            </>
          }
        />
      )}
    </section>
  );
}
