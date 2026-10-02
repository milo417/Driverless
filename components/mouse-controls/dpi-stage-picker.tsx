'use client';
import { useControlText } from './primitives';

/** Selecting a stage never submits a DPI value. */
export function DpiStagePicker({
  stages,
  selected,
  active,
  disabled,
  onSelect
}: {
  stages: { stage: number; x: number; y?: number; dirty?: boolean; unsaved?: boolean }[];
  selected: number;
  active?: number;
  disabled?: boolean;
  onSelect: (stage: number) => void;
}) {
  const l = useControlText();
  return (
    <div className="mc-stage-picker" role="group" aria-label={l('DPI 档位', 'DPI stages')}>
      {stages.map(row => (
        <button
          type="button"
          key={row.stage}
          className={`mc-stage-tile${selected === row.stage ? ' is-selected' : ''}`}
          data-stage={row.stage}
          aria-label={l(
            `档位 ${row.stage}，${Number.isFinite(row.x) ? row.x : '—'} DPI`,
            `Stage ${row.stage}, ${Number.isFinite(row.x) ? row.x : '—'} DPI`
          )}
          aria-pressed={selected === row.stage}
          disabled={disabled}
          onClick={() => onSelect(row.stage)}
        >
          <span className="mc-stage-number">{row.stage}</span>
          <strong>{Number.isFinite(row.x) ? row.x.toLocaleString() : '—'}</strong>
          <span className="mc-stage-state">
            {[
              active === row.stage ? l('当前', 'Active') : '',
              row.dirty || row.unsaved ? l('未保存', 'Unsaved') : ''
            ]
              .filter(Boolean)
              .join(' · ') || '\u00a0'}
          </span>
        </button>
      ))}
    </div>
  );
}
