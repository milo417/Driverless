import { verifiedWriteTransition, type WriteResult } from './write-result';
import type { DeviceRuntimeState } from './runtime';
import { getHardwareDpiAxes } from './control-actions';
import { dpiSlotOffer, dpiTargetKey } from './dpi-operations';

export interface DpiDraftSource {
  scope: string;
  field: string;
  label: string;
  value?: number;
  linkedY?: number;
  binding: string;
}
export interface DpiDraft {
  source: DpiDraftSource;
  raw: string;
  version: number;
}
export interface DpiDraftState {
  version: number;
  cells: Record<string, DpiDraft>;
}
export type DpiDraftAction =
  | { type: 'edit'; source: DpiDraftSource; raw: string }
  | { type: 'observe'; sources: DpiDraftSource[] }
  | { type: 'review'; source: DpiDraftSource }
  | {
      type: 'confirm';
      submission: DpiDraft;
      source: DpiDraftSource;
      result?: WriteResult;
      sessionId?: string;
    }
  | { type: 'discard'; key: string }
  | { type: 'discard-scope'; scope: string };
export const emptyDpiDrafts = (): DpiDraftState => ({ version: 0, cells: {} });
export const dpiDraftKey = (source: Pick<DpiDraftSource, 'scope' | 'field'>): string =>
  JSON.stringify([source.scope, source.field]);
const sameReading = (left: DpiDraftSource, right: DpiDraftSource) =>
  left.value === right.value && left.linkedY === right.linkedY;
const converged = (raw: string, source: DpiDraftSource) =>
  raw.trim() !== '' &&
  Number.isFinite(Number(raw)) &&
  Number(raw) === source.value &&
  (source.linkedY === undefined || Number(raw) === source.linkedY);

export function projectDpiDraft(state: DpiDraftState, source: DpiDraftSource) {
  const cell = state.cells[dpiDraftKey(source)];
  const matches = !!cell && cell.source.binding === source.binding;
  const clean = !cell || (matches && converged(cell.raw, source));
  return {
    raw: cell?.raw ?? (source.value === undefined ? '' : String(source.value)),
    version: cell?.version ?? 0,
    dirty: !clean,
    conflict: !!cell && (!matches || (!clean && !sameReading(cell.source, source)))
  };
}

/** Three-way merge of the editing baseline, raw user input and fresh readback.
 * No timer, component key, refresh failure or protocol error can erase a cell. */
export function dpiDraftReducer(state: DpiDraftState, action: DpiDraftAction): DpiDraftState {
  let cells = state.cells;
  const put = (key: string, cell?: DpiDraft) => {
    if (cells === state.cells) cells = { ...cells };
    if (cell) cells[key] = cell;
    else delete cells[key];
  };
  if (action.type === 'edit') {
    const key = dpiDraftKey(action.source),
      prior = cells[key];
    if (converged(action.raw, action.source) && (!prior || prior.source.binding === action.source.binding))
      put(key);
    else
      put(key, {
        source: structuredClone(prior?.source ?? action.source),
        raw: action.raw,
        version: state.version + 1
      });
    return { cells, version: state.version + 1 };
  }
  if (action.type === 'observe') {
    for (const source of action.sources) {
      const key = dpiDraftKey(source),
        cell = cells[key];
      if (!cell || cell.source.binding !== source.binding) continue;
      if (converged(cell.raw, source)) put(key);
    }
  } else if (action.type === 'review') {
    const key = dpiDraftKey(action.source),
      cell = cells[key];
    if (cell)
      put(
        key,
        converged(cell.raw, action.source) ? undefined : { ...cell, source: structuredClone(action.source) }
      );
  } else if (action.type === 'confirm') {
    const { submission, source } = action,
      key = dpiDraftKey(submission.source),
      cell = cells[key];
    // Old completions cannot acknowledge another device, session, target or rule.
    if (
      cell &&
      converged(submission.raw, source) &&
      key === dpiDraftKey(source) &&
      submission.source.binding === source.binding &&
      cell.source.binding === source.binding
    ) {
      if (cell.version === submission.version && cell.raw === submission.raw) put(key);
      else put(key, { ...cell, source: structuredClone(source) });
    } else if (
      cell &&
      action.result &&
      action.sessionId !== undefined &&
      cell.version === submission.version &&
      cell.raw === submission.raw &&
      cell.source.binding === submission.source.binding &&
      submission.source.field.startsWith('current:')
    ) {
      const before = verifiedWriteTransition(action.result, {
        kind: 'scalar',
        setting: 'dpi',
        value: Number(submission.raw)
      });
      if (before) {
        const fresh = dpiScalarSource(before, action.sessionId);
        const after = dpiScalarSource(action.result.state, action.sessionId);
        if (
          key === dpiDraftKey(fresh) &&
          submission.source.binding === fresh.binding &&
          sameReading(submission.source, fresh) &&
          fresh.binding === after.binding &&
          fresh.field === after.field &&
          dpiDraftKey(source) === dpiDraftKey(after) &&
          source.binding === after.binding &&
          sameReading(source, after) &&
          converged(submission.raw, after)
        )
          put(key);
      }
    }
  } else if (action.type === 'discard') {
    if (cells[action.key]) put(action.key);
  } else if (action.type === 'discard-scope') {
    for (const [key, cell] of Object.entries(cells)) if (cell.source.scope === action.scope) put(key);
  }
  return cells === state.cells ? state : { ...state, cells };
}

export interface DpiDraftStore {
  getSnapshot(): DpiDraftState;
  subscribe(listener: () => void): () => void;
  dispatch(action: DpiDraftAction): void;
}
export function createDpiDraftStore(): DpiDraftStore {
  let state = emptyDpiDrafts();
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => state,
    subscribe: listener => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispatch: action => {
      const next = dpiDraftReducer(state, action);
      if (next === state) return;
      state = next;
      for (const listener of listeners) listener();
    }
  };
}
const retained = new WeakMap<object, DpiDraftStore>();
/** Kept above React remounts; a different HID object never inherits these drafts. */
export function retainedDpiDraftsFor(device: object): DpiDraftStore {
  let store = retained.get(device);
  if (!store) {
    store = createDpiDraftStore();
    retained.set(device, store);
  }
  return store;
}
export function captureDpiSubmission(store: DpiDraftStore, source: DpiDraftSource): DpiDraft {
  const draft = projectDpiDraft(store.getSnapshot(), source);
  return structuredClone({ source, version: draft.version, raw: draft.raw });
}
export function dpiDraftScope(state: DeviceRuntimeState, sessionId: string): string {
  const bank = state.dpiControl?.observed;
  return bank
    ? dpiTargetKey(bank.target)
    : JSON.stringify([
        sessionId,
        state.adapterId,
        state.model,
        state.connection,
        state.settingsTarget ?? state.telemetry?.activeProfile ?? null
      ]);
}
export function dpiScalarSource(
  state: DeviceRuntimeState,
  sessionId: string,
  stage?: number
): DpiDraftSource {
  if (state.dpiControl && stage !== undefined) {
    const offer = dpiSlotOffer(state.dpiControl, stage);
    const slot = state.dpiControl.observed?.enabledSlots.find(item => item.stage === stage);
    return {
      scope: dpiDraftScope(state, sessionId),
      field: `stage:${stage}`,
      label: `DPI ${stage}`,
      value: slot?.x,
      linkedY: offer?.rule.axes === 'linked-xy' ? slot?.y : undefined,
      binding: offer ? JSON.stringify(offer.rule) : 'unavailable'
    };
  }
  const axes = getHardwareDpiAxes(state, stage);
  const range = stage === undefined ? state.dpi : (state.dpiStageControls ?? state.dpi);
  const value =
    stage === undefined
      ? (state.dpi?.current ?? state.telemetry?.dpiX)
      : (state.dpiStageControls?.stages.find(row => row.stage === stage)?.value ??
        state.telemetry?.dpiStages?.[stage - 1]?.x);
  const y = stage === undefined ? state.telemetry?.dpiY : state.telemetry?.dpiStages?.[stage - 1]?.y;
  return {
    scope: dpiDraftScope(state, sessionId),
    field:
      stage === undefined
        ? `current:${state.activeDpiStage?.current ?? state.telemetry?.activeStage ?? 'live'}`
        : `stage:${stage}`,
    label: stage === undefined ? 'DPI' : `DPI ${stage}`,
    value,
    linkedY: axes === 'xy' ? y : undefined,
    binding: JSON.stringify([axes, range?.min, range?.max, range?.step, range?.values])
  };
}

export function dpiTableSource(
  state: DeviceRuntimeState,
  sessionId: string,
  field: 'count' | { stage: number; axis: 'x' | 'y' }
): DpiDraftSource {
  const table = state.telemetry?.dpiStages;
  return {
    scope: dpiDraftScope(state, sessionId),
    field: field === 'count' ? 'table:count' : `table:${field.stage}:${field.axis}`,
    label: field === 'count' ? 'DPI count' : `DPI ${field.stage} ${field.axis.toUpperCase()}`,
    value: field === 'count' ? table?.length : table?.[field.stage - 1]?.[field.axis],
    binding: JSON.stringify(state.dpiTable)
  };
}

/** Make retained edits whose controls disappeared visible in the archive too. */
export function activeDpiDraftKeys(
  state: DeviceRuntimeState,
  sessionId: string,
  drafts?: DpiDraftState
): string[] {
  if (state.dpiControl)
    return (
      state.dpiControl.observed?.enabledSlots.map(slot =>
        dpiDraftKey(dpiScalarSource(state, sessionId, slot.stage))
      ) ?? []
    );
  if (state.dpiTable) {
    const source = dpiTableSource(state, sessionId, 'count');
    const count = drafts ? Number(projectDpiDraft(drafts, source).raw) : source.value;
    const visibleCount =
      count !== undefined &&
      Number.isInteger(count) &&
      count >= state.dpiTable.minStages &&
      count <= state.dpiTable.maxStages
        ? count
        : (state.telemetry?.dpiStages?.length ?? 0);
    return [
      dpiDraftKey(source),
      ...Array.from({ length: visibleCount }, (_, index) =>
        (['x', 'y'] as const).map(axis =>
          dpiDraftKey(dpiTableSource(state, sessionId, { stage: index + 1, axis }))
        )
      ).flat()
    ];
  }
  const stages =
    state.dpiStageControls?.stages.map(row => row.stage) ??
    state.telemetry?.dpiStages?.map((_, index) => index + 1) ??
    [];
  return [
    dpiDraftKey(dpiScalarSource(state, sessionId)),
    ...stages.map(stage => dpiDraftKey(dpiScalarSource(state, sessionId, stage)))
  ];
}
