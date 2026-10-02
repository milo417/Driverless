'use client';

import { useEffect, useSyncExternalStore } from 'react';
import type { DeviceRuntimeState } from '@/lib/hid';
import {
  activeDpiDraftKeys,
  dpiDraftKey,
  dpiDraftScope,
  projectDpiDraft,
  type DpiDraftSource,
  type DpiDraftStore
} from '@/lib/protocols/dpi-drafts';
import { useControlText } from './primitives';

export function useDpiDrafts(store: DpiDraftStore, sources: DpiDraftSource[], fresh: boolean) {
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  // A stale observation must never consume an unconfirmed local edit.
  useEffect(() => {
    if (fresh) store.dispatch({ type: 'observe', sources });
  }, [store, sources, fresh]);
  return (source: DpiDraftSource) => projectDpiDraft(snapshot, source);
}

export function DpiDraftConflict({
  store,
  source,
  enabled
}: {
  store: DpiDraftStore;
  source: DpiDraftSource;
  enabled: boolean;
}) {
  const l = useControlText();
  return (
    <div className="hc-dpi-conflict hc-settings-actions" role="status">
      <p className="mc-muted" style={{ flexBasis: '100%' }}>
        {l(
          '设备值或编辑规则已改变，草稿仍保留。',
          'The device value or editing rules changed. Your draft is retained.'
        )}{' '}
        {l('当前设备值：', 'Device value: ')}
        {source.value ?? '—'}
        {source.linkedY !== undefined && source.linkedY !== source.value ? ` / Y ${source.linkedY}` : ''}
      </p>
      <button
        type="button"
        className="mc-button"
        disabled={!enabled}
        onClick={() => store.dispatch({ type: 'discard', key: dpiDraftKey(source) })}
      >
        {l('采用设备值', 'Use device value')}
      </button>
      <button
        type="button"
        className="mc-button"
        disabled={!enabled}
        onClick={() => store.dispatch({ type: 'review', source })}
      >
        {l('保留草稿并重新确认', 'Review and keep draft')}
      </button>
    </div>
  );
}

export function DpiDraftArchive({
  store,
  state,
  sessionId
}: {
  store: DpiDraftStore;
  state: DeviceRuntimeState | null;
  sessionId: string;
}) {
  const l = useControlText();
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const scope = state ? dpiDraftScope(state, sessionId) : undefined;
  const activeKeys = state ? activeDpiDraftKeys(state, sessionId, snapshot) : [];
  const archived = Object.entries(snapshot.cells).filter(
    ([key, cell]) => cell.source.scope !== scope || !activeKeys.includes(key)
  );
  if (!archived.length) return null;
  return (
    <details className="hc-dpi-retained">
      <summary>
        {l(
          `其他连接、配置或已隐藏档位的 DPI 草稿（${archived.length}）`,
          `DPI drafts from other connections, profiles or hidden stages (${archived.length})`
        )}
      </summary>
      <p className="mc-muted">
        {l(
          '这些输入仍保留在本页，不会自动应用到当前目标。可查看后重新输入。',
          'These inputs remain on this page and will not be applied to the current target. Review them before entering a new edit.'
        )}
      </p>
      {archived.map(([key, cell]) => (
        <div key={key}>
          <span>
            {cell.source.label}: {cell.raw || l('空白', 'Empty')}
          </span>{' '}
          <button
            type="button"
            className="mc-button"
            onClick={() => store.dispatch({ type: 'discard', key })}
          >
            {l('丢弃草稿', 'Discard draft')}
          </button>
        </div>
      ))}
    </details>
  );
}
