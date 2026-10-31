// Portable mouse settings profile, version 1: export, strict parse, per-field
// preview against the current destination, and explicit staging into the
// existing draft caches.
//
// A file carries observed values only. Every permission, range, target,
// revision, session and draft scope comes from the destination device at the
// time of preview, staging and Apply. Nothing here talks to a session: preview
// and staging cause no device I/O. Applying a staged value stays a separate,
// per-item user action through the device host.

import { canApplyHardwareValue, getHardwareCurrentValue, getHardwareDpiAxes, hasHardwareValueChange, sessionSupportsHardwareWrite } from '../protocols/control-actions';
import { dpiDraftKey, dpiScalarSource, projectDpiDraft, type DpiDraftSource, type DpiDraftState, type DpiDraftStore } from '../protocols/dpi-drafts';
import { dpiDomainContains, dpiSlotForOffer, dpiSlotHasChange, dpiSlotOffer } from '../protocols/dpi-operations';
import type { DeviceRuntimeState, MouseSession } from '../protocols/runtime';
import { rememberSettingDraft, settingDraftHasConflict, settingDraftScope, type SettingDraftCache } from '../protocols/setting-drafts';

export const PROFILE_SCHEMA = 'driverless-profile';
export const PROFILE_VERSION = 1;
/** Files above this size are rejected before parsing. */
export const PROFILE_MAX_BYTES = 64 * 1024;
const MAX_SLOTS = 32;
const MAX_TEXT = 200;
const MAX_DPI = 1_000_000;
const MAX_RATE = 1_000_000;

export interface ProfileSource {
  adapterId: string;
  model: string;
  vendorId: number;
  productId: number;
  connection: 'wired' | 'receiver' | 'unknown' | null;
  /** As reported by the device on export. Descriptive only. */
  firmware: string | null;
  exportedAt: string;
  /** Build commit of the exporting app, or null when unknown. */
  build: string | null;
}
export interface ProfileDpi { x: number; y?: number }
export interface ProfileDpiSlot { stage: number; x: number; y?: number }
export interface ProfileSettings {
  dpi?: ProfileDpi;
  pollingRate?: number;
  /** Stored DPI slots, one-based stage numbers, unique. */
  dpiSlots?: ProfileDpiSlot[];
}
export interface ProfileDocument {
  schema: typeof PROFILE_SCHEMA;
  version: typeof PROFILE_VERSION;
  source: ProfileSource;
  settings: ProfileSettings;
}

// ---------------------------------------------------------------------------
// Export: last successful read only, never drafts.

export interface ExportOrigin { vendorId: number; productId: number; build?: string | null; now?: Date }

/** The values this version can carry, taken from a fresh published state. Returns null when nothing is exportable. */
export function exportProfile(state: DeviceRuntimeState, origin: ExportOrigin): ProfileDocument | null {
  const settings: ProfileSettings = {};
  const native = state.dpiControl;
  if (!native && state.dpi && Number.isFinite(state.dpi.current)) {
    const y = getHardwareDpiAxes(state) === 'xy' && Number.isFinite(state.telemetry?.dpiY) ? state.telemetry!.dpiY : undefined;
    settings.dpi = y === undefined ? { x: state.dpi.current } : { x: state.dpi.current, y };
  }
  if (state.pollingRate && Number.isFinite(state.pollingRate.current)) settings.pollingRate = state.pollingRate.current;
  if (native?.observed) {
    const slots: ProfileDpiSlot[] = [];
    for (const slot of native.observed.enabledSlots) {
      const offer = dpiSlotOffer(native, slot.stage);
      if (!offer) continue;
      slots.push(slot.y === undefined ? { stage: slot.stage, x: slot.x } : { stage: slot.stage, x: slot.x, y: slot.y });
    }
    if (slots.length) settings.dpiSlots = slots.sort((a, b) => a.stage - b.stage);
  }
  if (!settings.dpi && settings.pollingRate === undefined && !settings.dpiSlots) return null;
  return {
    schema: PROFILE_SCHEMA, version: PROFILE_VERSION,
    source: {
      adapterId: state.adapterId, model: state.model, vendorId: origin.vendorId, productId: origin.productId,
      connection: state.connection ?? null, firmware: typeof state.telemetry?.firmware === 'string' ? state.telemetry.firmware : null,
      exportedAt: (origin.now ?? new Date()).toISOString(), build: origin.build ?? null,
    },
    settings,
  };
}

// ---------------------------------------------------------------------------
// Strict parse. Every object is checked against an own-property allowlist; any
// other key (including __proto__, constructor or authority fields such as
// writeMode, sessionId or revision) rejects the whole document.

export type ProfileParseError =
  | { code: 'too-large' }
  | { code: 'not-json' }
  | { code: 'wrong-schema' }
  | { code: 'wrong-version' }
  | { code: 'unknown-field'; path: string }
  | { code: 'missing-field'; path: string }
  | { code: 'invalid-value'; path: string }
  | { code: 'duplicate-stage'; stage: number }
  | { code: 'too-many-slots' }
  | { code: 'empty' };
export type ProfileParseResult = { ok: true; document: ProfileDocument } | { ok: false; error: ProfileParseError };

class Reject extends Error { constructor(readonly error: ProfileParseError) { super(error.code); } }

function plainObject(value: unknown, path: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) throw new Reject({ code: 'invalid-value', path });
  return value as Record<string, unknown>;
}
function onlyKeys(object: Record<string, unknown>, allowed: readonly string[], path: string): void {
  for (const key of Object.keys(object)) if (!allowed.includes(key)) throw new Reject({ code: 'unknown-field', path: path ? `${path}.${key}` : key });
}
function has(object: Record<string, unknown>, key: string): boolean { return Object.prototype.hasOwnProperty.call(object, key); }
function required(object: Record<string, unknown>, key: string, path: string): unknown {
  if (!has(object, key)) throw new Reject({ code: 'missing-field', path: path ? `${path}.${key}` : key });
  return object[key];
}
function positiveInteger(value: unknown, max: number, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value) || value <= 0 || value > max) throw new Reject({ code: 'invalid-value', path });
  return value;
}
function idNumber(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 0xffff) throw new Reject({ code: 'invalid-value', path });
  return value;
}
function text(value: unknown, path: string, nullable: boolean): string | null {
  if (nullable && value === null) return null;
  if (typeof value !== 'string' || value.length > MAX_TEXT) throw new Reject({ code: 'invalid-value', path });
  return value;
}
function dpiValue(raw: unknown, path: string, withStage: boolean): ProfileDpiSlot | ProfileDpi {
  const object = plainObject(raw, path);
  onlyKeys(object, withStage ? ['stage', 'x', 'y'] : ['x', 'y'], path);
  const x = positiveInteger(required(object, 'x', path), MAX_DPI, `${path}.x`);
  const y = has(object, 'y') ? positiveInteger(object.y, MAX_DPI, `${path}.y`) : undefined;
  const base = y === undefined ? { x } : { x, y };
  return withStage ? { stage: positiveInteger(required(object, 'stage', path), MAX_SLOTS, `${path}.stage`), ...base } : base;
}

export function parseProfile(input: string): ProfileParseResult {
  if (input.length > PROFILE_MAX_BYTES || new TextEncoder().encode(input).byteLength > PROFILE_MAX_BYTES) return { ok: false, error: { code: 'too-large' } };
  let raw: unknown;
  try { raw = JSON.parse(input); } catch { return { ok: false, error: { code: 'not-json' } }; }
  try {
    const root = plainObject(raw, '');
    if (root.schema !== PROFILE_SCHEMA) throw new Reject({ code: 'wrong-schema' });
    if (root.version !== PROFILE_VERSION) throw new Reject({ code: 'wrong-version' });
    onlyKeys(root, ['schema', 'version', 'source', 'settings'], '');
    const sourceRaw = plainObject(required(root, 'source', ''), 'source');
    onlyKeys(sourceRaw, ['adapterId', 'model', 'vendorId', 'productId', 'connection', 'firmware', 'exportedAt', 'build'], 'source');
    const connection = required(sourceRaw, 'connection', 'source');
    if (connection !== null && connection !== 'wired' && connection !== 'receiver' && connection !== 'unknown') throw new Reject({ code: 'invalid-value', path: 'source.connection' });
    const source: ProfileSource = {
      adapterId: text(required(sourceRaw, 'adapterId', 'source'), 'source.adapterId', false)!,
      model: text(required(sourceRaw, 'model', 'source'), 'source.model', false)!,
      vendorId: idNumber(required(sourceRaw, 'vendorId', 'source'), 'source.vendorId'),
      productId: idNumber(required(sourceRaw, 'productId', 'source'), 'source.productId'),
      connection,
      firmware: text(required(sourceRaw, 'firmware', 'source'), 'source.firmware', true),
      exportedAt: text(required(sourceRaw, 'exportedAt', 'source'), 'source.exportedAt', false)!,
      build: text(required(sourceRaw, 'build', 'source'), 'source.build', true),
    };
    const settingsRaw = plainObject(required(root, 'settings', ''), 'settings');
    onlyKeys(settingsRaw, ['dpi', 'pollingRate', 'dpiSlots'], 'settings');
    const settings: ProfileSettings = {};
    if (has(settingsRaw, 'dpi')) settings.dpi = dpiValue(settingsRaw.dpi, 'settings.dpi', false) as ProfileDpi;
    if (has(settingsRaw, 'pollingRate')) settings.pollingRate = positiveInteger(settingsRaw.pollingRate, MAX_RATE, 'settings.pollingRate');
    if (has(settingsRaw, 'dpiSlots')) {
      const list = settingsRaw.dpiSlots;
      if (!Array.isArray(list)) throw new Reject({ code: 'invalid-value', path: 'settings.dpiSlots' });
      if (list.length > MAX_SLOTS) throw new Reject({ code: 'too-many-slots' });
      const slots = list.map((entry, index) => dpiValue(entry, `settings.dpiSlots[${index}]`, true) as ProfileDpiSlot);
      const seen = new Set<number>();
      for (const slot of slots) {
        if (seen.has(slot.stage)) throw new Reject({ code: 'duplicate-stage', stage: slot.stage });
        seen.add(slot.stage);
      }
      if (slots.length) settings.dpiSlots = slots;
    }
    if (!settings.dpi && settings.pollingRate === undefined && !settings.dpiSlots) throw new Reject({ code: 'empty' });
    return { ok: true, document: { schema: PROFILE_SCHEMA, version: PROFILE_VERSION, source, settings } };
  } catch (error) {
    if (error instanceof Reject) return { ok: false, error: error.error };
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Preview: each field against the current destination.

export type FieldId = 'dpi' | 'pollingRate' | `dpiSlot:${number}`;
export type FieldVerdict =
  /** Can be staged into a draft. */
  | 'applicable'
  /** The device already has this value. Nothing to stage. */
  | 'unchanged'
  /** The destination validators reject the value (range, step, discrete options). */
  | 'out-of-range'
  /** The destination has no such writable control (read-only, missing, blocked, ambiguous). */
  | 'unavailable'
  /** The imported X/Y shape cannot be written without dropping or coercing an axis. */
  | 'incompatible-axes'
  /** A draft for this field already exists with another value. Replace only on explicit request. */
  | 'draft-exists'
  /** The same value is already staged. */
  | 'already-staged';

export interface FieldPreview {
  id: FieldId;
  kind: 'dpi' | 'pollingRate' | 'dpiSlot';
  stage?: number;
  imported: { value: number; y?: number };
  current: { value?: number; y?: number };
  verdict: FieldVerdict;
}
export type PreviewBlock = 'adapter-mismatch' | 'not-fresh' | 'read-only' | null;
export interface ProfilePreview {
  block: PreviewBlock;
  fields: FieldPreview[];
  endpoint: 'same' | 'different';
  firmware: 'same' | 'different' | 'unknown';
}

export interface Destination {
  state: DeviceRuntimeState | null;
  /** The published session id of the destination host. */
  sessionId: string;
  /** True only when the host is ready and its state is the latest successful read. */
  fresh: boolean;
  session: MouseSession | null;
  vendorId: number;
  productId: number;
  dpiDrafts: DpiDraftState;
  settingDrafts: SettingDraftCache;
}

/** Setting-draft key for an imported polling rate. The ordinary polling control writes on click and keeps no draft. */
export const IMPORTED_POLLING_KEY = 'profile-import:pollingRate';

function axesShapeFits(axes: 'x' | 'xy' | undefined, x: number, y: number | undefined, currentY: number | undefined): boolean {
  if (y === undefined) return true;
  // Linked X/Y writes one value to both axes; an imported different Y would be coerced.
  if (axes === 'xy') return y === x;
  // X-only writes keep the current Y; an imported different Y would be dropped.
  return y === currentY;
}

function dpiDraftVerdict(drafts: DpiDraftState, source: DpiDraftSource, value: number): FieldVerdict | null {
  const cell = drafts.cells[dpiDraftKey(source)];
  if (!cell) return null;
  const draft = projectDpiDraft(drafts, source);
  if (!draft.dirty && !draft.conflict) return null;
  return !draft.conflict && draft.raw.trim() === String(value) ? 'already-staged' : 'draft-exists';
}

function pollingDraftVerdict(destination: Destination, state: DeviceRuntimeState, value: number): FieldVerdict | null {
  const draft = destination.settingDrafts.get(IMPORTED_POLLING_KEY);
  if (!draft) return null;
  const conflict = settingDraftHasConflict(draft, settingDraftScope(state, destination.sessionId), state.pollingRate?.current);
  return !conflict && draft.value === value ? 'already-staged' : 'draft-exists';
}

function previewField(destination: Destination, state: DeviceRuntimeState, kind: FieldPreview['kind'], imported: { value: number; y?: number }, stage?: number): FieldPreview {
  // Slot fields are always previewed with their one-based stage.
  const id: FieldId = kind === 'dpiSlot' ? `dpiSlot:${stage!}` : kind;
  const field = (verdict: FieldVerdict, current: FieldPreview['current'] = {}): FieldPreview =>
    ({ id, kind, ...(stage === undefined ? {} : { stage }), imported, current, verdict });
  const { value, y } = imported;
  // A read-only destination has no writable control at all; do not call that a range problem.
  if (state.writeMode === 'read-only') return field('unavailable');
  if (kind === 'pollingRate') {
    const current = { value: getHardwareCurrentValue(state, 'pollingRate') };
    if (!state.pollingRate || !sessionSupportsHardwareWrite(destination.session, 'pollingRate')) return field('unavailable', current);
    if (!canApplyHardwareValue(state, 'pollingRate', value)) return field('out-of-range', current);
    if (!hasHardwareValueChange(state, 'pollingRate', value)) return field('unchanged', current);
    return field(pollingDraftVerdict(destination, state, value) ?? 'applicable', current);
  }
  if (kind === 'dpi') {
    const current = { value: state.dpi?.current ?? state.telemetry?.dpiX, y: state.telemetry?.dpiY };
    // Devices with stored DPI slots edit slots, not a scalar current DPI.
    if (state.dpiControl || !state.dpi || !sessionSupportsHardwareWrite(destination.session, 'dpi')) return field('unavailable', current);
    if (!axesShapeFits(getHardwareDpiAxes(state), value, y, state.telemetry?.dpiY)) return field('incompatible-axes', current);
    if (!canApplyHardwareValue(state, 'dpi', value)) return field('out-of-range', current);
    if (!hasHardwareValueChange(state, 'dpi', value)) return field('unchanged', current);
    return field(dpiDraftVerdict(destination.dpiDrafts, dpiScalarSource(state, destination.sessionId), value) ?? 'applicable', current);
  }
  const native = state.dpiControl;
  const offer = native ? dpiSlotOffer(native, stage!) : undefined;
  const slot = native && offer ? dpiSlotForOffer(native, offer) : undefined;
  const current = { value: slot?.x, y: slot?.y };
  // Only registered stored-slot offers are supported. No legacy setter fallback.
  if (!native || !offer || !slot || offer.availability.kind !== 'ready' || !destination.session?.dpiOperations) return field('unavailable', current);
  if (!axesShapeFits(offer.rule.axes === 'linked-xy' ? 'xy' : 'x', value, y, slot.y)) return field('incompatible-axes', current);
  if (!dpiDomainContains(offer.rule.domain, value)) return field('out-of-range', current);
  if (!dpiSlotHasChange(native, offer, value)) return field('unchanged', current);
  return field(dpiDraftVerdict(destination.dpiDrafts, dpiScalarSource(state, destination.sessionId, stage), value) ?? 'applicable', current);
}

export function previewProfile(document: ProfileDocument, destination: Destination): ProfilePreview {
  const { state } = destination;
  const endpoint = document.source.vendorId === destination.vendorId && document.source.productId === destination.productId
    && document.source.connection === (state?.connection ?? null) ? 'same' : 'different';
  const destinationFirmware = typeof state?.telemetry?.firmware === 'string' ? state.telemetry.firmware : null;
  const firmware = document.source.firmware === null || destinationFirmware === null ? 'unknown'
    : document.source.firmware === destinationFirmware ? 'same' : 'different';
  const block: PreviewBlock = !state || !destination.fresh ? 'not-fresh'
    : document.source.adapterId !== state.adapterId ? 'adapter-mismatch'
      : state.writeMode === 'read-only' ? 'read-only' : null;
  const fields: FieldPreview[] = [];
  const { settings } = document;
  if (state) {
    if (settings.dpi) fields.push(previewField(destination, state, 'dpi', { value: settings.dpi.x, ...(settings.dpi.y === undefined ? {} : { y: settings.dpi.y }) }));
    if (settings.pollingRate !== undefined) fields.push(previewField(destination, state, 'pollingRate', { value: settings.pollingRate }));
    for (const slot of settings.dpiSlots ?? []) fields.push(previewField(destination, state, 'dpiSlot', { value: slot.x, ...(slot.y === undefined ? {} : { y: slot.y }) }, slot.stage));
  }
  return { block, fields, endpoint, firmware };
}

// ---------------------------------------------------------------------------
// Staging: drafts only, never the session.

export interface StageRequest { id: FieldId; replace: boolean }
export interface StagedField { id: FieldId; kind: FieldPreview['kind']; stage?: number }
export interface StageResult { staged: StagedField[]; skipped: { id: FieldId; reason: FieldVerdict | 'not-selected' | 'blocked' }[] }

/**
 * Re-run the preview on the current destination, then write the selected
 * applicable fields into the existing draft caches. A field with an existing
 * draft is staged only when `replace` is set for that field; replacing discards
 * that one cell first, so no other draft and no conflict review is touched.
 */
export function stageProfile(document: ProfileDocument, destination: Destination, requests: readonly StageRequest[], dpiStore: DpiDraftStore): StageResult {
  const preview = previewProfile(document, { ...destination, dpiDrafts: dpiStore.getSnapshot() });
  const result: StageResult = { staged: [], skipped: [] };
  const state = destination.state;
  for (const field of preview.fields) {
    const request = requests.find(entry => entry.id === field.id);
    if (!request) { result.skipped.push({ id: field.id, reason: 'not-selected' }); continue; }
    if (preview.block || !state) { result.skipped.push({ id: field.id, reason: 'blocked' }); continue; }
    const replaceable = field.verdict === 'draft-exists' && request.replace;
    if (field.verdict !== 'applicable' && !replaceable) { result.skipped.push({ id: field.id, reason: field.verdict }); continue; }
    if (field.kind === 'pollingRate') {
      if (replaceable) destination.settingDrafts.delete(IMPORTED_POLLING_KEY);
      rememberSettingDraft(destination.settingDrafts, IMPORTED_POLLING_KEY, settingDraftScope(state, destination.sessionId), state.pollingRate!.current, field.imported.value);
    } else {
      const source = dpiScalarSource(state, destination.sessionId, field.stage);
      if (replaceable) dpiStore.dispatch({ type: 'discard', key: dpiDraftKey(source) });
      dpiStore.dispatch({ type: 'edit', source, raw: String(field.imported.value) });
    }
    result.staged.push({ id: field.id, kind: field.kind, ...(field.stage === undefined ? {} : { stage: field.stage }) });
  }
  return result;
}

