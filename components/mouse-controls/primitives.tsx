"use client";

import { useId, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n';

export function useControlText() {
  const { locale } = useI18n();
  return (zh: string, en: string) => locale === 'zh' ? zh : en;
}

export function SettingRow({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  const id = useId();
  return <div className="mc-row" role="group" aria-labelledby={id}><div className="mc-row-copy"><h4 id={id}>{title}</h4>{description && <p>{description}</p>}</div><div className="mc-row-control">{children}</div></div>;
}

export function SettingSection({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return <section className="mc-section"><div className="mc-section-heading"><h3>{title}</h3>{description && <p>{description}</p>}</div>{children}</section>;
}

export function NumberField({ label, value, onChange, min, max, step = 1, unit, disabled = false }: {
  label: string; value: number; onChange: (value: number) => void; min: number; max: number; step?: number; unit?: string; disabled?: boolean;
}) {
  const id = useId();
  const invalid = !Number.isFinite(value) || value < min || value > max || Math.abs((value - min) / step - Math.round((value - min) / step)) > 0.00001;
  return <div className="mc-field mc-number-field"><label htmlFor={id}>{label}</label><div className="mc-number-wrap"><input id={id} type="number" aria-label={label} inputMode="numeric" min={min} max={max} step={step} value={Number.isFinite(value) ? value : ''} disabled={disabled} aria-invalid={invalid || undefined} onChange={event => onChange(event.target.value === '' ? Number.NaN : Number(event.target.value))}/>{unit && <span>{unit}</span>}</div></div>;
}

export function ChoiceField<T extends string>({ label, value, options, onChange, disabled = false }: {
  label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (value: T) => void; disabled?: boolean;
}) {
  const id = useId();
  return <div className="mc-field"><label htmlFor={id}>{label}</label><select id={id} value={value} onChange={event => onChange(event.target.value as T)} disabled={disabled}>{options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></div>;
}

export function ToggleField({ label, checked, onChange, disabled = false }: { label: string; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean }) {
  return <label className="mc-check"><input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} disabled={disabled}/><span>{label}</span></label>;
}

export function RangeField({ label, value, onChange, min, max, step = 1, unit, disabled = false }: {
  label: string; value: number; onChange: (value: number) => void; min: number; max: number; step?: number; unit?: string; disabled?: boolean;
}) {
  const id = useId();
  return <div className="mc-field mc-range-field"><label htmlFor={id}>{label}<output htmlFor={id}>{value}{unit}</output></label><input id={id} type="range" min={min} max={max} step={step} value={value} onChange={event => onChange(Number(event.target.value))} disabled={disabled}/></div>;
}

export function UnsupportedFeature({ label, reason }: { label: string; reason: string }) {
  return <SettingRow title={label}><p className="mc-unavailable">{reason}</p></SettingRow>;
}
