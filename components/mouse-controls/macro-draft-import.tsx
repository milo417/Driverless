'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import {
  MAX_MACRO_DRAFT_FILE_BYTES,
  parseMacroDrafts,
  type ImportedMacroDrafts
} from '@/lib/protocols/macro-drafts';
import { macroDraftByteLength, macroEditorCapabilities } from '@/lib/protocols/macro-actions';
import type { DeviceMacroEvent, DeviceMacroStore } from '@/lib/protocols/settings-types';
import { useControlText } from './primitives';

/** File preview and staging are local; the editor owns review and the explicit apply path. */
export function MacroDraftImport({
  store,
  slot,
  scope,
  enabled,
  events,
  hasDraft,
  onStage
}: {
  store: DeviceMacroStore;
  slot: number;
  scope: string;
  enabled: boolean;
  events: DeviceMacroEvent[];
  hasDraft: boolean;
  onStage: (draft: ImportedMacroDrafts['drafts'][number]) => void;
}) {
  const l = useControlText();
  const id = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const readContext = useMemo(() => ({ scope, slot, enabled }), [scope, slot, enabled]);
  const [preview, setPreview] = useState<ImportedMacroDrafts>();
  const [source, setSource] = useState(0);
  const [error, setError] = useState(false);
  const [readingContext, setReadingContext] = useState<typeof readContext>();
  const reading = readingContext === readContext;
  const [acknowledged, setAcknowledged] = useState<DeviceMacroEvent[]>();
  const [semantics, setSemantics] = useState<{
    draft: ImportedMacroDrafts['drafts'][number];
    store: DeviceMacroStore;
    scope: string;
    slot: number;
  }>();
  const request = useRef({ version: 0 });
  const current = useRef({ scope, slot, enabled });
  useEffect(() => {
    current.current = { scope, slot, enabled };
    const fence = request.current;
    return () => {
      fence.version++;
    };
  }, [scope, slot, enabled]);
  const selected = preview?.drafts[source];
  const bytes = selected ? macroDraftByteLength(store, selected.events) : null;
  const compatible = bytes !== null && bytes <= store.maxBytes;
  const timing = macroEditorCapabilities(store).timing;
  const pairedWheel =
    store.storageLayout?.kind === 'eeprom16' &&
    store.storageLayout.wheel === 'paired' &&
    selected?.events.some(event => event.type === 'wheel');
  const reviewed =
    semantics?.draft === selected &&
    semantics?.store === store &&
    semantics?.scope === scope &&
    semantics?.slot === slot;
  const canStage = enabled && !!selected && compatible && reviewed && (!hasDraft || acknowledged === events);
  function cancel() {
    request.current.version++;
    setPreview(undefined);
    setError(false);
    setReadingContext(undefined);
    setAcknowledged(undefined);
    setSemantics(undefined);
  }
  async function readFile(file: File | undefined) {
    if (!enabled || !file) return;
    const token = ++request.current.version;
    const target = { scope, slot };
    setPreview(undefined);
    setAcknowledged(undefined);
    setSemantics(undefined);
    setError(false);
    setReadingContext(readContext);
    const active = () =>
      token === request.current.version &&
      current.current.enabled &&
      current.current.scope === target.scope &&
      current.current.slot === target.slot;
    try {
      if (file.size > MAX_MACRO_DRAFT_FILE_BYTES) throw new Error('size');
      const parsed = parseMacroDrafts(await file.text());
      if (!active()) return;
      setPreview(parsed);
      setSource(0);
    } catch {
      if (active()) setError(true);
    } finally {
      if (active()) setReadingContext(undefined);
    }
  }
  return (
    <div className="hc-macro-import">
      <button
        type="button"
        className="mc-button"
        disabled={!enabled}
        onClick={() => {
          if (enabled) fileInput.current?.click();
        }}
      >
        <Upload size={16} />
        {l('导入宏草稿 JSON', 'Import macro drafts JSON')}
      </button>
      <input
        id={id}
        ref={fileInput}
        className="sr-only"
        tabIndex={-1}
        type="file"
        accept=".json,application/json"
        disabled={!enabled}
        aria-label={l('导入宏草稿 JSON', 'Import macro drafts JSON')}
        onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = '';
          void readFile(file);
        }}
      />
      {reading && <p role="status">{l('正在读取草稿文件…', 'Reading draft file…')}</p>}
      {error && (
        <p className="hc-macro-error" role="alert">
          {l(
            '无法读取：请选择 1 MiB 以内、版本 1 的 Driverless 宏草稿 JSON。',
            'Could not read this file. Choose a version 1 Driverless macro draft JSON up to 1 MiB.'
          )}
        </p>
      )}
      {preview && selected && (
        <div role="group" aria-label={l('核对导入草稿', 'Review imported draft')}>
          <label htmlFor={`${id}-source`}>{l('文件中的草稿', 'Draft from file')}</label>
          <select
            id={`${id}-source`}
            value={source}
            disabled={!enabled}
            onChange={event => {
              setSource(Number(event.target.value));
              setAcknowledged(undefined);
              setSemantics(undefined);
            }}
          >
            {preview.drafts.map((draft, index) => (
              <option key={draft.slot} value={index}>
                {l(
                  `源宏 ${draft.slot} · ${draft.events.length} 个事件`,
                  `Source macro ${draft.slot} · ${draft.events.length} events`
                )}
              </option>
            ))}
          </select>
          <p className="mc-muted">
            {l(
              `将草稿导入当前宏 ${slot}。文件未记录来源的时间格式，不能确认原有行为；事件顺序保持不变。导入后须核对当前内容，再单独保存。`,
              `Import into current macro ${slot}. The file does not record source timing, so original behavior cannot be confirmed; event order is unchanged. Review current contents after importing, then save separately.`
            )}
          </p>
          {preview.demo && (
            <p className="mc-muted">
              {l(
                '此文件带有本地演示来源标记；不代表设备内容或写入许可。',
                'This file carries local demo provenance; it provides no device contents or write permission.'
              )}
            </p>
          )}
          <p className="mc-muted">
            {timing === 'before'
              ? l('当前目标：每个动作前等待。', 'Current target: delay before each action.')
              : timing === 'after'
                ? l('当前目标：每个动作后等待。', 'Current target: delay after each action.')
                : l(
                    '当前目标：按顺序执行独立等待事件。',
                    'Current target: standalone delays in event order.'
                  )}
            {pairedWheel &&
              l(
                '滚轮编码会生成两个记录，各带所示等待时间。',
                ' Wheel encoding creates two records, each with the shown delay.'
              )}
          </p>
          <label className="hc-macro-import-overwrite">
            <input
              type="checkbox"
              disabled={!enabled}
              checked={reviewed}
              aria-label={l(
                '已核对当前目标的事件和时间解释',
                'Reviewed target event and timing interpretation'
              )}
              onChange={event =>
                setSemantics(event.target.checked ? { draft: selected, store, scope, slot } : undefined)
              }
            />
            {l(
              '已核对，按当前目标的事件和时间格式使用',
              'Reviewed: use the current target’s event and timing format'
            )}
          </label>
          <details open>
            <summary>{l('草稿事件', 'Draft events')}</summary>
            <pre>{JSON.stringify(selected.events, null, 2)}</pre>
          </details>
          <details>
            <summary>
              {l('历史源内容（不是当前设备内容）', 'Historical source (not current device contents)')}
            </summary>
            <pre>{JSON.stringify(selected.baseline, null, 2)}</pre>
          </details>
          {!compatible && (
            <p className="hc-macro-error" role="status">
              {l(
                '此草稿不符合当前宏的事件、时间格式或容量限制，无法导入。',
                'This draft does not fit the current event, timing or capacity limits and cannot be imported.'
              )}
            </p>
          )}
          {hasDraft && (
            <label className="hc-macro-import-overwrite">
              <input
                type="checkbox"
                disabled={!enabled}
                checked={acknowledged === events}
                onChange={event => setAcknowledged(event.target.checked ? events : undefined)}
              />
              {l('替换当前宏的未保存草稿', 'Replace this macro’s unsaved draft')}
            </label>
          )}
          <div className="hc-macro-save-actions">
            <button type="button" className="mc-button" disabled={!enabled} onClick={cancel}>
              {l('取消导入', 'Cancel import')}
            </button>
            <button
              type="button"
              className="mc-button"
              disabled={!canStage}
              onClick={() => {
                if (!canStage) return;
                onStage(selected);
                cancel();
              }}
            >
              {l(`导入到宏 ${slot}`, `Import into macro ${slot}`)}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
