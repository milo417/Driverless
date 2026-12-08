"use client";
import { useId } from 'react';
import type { DeviceRuntimeState } from '@/lib/hid';
import { canApplyHardwareValue } from '@/lib/protocols/control-actions';
import { useControlText } from './primitives';

/** Selecting a stage never submits a DPI value. */
export function DpiStagePicker({ stages, selected, active, disabled, onSelect }: {
  stages: { stage: number; x: number; y?: number; dirty?: boolean; unsaved?: boolean }[];
  selected: number; active?: number; disabled?: boolean; onSelect: (stage: number) => void;
}) {
  const l = useControlText();
  const statusId = useId();
  return <div className="mc-stage-picker" role="group" aria-label={l('DPI 档位', 'DPI stages')}>
    {stages.map(row => {
      const status = [active === row.stage ? l('当前', 'Active') : '', row.dirty || row.unsaved ? l('未保存', 'Unsaved') : ''].filter(Boolean).join(' · ');
      const descriptionId = `${statusId}-${row.stage}`;
      return <button type="button" key={row.stage} className={`mc-stage-tile${selected === row.stage ? ' is-selected' : ''}`}
        data-stage={row.stage} aria-label={l(`档位 ${row.stage}，${Number.isFinite(row.x) ? row.x : "—"} DPI`, `Stage ${row.stage}, ${Number.isFinite(row.x) ? row.x : "—"} DPI`)} aria-pressed={selected === row.stage}
        aria-describedby={status ? descriptionId : undefined} disabled={disabled} onClick={() => onSelect(row.stage)}>
        <span className="mc-stage-number">{row.stage}</span>
        <strong>{Number.isFinite(row.x) ? row.x.toLocaleString() : '—'}</strong>
        <span id={descriptionId} className="mc-stage-state">{status || '\u00a0'}</span>
      </button>;
    })}
  </div>;
}

export function DpiStageActivation({ state, selected, active, disabled, onActivate }: {
  state: DeviceRuntimeState;
  selected?: number;
  active?: number;
  disabled: boolean;
  onActivate: (stage: number) => void;
}) {
  const l = useControlText();
  if (selected === undefined || active === undefined || selected === active || !canApplyHardwareValue(state, 'activeDpiStage', selected)) return null;
  return <button type="button" className="mc-button" disabled={disabled} onClick={() => onActivate(selected)}>
    {l(`激活档位 ${selected}`, `Activate stage ${selected}`)}
  </button>;
}
