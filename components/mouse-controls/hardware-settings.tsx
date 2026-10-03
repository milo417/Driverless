'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { Check, Plus, Trash2 } from 'lucide-react';
import type { DeviceRuntimeState } from '@/lib/hid';
import type {
  DeviceKeyboardBinding,
  DeviceMacroBinding,
  DeviceSettingGroup
} from '@/lib/protocols/settings-types';
import { canApplyHardwareValue, type HardwareWriteKind } from '@/lib/protocols/control-actions';
import {
  canApplyHardwareCommand,
  hasHardwareCommandChange,
  type HardwareCommand
} from '@/lib/protocols/hardware-commands';
import {
  ChoiceButtons,
  ChoiceField,
  NumberField,
  SettingRow,
  SettingSection,
  useControlText
} from './primitives';
import {
  captureDpiSubmission,
  dpiDraftKey,
  dpiTableSource,
  type DpiDraftStore,
  type DpiDraftSource
} from '@/lib/protocols/dpi-drafts';
import { DpiDraftConflict, useDpiDrafts } from './dpi-draft-ui';
import { DraftConflict } from './draft-conflict';
import { DpiStagePicker } from './dpi-stage-picker';
import {
  buttonDraftHasConflict,
  buttonDraftScope,
  buttonDraftValues,
  confirmButtonDraftWrite,
  rememberButtonDraft,
  reviewButtonDraft,
  type ButtonDraftCache,
  type ButtonDraftValues
} from '@/lib/protocols/button-drafts';
import { useSettingDraft, SettingDraftReview } from './setting-draft-ui';
import { settingGroupDraftState, type SettingDraftCache } from '@/lib/protocols/setting-drafts';
import './hardware-settings.css';
import type { HardwareControlsProps } from './hardware-controls';

type ApplyCommand = HardwareControlsProps['onApplyCommand'];

function groupColorKeys(group: DeviceSettingGroup): string[] | null {
  if (!group.color) return null;
  const keys = [group.color.r, group.color.g, group.color.b];
  return new Set(keys).size === 3 &&
    keys.every(key => {
      const fields = group.fields.filter(field => field.key === key);
      const field = fields[0];
      return (
        fields.length === 1 &&
        field.kind === 'number' &&
        !field.options &&
        field.min === 0 &&
        field.max === 255 &&
        field.step === 1 &&
        Number.isInteger(field.current) &&
        field.current >= 0 &&
        field.current <= 255
      );
    })
    ? keys
    : null;
}

const fieldsToHex = (values: Record<string, number>, keys: string[]) =>
  `#${keys.map(key => values[key].toString(16).padStart(2, '0')).join('')}`;

export function SettingGroupControl({
  state,
  group,
  enabled,
  onApply,
  disabledReason,
  settingDraftCache,
  sessionId
}: {
  state: DeviceRuntimeState;
  group: DeviceSettingGroup;
  enabled: boolean;
  onApply: ApplyCommand;
  disabledReason?: string;
  settingDraftCache: SettingDraftCache;
  sessionId: string;
}) {
  const l = useControlText();
  const prefix = useId();
  const [immediatePending, setImmediatePending] = useState(false);
  const current = Object.fromEntries(group.fields.map(field => [field.key, field.current]));
  const colorKeys = groupColorKeys(group);
  const draft = useSettingDraft(
    settingDraftCache,
    `group:${group.id}`,
    settingGroupDraftState(state, group),
    sessionId,
    { fields: current, color: colorKeys ? fieldsToHex(current, colorKeys) : '' }
  );
  const { fields: fieldValues, color: colorHex } = draft.value;
  const setValues = (
    next: Record<string, number> | ((previous: Record<string, number>) => Record<string, number>)
  ) => draft.edit({ ...draft.value, fields: typeof next === 'function' ? next(fieldValues) : next });
  const setColorHex = (color: string) => draft.edit({ ...draft.value, color });
  const validHex = /^#[\da-f]{6}$/i.test(colorHex);
  const values = colorKeys
    ? {
        ...fieldValues,
        ...Object.fromEntries(
          colorKeys.map((key, index) => [
            key,
            validHex ? parseInt(colorHex.slice(1 + index * 2, 3 + index * 2), 16) : NaN
          ])
        )
      }
    : fieldValues;
  const command: HardwareCommand = { kind: 'settingGroup', groupId: group.id, values };
  const editable = enabled && state.writeMode !== 'read-only';
  const valid = canApplyHardwareCommand(state, command);
  const presets = group.presets?.filter(preset =>
    canApplyHardwareCommand(state, { kind: 'settingGroup', groupId: group.id, values: preset.values })
  );
  const selectedPreset =
    presets?.find(preset => group.fields.every(field => preset.values[field.key] === values[field.key]))
      ?.id ?? '';
  const unavailableDraftFields = draft.retained
    ? group.fields.filter(
        field =>
          field.kind === 'number' &&
          field.options &&
          Number.isFinite(values[field.key]) &&
          !field.options.includes(values[field.key])
      )
    : [];
  function apply() {
    if (!editable || !valid || draft.conflict || !hasHardwareCommandChange(state, command)) return;
    return onApply(command, next =>
      draft.confirm(
        settingGroupDraftState(next, group),
        canApplyHardwareCommand(next, command) && !hasHardwareCommandChange(next, command)
      )
    );
  }
  const immediateField =
    group.fields.length === 1 && group.fields[0].kind === 'boolean' && !colorKeys && !group.presets?.length
      ? group.fields[0]
      : undefined;
  if (immediateField) {
    const label = l(immediateField.label.zh, immediateField.label.en);
    const nextValue = immediateField.current === 1 ? 0 : 1;
    const immediateCommand: HardwareCommand = {
      kind: 'settingGroup',
      groupId: group.id,
      values: { [immediateField.key]: nextValue }
    };
    const canToggle =
      editable &&
      !immediatePending &&
      (!immediateField.options || immediateField.options.includes(nextValue)) &&
      canApplyHardwareCommand(state, immediateCommand);
    const toggle = async () => {
      if (!canToggle) return;
      setImmediatePending(true);
      try {
        await onApply(immediateCommand);
      } finally {
        setImmediatePending(false);
      }
    };
    return (
      <section className="mc-section hc-immediate-toggle" aria-busy={immediatePending || undefined}>
        <div className="hc-immediate-toggle__copy">
          <h3>{l(group.label.zh, group.label.en)}</h3>
          {group.description && <p>{l(group.description.zh, group.description.en)}</p>}
          {disabledReason && (
            <p className="mc-muted" role="status">
              {disabledReason}
            </p>
          )}
        </div>
        <label className="mc-check" htmlFor={`${prefix}-${immediateField.key}`}>
          <input
            id={`${prefix}-${immediateField.key}`}
            type="checkbox"
            role="switch"
            aria-label={label}
            checked={immediateField.current === 1}
            disabled={!canToggle}
            onChange={() => void toggle()}
          />
          <span>{immediateField.current === 1 ? l('开', 'On') : l('关', 'Off')}</span>
        </label>
      </section>
    );
  }
  return (
    <SettingSection
      title={l(group.label.zh, group.label.en)}
      description={group.description ? l(group.description.zh, group.description.en) : undefined}
    >
      {disabledReason && (
        <p className="mc-muted" role="status">
          {disabledReason}
        </p>
      )}
      {!!presets?.length && (
        <div className="hc-setting-presets">
          <ChoiceButtons
            label={l('预设', 'Preset')}
            value={selectedPreset}
            disabled={!editable}
            options={presets.map(preset => ({
              value: preset.id,
              label: l(preset.label.zh, preset.label.en)
            }))}
            onChange={id => {
              const preset = presets.find(preset => preset.id === id);
              if (preset)
                draft.edit({
                  fields: { ...preset.values },
                  color: colorKeys ? fieldsToHex(preset.values, colorKeys) : ''
                });
            }}
          />
        </div>
      )}
      <div className="hc-setting-fields">
        {colorKeys && (
          <div className="hc-group-color">
            <label htmlFor={`${prefix}-color`}>{l('颜色', 'Color')}</label>
            <input
              id={`${prefix}-color`}
              type="color"
              aria-label={l(`${group.label.zh}颜色`, `${group.label.en} color`)}
              value={validHex ? colorHex : fieldsToHex(current, colorKeys)}
              disabled={!editable}
              onChange={event => setColorHex(event.target.value)}
            />
            <input
              type="text"
              className="hc-color-hex"
              aria-label={l(`${group.label.zh}色值`, `${group.label.en} hex color`)}
              maxLength={7}
              spellCheck={false}
              value={colorHex}
              disabled={!editable}
              aria-invalid={!validHex || undefined}
              onChange={event => setColorHex(event.target.value)}
            />
          </div>
        )}
        {group.fields
          .filter(field => !colorKeys?.includes(field.key))
          .map(field => {
            const label = l(field.label.zh, field.label.en);
            const id = `${prefix}-${field.key}`;
            const setValue = (value: number) => setValues(previous => ({ ...previous, [field.key]: value }));
            if (field.kind === 'boolean') {
              const canToggle = !field.options || field.options.includes(values[field.key] === 1 ? 0 : 1);
              return (
                <label key={field.key} className="mc-check" htmlFor={id}>
                  <input
                    id={id}
                    type="checkbox"
                    role="switch"
                    aria-label={label}
                    checked={values[field.key] === 1}
                    disabled={!editable || !canToggle}
                    onChange={event => {
                      if (editable && canToggle) setValue(Number(event.target.checked));
                    }}
                  />
                  <span>
                    {group.fields.length === 1
                      ? values[field.key] === 1
                        ? l('开', 'On')
                        : l('关', 'Off')
                      : label}
                  </span>
                </label>
              );
            }
            if (field.options?.length && field.options.length <= 8)
              return (
                <ChoiceButtons
                  key={field.key}
                  label={label}
                  value={values[field.key]}
                  disabled={!editable}
                  options={field.options.map(value => ({
                    value,
                    label: `${field.optionLabels?.[value] ? l(field.optionLabels[value].zh, field.optionLabels[value].en) : value}${field.unit ? ` ${field.unit}` : ''}`
                  }))}
                  onChange={setValue}
                />
              );
            if (
              field.options &&
              (field.optionLabels || !Number.isFinite(field.min) || !Number.isFinite(field.max))
            )
              return (
                <ChoiceField
                  key={field.key}
                  label={label}
                  value={String(values[field.key])}
                  disabled={!editable}
                  options={field.options.map(value => ({
                    value: String(value),
                    label: `${field.optionLabels?.[value] ? l(field.optionLabels[value].zh, field.optionLabels[value].en) : value}${field.unit ? ` ${field.unit}` : ''}`
                  }))}
                  onChange={value => setValue(Number(value))}
                />
              );
            return (
              <NumberField
                key={field.key}
                label={label}
                value={values[field.key]}
                min={field.min!}
                max={field.max!}
                step={field.step}
                values={field.options}
                unit={field.unit}
                disabled={!editable}
                onChange={setValue}
              />
            );
          })}
      </div>
      {!!unavailableDraftFields.length && (
        <div className="hc-setting-draft-review">
          {unavailableDraftFields.map(field => {
            const label = l(field.label.zh, field.label.en);
            const value = `${values[field.key]}${field.unit ? ` ${field.unit}` : ''}`;
            return (
              <p key={field.key} role="status">
                {field.options?.length
                  ? l(
                      `${label}：草稿值 ${value} 已保留，但不在当前选项中。请选择当前选项或取消修改。`,
                      `${label}: draft value ${value} is retained but is not among the current options. Choose an available option or discard changes.`
                    )
                  : l(
                      `${label}：草稿值 ${value} 已保留，当前没有可用选项。可取消修改。`,
                      `${label}: draft value ${value} is retained. No options are currently available. You can discard changes.`
                    )}
              </p>
            );
          })}
        </div>
      )}
      <SettingDraftReview draft={draft} state={state} enabled={editable} />
      <div className="hc-settings-actions">
        <button
          type="button"
          className="mc-button mc-button-primary"
          disabled={!editable || !valid || draft.conflict || !hasHardwareCommandChange(state, command)}
          onClick={() => void apply()}
        >
          {l('保存', 'Save')}
        </button>
      </div>
    </SettingSection>
  );
}

export function DpiTableControl({
  state,
  enabled,
  onApply,
  onApplyValue,
  onDraftChange,
  store,
  sessionId,
  fresh
}: {
  state: DeviceRuntimeState;
  enabled: boolean;
  onApply: ApplyCommand;
  onApplyValue: (kind: HardwareWriteKind, value: number, stage?: number) => void;
  onDraftChange: (dirty: boolean) => void;
  store: DpiDraftStore;
  sessionId: string;
  fresh: boolean;
}) {
  const l = useControlText();
  const prefix = useId();
  const range = state.dpiTable!;
  const current = state.telemetry!.dpiStages!;
  const active = state.activeDpiStage?.current ?? state.telemetry?.activeStage;
  const [picked, setPicked] = useState<number>();
  const { countSource, rows, sources } = useMemo(() => {
    const countSource = dpiTableSource(state, sessionId, 'count');
    const rows = Array.from({ length: state.dpiTable!.maxStages }, (_, index) => ({
      x: dpiTableSource(state, sessionId, { stage: index + 1, axis: 'x' }),
      y: dpiTableSource(state, sessionId, { stage: index + 1, axis: 'y' })
    }));
    return { countSource, rows, sources: [countSource, ...rows.flatMap(row => [row.x, row.y])] };
  }, [state, sessionId]);
  const getDraft = useDpiDrafts(store, sources, fresh);
  const count = Number(getDraft(countSource).raw);
  const visibleRows = rows.slice(
    0,
    Number.isInteger(count) && count >= range.minStages && count <= range.maxStages ? count : current.length
  );
  const stages = visibleRows.map(row => ({ x: Number(getDraft(row.x).raw), y: Number(getDraft(row.y).raw) }));
  const selected =
    picked !== undefined && picked <= stages.length
      ? picked
      : active !== undefined && active <= stages.length
        ? active
        : 1;
  const [linked, setLinked] = useState(
    range.axes === 'linked' || current.every(stage => stage.x === stage.y)
  );
  const editable = enabled && state.writeMode !== 'read-only';
  const command: HardwareCommand = { kind: 'dpiTable', stages };
  const valid =
    canApplyHardwareCommand(state, command) &&
    visibleRows.every(row => getDraft(row.x).raw.trim() && getDraft(row.y).raw.trim());
  const changed = hasHardwareCommandChange(state, command);
  const submittedSources = [countSource, ...visibleRows.flatMap(row => [row.x, row.y])];
  const dirty = submittedSources.some(source => getDraft(source).dirty);
  const conflicts = submittedSources.filter(source => getDraft(source).conflict);
  useEffect(() => {
    onDraftChange(dirty);
  }, [dirty, onDraftChange]);

  function update(index: number, axis: 'x' | 'y', raw: string) {
    store.dispatch({ type: 'edit', source: rows[index][axis], raw });
    if (linked) store.dispatch({ type: 'edit', source: rows[index][axis === 'x' ? 'y' : 'x'], raw });
  }
  function input(source: DpiDraftSource, label: string, disabled: boolean) {
    const draft = getDraft(source),
      id = `${prefix}-${source.field}`;
    const value = Number(draft.raw);
    const validValue =
      !!draft.raw.trim() &&
      Number.isInteger(value) &&
      value >= range.min &&
      value <= range.max &&
      (value - range.min) % range.step === 0;
    return (
      <div className="mc-field mc-number-field">
        <label htmlFor={id}>{source.field.endsWith(':x') ? l('X 轴', 'X axis') : l('Y 轴', 'Y axis')}</label>
        <div className="mc-number-wrap">
          <input
            id={id}
            aria-label={label}
            type="number"
            inputMode="numeric"
            value={draft.raw}
            min={range.min}
            max={range.max}
            step={range.step}
            disabled={disabled}
            aria-invalid={(draft.dirty && (!validValue || draft.conflict)) || undefined}
            onChange={event => {
              const row = rows.findIndex(row => row.x === source || row.y === source);
              update(row, rows[row].x === source ? 'x' : 'y', event.target.value);
            }}
          />
          <span>DPI</span>
        </div>
      </div>
    );
  }
  async function apply() {
    if (!editable || !valid || !changed || conflicts.length) return;
    const submissions = submittedSources.map(source => captureDpiSubmission(store, source));
    const next = await onApply(command);
    if (next)
      submittedSources.forEach((source, index) => {
        const after =
          source.field === 'table:count'
            ? dpiTableSource(next, sessionId, 'count')
            : dpiTableSource(next, sessionId, {
                stage: Number(source.field.split(':')[1]),
                axis: source.field.endsWith(':x') ? 'x' : 'y'
              });
        store.dispatch({ type: 'confirm', submission: submissions[index], source: after });
      });
  }

  return (
    <SettingSection title="DPI" aside={`${range.min.toLocaleString()}–${range.max.toLocaleString()}`}>
      <div className="mc-dpi-workspace">
        <DpiStagePicker
          stages={stages.map((row, index) => ({
            ...(current[index] ?? row),
            stage: index + 1,
            unsaved: !current[index],
            dirty: getDraft(rows[index].x).dirty || getDraft(rows[index].y).dirty
          }))}
          selected={selected}
          active={active}
          disabled={!enabled}
          onSelect={stage => {
            setPicked(stage);
            if (
              stage !== active &&
              stage <= current.length &&
              enabled &&
              canApplyHardwareValue(state, 'activeDpiStage', stage)
            )
              onApplyValue('activeDpiStage', stage);
          }}
        />
        <div className="mc-dpi-editor">
          {range.axes === 'independent' && (
            <label className="mc-check">
              <input
                type="checkbox"
                checked={linked}
                disabled={!editable}
                onChange={event => {
                  setLinked(event.target.checked);
                  if (event.target.checked)
                    visibleRows.forEach(row =>
                      store.dispatch({ type: 'edit', source: row.y, raw: getDraft(row.x).raw })
                    );
                }}
              />
              <span>{l('同步 X / Y', 'Link X / Y')}</span>
            </label>
          )}
          {input(rows[selected - 1].x, l(`档位 ${selected} X`, `Stage ${selected} X`), !editable)}
          {(!linked || range.axes === 'independent') &&
            input(rows[selected - 1].y, l(`档位 ${selected} Y`, `Stage ${selected} Y`), !editable || linked)}
          <div className="mc-dpi-editor-actions">
            {dirty && (
              <button
                type="button"
                className="mc-button"
                disabled={!editable}
                onClick={() => {
                  sources.forEach(source => store.dispatch({ type: 'discard', key: dpiDraftKey(source) }));
                  setLinked(range.axes === 'linked' || current.every(stage => stage.x === stage.y));
                }}
              >
                {l('取消全部', 'Cancel all')}
              </button>
            )}
            <button
              type="button"
              className="mc-button mc-button-primary"
              disabled={!editable || !valid || !changed || conflicts.length > 0}
              onClick={() => void apply()}
            >
              {l('保存全部', 'Save all')}
            </button>
          </div>
        </div>
      </div>
      {conflicts.map(source => (
        <DpiDraftConflict key={source.field} store={store} source={source} enabled={editable} />
      ))}
      <div className="mc-stage-tools">
        <button
          type="button"
          className="mc-button"
          disabled={!editable || stages.length >= range.maxStages}
          onClick={() => {
            if (!editable || stages.length >= range.maxStages) return;
            const last = visibleRows[visibleRows.length - 1],
              added = rows[stages.length];
            for (const axis of ['x', 'y'] as const) {
              if (!store.getSnapshot().cells[dpiDraftKey(added[axis])])
                store.dispatch({ type: 'edit', source: added[axis], raw: getDraft(last[axis]).raw });
            }
            store.dispatch({ type: 'edit', source: countSource, raw: String(stages.length + 1) });
            setPicked(stages.length + 1);
          }}
        >
          <Plus size={14} />
          {l('添加档位', 'Add stage')}
        </button>
        {stages.length > range.minStages && (
          <button
            type="button"
            className="mc-button"
            disabled={!editable || active === undefined || active >= stages.length}
            aria-label={l(`删除档位 ${stages.length}`, `Remove stage ${stages.length}`)}
            title={l(
              '删除最后一档；请先切换到保留的档位',
              'Remove the last stage; first switch to a retained stage'
            )}
            onClick={() => {
              if (
                !editable ||
                stages.length <= range.minStages ||
                active === undefined ||
                active >= stages.length
              )
                return;
              for (const source of [rows[stages.length - 1].x, rows[stages.length - 1].y])
                store.dispatch({ type: 'discard', key: dpiDraftKey(source) });
              store.dispatch({ type: 'edit', source: countSource, raw: String(stages.length - 1) });
            }}
          >
            <Trash2 size={14} />
            {l('删除末档', 'Remove last')}
          </button>
        )}
        <span>
          {stages.length} / {range.maxStages}
        </span>
      </div>
    </SettingSection>
  );
}

function DpiColorControl({
  state,
  stage,
  enabled,
  onApply,
  settingDraftCache,
  sessionId
}: {
  state: DeviceRuntimeState;
  stage: number;
  enabled: boolean;
  onApply: ApplyCommand;
  settingDraftCache: SettingDraftCache;
  sessionId: string;
}) {
  const l = useControlText();
  const id = useId();
  const current = state.dpiColors!.colors[stage - 1];
  const toHex = ({ r, g, b }: { r: number; g: number; b: number }) =>
    `#${[r, g, b].map(value => value.toString(16).padStart(2, '0')).join('')}`;
  const draft = useSettingDraft(settingDraftCache, `color:${stage}`, state, sessionId, toHex(current));
  const hex = draft.value,
    setHex = draft.edit;
  const color = {
    r: parseInt(hex.slice(1, 3), 16),
    g: parseInt(hex.slice(3, 5), 16),
    b: parseInt(hex.slice(5, 7), 16)
  };
  const command: HardwareCommand = { kind: 'dpiColor', stage, color };
  const editable = enabled && state.writeMode !== 'read-only';
  const valid = /^#[\da-f]{6}$/i.test(hex) && canApplyHardwareCommand(state, command);
  async function apply() {
    if (!editable || !valid || draft.conflict || !hasHardwareCommandChange(state, command)) return;
    const next = await onApply(command);
    if (next)
      draft.confirm(next, canApplyHardwareCommand(next, command) && !hasHardwareCommandChange(next, command));
  }
  return (
    <div>
      <div className="hc-color-row">
        <label htmlFor={id}>{l(`档位 ${stage}`, `Stage ${stage}`)}</label>
        <input
          id={id}
          type="color"
          value={valid ? hex : toHex(current)}
          disabled={!editable}
          onChange={event => setHex(event.target.value)}
        />
        <input
          className="hc-color-hex"
          type="text"
          aria-label={l(`档位 ${stage} 颜色`, `Stage ${stage} color`)}
          value={hex}
          maxLength={7}
          spellCheck={false}
          disabled={!editable}
          aria-invalid={!valid || undefined}
          onChange={event => setHex(event.target.value)}
        />
        <button
          type="button"
          className="mc-button"
          disabled={!editable || !valid || draft.conflict || !hasHardwareCommandChange(state, command)}
          onClick={() => void apply()}
        >
          <Check size={16} />
          {l('应用', 'Apply')}
        </button>
      </div>
      <SettingDraftReview draft={draft} state={state} enabled={editable} />
    </div>
  );
}

export function DpiColorsControl({
  state,
  enabled,
  onApply,
  settingDraftCache,
  sessionId
}: {
  state: DeviceRuntimeState;
  enabled: boolean;
  onApply: ApplyCommand;
  settingDraftCache: SettingDraftCache;
  sessionId: string;
}) {
  const l = useControlText();
  return (
    <SettingSection
      title={l('DPI 指示颜色', 'DPI indicator colors')}
      description={l(
        '每档单独保存颜色，新增档位时使用已保存的颜色。',
        'Colors are saved per stage and used when that stage is enabled.'
      )}
    >
      <div className="hc-color-list">
        {state.dpiColors!.colors.map((color, index) => (
          <DpiColorControl
            key={index}
            state={state}
            stage={index + 1}
            enabled={enabled}
            onApply={onApply}
            settingDraftCache={settingDraftCache}
            sessionId={sessionId}
          />
        ))}
      </div>
    </SettingSection>
  );
}

function ButtonActionControl({
  state,
  button,
  enabled,
  onApply,
  cache,
  sessionId
}: {
  state: DeviceRuntimeState;
  button: NonNullable<DeviceRuntimeState['buttonActions']>['buttons'][number];
  enabled: boolean;
  onApply: ApplyCommand;
  cache: ButtonDraftCache;
  sessionId: string;
}) {
  const l = useControlText();
  const id = useId();
  const [, renderDraft] = useState(0);
  const scope = buttonDraftScope(state, sessionId);
  const retained = cache.get(button.id);
  const values = retained?.values ?? buttonDraftValues(button);
  const { value, binding, macroBinding, parameterDrafts } = values;
  const conflict = buttonDraftHasConflict(retained, button, scope);
  const edit = (update: (current: ButtonDraftValues) => ButtonDraftValues) => {
    rememberButtonDraft(
      cache,
      button,
      scope,
      update(cache.get(button.id)?.values ?? buttonDraftValues(button))
    );
    renderDraft(version => version + 1);
  };
  const setValue = (value: string) => edit(current => ({ ...current, value }));
  const setBinding = (next: (previous: DeviceKeyboardBinding) => DeviceKeyboardBinding) =>
    edit(current => ({ ...current, binding: next(current.binding) }));
  const setMacroBinding = (next: (previous: DeviceMacroBinding) => DeviceMacroBinding) =>
    edit(current => ({ ...current, macroBinding: next(current.macroBinding) }));
  const setParameterDrafts = (
    next: (previous: ButtonDraftValues['parameterDrafts']) => ButtonDraftValues['parameterDrafts']
  ) => edit(current => ({ ...current, parameterDrafts: next(current.parameterDrafts) }));
  const keyboard = state.buttonActions!.keyboard;
  const macro = state.buttonActions!.macro;
  const parameterDefinition = state.buttonActions!.parameters?.find(
    definition => definition.actionId === value
  );
  const parameterValues = parameterDrafts[value] ?? {};
  const editingKeyboard = !!keyboard && value === keyboard.actionId;
  const editingMacro = !!macro && !!state.macros && value === macro.actionId;
  const macroSlots =
    state.macros?.slots.filter(slot => !button.macroSlots || button.macroSlots.includes(slot.id)) ?? [];
  const macroSlotOptions = macroSlots.map(slot => ({
    value: slot.id,
    label:
      l(`宏 ${slot.id}`, `Macro ${slot.id}`) +
      (slot.byteLength === 0
        ? l(' · 空', ' · Empty')
        : slot.events === undefined
          ? l(' · 未读取', ' · Unread')
          : ''),
    disabled: !slot.events?.length || slot.byteLength === 0
  }));
  const command: HardwareCommand = parameterDefinition
    ? { kind: 'buttonParameters', button: button.id, actionId: value, values: parameterValues }
    : editingMacro
      ? { kind: 'macroBinding', button: button.id, binding: macroBinding }
      : editingKeyboard
        ? { kind: 'keyboardBinding', button: button.id, binding }
        : { kind: 'buttonAction', button: button.id, actionId: value };
  const editable = enabled && state.writeMode !== 'read-only';
  const valid = canApplyHardwareCommand(state, command);
  const canSave = editable && !conflict && valid && hasHardwareCommandChange(state, command);
  const targetLabel = [
    state.model,
    state.telemetry?.activeProfile === undefined
      ? undefined
      : l(`配置 ${state.telemetry.activeProfile}`, `Profile ${state.telemetry.activeProfile}`)
  ]
    .filter(Boolean)
    .join(' · ');
  async function apply() {
    if (!canSave || !retained) return;
    const captured = structuredClone(command);
    const next = await onApply(captured);
    if (next && confirmButtonDraftWrite(cache, button.id, retained, captured, next, sessionId))
      renderDraft(version => version + 1);
  }
  const names = [
    l('左键', 'Left button'),
    l('右键', 'Right button'),
    l('中键', 'Middle button'),
    l('侧后键', 'Rear side button'),
    l('侧前键', 'Front side button'),
    l('DPI 键', 'DPI button')
  ];
  const name = button.label
    ? l(button.label.zh, button.label.en)
    : (names[button.id - 1] ?? l(`按键 ${button.id}`, `Button ${button.id}`));
  const actions = state.buttonActions!.actions.filter(action => button.options.includes(action.id));
  const categories = {
    mouse: l('鼠标动作', 'Mouse actions'),
    dpi: 'DPI',
    sensor: l('传感器设置', 'Sensor settings'),
    media: l('媒体控制', 'Media controls'),
    keyboard: l('键盘按键', 'Keyboard keys'),
    macro: l('宏', 'Macros')
  };
  const modifiers = [
    { bit: 1, label: l('左 Ctrl', 'Left Ctrl') },
    { bit: 2, label: l('左 Shift', 'Left Shift') },
    { bit: 4, label: l('左 Alt', 'Left Alt') },
    { bit: 8, label: l('左 Win / ⌘', 'Left Win / ⌘') },
    { bit: 16, label: l('右 Ctrl', 'Right Ctrl') },
    { bit: 32, label: l('右 Shift', 'Right Shift') },
    { bit: 64, label: l('右 Alt', 'Right Alt') },
    { bit: 128, label: l('右 Win / ⌘', 'Right Win / ⌘') }
  ].filter(modifier => keyboard && (keyboard.modifierMask & modifier.bit) !== 0);
  return (
    <SettingRow title={name}>
      <div className="hc-button-assignment">
        <div className="hc-polling-control">
          <div className="mc-field">
            <label htmlFor={id}>{l(`${name}动作`, `${name} action`)}</label>
            <select
              id={id}
              value={value}
              disabled={!editable || !actions.length}
              onChange={event => setValue(event.target.value)}
            >
              {!actions.some(action => action.id === value) && (
                <option value={value}>{l('当前动作未接入', 'Current action unavailable')}</option>
              )}
              {Object.entries(categories).map(([category, label]) => {
                const entries = actions.filter(action => (action.category ?? 'mouse') === category);
                return entries.length ? (
                  <optgroup key={category} label={label}>
                    {entries.map(action => (
                      <option key={action.id} value={action.id}>
                        {l(action.label.zh, action.label.en)}
                      </option>
                    ))}
                  </optgroup>
                ) : null;
              })}
            </select>
          </div>
          <button
            type="button"
            aria-label={l(`应用${name}`, `Apply ${name}`)}
            className="mc-button mc-button-primary"
            disabled={!canSave}
            onClick={() => void apply()}
          >
            <Check size={16} />
            {l('应用', 'Apply')}
          </button>
        </div>
        {conflict && (
          <DraftConflict
            className="hc-macro-delete-confirm"
            enabled={editable}
            message={l(
              '设备或配置内容已改变，按键草稿已保留。核对当前目标后可继续使用草稿。',
              'The device or configuration changed. Your button draft is retained. Review the current target before applying it.'
            )}
            detail={l(`当前目标：${targetLabel}`, `Current target: ${targetLabel}`)}
            onReview={() => {
              reviewButtonDraft(cache, button, scope);
              renderDraft(version => version + 1);
            }}
          />
        )}
        {retained && (
          <button
            type="button"
            className="mc-button"
            disabled={!editable}
            onClick={() => {
              cache.delete(button.id);
              renderDraft(version => version + 1);
            }}
          >
            {l('丢弃按键草稿', 'Discard button draft')}
          </button>
        )}
        {parameterDefinition && (
          <div className="hc-button-parameters">
            {parameterDefinition.fields.map(field => {
              const label = `${name} ${l(field.label.zh, field.label.en)}`;
              const current = parameterValues[field.key];
              const setParameter = (next: number) =>
                setParameterDrafts(previous => ({
                  ...previous,
                  [value]: { ...previous[value], [field.key]: next }
                }));
              const options = field.options ?? (field.kind === 'boolean' ? [0, 1] : undefined);
              if (options)
                return (
                  <div className="mc-field" key={field.key}>
                    <label htmlFor={`${id}-parameter-${field.key}`}>{label}</label>
                    <select
                      id={`${id}-parameter-${field.key}`}
                      aria-label={label}
                      value={Number.isFinite(current) ? current : ''}
                      disabled={!editable}
                      onChange={event => setParameter(Number(event.target.value))}
                    >
                      {!options.includes(current) && (
                        <option value="" disabled>
                          {l('选择数值', 'Choose a value')}
                        </option>
                      )}
                      {options.map(option => (
                        <option key={option} value={option}>
                          {field.optionLabels?.[option]
                            ? l(field.optionLabels[option].zh, field.optionLabels[option].en)
                            : field.kind === 'boolean'
                              ? option === 1
                                ? l('开启', 'On')
                                : l('关闭', 'Off')
                              : option}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              return (
                <NumberField
                  key={field.key}
                  label={l(field.label.zh, field.label.en)}
                  ariaLabel={label}
                  value={current ?? NaN}
                  min={field.min!}
                  max={field.max!}
                  step={field.step}
                  unit={field.unit}
                  disabled={!editable}
                  onChange={setParameter}
                />
              );
            })}
          </div>
        )}
        {editingKeyboard && (
          <div className="hc-keyboard-binding">
            <div className="mc-field">
              <label htmlFor={`${id}-key`}>{l('按键', 'Key')}</label>
              <select
                id={`${id}-key`}
                aria-label={l(`${name}键盘按键`, `${name} keyboard key`)}
                value={binding.usage}
                disabled={!editable}
                onChange={event =>
                  setBinding(previous => ({ ...previous, usage: Number(event.target.value) }))
                }
              >
                {!keyboard.usages.some(key => key.usage === binding.usage) && (
                  <option value={binding.usage} disabled>
                    {l('选择按键', 'Choose a key')}
                  </option>
                )}
                {keyboard.usages.map(key => (
                  <option key={key.usage} value={key.usage}>
                    {l(key.label.zh, key.label.en)}
                  </option>
                ))}
              </select>
            </div>
            {keyboard.modifierOptions ? (
              <div className="mc-field">
                <label htmlFor={`${id}-modifier`}>{l('修饰键', 'Modifier')}</label>
                <select
                  id={`${id}-modifier`}
                  aria-label={l(`${name}修饰键`, `${name} modifier`)}
                  value={binding.modifiers}
                  disabled={!editable}
                  onChange={event => {
                    const value = Number(event.target.value);
                    setBinding(previous => ({ ...previous, modifiers: value }));
                  }}
                >
                  {keyboard.modifierOptions.map(value => (
                    <option key={value} value={value}>
                      {value === 0
                        ? l('无', 'None')
                        : modifiers
                            .filter(modifier => (value & modifier.bit) !== 0)
                            .map(modifier => modifier.label)
                            .join(' + ')}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              modifiers.length > 0 && (
                <fieldset className="hc-keyboard-modifiers" disabled={!editable}>
                  <legend>{l('组合键', 'Modifiers')}</legend>
                  {modifiers.map(modifier => (
                    <label className="mc-check" key={modifier.bit}>
                      <input
                        type="checkbox"
                        aria-label={`${name} ${modifier.label}`}
                        checked={(binding.modifiers & modifier.bit) !== 0}
                        onChange={event => {
                          const checked = event.target.checked;
                          setBinding(previous => ({
                            ...previous,
                            modifiers: checked
                              ? previous.modifiers | modifier.bit
                              : previous.modifiers & ~modifier.bit
                          }));
                        }}
                      />
                      <span>{modifier.label}</span>
                    </label>
                  ))}
                </fieldset>
              )
            )}
          </div>
        )}
        {editingMacro && (
          <div className="hc-macro-binding">
            <div className="mc-field">
              <label>{l('宏', 'Macro')}</label>
              {macroSlotOptions.length <= 12 ? (
                <ChoiceButtons
                  label={l(`${name}宏`, `${name} macro`)}
                  value={macroBinding.slot}
                  options={macroSlotOptions}
                  disabled={!editable}
                  onChange={slot => setMacroBinding(previous => ({ ...previous, slot }))}
                />
              ) : (
                <select
                  aria-label={l(`${name}宏`, `${name} macro`)}
                  value={macroBinding.slot}
                  disabled={!editable}
                  onChange={event =>
                    setMacroBinding(previous => ({ ...previous, slot: Number(event.target.value) }))
                  }
                >
                  {!macroSlots.some(slot => slot.id === macroBinding.slot) && (
                    <option value={macroBinding.slot} disabled>
                      {l('选择已保存的宏', 'Choose a saved macro')}
                    </option>
                  )}
                  {macroSlotOptions.map(option => (
                    <option key={option.value} value={option.value} disabled={option.disabled}>
                      {option.label}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="mc-field">
              <label>{l('执行方式', 'Playback')}</label>
              <ChoiceButtons
                label={l(`${name}宏执行方式`, `${name} macro playback`)}
                value={macroBinding.mode}
                disabled={!editable}
                onChange={mode => setMacroBinding(previous => ({ ...previous, mode, repeat: 1 }))}
                options={macro.modes.map(mode => ({
                  value: mode,
                  label:
                    mode === 'repeat'
                      ? l('次数', 'Count')
                      : mode === 'hold'
                        ? l('按住', 'While held')
                        : l('再次按下停止', 'Toggle')
                }))}
              />
            </div>
            {macroBinding.mode === 'repeat' && (
              <NumberField
                label={l('重复次数', 'Repeat count')}
                ariaLabel={l(`${name}重复次数`, `${name} repeat count`)}
                value={macroBinding.repeat}
                min={state.macros!.repeat.min}
                max={state.macros!.repeat.max}
                disabled={!editable}
                onChange={repeat => setMacroBinding(previous => ({ ...previous, repeat }))}
              />
            )}
          </div>
        )}
      </div>
    </SettingRow>
  );
}

export function ButtonActionsControl({
  state,
  enabled,
  onApply,
  cache,
  sessionId
}: {
  state: DeviceRuntimeState;
  enabled: boolean;
  onApply: ApplyCommand;
  cache: ButtonDraftCache;
  sessionId: string;
}) {
  const l = useControlText();
  return (
    <SettingSection
      title={l('按键映射', 'Button mapping')}
      description={l(
        '逐键应用。更改左键前，先把其他按键设为左键。',
        'Apply each button separately. Assign left click to another button before changing the last one.'
      )}
    >
      {state.buttonActions!.buttons.map(button => (
        <ButtonActionControl
          key={button.id}
          state={state}
          button={button}
          enabled={enabled}
          onApply={onApply}
          cache={cache}
          sessionId={sessionId}
        />
      ))}
    </SettingSection>
  );
}
