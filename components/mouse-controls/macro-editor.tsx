'use client';

import { useId, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { MouseMacro } from '@/lib/mouse-config';
import { ChoiceField, NumberField, SettingSection, useControlText } from './primitives';

type MacroEvent = MouseMacro['events'][number];

export function MacroEditor({
  macros,
  onChange,
  onDelete,
  maxMacros,
  maxEvents,
  maxDelayMs,
  maxRepeat,
  disabled = false
}: {
  macros: MouseMacro[];
  onChange: (macros: MouseMacro[]) => void;
  onDelete: (id: string) => void;
  maxMacros: number;
  maxEvents: number;
  maxDelayMs: number;
  maxRepeat: number;
  disabled?: boolean;
}) {
  const l = useControlText();
  const prefix = useId();
  const sequence = useRef(0);
  const [selected, setSelected] = useState(macros[0]?.id || '');
  const current = macros.find(macro => macro.id === selected) || macros[0];
  const setCurrent = (patch: Partial<MouseMacro>) =>
    current && onChange(macros.map(macro => (macro.id === current.id ? { ...macro, ...patch } : macro)));
  const patchEvent = (index: number, event: MacroEvent) =>
    current &&
    setCurrent({
      events: current.events.map((previous, eventIndex) => (eventIndex === index ? event : previous))
    });
  const keyOptions = [
    'A',
    'B',
    'C',
    'D',
    'E',
    'F',
    'G',
    'H',
    'I',
    'J',
    'K',
    'L',
    'M',
    'N',
    'O',
    'P',
    'Q',
    'R',
    'S',
    'T',
    'U',
    'V',
    'W',
    'X',
    'Y',
    'Z',
    '1',
    '2',
    '3',
    '4',
    '5',
    '6',
    '7',
    '8',
    '9',
    '0',
    'Space',
    'Enter',
    'Escape',
    'Tab',
    'Backspace',
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
    'Control',
    'Shift',
    'Alt',
    'Meta'
  ];
  const eventOptions: { value: MacroEvent['type']; label: string }[] = [
    { value: 'key-down', label: l('按下键盘', 'Key down') },
    { value: 'key-up', label: l('松开键盘', 'Key up') },
    { value: 'mouse-down', label: l('按下鼠标', 'Mouse down') },
    { value: 'mouse-up', label: l('松开鼠标', 'Mouse up') },
    { value: 'delay', label: l('等待', 'Delay') }
  ];
  const mouseOptions = [
    { value: 'left' as const, label: l('左键', 'Left') },
    { value: 'right' as const, label: l('右键', 'Right') },
    { value: 'middle' as const, label: l('中键', 'Middle') },
    { value: 'back' as const, label: l('后退', 'Back') },
    { value: 'forward' as const, label: l('前进', 'Forward') }
  ];
  function addMacro() {
    if (macros.length >= maxMacros) return;
    const id = `macro-${prefix.replace(/[^A-Za-z0-9_-]/g, '')}-${++sequence.current}`;
    onChange([...macros, { id, name: l('新建宏', 'New macro'), repeat: 1, events: [] }]);
    setSelected(id);
  }
  function changeType(index: number, type: MacroEvent['type']) {
    if (type === 'delay') patchEvent(index, { type, ms: 50 });
    else if (type === 'key-down' || type === 'key-up') patchEvent(index, { type, key: 'A' });
    else patchEvent(index, { type, button: 'left' });
  }
  function moveEvent(index: number, direction: -1 | 1) {
    if (!current) return;
    const events = [...current.events];
    const target = index + direction;
    if (target < 0 || target >= events.length) return;
    [events[index], events[target]] = [events[target], events[index]];
    setCurrent({ events });
  }
  const used = current?.events.length || 0;
  return (
    <SettingSection
      title={l('宏编辑器', 'Macro editor')}
      description={l(
        '编排动作与间隔。演示只保存动作列表，不会执行按键，也不会写入鼠标。',
        'Arrange actions and delays. This demo stores the list locally; it never executes keys or writes to your mouse.'
      )}
    >
      <fieldset className="mc-fieldset" disabled={disabled}>
        <div className="mc-macro-toolbar">
          {macros.length > 0 && (
            <ChoiceField
              label={l('选择宏', 'Select macro')}
              value={current?.id || ''}
              options={macros.map(macro => ({
                value: macro.id,
                label: macro.name || l('未命名宏', 'Unnamed macro')
              }))}
              onChange={setSelected}
            />
          )}
          <button
            className="mc-button"
            type="button"
            onClick={addMacro}
            disabled={macros.length >= maxMacros}
          >
            <Plus size={16} />
            {l('新建宏', 'New macro')}
          </button>
          <span className="mc-muted">
            {macros.length} / {maxMacros}
          </span>
        </div>
        {!current ? (
          <div className="mc-empty">
            <p>
              {l(
                '还没有宏。新建一个，然后添加按键和间隔。',
                'No macros yet. Create one, then add keys and delays.'
              )}
            </p>
          </div>
        ) : (
          <>
            <div className="mc-macro-meta">
              <div className="mc-field">
                <label htmlFor={`${prefix}-name`}>{l('名称', 'Name')}</label>
                <input
                  id={`${prefix}-name`}
                  value={current.name}
                  maxLength={40}
                  onChange={event => setCurrent({ name: event.target.value })}
                  placeholder={l('例如：切换工具', 'For example: Switch tools')}
                />
              </div>
              <NumberField
                label={l('执行次数', 'Repeat count')}
                value={current.repeat}
                min={1}
                max={maxRepeat}
                onChange={repeat => setCurrent({ repeat })}
              />
              <button className="mc-button mc-danger" type="button" onClick={() => onDelete(current.id)}>
                <Trash2 size={16} />
                {l('删除宏', 'Delete macro')}
              </button>
            </div>
            <ol className="mc-macro-events" aria-label={l('宏动作', 'Macro events')}>
              {current.events.map((event, index) => (
                <li key={index}>
                  <span className="mc-event-number" aria-hidden="true">
                    {index + 1}
                  </span>
                  <ChoiceField
                    label={l(`动作 ${index + 1}`, `Action ${index + 1}`)}
                    value={event.type}
                    options={eventOptions}
                    onChange={type => changeType(index, type)}
                  />
                  {event.type === 'delay' ? (
                    <NumberField
                      label={l('间隔', 'Delay')}
                      value={event.ms}
                      min={1}
                      max={maxDelayMs}
                      unit="ms"
                      onChange={ms => patchEvent(index, { type: 'delay', ms })}
                    />
                  ) : event.type === 'key-down' || event.type === 'key-up' ? (
                    <ChoiceField
                      label={l('键盘按键', 'Keyboard key')}
                      value={event.key}
                      options={keyOptions.map(key => ({ value: key, label: key }))}
                      onChange={key => patchEvent(index, { ...event, key })}
                    />
                  ) : 'button' in event ? (
                    <ChoiceField
                      label={l('鼠标按键', 'Mouse button')}
                      value={event.button}
                      options={mouseOptions}
                      onChange={button => patchEvent(index, { ...event, button })}
                    />
                  ) : null}
                  <div className="mc-event-actions">
                    <button
                      type="button"
                      className="mc-icon-button"
                      disabled={index === 0}
                      onClick={() => moveEvent(index, -1)}
                      aria-label={l(`上移动作 ${index + 1}`, `Move action ${index + 1} up`)}
                    >
                      <ArrowUp size={16} />
                    </button>
                    <button
                      type="button"
                      className="mc-icon-button"
                      disabled={index === current.events.length - 1}
                      onClick={() => moveEvent(index, 1)}
                      aria-label={l(`下移动作 ${index + 1}`, `Move action ${index + 1} down`)}
                    >
                      <ArrowDown size={16} />
                    </button>
                    <button
                      type="button"
                      className="mc-icon-button"
                      onClick={() =>
                        setCurrent({ events: current.events.filter((_, eventIndex) => eventIndex !== index) })
                      }
                      aria-label={l(`删除动作 ${index + 1}`, `Delete action ${index + 1}`)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </li>
              ))}
            </ol>
            {used === 0 && (
              <p className="mc-inline-help">
                {l(
                  '动作列表为空。添加一次按键会同时加入按下和松开。',
                  'The list is empty. Adding a key inserts both a down and an up action.'
                )}
              </p>
            )}
            <div className="mc-macro-add">
              <button
                type="button"
                className="mc-button"
                disabled={used + 2 > maxEvents}
                onClick={() =>
                  setCurrent({
                    events: [...current.events, { type: 'key-down', key: 'A' }, { type: 'key-up', key: 'A' }]
                  })
                }
              >
                <Plus size={16} />
                {l('添加按键', 'Add key')}
              </button>
              <button
                type="button"
                className="mc-button"
                disabled={used + 2 > maxEvents}
                onClick={() =>
                  setCurrent({
                    events: [
                      ...current.events,
                      { type: 'mouse-down', button: 'left' },
                      { type: 'mouse-up', button: 'left' }
                    ]
                  })
                }
              >
                {l('添加点击', 'Add click')}
              </button>
              <button
                type="button"
                className="mc-button"
                disabled={used + 1 > maxEvents}
                onClick={() => setCurrent({ events: [...current.events, { type: 'delay', ms: 50 }] })}
              >
                {l('添加间隔', 'Add delay')}
              </button>
              <span className="mc-muted">
                {used} / {maxEvents} {l('个动作', 'actions')}
              </span>
            </div>
            <p className="mc-inline-help">
              {l(
                '按下与松开需要成对。先完成动作列表，再到「按键」把宏分配给鼠标按键。',
                'Each down action needs a matching up action. Finish the list, then assign the macro in Buttons.'
              )}
            </p>
          </>
        )}
      </fieldset>
    </SettingSection>
  );
}
