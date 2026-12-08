"use client";

// Settings profile export and import for one device.
//
// Import never writes to the device: parsing, preview and "Add to drafts" only
// touch the existing draft caches. Each imported draft is applied on its own,
// through the same action the ordinary control uses, which runs in the device
// host. The ordinary polling buttons and the DPI stage picker write on click,
// so this panel never calls them; it keeps its own review rows instead.

import { useEffect, useId, useRef, useState, useSyncExternalStore, type ChangeEvent, type ReactNode } from 'react';
import { Download, FileUp } from 'lucide-react';
import { downloadJson } from '@/lib/download-json';
import { type DeviceRuntimeState, type MouseSession } from '@/lib/hid-client';
import { canApplyHardwareValue, hasHardwareValueChange, type HardwareWriteKind } from '@/lib/protocols/control-actions';
import { captureDpiSubmission, dpiDraftKey, dpiScalarSource, projectDpiDraft, type DpiDraftStore } from '@/lib/protocols/dpi-drafts';
import { dpiDomainContains, dpiSlotHasChange, dpiSlotOffer, makeDpiSlotRequest, type DpiOperationRequest } from '@/lib/protocols/dpi-operations';
import { confirmSettingDraft, rememberSettingDraft, settingDraftHasConflict, settingDraftScope, type SettingDraftCache } from '@/lib/protocols/setting-drafts';
import {
  exportProfile, IMPORTED_POLLING_KEY, parseProfile, previewProfile, PROFILE_MAX_BYTES, stageProfile,
  type FieldId, type FieldPreview, type FieldVerdict, type ProfileDocument, type ProfileParseError, type StagedField,
} from '@/lib/device-app/profile-document';
import { useControlText } from './primitives';

/** Fields staged from a profile, per browser device object. Never shared between devices. */
const stagedByDevice = new WeakMap<object, Map<FieldId, StagedField>>();
function stagedFor(device: object): Map<FieldId, StagedField> {
  let staged = stagedByDevice.get(device);
  if (!staged) { staged = new Map(); stagedByDevice.set(device, staged); }
  return staged;
}

type Text = (zh: string, en: string) => string;

/** FileReader works in every supported browser and in jsdom (Blob.text() is missing there). */
function readText(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

function fieldLabel(field: Pick<FieldPreview, 'kind' | 'stage'>, l: Text): string {
  if (field.kind === 'pollingRate') return l('回报率', 'Polling rate');
  if (field.kind === 'dpi') return l('当前 DPI', 'Current DPI');
  return l(`DPI 档位 ${field.stage}`, `DPI stage ${field.stage}`);
}
function valueText(kind: FieldPreview['kind'], value: number | undefined, y: number | undefined, l: Text): string {
  if (value === undefined) return l('无读数', 'No reading');
  if (kind === 'pollingRate') return `${value.toLocaleString()} Hz`;
  return y === undefined || y === value ? value.toLocaleString() : `X ${value.toLocaleString()} / Y ${y.toLocaleString()}`;
}
function verdictText(verdict: FieldVerdict, l: Text): string {
  switch (verdict) {
    case 'applicable': return l('可加入草稿', 'Can be added to drafts');
    case 'unchanged': return l('与设备当前值相同', 'Same as the device');
    case 'out-of-range': return l('本设备不支持这个值', 'This device does not accept this value');
    case 'unavailable': return l('本设备没有可写的这一项', 'This device has no writable control for it');
    case 'incompatible-axes': return l('X/Y 轴形状不兼容：写入会丢弃或改变 Y', 'X/Y shape does not fit: writing would drop or change Y');
    case 'draft-exists': return l('已有另一份草稿', 'Another draft exists');
    case 'already-staged': return l('已在草稿中', 'Already in drafts');
  }
}
function parseErrorText(error: ProfileParseError, l: Text): string {
  switch (error.code) {
    case 'too-large': return l('文件过大，最大 64 KB。', 'The file is too large. The maximum is 64 KB.');
    case 'not-json': return l('文件不是有效的 JSON。', 'The file is not valid JSON.');
    case 'wrong-schema': return l('这不是 Driverless 设置文件。', 'This is not a Driverless settings file.');
    case 'wrong-version': return l('不支持这个设置文件版本。', 'This settings file version is not supported.');
    case 'unknown-field': return l(`文件包含不支持的字段：${error.path}。整份文件未导入。`, `The file contains an unsupported field: ${error.path}. Nothing was imported.`);
    case 'missing-field': return l(`文件缺少字段：${error.path}。`, `The file is missing a field: ${error.path}.`);
    case 'invalid-value': return l(`字段值无效：${error.path || '文件'}。`, `Invalid value: ${error.path || 'file'}.`);
    case 'duplicate-stage': return l(`DPI 档位 ${error.stage} 出现了两次。`, `DPI stage ${error.stage} appears twice.`);
    case 'too-many-slots': return l('DPI 档位过多。', 'There are too many DPI stages.');
    case 'empty': return l('文件里没有可导入的设置。', 'The file has no settings to import.');
  }
}

export interface ProfileTransferProps {
  device: object;
  state: DeviceRuntimeState | null;
  sessionId: string;
  /** The host is ready and `state` is the latest successful read. */
  fresh: boolean;
  /** Writes may start now (connected, not busy, not stale). */
  enabled: boolean;
  session: MouseSession | null;
  vendorId: number;
  productId: number;
  dpiDraftStore: DpiDraftStore;
  settingDraftCache: SettingDraftCache;
  onApply: (kind: HardwareWriteKind, value: number, stage?: number) => void | Promise<DeviceRuntimeState | undefined>;
  onApplyDpi: (request: DpiOperationRequest) => Promise<DeviceRuntimeState | undefined>;
}

// Local file UI belongs to one browser object and destination. Keying the child
// resets it before paint; the retained draft stores remain owned by the device.
const previewOwners = new WeakMap<object, number>();
let nextPreviewOwner = 0;
export function ProfileTransfer(props: ProfileTransferProps) {
  const { device, state, sessionId } = props;
  let owner = previewOwners.get(device);
  if (owner === undefined) { owner = ++nextPreviewOwner; previewOwners.set(device, owner); }
  const source = state ? dpiScalarSource(state, sessionId) : null;
  const scope = state ? `${settingDraftScope(state, sessionId)}|${source!.scope}|${source!.field}` : sessionId;
  return <ProfileTransferForTarget key={`${owner}|${scope}`} {...props}/>;
}

function ProfileTransferForTarget(props: ProfileTransferProps) {
  const { device, state, sessionId, fresh, session, vendorId, productId, dpiDraftStore, settingDraftCache, onApply, onApplyDpi } = props;
  const l = useControlText();
  const titleId = useId();
  const dpiDrafts = useSyncExternalStore(dpiDraftStore.subscribe, dpiDraftStore.getSnapshot, dpiDraftStore.getSnapshot);
  // The setting draft cache is a plain Map; redraw explicitly after each change.
  const [, setRevision] = useState(0);
  const redraw = () => setRevision(value => value + 1);
  const [document, setDocument] = useState<ProfileDocument | null>(null);
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [selected, setSelected] = useState<Set<FieldId>>(new Set());
  const [replace, setReplace] = useState<Set<FieldId>>(new Set());
  const [readingFile, setReadingFile] = useState(false);
  const fileRequest = useRef(0);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    fileRequest.current += 1;
    return () => { mounted.current = false; fileRequest.current += 1; };
  }, []);
  const staged = stagedFor(device);
  const destination = { state, sessionId, fresh, session, vendorId, productId, dpiDrafts, settingDrafts: settingDraftCache };
  const preview = document ? previewProfile(document, destination) : null;

  function exportCurrent() {
    if (!state || !fresh) return;
    const exported = exportProfile(state, { vendorId, productId });
    if (!exported) { setNotice(l('当前设备没有可导出的设置。', 'This device has no settings to export.')); return; }
    const name = state.model.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'mouse';
    downloadJson(exported, `driverless-profile-${name}.json`);
    setNotice(l('已导出上次成功读取的设置。', 'Exported the settings from the last successful read.'));
  }

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    const request = ++fileRequest.current;
    setDocument(null); setReadingFile(false);
    setNotice(''); setError(''); setSelected(new Set()); setReplace(new Set());
    if (!file) { setFileName(''); return; }
    setFileName(file.name);
    if (file.size > PROFILE_MAX_BYTES) { setDocument(null); setError(parseErrorText({ code: 'too-large' }, l)); return; }
    setReadingFile(true);
    try {
      const text = await readText(file);
      if (!mounted.current || request !== fileRequest.current) return;
      const result = parseProfile(text);
      if (result.ok) setDocument(result.document);
      else setError(parseErrorText(result.error, l));
    } catch {
      if (mounted.current && request === fileRequest.current) setError(l('无法读取这个文件，请重新选择。', 'This file could not be read. Choose it again.'));
    } finally {
      if (mounted.current && request === fileRequest.current) setReadingFile(false);
    }
  }

  function closePreview() {
    fileRequest.current += 1;
    setDocument(null); setFileName(''); setSelected(new Set()); setReplace(new Set()); setReadingFile(false);
  }

  function toggle(set: Set<FieldId>, id: FieldId, on: boolean): Set<FieldId> {
    const next = new Set(set);
    if (on) next.add(id); else next.delete(id);
    return next;
  }

  function addToDrafts() {
    if (!document) return;
    const requests = [...selected].map(id => ({ id, replace: replace.has(id) }));
    const result = stageProfile(document, destination, requests, dpiDraftStore);
    for (const field of result.staged) staged.set(field.id, field);
    setSelected(new Set()); setReplace(new Set());
    setNotice(result.staged.length
      ? l(`已加入 ${result.staged.length} 项草稿，设备未改变。请逐项应用。`, `Added ${result.staged.length} item(s) to drafts. The device is unchanged. Apply each item on its own.`)
      : l('没有加入草稿。请先读取设备，并选择可加入的项。', 'Nothing was added. Read the device first and select items that can be added.'));
    redraw();
  }

  const blockText = preview?.block === 'not-fresh' ? l('请先成功读取设备设置，再预览和加入草稿。', 'Read the device settings successfully before you preview or add drafts.')
    : preview?.block === 'adapter-mismatch' ? l(`文件来自另一种适配器（${document!.source.adapterId}），不能用于当前设备。`, `The file comes from another adapter (${document!.source.adapterId}). It cannot be used for this device.`)
      : preview?.block === 'read-only' ? l('当前设备只读，不能导入设置。', 'This device is read-only. Settings cannot be imported.') : '';

  return <section className="hs-profile" aria-labelledby={titleId}>
    <h4 id={titleId}>{l('设置导入与导出', 'Settings import and export')}</h4>
    <p className="hs-profile-note">{l('文件只包含上次成功读取的 DPI、回报率和已登记的 DPI 档位。不包含草稿、权限或会话信息。导入只加入草稿，不会写入设备。', 'A file holds only the DPI, polling rate and registered DPI stages from the last successful read. It holds no drafts, permissions or session data. Import only adds drafts. It does not write to the device.')}</p>
    <div className="hs-profile-actions">
      <button type="button" className="mc-button" disabled={!fresh || !state} onClick={exportCurrent}><Download size={14}/>{l('导出当前设置', 'Export current settings')}</button>
      <label className="mc-button hs-profile-file"><FileUp size={14}/>{l('选择设置文件', 'Choose settings file')}
        <input type="file" accept=".json,application/json" className="sr-only" aria-label={l('选择设置文件', 'Choose settings file')} onChange={event => void chooseFile(event)}/></label>
    </div>
    {!fresh && <p className="hs-profile-note">{l('设备尚未成功读取或读数已过期，暂不能导出。', 'The device has no fresh reading, so export is unavailable.')}</p>}
    {error && <p className="hs-error hs-error-visible" role="alert">{error}</p>}
    {notice && <p className="hs-profile-status" role="status">{notice}</p>}
    {readingFile && <p className="hs-profile-status" role="status">{l('正在读取设置文件…', 'Reading settings file…')} <button type="button" className="device-text-action" onClick={closePreview}>{l('取消读取', 'Cancel reading')}</button></p>}

    {document && preview && <div className="hs-profile-preview">
      <p className="hs-profile-source">{l(`文件：${fileName} · ${document.source.model} · ${document.source.adapterId} · 导出于 ${document.source.exportedAt}`, `File: ${fileName} · ${document.source.model} · ${document.source.adapterId} · exported ${document.source.exportedAt}`)}</p>
      {blockText && <p className="hs-profile-block" role="status">{blockText}</p>}
      {!preview.block && preview.endpoint === 'different' && <p className="hs-profile-warning">{l('文件来自另一个 USB 端点或连接方式。请逐项核对。', 'The file comes from another USB endpoint or connection. Review each item.')}</p>}
      {!preview.block && preview.firmware !== 'same' && <p className="hs-profile-warning">{preview.firmware === 'different' ? l('固件版本不同，兼容性未经验证。', 'The firmware differs. Compatibility is not verified.') : l('固件版本未知，兼容性未经验证。', 'The firmware is unknown. Compatibility is not verified.')}</p>}
      <table className="hs-profile-table">
        <caption className="sr-only">{l('逐项兼容性', 'Compatibility per item')}</caption>
        <thead><tr><th scope="col">{l('选择', 'Select')}</th><th scope="col">{l('项目', 'Item')}</th><th scope="col">{l('文件值', 'File value')}</th><th scope="col">{l('设备当前值', 'Device value')}</th><th scope="col">{l('结论', 'Result')}</th></tr></thead>
        <tbody>{preview.fields.map(field => {
          const selectable = !preview.block && (field.verdict === 'applicable' || field.verdict === 'draft-exists');
          const label = fieldLabel(field, l);
          return <tr key={field.id} data-profile-field={field.id} data-verdict={field.verdict}>
            <td><input type="checkbox" aria-label={l(`选择 ${label}`, `Select ${label}`)} disabled={!selectable} checked={selectable && selected.has(field.id)} onChange={event => setSelected(set => toggle(set, field.id, event.target.checked))}/></td>
            <th scope="row">{label}</th>
            <td>{valueText(field.kind, field.imported.value, field.imported.y, l)}</td>
            <td>{valueText(field.kind, field.current.value, field.current.y, l)}</td>
            <td>{verdictText(field.verdict, l)}
              {field.verdict === 'draft-exists' && selectable && <label className="hs-profile-replace"><input type="checkbox" checked={replace.has(field.id)} onChange={event => setReplace(set => toggle(set, field.id, event.target.checked))}/>{l('替换这一项的现有草稿', 'Replace the existing draft for this item')}</label>}
            </td>
          </tr>;
        })}</tbody>
      </table>
      <div className="hs-profile-actions">
        <button type="button" className="mc-button mc-button-primary" disabled={!!preview.block || selected.size === 0} onClick={addToDrafts}>{l('加入草稿（不写入设备）', 'Add to drafts (no device write)')}</button>
        <button type="button" className="mc-button" onClick={closePreview}>{l('关闭预览', 'Close preview')}</button>
      </div>
    </div>}

    <ImportedDrafts {...props} staged={staged} dpiDrafts={dpiDrafts} redraw={redraw} l={l} onApply={onApply} onApplyDpi={onApplyDpi}/>
  </section>;
}

function ImportedDrafts({ state, sessionId, enabled, staged, dpiDraftStore, dpiDrafts, settingDraftCache, redraw, l, onApply, onApplyDpi }: ProfileTransferProps & {
  staged: Map<FieldId, StagedField>; dpiDrafts: ReturnType<DpiDraftStore['getSnapshot']>; redraw: () => void; l: Text;
}) {
  if (!state || staged.size === 0) return null;
  // Render is read-only. A staged field shows only while its draft exists in the
  // current scope; a draft from an earlier session or target stays where it is.
  const rows: { id: FieldId; cells: ReactNode }[] = [];
  const forget = (id: FieldId) => { staged.delete(id); redraw(); };
  for (const field of staged.values()) {
    const label = fieldLabel(field, l);
    if (field.kind === 'pollingRate') {
      const draft = settingDraftCache.get(IMPORTED_POLLING_KEY);
      if (!draft || !state.pollingRate) continue;
      const current = state.pollingRate.current;
      const conflict = settingDraftHasConflict(draft, settingDraftScope(state, sessionId), current);
      const value = draft.value as number;
      const ready = enabled && !conflict && canApplyHardwareValue(state, 'pollingRate', value) && hasHardwareValueChange(state, 'pollingRate', value);
      const apply = async () => {
        if (!ready) return;
        const next = await onApply('pollingRate', value);
        // Only the exact draft object submitted can be consumed; a newer edit survives.
        if (next && confirmSettingDraft(settingDraftCache, IMPORTED_POLLING_KEY, draft, next, sessionId, next.pollingRate?.current === value)) forget(field.id);
        else redraw();
      };
      rows.push({ id: field.id, cells: <>
        <th scope="row">{label}</th>
        <td><select aria-label={l(`${label}草稿`, `${label} draft`)} value={value} disabled={!enabled} onChange={event => {
          rememberSettingDraft(settingDraftCache, IMPORTED_POLLING_KEY, settingDraftScope(state, sessionId), current, Number(event.target.value));
          if (settingDraftCache.has(IMPORTED_POLLING_KEY)) redraw(); else forget(field.id);
        }}>{state.pollingRate.options.map(option => <option key={option} value={option}>{option.toLocaleString()} Hz</option>)}</select></td>
        <td>{valueText('pollingRate', current, undefined, l)}</td>
        <td>{conflict ? l('设备或会话已改变。请丢弃后重新导入。', 'The device or session changed. Discard and import again.') : ''}</td>
        <td className="hs-profile-row-actions"><button type="button" className="mc-button mc-button-primary" disabled={!ready} onClick={() => void apply()}>{l('应用到设备', 'Apply to device')}</button>
          <button type="button" className="mc-button" onClick={() => { settingDraftCache.delete(IMPORTED_POLLING_KEY); forget(field.id); }}>{l('丢弃', 'Discard')}</button></td>
      </> });
      continue;
    }
    const source = dpiScalarSource(state, sessionId, field.stage);
    if (!dpiDrafts.cells[dpiDraftKey(source)]) continue;
    const draft = projectDpiDraft(dpiDrafts, source);
    if (!draft.dirty && !draft.conflict) continue;
    const value = Number(draft.raw);
    const native = state.dpiControl;
    const offer = field.kind === 'dpiSlot' && native ? dpiSlotOffer(native, field.stage!) : undefined;
    const valid = draft.raw.trim() !== '' && (field.kind === 'dpiSlot'
      ? !!native && !!offer && offer.availability.kind === 'ready' && dpiDomainContains(offer.rule.domain, value) && dpiSlotHasChange(native, offer, value)
      : canApplyHardwareValue(state, 'dpi', value) && hasHardwareValueChange(state, 'dpi', value));
    const ready = enabled && !draft.conflict && valid;
    const apply = async () => {
      if (!ready) return;
      const submission = captureDpiSubmission(dpiDraftStore, source);
      // The same single action the DPI control uses; a stored slot never changes the active stage.
      const next = field.kind === 'dpiSlot' ? offer && await onApplyDpi(makeDpiSlotRequest(offer, value)) : await onApply('dpi', value);
      if (next) dpiDraftStore.dispatch({ type: 'confirm', submission, source: dpiScalarSource(next, sessionId, field.stage) });
    };
    rows.push({ id: field.id, cells: <>
      <th scope="row">{label}</th>
      <td>{draft.raw === '' ? '—' : draft.raw}</td>
      <td>{valueText(field.kind, source.value, source.linkedY, l)}</td>
      <td>{draft.conflict ? <>{l('设置已改变，草稿已保留。', 'Settings changed. The draft is kept.')} <button type="button" className="device-text-action" disabled={!enabled} onClick={() => dpiDraftStore.dispatch({ type: 'review', source })}>{l('已核对，继续使用草稿', 'Reviewed, keep this draft')}</button></> : !valid ? l('当前设备不接受这个值。', 'The device does not accept this value now.') : ''}</td>
      <td className="hs-profile-row-actions"><button type="button" className="mc-button mc-button-primary" disabled={!ready} onClick={() => void apply()}>{l('应用到设备', 'Apply to device')}</button>
        <button type="button" className="mc-button" onClick={() => { dpiDraftStore.dispatch({ type: 'discard', key: dpiDraftKey(source) }); forget(field.id); }}>{l('丢弃', 'Discard')}</button></td>
    </> });
  }
  if (rows.length === 0) return null;
  return <div className="hs-profile-drafts">
    <h5>{l('导入的草稿', 'Imported drafts')}</h5>
    <p className="hs-profile-note">{l('每一项单独应用，经由设备会话写入。其他草稿保持不变。', 'Apply each item on its own. It is written through the device session. Other drafts stay unchanged.')}</p>
    <table className="hs-profile-table">
      <thead><tr><th scope="col">{l('项目', 'Item')}</th><th scope="col">{l('草稿值', 'Draft value')}</th><th scope="col">{l('设备当前值', 'Device value')}</th><th scope="col">{l('状态', 'Status')}</th><th scope="col">{l('操作', 'Actions')}</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.id} data-imported-draft={row.id}>{row.cells}</tr>)}</tbody>
    </table>
  </div>;
}
