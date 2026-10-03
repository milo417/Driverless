'use client';

import { useId, useMemo, useState } from 'react';
import type { DeviceRuntimeState } from '@/lib/hid';
import {
  canApplyHardwareValue,
  getHardwareDpiAxes,
  hasHardwareValueChange
} from '@/lib/protocols/control-actions';
import {
  dpiDomainContains,
  dpiSlotHasChange,
  dpiSlotOffer,
  makeDpiSlotRequest,
  type DpiDomain
} from '@/lib/protocols/dpi-operations';
import {
  captureDpiSubmission,
  dpiDraftKey,
  dpiScalarSource,
  type DpiDraftSource,
  type DpiDraftStore
} from '@/lib/protocols/dpi-drafts';
import type { HardwareControlsProps } from './hardware-controls';
import { SettingSection, useControlText } from './primitives';
import { DpiDraftConflict, useDpiDrafts } from './dpi-draft-ui';
import { DpiStagePicker } from './dpi-stage-picker';

function bounds(domain: DpiDomain | undefined) {
  if (!domain) return undefined;
  return domain.kind === 'grid'
    ? { min: domain.min, max: domain.max, step: domain.step }
    : { min: Math.min(...domain.values), max: Math.max(...domain.values), step: 'any' as const };
}

export function DpiControls({
  state,
  enabled,
  fresh,
  onApply,
  onApplyDpi,
  store,
  sessionId
}: {
  state: DeviceRuntimeState;
  enabled: boolean;
  fresh: boolean;
  store: DpiDraftStore;
  sessionId: string;
  onApply: HardwareControlsProps['onApply'];
  onApplyDpi: HardwareControlsProps['onApplyDpi'];
}) {
  const l = useControlText(),
    prefix = useId();
  const native = state.dpiControl;
  const bank = native?.observed;
  const { stages, scalar, stageSources, sources } = useMemo(() => {
    const native = state.dpiControl;
    const stages = native
      ? native.observed?.enabledSlots
      : (state.telemetry?.dpiStages?.map((row, index) => ({ ...row, stage: index + 1 })) ??
        state.dpiStageControls?.stages.map(row => ({ stage: row.stage, x: row.value, y: undefined })));
    const scalar = native ? undefined : dpiScalarSource(state, sessionId);
    const stageSources = stages?.map(row => dpiScalarSource(state, sessionId, row.stage)) ?? [];
    return { stages, scalar, stageSources, sources: scalar ? [...stageSources, scalar] : stageSources };
  }, [state, sessionId]);
  const active = native
    ? bank?.enabledSlots.find(slot => slot.id === bank.activeSlotId)?.stage
    : (state.activeDpiStage?.current ?? state.telemetry?.activeStage);
  const [picked, setPicked] = useState<number>();
  const selected = stages?.some(row => row.stage === picked)
    ? picked!
    : stages?.some(row => row.stage === active)
      ? active!
      : stages?.[0]?.stage;
  const editableStages = native
    ? (stages?.filter(row => dpiSlotOffer(native, row.stage)).map(row => row.stage) ?? [])
    : (state.dpi?.editableStages ?? state.dpiStageControls?.stages.map(row => row.stage) ?? []);
  const getDraft = useDpiDrafts(store, sources, fresh);
  const writable = enabled && state.writeMode !== 'read-only';
  const row = stages?.find(row => row.stage === selected);
  const slotEditable = selected !== undefined && editableStages.includes(selected);
  const stage = slotEditable ? selected : undefined;
  const source = row
    ? !slotEditable && selected === active && scalar
      ? scalar
      : stageSources[stages!.findIndex(item => item.stage === row.stage)]
    : scalar;
  const offer = native && stage !== undefined ? dpiSlotOffer(native, stage) : undefined;
  const range = native ? bounds(offer?.rule.domain) : (state.dpiStageControls ?? state.dpi);
  const axes = native ? (offer?.rule.axes === 'linked-xy' ? 'xy' : 'x') : getHardwareDpiAxes(state, stage);
  const kind = stage === undefined ? 'dpi' : 'dpiStage';
  const draft = source ? getDraft(source) : undefined;
  const value = Number(draft?.raw);
  const canEdit =
    writable &&
    (slotEditable || (!native && !!state.dpi && (!row || selected === active))) &&
    (!native || offer?.availability.kind === 'ready');
  const valid =
    !!draft?.raw.trim() &&
    (native
      ? !!offer && dpiDomainContains(offer.rule.domain, value)
      : canApplyHardwareValue(state, kind, value, stage));
  const changed = native
    ? !!offer && dpiSlotHasChange(native, offer, value)
    : hasHardwareValueChange(state, kind, value, stage);
  const editingCurrent = source === scalar;
  const observedX = source?.value;
  const observedY = editingCurrent ? state.telemetry?.dpiY : row?.y;
  const currentX = scalar?.value;
  const currentY = state.telemetry?.dpiY;
  const showCurrent =
    !editingCurrent &&
    currentX !== undefined &&
    (currentX !== observedX || (currentY !== undefined && currentY !== observedY));
  const targetLabel = editingCurrent
    ? l('当前 DPI', 'Current DPI')
    : l(`档位 ${selected} DPI`, `Stage ${selected} DPI`);
  const label = `${targetLabel} · ${axes === 'xy' ? l('双轴', 'Both axes') : l('X 轴', 'X axis')}`;

  async function apply(source: DpiDraftSource) {
    if (!canEdit || !valid || !changed || draft?.conflict) return;
    const submission = captureDpiSubmission(store, source);
    const next = native
      ? offer && (await onApplyDpi(makeDpiSlotRequest(offer, value)))
      : await onApply(kind, value, stage);
    if (next)
      store.dispatch({
        type: 'confirm',
        submission,
        source: dpiScalarSource(next.state, sessionId, stage),
        result: next,
        sessionId
      });
  }

  return (
    <SettingSection
      title="DPI"
      aside={range ? `${range.min.toLocaleString()}–${range.max.toLocaleString()}` : undefined}
    >
      <div className="mc-dpi-workspace">
        {stages?.length ? (
          <DpiStagePicker
            stages={stages.map((row, index) => ({ ...row, dirty: getDraft(stageSources[index]).dirty }))}
            selected={selected!}
            active={active}
            disabled={!enabled}
            onSelect={stage => {
              setPicked(stage);
              if (stage !== active && enabled && canApplyHardwareValue(state, 'activeDpiStage', stage))
                void onApply('activeDpiStage', stage);
            }}
          />
        ) : null}
        <div className="mc-dpi-editor">
          {source && draft ? (
            <>
              <div className="mc-field mc-number-field">
                <label htmlFor={`${prefix}-value`}>{label}</label>
                <div className="mc-number-wrap">
                  <input
                    id={`${prefix}-value`}
                    aria-label={targetLabel}
                    type="number"
                    inputMode="numeric"
                    min={range?.min}
                    max={range?.max}
                    step={range?.step}
                    value={draft.raw}
                    placeholder="—"
                    disabled={!canEdit}
                    aria-invalid={(draft.dirty && (!valid || draft.conflict)) || undefined}
                    onChange={event => store.dispatch({ type: 'edit', source, raw: event.target.value })}
                  />
                  <span>DPI</span>
                </div>
              </div>
              {observedY !== undefined && (axes === 'x' || observedY !== observedX) && (
                <span className="mc-muted">
                  {l('读取值', 'Observed')}: {observedX !== undefined && `X ${observedX.toLocaleString()} · `}
                  Y {observedY.toLocaleString()}
                </span>
              )}
              <div className="mc-dpi-editor-actions">
                {draft.dirty && (
                  <button
                    type="button"
                    className="mc-button"
                    disabled={!enabled}
                    onClick={() => store.dispatch({ type: 'discard', key: dpiDraftKey(source) })}
                  >
                    {l('取消', 'Cancel')}
                  </button>
                )}
                <button
                  type="button"
                  className="mc-button mc-button-primary"
                  disabled={!canEdit || !valid || !changed || draft.conflict}
                  onClick={() => void apply(source)}
                >
                  {l('保存', 'Save')}
                </button>
              </div>
              {axes === 'xy' && (
                <p className="mc-control-note">
                  {l('保存将 X、Y 轴同时设为输入值。', 'Save sets both X and Y to this value.')}
                </p>
              )}
              {showCurrent && (
                <p className="mc-control-note">
                  {l('当前 DPI', 'Current DPI')}:{' '}
                  {currentY !== undefined && currentY !== currentX
                    ? `X ${currentX.toLocaleString()} · Y ${currentY.toLocaleString()}`
                    : currentX.toLocaleString()}
                </p>
              )}
              {draft.conflict && <DpiDraftConflict store={store} source={source} enabled={canEdit} />}
            </>
          ) : (
            <span>{state.telemetry?.dpiX ?? l('无法读取', 'Unavailable')}</span>
          )}
        </div>
      </div>
      {stages?.length && !state.activeDpiStage ? (
        <p className="mc-control-note">
          {l('档位切换暂不可用。', 'Stage switching is currently unavailable.')}
        </p>
      ) : null}
    </SettingSection>
  );
}
