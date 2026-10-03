'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import {
  ArrowRight,
  Check,
  Download,
  FileJson,
  FlaskConical,
  Layers,
  LoaderCircle,
  RefreshCw,
  Search,
  Unplug,
  Usb
} from 'lucide-react';
import { SiteHeader } from '@/components/site/site-header';
import { Button } from '@/components/ui/button';
import { KeyboardSnapshotComparison } from '@/components/keyboard-snapshot-comparison';
import { KeyboardAssignmentSearch } from '@/components/keyboard-assignment-search';
import type { KeyboardAssignment } from '@/lib/keyboard-assignment-search';
import {
  KEYBOARD_SNAPSHOT_MAX_BYTES,
  parseKeyboardSnapshot,
  type KeyboardSnapshot
} from '@/lib/keyboard-snapshot';
import { I18nProvider, useI18n } from '@/lib/i18n';
import { downloadJson, getHid } from '@/lib/hid';
import {
  createViaSession,
  createVialSession,
  matchViaDevice,
  matchVialDevice,
  parseViaDefinition,
  type ViaDefinition,
  type ViaSession,
  type ViaState
} from '@/lib/protocols/via-session';
import {
  createDemoKeymap,
  DEMO_KEYBOARD_DEFINITION,
  KEYCODE_OPTIONS,
  keycodeLabel,
  parseKeyboardLayout,
  resolveKeyboardLayout,
  type KeyboardKey,
  type KeyboardLayout,
  type KeyboardLayoutModel,
  type KeyboardLayoutView
} from '@/lib/keyboard-layout';
import {
  closeRetainedKeyboardSessions,
  retainedKeyboardSessions
} from '@/lib/protocols/keyboard-session-cleanup';
import { vial6LayerAction, type KeyboardReadbackLabelContext } from '@/lib/keyboard-readback-label';
import './keyboard-workbench.css';

const subscribe = () => () => {};
const available = () => !!getHid() && window.isSecureContext;
type KeyboardDraft = {
  model: string;
  sessionId: number;
  layer: number;
  row: number;
  col: number;
  before: number;
  target: number;
};
type Operation = 'connect' | 'read' | 'write' | 'close' | null;
const emptySelection = { row: 0, col: 0 };
type KeyboardDisplay = { model: KeyboardLayoutModel; view: KeyboardLayoutView };
function initialKeyboardDisplay(model: KeyboardLayoutModel): KeyboardDisplay {
  return {
    model,
    view: { kind: model.physical ? 'physical' : 'matrix', choices: model.physical?.groups.map(() => 0) ?? [] }
  };
}
const groups = ['all', 'letters', 'numbers', 'navigation', 'modifiers', 'functions', 'media'] as const;
function invalidateGeneration(counter: { current: number }) {
  counter.current += 1;
}

/** A refresh may retain the active edit only while its original target is unchanged. */
export function keyboardDraftMatchesReadback(
  draft: KeyboardDraft,
  next: ViaState,
  layout: KeyboardLayout | null
): boolean {
  return (
    draft.model === next.model &&
    draft.layer >= 0 &&
    draft.layer < next.layerCount &&
    next.keymap[draft.layer]?.[draft.row]?.[draft.col] === draft.before &&
    !!layout?.keys.some(key => key.row === draft.row && key.col === draft.col)
  );
}
const sameDraftTarget = (a: KeyboardDraft, b: KeyboardDraft) =>
  a.sessionId === b.sessionId &&
  a.model === b.model &&
  a.layer === b.layer &&
  a.row === b.row &&
  a.col === b.col;
export function retainKeyboardDraft(previous: KeyboardDraft[], pending: KeyboardDraft): KeyboardDraft[] {
  return [...previous.filter(item => !sameDraftTarget(item, pending)), pending];
}
export function removeKeyboardDraft(previous: KeyboardDraft[], resolved: KeyboardDraft): KeyboardDraft[] {
  return previous.filter(item => !sameDraftTarget(item, resolved));
}

export function keyboardDraftReviewStatus(
  draft: KeyboardDraft,
  {
    state,
    layout,
    sessionId,
    live,
    blocked,
    activePosition
  }: {
    state: ViaState | null;
    layout: KeyboardLayout | null;
    sessionId: number;
    live: boolean;
    blocked: boolean;
    activePosition: { layer: number; row: number; col: number } | null;
  }
) {
  if (draft.sessionId !== sessionId) return 'earlier-connection';
  if (!live || blocked || !state || draft.model !== state.model) return 'unavailable';
  if (
    !Number.isInteger(draft.layer) ||
    !Number.isInteger(draft.row) ||
    !Number.isInteger(draft.col) ||
    draft.layer < 0 ||
    draft.layer >= state.layerCount ||
    draft.row < 0 ||
    draft.row >= state.matrix.rows ||
    draft.col < 0 ||
    draft.col >= state.matrix.cols ||
    !layout?.keys.some(key => key.row === draft.row && key.col === draft.col)
  )
    return 'unavailable';
  const current = state.keymap[draft.layer]?.[draft.row]?.[draft.col];
  if (current === draft.target) return 'already-matches';
  if (!keyboardDraftMatchesReadback(draft, state, layout)) return 'mapping-changed';
  if (
    activePosition?.layer === draft.layer &&
    activePosition.row === draft.row &&
    activePosition.col === draft.col
  )
    return 'editing';
  return 'ready';
}

export function KeyboardCanvas({
  layout,
  keymap,
  selected,
  onSelect,
  disabled = false,
  en = false,
  readbackContext
}: {
  layout: KeyboardLayout;
  keymap?: number[][];
  selected: { row: number; col: number };
  onSelect: (key: KeyboardKey) => void;
  disabled?: boolean;
  en?: boolean;
  readbackContext?: KeyboardReadbackLabelContext | null;
}) {
  return (
    <div
      className="kw-board-scroll"
      tabIndex={0}
      aria-label={en ? 'Keyboard layout, scroll horizontally if needed' : '键盘布局，可横向滚动'}
    >
      <div
        className="kw-board"
        style={
          {
            '--kw-board-ratio': `${layout.width} / ${layout.height}`,
            '--kw-board-min': `${layout.width * 38}px`
          } as CSSProperties
        }
      >
        {layout.keys.map(key => {
          const code = keymap?.[key.row]?.[key.col];
          const active = selected.row === key.row && selected.col === key.col;
          const layerAction = vial6LayerAction(code, readbackContext);
          const label = layerAction?.label ?? keycodeLabel(code);
          return (
            <button
              type="button"
              key={key.id}
              className={`kw-key${active ? ' is-selected' : ''}${code !== undefined && (code <= 1 || code >= 224) ? ' is-modifier' : ''}`}
              aria-pressed={active}
              disabled={disabled}
              onClick={() => onSelect(key)}
              aria-label={`${en ? 'Row' : '行'} ${key.row}, ${en ? 'column' : '列'} ${key.col}, ${label}${layerAction ? ` · ${layerAction.hex} · ${en ? 'Vial 6 interpretation' : 'Vial 6 编码解读'}` : ''}`}
              style={{
                left: `${(key.x / layout.width) * 100}%`,
                top: `${(key.y / layout.height) * 100}%`,
                width: `calc(${(key.w / layout.width) * 100}% - 5px)`,
                height: `calc(${(key.h / layout.height) * 100}% - 5px)`,
                ...(key.rotation ? { transform: `rotate(${key.rotation}deg)`, transformOrigin: '0 0' } : {})
              }}
            >
              <span>{code === undefined ? `${key.row},${key.col}` : label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function KeyboardDraftRecovery({
  draft,
  currentModel,
  currentSessionId,
  compact = false,
  en,
  reviewStatus,
  onReview,
  onDismiss
}: {
  draft: KeyboardDraft;
  currentModel?: string;
  currentSessionId?: number;
  compact?: boolean;
  en: boolean;
  reviewStatus?: ReturnType<typeof keyboardDraftReviewStatus>;
  onReview?: () => void;
  onDismiss: () => void;
}) {
  return (
    <div className="kw-recovery" role={compact ? undefined : 'status'}>
      <span>
        {!compact && (en ? 'Unfinished edit: ' : '未完成的修改：')}
        {draft.model !== currentModel && `${draft.model} · `}
        {currentSessionId !== undefined &&
          draft.sessionId !== currentSessionId &&
          (en ? 'Earlier connection · ' : '旧连接 · ')}
        {en ? 'Layer' : '层'} {draft.layer} · {en ? 'row' : '行'} {draft.row} · {en ? 'column' : '列'}{' '}
        {draft.col} → <strong>{keycodeLabel(draft.target)}</strong>
        {reviewStatus === 'mapping-changed' &&
          (en ? ' · Current mapping changed; check this key' : ' · 当前映射已改变，请核对该按键')}
        {reviewStatus === 'already-matches' &&
          (en ? ' · Current mapping already matches' : ' · 当前映射已匹配')}
      </span>
      <div className="kw-recovery-actions">
        {reviewStatus === 'ready' && onReview && (
          <button type="button" onClick={onReview}>
            {en ? 'Review key' : '查看修改'}
          </button>
        )}
        <button type="button" onClick={onDismiss}>
          {en ? 'Dismiss' : '清除'}
        </button>
      </div>
    </div>
  );
}

function KeyboardContent({ initialDemo = false }: { initialDemo?: boolean }) {
  const { locale } = useI18n();
  const en = locale === 'en';
  const l = (zh: string, english: string) => (en ? english : zh);
  const [demo, setDemo] = useState(initialDemo);
  const [definition, setDefinition] = useState<ViaDefinition | null>(
    initialDemo ? parseViaDefinition(DEMO_KEYBOARD_DEFINITION) : null
  );
  const [display, setDisplay] = useState<KeyboardDisplay | null>(() =>
    initialDemo
      ? initialKeyboardDisplay(parseKeyboardLayout(DEMO_KEYBOARD_DEFINITION, DEMO_KEYBOARD_DEFINITION.matrix))
      : null
  );
  const layout = useMemo(
    () => (display ? resolveKeyboardLayout(display.model, display.view) : null),
    [display]
  );
  // Fence handlers from an obsolete local view without invalidating device readback.
  const displayOwner = useRef(display);
  const [demoMap, setDemoMap] = useState(createDemoKeymap);
  // Fence obsolete result handlers synchronously, including a refresh of the same session.
  const acceptedKeymap = useRef<number[][][] | null>(initialDemo ? demoMap : null);
  const [state, setState] = useState<ViaState | null>(null);
  const [selected, setSelected] = useState(emptySelection);
  const [layer, setLayer] = useState(0);
  const [draft, setDraft] = useState<number | null>(null);
  const [operation, setOperation] = useState<Operation>(null);
  const [error, setError] = useState('');
  const [comparison, setComparison] = useState<{
    snapshot: KeyboardSnapshot;
    filename: string;
    sessionId: number;
  } | null>(null);
  const [comparisonError, setComparisonError] = useState('');
  const [comparisonReading, setComparisonReading] = useState(false);
  const [comparisonLayer, setComparisonLayer] = useState(0);
  const comparisonImport = useRef(0);
  const comparisonInput = useRef<HTMLInputElement>(null);
  const [failedDrafts, setFailedDrafts] = useState<KeyboardDraft[]>([]);
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<(typeof groups)[number]>('all');
  const supported = useSyncExternalStore(subscribe, available, () => null);
  const session = useRef<ViaSession | null>(null);
  const [closingSessions] = useState(retainedKeyboardSessions);
  const [pendingClose, setPendingClose] = useState(() => closingSessions.size > 0);
  const sessionId = useRef(0);
  const [visibleSessionId, setVisibleSessionId] = useState(0);
  const generation = useRef(0);
  const alive = useRef(true);
  const lock = useRef(false);
  const writing = useRef(false);
  const latestDraft = useRef<KeyboardDraft | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const editor = useRef<HTMLElement>(null);
  const keymap = demo ? demoMap : state?.keymap;
  const layerCount = demo ? demoMap.length : (state?.layerCount ?? 0);
  const currentCode = keymap?.[layer]?.[selected.row]?.[selected.col];
  const readbackContext = demo ? null : state;
  const currentLayerAction = vial6LayerAction(currentCode, readbackContext);
  const mediaContext =
    group === 'media' ||
    KEYCODE_OPTIONS.some(option => option.group === 'media' && option.value === (draft ?? currentCode));
  const busy = operation !== null;
  const reviewContext = {
    state,
    layout,
    sessionId: visibleSessionId,
    live: !demo && state !== null,
    blocked: busy || pendingClose,
    activePosition: draft !== null && draft !== currentCode ? { layer, ...selected } : null
  };
  const options = useMemo(
    () =>
      KEYCODE_OPTIONS.filter(
        option =>
          (group === 'all' || option.group === group) &&
          `${option.label} ${option.name}`.toLowerCase().includes(query.toLowerCase().trim())
      ),
    [group, query]
  );

  useEffect(() => {
    alive.current = true;
    const closing = closingSessions;
    return () => {
      alive.current = false;
      invalidateGeneration(generation);
      const current = session.current;
      session.current = null;
      if (current) {
        closing.add(current);
        current.cancel();
      }
      void closeRetainedKeyboardSessions(closing).catch(() => undefined);
    };
  }, [closingSessions]);

  function publishDisplay(next: KeyboardDisplay | null) {
    displayOwner.current = next;
    setDisplay(next);
  }
  function rememberDraft() {
    const pending = latestDraft.current;
    if (pending) setFailedDrafts(previous => retainKeyboardDraft(previous, pending));
    latestDraft.current = null;
  }
  function clearReadback() {
    removeComparison();
    acceptedKeymap.current = null;
    setState(null);
    setDraft(null);
  }
  function removeComparison() {
    comparisonImport.current++;
    setComparison(null);
    setComparisonError('');
    setComparisonReading(false);
  }
  async function importComparison(file?: File) {
    // The import has no session operation: it only owns a local projection.
    if (!file || !state || demo || lock.current || pendingClose || !session.current) return;
    const token = ++comparisonImport.current;
    const deviceGeneration = generation.current;
    const owner = session.current;
    const ownerId = sessionId.current;
    const current = () =>
      alive.current &&
      token === comparisonImport.current &&
      deviceGeneration === generation.current &&
      owner === session.current &&
      ownerId === sessionId.current;
    setComparisonReading(true);
    setComparisonError('');
    try {
      if (file.size > KEYBOARD_SNAPSHOT_MAX_BYTES)
        throw new Error(l('比较文件不能超过 4 MiB。', 'Comparison files must be 4 MiB or smaller.'));
      const text = await file.text();
      if (!current()) return;
      let raw: unknown;
      try {
        raw = JSON.parse(text);
      } catch {
        throw new Error(l('比较文件必须是有效的 JSON。', 'Comparison file must contain valid JSON.'));
      }
      const snapshot = parseKeyboardSnapshot(raw);
      setComparison({ snapshot, filename: file.name, sessionId: ownerId });
      setComparisonLayer(layer);
    } catch (cause) {
      if (current())
        setComparisonError(
          cause instanceof Error
            ? cause.message
            : l('无法读取比较文件。', 'Could not read the comparison file.')
        );
    } finally {
      // A device operation can obsolete this read without replacing/removing the panel.
      if (alive.current && token === comparisonImport.current) setComparisonReading(false);
    }
  }
  async function release() {
    const current = session.current;
    session.current = null;
    if (current) {
      closingSessions.add(current);
      if (display) publishDisplay(initialKeyboardDisplay(display.model));
      rememberDraft();
      clearReadback();
    }
    try {
      await closeRetainedKeyboardSessions(closingSessions);
    } finally {
      if (alive.current) setPendingClose(closingSessions.size > 0);
    }
  }
  function disconnected(current: ViaSession, event: Event) {
    if (!alive.current || session.current !== current) return;
    const uncertainWrite = writing.current;
    generation.current++;
    session.current = null;
    lock.current = false;
    writing.current = false;
    closingSessions.add(current);
    setPendingClose(true);
    const currentDisplay = displayOwner.current;
    if (currentDisplay) {
      const reset = initialKeyboardDisplay(currentDisplay.model);
      publishDisplay(reset);
    }
    rememberDraft();
    setOperation(null);
    clearReadback();
    const detail = (event as CustomEvent<Error>).detail;
    setError(
      detail instanceof Error
        ? detail.message
        : uncertainWrite
          ? l(
              '连接已断开，保存结果未知。重新连接后核对该按键。',
              'Disconnected. Save result is unknown; reconnect and check this key.'
            )
          : l('键盘已断开，请重新连接。', 'The keyboard disconnected. Connect again.')
    );
    // end() emits before starting its automatic closer. Join that same attempt;
    // a failure stays retained and is never retried here.
    void current.disconnect().then(
      () => {
        closingSessions.delete(current);
        if (alive.current) setPendingClose(closingSessions.size > 0);
      },
      closeError => {
        if (alive.current && closingSessions.has(current))
          setError(previous => `${previous} ${closeError instanceof Error ? closeError.message : ''}`.trim());
      }
    );
  }

  async function importDefinition(file?: File) {
    if (!file || lock.current) return;
    lock.current = true;
    const token = ++generation.current;
    setOperation('close');
    setError('');
    try {
      if (file.size > 256 * 1024)
        throw new Error(l('定义文件不能超过 256 KB。', 'Definition files must be 256 KB or smaller.'));
      const text = await file.text();
      // A disconnect can unlock the UI while the file is still being read.
      // Never let that obsolete import release a replacement session.
      if (!alive.current || token !== generation.current) return;
      const raw: unknown = JSON.parse(text);
      const parsed = parseViaDefinition(raw);
      const nextDisplay = initialKeyboardDisplay(parseKeyboardLayout(raw, parsed.matrix));
      const geometry = resolveKeyboardLayout(nextDisplay.model, nextDisplay.view);
      await release();
      if (!alive.current || token !== generation.current) return;
      rememberDraft();
      clearReadback();
      setDemo(false);
      setDefinition(parsed);
      publishDisplay(nextDisplay);
      setLayer(0);
      setSelected(geometry.keys[0]);
    } catch (cause) {
      if (alive.current && token === generation.current)
        setError(
          cause instanceof Error
            ? cause.message
            : l('无法读取定义文件。', 'Could not read the definition file.')
        );
    } finally {
      if (alive.current && token === generation.current) {
        lock.current = false;
        setOperation(null);
      }
    }
  }

  async function startDemo() {
    if (lock.current) return;
    lock.current = true;
    const token = ++generation.current;
    setOperation('close');
    try {
      await release();
      if (!alive.current || token !== generation.current) return;
      rememberDraft();
      clearReadback();
      setDemo(true);
      setDefinition(parseViaDefinition(DEMO_KEYBOARD_DEFINITION));
      publishDisplay(
        initialKeyboardDisplay(parseKeyboardLayout(DEMO_KEYBOARD_DEFINITION, DEMO_KEYBOARD_DEFINITION.matrix))
      );
      const next = createDemoKeymap();
      acceptedKeymap.current = next;
      setDemoMap(next);
      setLayer(0);
      setSelected(emptySelection);
      setError('');
    } catch (cause) {
      if (alive.current && token === generation.current)
        setError(
          cause instanceof Error
            ? cause.message
            : l('断开未完成，请重试。', 'Disconnect did not finish. Retry it.')
        );
    } finally {
      if (alive.current && token === generation.current) {
        lock.current = false;
        setOperation(null);
      }
    }
  }

  async function disconnect() {
    if (operation === 'close') return;
    const uncertainWrite = writing.current;
    rememberDraft();
    const token = ++generation.current;
    writing.current = false;
    lock.current = true;
    setOperation('close');
    clearReadback();
    try {
      await release();
      if (!alive.current || token !== generation.current) return;
      setDemo(false);
      setDefinition(null);
      publishDisplay(null);
      setLayer(0);
      setSelected(emptySelection);
      setError(
        uncertainWrite
          ? l(
              '保存结果未确认，重新连接后核对该按键。',
              'Save was not verified. Reconnect and check this key.'
            )
          : ''
      );
    } catch (cause) {
      if (alive.current && token === generation.current)
        setError(
          cause instanceof Error
            ? cause.message
            : l('断开未完成，请重试。', 'Disconnect did not finish. Retry it.')
        );
    } finally {
      if (alive.current && token === generation.current) {
        lock.current = false;
        setOperation(null);
      }
    }
  }

  async function read(connect: false | 'via' | 'vial') {
    if (demo || lock.current || (connect === 'via' && !definition)) return;
    const hid = getHid();
    if (!hid || !window.isSecureContext) {
      setError(
        l(
          '此浏览器无法连接 USB 键盘。请使用支持 WebHID 的桌面浏览器。',
          'This browser cannot connect to USB keyboards. Use a desktop browser with WebHID.'
        )
      );
      return;
    }
    const readingSession = session.current;
    lock.current = true;
    const token = ++generation.current;
    setOperation(connect ? 'connect' : 'read');
    setError('');
    try {
      if (connect) {
        if (display) publishDisplay(initialKeyboardDisplay(display.model));
        rememberDraft();
        clearReadback();
        await release();
        if (!alive.current || token !== generation.current) return;
        const via = connect === 'via' ? definition! : null;
        const devices = await hid.requestDevice({
          filters: [
            {
              ...(via ? { vendorId: via.vendorId, productId: via.productId } : {}),
              usagePage: 0xff60,
              usage: 0x61
            }
          ]
        });
        if (!alive.current || token !== generation.current) return;
        if (!devices.length) return;
        const matches = devices.filter(device =>
          via ? matchViaDevice(device, via) : matchVialDevice(device)
        );
        if (matches.length !== 1)
          throw new Error(
            l(
              '所选接口与键盘协议不匹配。请重新选择。',
              'The selected interface does not match this keyboard protocol. Choose again.'
            )
          );
        const current = via
          ? createViaSession(matches[0], via, { hidApi: hid })
          : createVialSession(matches[0], { hidApi: hid });
        current.addEventListener('disconnect', (event: Event) => disconnected(current, event), {
          once: true
        });
        session.current = current;
        sessionId.current++;
        setVisibleSessionId(sessionId.current);
      }
      const current = session.current;
      if (!current) throw new Error(l('请先连接键盘。', 'Connect the keyboard first.'));
      const next = connect ? await current.connect() : await current.read();
      if (!alive.current || token !== generation.current) return;
      const model =
        next.adapterId === 'vial-keyboard'
          ? parseKeyboardLayout(next.definition, next.matrix)
          : display?.model;
      const sameDisplay =
        !connect && readingSession === current && model?.identity === display?.model.identity;
      const nextDisplay = model
        ? sameDisplay && display
          ? { model, view: display.view }
          : initialKeyboardDisplay(model)
        : null;
      const geometry = nextDisplay ? resolveKeyboardLayout(nextDisplay.model, nextDisplay.view) : null;
      if (next.adapterId === 'vial-keyboard') setDefinition(null);
      publishDisplay(nextDisplay);
      const pending = latestDraft.current;
      const retain =
        sameDisplay &&
        pending &&
        pending.layer === layer &&
        pending.row === selected.row &&
        pending.col === selected.col &&
        keyboardDraftMatchesReadback(pending, next, geometry);
      if (retain) setDraft(pending.target);
      else {
        rememberDraft();
        setDraft(null);
      }
      if (
        geometry &&
        (connect || !geometry.keys.some(key => key.row === selected.row && key.col === selected.col))
      )
        setSelected(geometry.keys[0]);
      acceptedKeymap.current = next.keymap;
      setState(next);
      setLayer(previous => (connect ? 0 : Math.min(previous, next.layerCount - 1)));
    } catch (cause) {
      if (!alive.current || token !== generation.current) return;
      rememberDraft();
      clearReadback();
      const detail =
        cause instanceof Error ? cause.message : l('读取失败，请重新连接。', 'Read failed. Connect again.');
      setError(detail);
      if (session.current)
        try {
          await release();
        } catch (closeError) {
          if (alive.current && token === generation.current)
            setError(`${detail} ${closeError instanceof Error ? closeError.message : ''}`.trim());
        }
    } finally {
      if (alive.current && token === generation.current) {
        lock.current = false;
        setOperation(null);
      }
    }
  }

  async function saveKey() {
    if (
      !alive.current ||
      busy ||
      lock.current ||
      pendingClose ||
      closingSessions.size > 0 ||
      displayOwner.current !== display ||
      acceptedKeymap.current !== keymap ||
      !layout?.keys.some(key => key.row === selected.row && key.col === selected.col) ||
      draft === null ||
      currentCode === undefined ||
      draft === currentCode
    )
      return;
    if (demo) {
      const next = structuredClone(demoMap);
      next[layer][selected.row][selected.col] = draft;
      acceptedKeymap.current = next;
      setDemoMap(next);
      setDraft(null);
      return;
    }
    const current = session.current;
    if (!current || !state) return;
    const change = { layer, row: selected.row, col: selected.col, before: currentCode, after: draft };
    const submitted = {
      model: state.model,
      sessionId: sessionId.current,
      layer: change.layer,
      row: change.row,
      col: change.col,
      before: change.before,
      target: change.after
    };
    latestDraft.current = submitted;
    lock.current = true;
    writing.current = true;
    const token = ++generation.current;
    setOperation('write');
    setError('');
    try {
      const next = await current.setKeycode(change.layer, change.row, change.col, change.after, {
        confirm: true,
        expectedKeycode: change.before
      });
      if (!alive.current || token !== generation.current) return;
      latestDraft.current = null;
      setFailedDrafts(previous => removeKeyboardDraft(previous, submitted));
      acceptedKeymap.current = next.keymap;
      setState(next);
      setDraft(null);
    } catch (cause) {
      if (!alive.current || token !== generation.current) return;
      rememberDraft();
      clearReadback();
      const detail = cause instanceof Error ? cause.message : '';
      const message = l(
        `保存未完成，请重新连接核对该按键。${detail}`,
        `Save did not finish. Reconnect and check this key. ${detail}`
      );
      setError(message);
      if (session.current)
        try {
          await release();
        } catch (closeError) {
          if (alive.current && token === generation.current)
            setError(`${message} ${closeError instanceof Error ? closeError.message : ''}`.trim());
        }
    } finally {
      if (alive.current && token === generation.current) {
        writing.current = false;
        lock.current = false;
        setOperation(null);
      }
    }
  }

  function changeView(view: KeyboardLayoutView) {
    if (
      !alive.current ||
      busy ||
      lock.current ||
      pendingClose ||
      closingSessions.size > 0 ||
      !display ||
      displayOwner.current !== display ||
      !display.model.physical
    )
      return;
    const nextDisplay = { model: display.model, view };
    let nextLayout: KeyboardLayout;
    try {
      nextLayout = resolveKeyboardLayout(nextDisplay.model, view);
    } catch {
      // The geometry owner rejects malformed transitions; keep the last valid view.
      return;
    }
    if (!nextLayout.keys.some(key => key.row === selected.row && key.col === selected.col)) {
      rememberDraft();
      setDraft(null);
      const first = nextLayout.keys[0];
      setSelected({ row: first.row, col: first.col });
    }
    publishDisplay(nextDisplay);
  }
  function selectKey(key: KeyboardKey) {
    if (
      !alive.current ||
      busy ||
      lock.current ||
      pendingClose ||
      closingSessions.size > 0 ||
      displayOwner.current !== display ||
      !keymap ||
      acceptedKeymap.current !== keymap ||
      !layout?.keys.some(visible => visible.row === key.row && visible.col === key.col)
    )
      return;
    if (key.row === selected.row && key.col === selected.col) return;
    rememberDraft();
    setSelected({ row: key.row, col: key.col });
    setDraft(null);
  }
  function changeLayer(next: number) {
    if (next === layer) return;
    rememberDraft();
    setLayer(next);
    setDraft(null);
  }
  function showAssignment(assignment: KeyboardAssignment) {
    if (
      !alive.current ||
      busy ||
      lock.current ||
      pendingClose ||
      closingSessions.size > 0 ||
      displayOwner.current !== display ||
      !keymap ||
      acceptedKeymap.current !== keymap ||
      (!demo && (!session.current || visibleSessionId !== sessionId.current)) ||
      !layout?.keys.some(key => key.row === assignment.row && key.col === assignment.col) ||
      keymap[assignment.layer]?.[assignment.row]?.[assignment.col] !== assignment.value
    )
      return;
    if (assignment.layer !== layer || assignment.row !== selected.row || assignment.col !== selected.col) {
      rememberDraft();
      setLayer(assignment.layer);
      setSelected({ row: assignment.row, col: assignment.col });
      setDraft(null);
    }
    editor.current?.focus();
    editor.current?.scrollIntoView?.({ block: 'nearest' });
  }
  function chooseCode(value: number) {
    if (
      !alive.current ||
      busy ||
      lock.current ||
      pendingClose ||
      closingSessions.size > 0 ||
      displayOwner.current !== display ||
      !keymap ||
      acceptedKeymap.current !== keymap ||
      !layout?.keys.some(key => key.row === selected.row && key.col === selected.col)
    )
      return;
    const pending =
      state && currentCode !== undefined && value !== currentCode
        ? {
            model: state.model,
            sessionId: sessionId.current,
            layer,
            row: selected.row,
            col: selected.col,
            before: currentCode,
            target: value
          }
        : null;
    latestDraft.current = pending;
    setDraft(value);
  }
  function reviewStatus(pending: KeyboardDraft) {
    return keyboardDraftReviewStatus(pending, {
      ...reviewContext,
      sessionId: sessionId.current,
      live: alive.current && !demo && session.current !== null,
      blocked:
        busy || lock.current || pendingClose || closingSessions.size > 0 || displayOwner.current !== display,
      activePosition: latestDraft.current
    });
  }
  function reviewKey(pending: KeyboardDraft) {
    if (reviewStatus(pending) !== 'ready') return;
    rememberDraft();
    latestDraft.current = pending;
    setLayer(pending.layer);
    setSelected({ row: pending.row, col: pending.col });
    setDraft(pending.target);
    editor.current?.focus();
    editor.current?.scrollIntoView?.({ block: 'nearest' });
  }
  const title = demo
    ? l('60% 键盘', '60% keyboard')
    : (state?.model ?? definition?.name ?? l('键盘', 'Keyboard'));
  const groupLabel = (value: (typeof groups)[number]) =>
    ({
      all: l('全部', 'All'),
      letters: l('字母', 'Letters'),
      numbers: l('数字与符号', 'Numbers'),
      navigation: l('编辑与导航', 'Navigation'),
      modifiers: l('修饰键', 'Modifiers'),
      functions: l('功能键', 'Functions'),
      media: l('媒体', 'Media')
    })[value];

  const status =
    operation === 'connect' || operation === 'read'
      ? l('正在读取…', 'Reading…')
      : operation === 'write'
        ? l('正在保存…', 'Saving…')
        : operation === 'close'
          ? l('正在断开…', 'Disconnecting…')
          : pendingClose
            ? l('断开未完成', 'Disconnect incomplete')
            : demo
              ? l('本地演示', 'Local demo')
              : state
                ? l('已连接', 'Connected')
                : l('未连接', 'Disconnected');

  return (
    <div className="app-shell">
      <SiteHeader active="keyboard" />
      <main className="kw-workspace" id="main-content" aria-busy={busy}>
        <div className="kw-heading">
          <h1>{l('键盘', 'Keyboard')}</h1>
          <span className={`kw-status${state ? ' is-connected' : ''}`} role="status" aria-live="polite">
            {demo && <FlaskConical size={16} />}
            <span>{status}</span>
          </span>
        </div>
        <section className="kw-connection" aria-labelledby="keyboard-connection-title">
          <div className="kw-connection-copy">
            <div>
              <h2 id="keyboard-connection-title">{title}</h2>
              {definition && !demo ? (
                <div className="kw-coordinates">
                  <span>
                    USB {definition.vendorId.toString(16).padStart(4, '0')}:
                    {definition.productId.toString(16).padStart(4, '0')}
                  </span>
                  <span>
                    {definition.matrix.rows} × {definition.matrix.cols} {l('矩阵', 'matrix')}
                  </span>
                </div>
              ) : (
                !demo && (
                  <p>
                    {l(
                      '导入与键盘型号、PCB 版本和固件对应的 VIA JSON，或直接连接 Vial 键盘。',
                      'Import a VIA JSON that matches the keyboard, PCB revision and firmware, or connect a Vial keyboard directly.'
                    )}
                  </p>
                )
              )}
            </div>
          </div>
          <div className="kw-actions">
            <input
              ref={fileInput}
              hidden
              type="file"
              accept="application/json,.json"
              aria-label={l('导入 VIA 定义', 'Import VIA definition')}
              disabled={busy}
              onChange={event => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                void importDefinition(file);
              }}
            />
            <Button variant="outline" onClick={() => fileInput.current?.click()} disabled={busy}>
              <FileJson />
              {l('导入 VIA JSON', 'Import VIA JSON')}
            </Button>
            {!demo && !state && (
              <Button
                onClick={() => void read(definition ? 'via' : 'vial')}
                disabled={busy || supported === false}
              >
                <Usb />
                {definition ? l('连接并读取', 'Connect and read') : l('连接 Vial', 'Connect Vial')}
              </Button>
            )}
            {!definition && !state && (
              <button
                type="button"
                className="kw-text-button"
                onClick={() => void startDemo()}
                disabled={busy}
              >
                {l('体验演示', 'Try the demo')}
                <ArrowRight size={14} />
              </button>
            )}
            {(demo || state || definition || pendingClose) && (
              <Button
                variant="ghost"
                onClick={() => void disconnect()}
                disabled={operation === 'close'}
                aria-label={
                  pendingClose
                    ? l('重试断开', 'Retry disconnect')
                    : demo
                      ? l('退出演示', 'Exit demo')
                      : l('断开键盘', 'Disconnect keyboard')
                }
              >
                <Unplug />
              </Button>
            )}
          </div>
        </section>
        {!demo && supported === false && (
          <p className="kw-notice">
            {l(
              '此浏览器不支持 WebHID，可使用演示。',
              'This browser does not support WebHID. The demo is available.'
            )}
          </p>
        )}
        {error && (
          <p className="kw-error" role="alert">
            {error}
          </p>
        )}
        {pendingClose && (
          <p className="kw-notice" role="status">
            {l(
              '键盘连接尚未确认关闭。请重试断开后再连接。',
              'The keyboard connection has not been confirmed closed. Retry disconnect before reconnecting.'
            )}
          </p>
        )}
        {failedDrafts.length > 0 && (
          <section className="kw-recovery-stack" aria-label={l('未完成的修改', 'Unfinished edits')}>
            <p className="kw-recovery-heading" aria-live="polite">
              {l('未完成的修改', 'Unfinished edits')} · {failedDrafts.length}
            </p>
            <div className="kw-recovery-items">
              {failedDrafts.map(item => (
                <KeyboardDraftRecovery
                  key={`${item.sessionId}:${item.model}:${item.layer}:${item.row}:${item.col}`}
                  draft={item}
                  currentModel={state?.model}
                  currentSessionId={visibleSessionId}
                  compact
                  en={en}
                  reviewStatus={keyboardDraftReviewStatus(item, reviewContext)}
                  onReview={() => reviewKey(item)}
                  onDismiss={() => setFailedDrafts(previous => removeKeyboardDraft(previous, item))}
                />
              ))}
            </div>
          </section>
        )}
        {layout && (
          <>
            <section className="kw-layout-panel" aria-labelledby="keyboard-layout-title">
              <div className="kw-section-heading">
                <div>
                  <h2 id="keyboard-layout-title">{l('键位布局', 'Keymap')}</h2>
                </div>
                <div className="kw-actions">
                  {state && (
                    <Button variant="ghost" onClick={() => void read(false)} disabled={busy}>
                      <RefreshCw />
                      {l('重新读取', 'Refresh')}
                    </Button>
                  )}
                  {keymap && (
                    <Button
                      variant="ghost"
                      disabled={busy}
                      onClick={() =>
                        downloadJson(
                          {
                            schemaVersion: 1,
                            kind: demo
                              ? 'local-keyboard-demo'
                              : state?.adapterId === 'vial-keyboard'
                                ? 'vial-keymap-readback'
                                : 'via-keymap-readback',
                            definition: state?.definition ?? definition,
                            keymap,
                            layerCount,
                            hardwareVerified: false
                          },
                          demo ? 'keyboard-demo.json' : 'keyboard-readback.json'
                        )
                      }
                    >
                      <Download />
                      {l('导出键位', 'Export')}
                    </Button>
                  )}
                  {state && !demo && !busy && !pendingClose && (
                    <>
                      <input
                        ref={comparisonInput}
                        hidden
                        type="file"
                        accept="application/json,.json"
                        aria-label={l('比较已保存文件', 'Compare saved file')}
                        onChange={event => {
                          const file = event.target.files?.[0];
                          event.target.value = '';
                          void importComparison(file);
                        }}
                      />
                      <Button variant="ghost" onClick={() => comparisonInput.current?.click()}>
                        <FileJson />
                        {l('比较已保存文件', 'Compare saved file')}
                      </Button>
                    </>
                  )}
                </div>
              </div>
              {comparisonReading && (
                <p className="kw-notice" role="status">
                  {l('正在读取比较文件…', 'Reading comparison file…')}
                </p>
              )}
              {comparisonError && (
                <p className="kw-error" role="alert">
                  {comparisonError}
                </p>
              )}
              {display?.model.physical && (
                <fieldset className="kw-display-layout" disabled={busy || pendingClose}>
                  <legend>{l('本地显示布局', 'Local display layout')}</legend>
                  <p>
                    {l(
                      '选择与键盘相符的排列。此处只改变页面显示。',
                      'Choose the arrangement that matches your keyboard. Changes here affect only this view.'
                    )}
                  </p>
                  <div className="kw-display-controls">
                    <label>
                      {l('视图', 'View')}
                      <select
                        aria-label={l('本地显示视图', 'Local display view')}
                        value={display.view.kind}
                        onChange={event =>
                          changeView({
                            kind: event.currentTarget.value as KeyboardLayoutView['kind'],
                            choices: display.view.choices
                          })
                        }
                      >
                        <option value="physical">{l('物理视图', 'Physical view')}</option>
                        <option value="matrix">{l('矩阵视图', 'Matrix view')}</option>
                      </select>
                    </label>
                    {display.model.physical.groups.map((option, index) => (
                      <label key={index}>
                        {option.label}
                        <select
                          aria-label={`${l('本地显示布局', 'Local display layout')}: ${option.label}`}
                          value={display.view.choices[index]}
                          disabled={display.view.kind === 'matrix'}
                          onChange={event =>
                            changeView({
                              kind: 'physical',
                              choices: display.view.choices.map((choice, group) =>
                                group === index ? Number(event.currentTarget.value) : choice
                              )
                            })
                          }
                        >
                          {option.choices.map((choice, value) => (
                            <option key={value} value={value}>
                              {choice.label}
                              {value === 0 ? l(' · 定义默认值', ' · Definition default') : ''}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                  <p>
                    {l(
                      '使用矩阵视图查找隐藏位置，并明确查看保留的修改。',
                      'Use Matrix view to reach hidden positions and explicitly review retained edits.'
                    )}
                  </p>
                </fieldset>
              )}
              <div className="kw-layer-row">
                <span>
                  <Layers size={15} />
                  {l('层', 'Layer')}
                </span>
                <div role="group" aria-label={l('选择键盘层', 'Choose keyboard layer')}>
                  {Array.from({ length: layerCount }, (_, index) => (
                    <button
                      type="button"
                      key={index}
                      aria-pressed={layer === index}
                      className={layer === index ? 'is-active' : ''}
                      onClick={() => changeLayer(index)}
                      disabled={busy}
                    >
                      {index}
                    </button>
                  ))}
                  {!layerCount && <span className="kw-layer-placeholder">{l('待读取', 'Not loaded')}</span>}
                </div>
                <span className="kw-key-count">
                  {l(`${layout.keys.length} 个位置`, `${layout.keys.length} positions`)}
                </span>
              </div>
              {keymap && (
                <KeyboardAssignmentSearch
                  keymap={keymap}
                  layout={layout}
                  demo={demo}
                  blocked={busy || pendingClose}
                  en={en}
                  onShow={showAssignment}
                />
              )}
              {layout.kind === 'matrix' && !display?.model.physical && (
                <p className="kw-layout-warning">
                  {l(
                    '物理布局暂无法显示，按矩阵行列排列。',
                    'Physical layout unavailable; keys are shown by matrix position.'
                  )}
                </p>
              )}
              <div className="kw-keyboard-case">
                <KeyboardCanvas
                  layout={layout}
                  keymap={keymap?.[layer]}
                  selected={selected}
                  onSelect={selectKey}
                  disabled={busy || !keymap}
                  en={en}
                  readbackContext={readbackContext}
                />
              </div>
              {!demo && (
                <p className="kw-board-footer">
                  {state
                    ? `${state.adapterId === 'vial-keyboard' ? 'Vial / ' : ''}VIA ${state.protocolVersion}`
                    : l('请连接键盘以读取键位。', 'Connect the keyboard to read its keymap.')}
                </p>
              )}
            </section>
            {state && !demo && comparison && comparison.sessionId === visibleSessionId && (
              <KeyboardSnapshotComparison
                snapshot={comparison.snapshot}
                filename={comparison.filename}
                readback={state}
                model={state.model}
                layer={comparisonLayer}
                onLayer={setComparisonLayer}
                onRemove={removeComparison}
                updating={busy || pendingClose}
                en={en}
              />
            )}
            {keymap && (
              <section
                ref={editor}
                tabIndex={-1}
                className="kw-editor"
                aria-label={l('修改按键', 'Remap key')}
              >
                <div className="kw-selected">
                  <h2>{l('修改按键', 'Remap key')}</h2>
                  <div className="kw-coordinates">
                    <span>
                      {l('层', 'Layer')} {layer}
                    </span>
                    <span>
                      {l('行', 'Row')} {selected.row}
                    </span>
                    <span>
                      {l('列', 'Column')} {selected.col}
                    </span>
                  </div>
                  <div className="kw-change-preview" aria-live="polite">
                    <span>
                      {l('当前', 'Current')}
                      <strong>
                        {currentLayerAction
                          ? `${currentLayerAction.label} · ${currentLayerAction.hex}`
                          : keycodeLabel(currentCode)}
                      </strong>
                    </span>
                    <ArrowRight size={16} />
                    <span>
                      {l('改为', 'Change to')}
                      <strong>{draft === null ? l('待选择', 'Choose a key') : keycodeLabel(draft)}</strong>
                    </span>
                  </div>
                  {currentLayerAction && (
                    <p className="kw-layer-action-note">
                      {l(
                        `Vial 6 编码解读：${currentLayerAction.action === 'momentary' ? '按住时启用' : '切换'}层 ${currentLayerAction.layer}。`,
                        `Vial 6 interpretation: ${currentLayerAction.action === 'momentary' ? 'while held, enables' : 'toggles'} layer ${currentLayerAction.layer}.`
                      )}
                    </p>
                  )}
                  {mediaContext && (
                    <p className="kw-layer-action-note">
                      {l(
                        '媒体功能需要固件支持，实际效果取决于电脑上的应用。读取结果仅确认已保存的按键分配，不验证播放或音量效果。',
                        'Media keys require firmware support; behavior depends on the host application. Readback confirms the stored assignment, not playback or volume changes.'
                      )}
                    </p>
                  )}
                  <Button
                    className="kw-apply"
                    onClick={() => void saveKey()}
                    disabled={busy || draft === null || draft === currentCode || currentCode === undefined}
                  >
                    {operation === 'write' && <LoaderCircle className="animate-spin" size={14} />}
                    {demo ? l('应用到演示', 'Apply to demo') : l('保存到键盘', 'Save to keyboard')}
                    <ArrowRight />
                  </Button>
                  <p className="kw-save-note">
                    {demo
                      ? l('演示改动在刷新页面后清除。', 'Demo changes reset when you reload.')
                      : l(
                          '保存会写入键盘并回读核对；结果不确定时，请重新连接核对。',
                          'Saving writes to the keyboard and checks readback. If the result is uncertain, reconnect and check.'
                        )}
                  </p>
                </div>
                <div className="kw-palette">
                  <div className="kw-palette-heading">
                    <h3>{l('按键功能', 'Key functions')}</h3>
                    <label className="kw-search">
                      <Search size={15} />
                      <input
                        value={query}
                        onChange={event => setQuery(event.target.value)}
                        placeholder={l('搜索名称或 KC_A…', 'Search a name or KC_A…')}
                        aria-label={l('搜索按键功能', 'Search key functions')}
                      />
                    </label>
                  </div>
                  <div
                    className="kw-filter-tabs"
                    role="group"
                    aria-label={l('按键功能分类', 'Key function categories')}
                  >
                    {groups.map(value => (
                      <button
                        type="button"
                        key={value}
                        aria-pressed={group === value}
                        onClick={() => setGroup(value)}
                      >
                        {groupLabel(value)}
                      </button>
                    ))}
                  </div>
                  <div className="kw-options">
                    {options.map(option => (
                      <button
                        type="button"
                        key={option.value}
                        title={option.name}
                        aria-pressed={draft === option.value}
                        disabled={busy || currentCode === undefined}
                        onClick={() => chooseCode(option.value)}
                      >
                        <strong>{option.label}</strong>
                        <span>{option.name}</span>
                        {draft === option.value && <Check size={12} />}
                      </button>
                    ))}
                    {!options.length && (
                      <p className="kw-no-results">{l('没有匹配的按键', 'No matching keys')}</p>
                    )}
                  </div>
                </div>
              </section>
            )}
          </>
        )}
        {!layout && (
          <section className="kw-support" aria-labelledby="keyboard-support-title">
            <h2 id="keyboard-support-title">{l('支持范围', 'Support')}</h2>
            <p>
              {l(
                '支持 Vial 自动识别与 VIA 9–13：读取键位层，保存单个按键的基础键码。尚未实机验证。',
                'Vial autodetection and VIA 9–13 support: read keymap layers and save one basic keycode at a time. No hardware validation yet.'
              )}
            </p>
            <p>
              {l(
                '暂不支持宏、灯光、旋钮、磁轴触发行程、快速触发或固件更新。',
                'Macros, lighting, encoders, magnetic actuation, Rapid Trigger and firmware updates are not supported.'
              )}
            </p>
            <div className="kw-official-links">
              <a href="https://get.vial.today/" target="_blank" rel="noreferrer">
                Vial
              </a>
              <a href="https://www.usevia.app/" target="_blank" rel="noreferrer">
                VIA
              </a>
            </div>
          </section>
        )}
        {layout && !demo && (
          <p className="kw-evidence-note">
            {l(
              '实验性键盘适配，尚未实机验证。',
              'Experimental keyboard support, without hardware validation.'
            )}
          </p>
        )}
      </main>
    </div>
  );
}

export function KeyboardWorkbench(props: { initialDemo?: boolean }) {
  return (
    <I18nProvider>
      <KeyboardContent {...props} />
    </I18nProvider>
  );
}
