'use client';

import { useContext, useId, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Download, Search, Trash2 } from 'lucide-react';
import { downloadJson, type DeviceRuntimeState } from '@/lib/hid';
import {
  exportMacroDrafts,
  macroDraftHasConflict,
  macroDraftScope,
  rememberMacroDraft,
  reviewMacroDraft,
  stageImportedMacroDraft,
  type MacroDraftCache
} from '@/lib/protocols/macro-drafts';
import type { DeviceMacroEvent, DeviceMacroStore } from '@/lib/protocols/settings-types';
import {
  canApplyHardwareCommand,
  hasHardwareCommandChange,
  type HardwareCommand
} from '@/lib/protocols/hardware-commands';
import { macroDraftByteLength, macroEditorCapabilities } from '@/lib/protocols/macro-actions';
import { DraftExportContext } from './draft-export-context';
import { DraftConflict } from './draft-conflict';
import { MacroDraftImport } from './macro-draft-import';
import { ChoiceButtons, NumberField, useControlText } from './primitives';
import './hardware-macros.css';

type MacroSlot = DeviceMacroStore['slots'][number];
type ApplyCommand = (command: HardwareCommand) => void;
const PAGE_SIZE = 40;

function EventFields({
  event,
  store,
  index,
  enabled,
  onChange
}: {
  event: DeviceMacroEvent;
  store: DeviceMacroStore;
  index: number;
  enabled: boolean;
  onChange: (event: DeviceMacroEvent) => void;
}) {
  const l = useControlText();
  const id = useId();
  const label = l(`事件 ${index + 1}`, `Event ${index + 1}`);
  const modifiers: Record<number, string> = {
    1: l('左 Ctrl', 'Left Ctrl'),
    2: l('左 Shift', 'Left Shift'),
    4: l('左 Alt', 'Left Alt'),
    8: l('左 Win / ⌘', 'Left Win / ⌘'),
    16: l('右 Ctrl', 'Right Ctrl'),
    32: l('右 Shift', 'Right Shift'),
    64: l('右 Alt', 'Right Alt'),
    128: l('右 Win / ⌘', 'Right Win / ⌘')
  };
  const mouseButtons: Record<number, string> = {
    0: l('释放鼠标按键', 'Release mouse buttons'),
    1: l('按下左键', 'Press left button'),
    2: l('按下右键', 'Press right button'),
    4: l('按下中键', 'Press middle button'),
    8: l('按下侧后键', 'Press rear side button'),
    16: l('按下侧前键', 'Press front side button')
  };
  const kind =
    event.type === 'key'
      ? l('键盘', 'Key')
      : event.type === 'modifier'
        ? l('修饰键', 'Modifier')
        : event.type === 'mouse'
          ? l('鼠标', 'Mouse')
          : event.type === 'wheel'
            ? l('滚轮', 'Wheel')
            : l('等待', 'Delay');
  return (
    <>
      <span className="hc-macro-event-kind">{kind}</span>
      {event.type === 'delay' ? (
        <NumberField
          label={`${label} · ${kind}`}
          value={event.milliseconds}
          min={store.delay.min}
          max={store.delay.max}
          unit="ms"
          disabled={!enabled}
          onChange={milliseconds => onChange({ type: 'delay', milliseconds })}
        />
      ) : (
        <div className="mc-field hc-macro-event-value">
          <label htmlFor={event.type === 'wheel' ? undefined : id}>
            {label} · {kind}
          </label>
          {event.type === 'key' && (
            <select
              id={id}
              value={event.usage}
              disabled={!enabled}
              onChange={e => onChange({ ...event, usage: Number(e.target.value) })}
            >
              {store.keyboardUsages.map(key => (
                <option key={key.usage} value={key.usage}>
                  {l(key.label.zh, key.label.en)}
                </option>
              ))}
            </select>
          )}
          {event.type === 'modifier' && (
            <select
              id={id}
              value={event.mask}
              disabled={!enabled}
              onChange={e => onChange({ ...event, mask: Number(e.target.value) })}
            >
              {store.modifierMasks.map(mask => (
                <option key={mask} value={mask}>
                  {modifiers[mask] ?? l(`修饰键 ${mask}`, `Modifier ${mask}`)}
                </option>
              ))}
            </select>
          )}
          {event.type === 'mouse' && (
            <select
              id={id}
              value={event.buttons}
              disabled={!enabled}
              onChange={e => onChange({ ...event, buttons: Number(e.target.value) })}
            >
              {store.mouseButtons.map(buttons => (
                <option key={buttons} value={buttons}>
                  {mouseButtons[buttons] ?? l(`按键组合 ${buttons}`, `Button combination ${buttons}`)}
                </option>
              ))}
            </select>
          )}
          {event.type === 'wheel' && (
            <ChoiceButtons
              label={`${label} · ${kind}`}
              value={event.delta}
              options={[
                { value: 1 as const, label: l('向上', 'Up') },
                { value: -1 as const, label: l('向下', 'Down') }
              ]}
              disabled={!enabled}
              onChange={delta => onChange({ ...event, delta })}
            />
          )}
        </div>
      )}
      {(event.type === 'key' || event.type === 'modifier') && (
        <ChoiceButtons
          label={`${label} · ${l('动作', 'Action')}`}
          value={event.pressed ? 1 : 0}
          options={[
            { value: 1, label: l('按下', 'Press') },
            { value: 0, label: l('释放', 'Release') }
          ]}
          disabled={!enabled}
          onChange={value => onChange({ ...event, pressed: value === 1 })}
        />
      )}
    </>
  );
}

function MacroSlotEditor({
  state,
  slot,
  enabled,
  onApply,
  cache,
  scope
}: {
  state: DeviceRuntimeState;
  slot: MacroSlot;
  enabled: boolean;
  onApply: ApplyCommand;
  cache: MacroDraftCache;
  scope: string;
}) {
  const l = useControlText();
  const store = state.macros!;
  const buttonActions = state.buttonActions;
  const macroActionId = buttonActions?.macro?.actionId;
  const observedBindings = buttonActions?.macro
    ? buttonActions.buttons.filter(
        button => button.current === macroActionId && button.macro?.slot === slot.id
      )
    : [];
  const capability = macroEditorCapabilities(store);
  const pairedTiming = capability.timing !== undefined;
  const beforeAction = capability.timing === 'before';
  const [events, setEvents] = useState<DeviceMacroEvent[]>(
    () => (cache.get(slot.id)?.events ?? slot.events)?.map(event => ({ ...event })) ?? []
  );
  const eventsRef = useRef(events);
  const [, setReviewVersion] = useState(0);
  const retained = cache.get(slot.id);
  const conflict = macroDraftHasConflict(retained, slot.events, scope);
  const targetChanged = !!retained && retained.scope !== scope;
  const profile = state.telemetry?.activeProfile;
  const targetLabel =
    state.model + (profile === undefined ? '' : l(` · 配置编号 ${profile}`, ` · Profile ${profile}`));
  function updateEvents(update: DeviceMacroEvent[] | ((previous: DeviceMacroEvent[]) => DeviceMacroEvent[])) {
    const next = typeof update === 'function' ? update(eventsRef.current) : update;
    eventsRef.current = next;
    rememberMacroDraft(cache, slot.id, slot.events ?? [], next, slot.events ?? [], scope);
    setEvents(next);
  }
  function discard() {
    cache.delete(slot.id);
    const next = slot.events?.map(event => ({ ...event })) ?? [];
    eventsRef.current = next;
    setEvents(next);
    setPage(0);
    setConfirmDelete(false);
  }
  const [page, setPage] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const editable = enabled && state.writeMode !== 'read-only' && slot.editable && Array.isArray(slot.events);
  const bytes = macroDraftByteLength(store, events);
  const dirty = JSON.stringify(events) !== JSON.stringify(slot.events);
  const command: HardwareCommand = { kind: 'macro', slot: slot.id, events };
  const deletion: HardwareCommand = { kind: 'deleteMacro', slot: slot.id };
  const canSave = editable && !conflict && hasHardwareCommandChange(state, command);
  const canDelete = editable && !conflict && canApplyHardwareCommand(state, deletion);
  const currentPage = Math.min(page, Math.max(0, Math.ceil(events.length / PAGE_SIZE) - 1));
  const first = currentPage * PAGE_SIZE;
  const pageCount = Math.max(1, Math.ceil(events.length / PAGE_SIZE));
  const canAppend = (newEvents: DeviceMacroEvent[]) => {
    const next = [...events, ...newEvents];
    const nextBytes = macroDraftByteLength(store, next);
    return editable && nextBytes !== null && nextBytes <= store.maxBytes;
  };
  function append(newEvents: DeviceMacroEvent[]) {
    if (!canAppend(newEvents)) return;
    updateEvents(previous => [...previous, ...newEvents]);
    setPage(Math.floor((events.length + newEvents.length - 1) / PAGE_SIZE));
  }
  function move(index: number, delta: number) {
    const size = pairedTiming ? 2 : 1;
    const next = index + delta * size;
    if (!editable || next < 0 || next >= events.length) return;
    updateEvents(previous => {
      const copy = [...previous],
        moving = copy.splice(index, size);
      copy.splice(next, 0, ...moving);
      return copy;
    });
    setPage(Math.floor(next / PAGE_SIZE));
  }
  const defaultKey = store.keyboardUsages.find(key => key.usage === 4) ?? store.keyboardUsages[0];
  const keyPair: DeviceMacroEvent[] = defaultKey
    ? [
        { type: 'key', usage: defaultKey.usage, pressed: true },
        { type: 'key', usage: defaultKey.usage, pressed: false }
      ]
    : [];
  const modifierPair: DeviceMacroEvent[] = store.modifierMasks.length
    ? [
        { type: 'modifier', mask: store.modifierMasks[0], pressed: true },
        { type: 'modifier', mask: store.modifierMasks[0], pressed: false }
      ]
    : [];
  const mouseButton = store.mouseButtons.find(buttons => buttons > 0);
  const mousePair: DeviceMacroEvent[] =
    mouseButton && store.mouseButtons.includes(0)
      ? [
          { type: 'mouse', buttons: mouseButton },
          { type: 'mouse', buttons: 0 }
        ]
      : [];
  const delay: DeviceMacroEvent[] = [
    { type: 'delay', milliseconds: Math.max(store.delay.min, Math.min(100, store.delay.max)) }
  ];
  const wheel: DeviceMacroEvent[] = [{ type: 'wheel', delta: 1 }];
  const additions = [
    { label: l('按键', 'Key'), events: keyPair },
    { label: l('修饰键', 'Modifier'), events: modifierPair },
    { label: l('鼠标点击', 'Mouse click'), events: mousePair },
    {
      label: l('滚轮', 'Wheel'),
      events: capability.wheel ? wheel : []
    },
    { label: l('等待', 'Delay'), events: pairedTiming ? [] : delay }
  ].map(item => ({
    ...item,
    events:
      pairedTiming && item.events[0]?.type !== 'delay'
        ? item.events.flatMap(event => {
            const timing: DeviceMacroEvent = { type: 'delay', milliseconds: Math.max(1, store.delay.min) };
            return beforeAction ? [timing, event] : [event, timing];
          })
        : item.events
  }));
  return (
    <div className="hc-macro-editor" data-macro-slot={slot.id}>
      <div className="hc-macro-summary">
        {slot.events !== undefined && (
          <span>
            {pairedTiming
              ? l(`${Math.ceil(events.length / 2)} 个动作`, `${Math.ceil(events.length / 2)} actions`)
              : l(`${events.length} 个事件`, `${events.length} events`)}{' '}
            · {bytes ?? '—'} / {store.maxBytes} B{dirty ? l(' · 未保存', ' · Unsaved') : ''}
          </span>
        )}
      </div>
      {observedBindings.length > 0 && (
        <section className="hc-macro-observed-bindings">
          <h4>{l('当前读数中的按键绑定', 'Button bindings in shown readback')}</h4>
          <ul>
            {observedBindings.map(button => (
              <li key={button.id}>
                {l(`按键 ${button.id}`, `Button ${button.id}`)}
                {button.label && ` · ${l(button.label.zh, button.label.en)}`}
              </li>
            ))}
          </ul>
          <p className="mc-muted">
            {l(
              '仅列出当前读数中可识别的绑定；其他绑定记录可能未显示。',
              'Only identifiable bindings in the shown readback are listed; other binding records may not be shown.'
            )}
          </p>
        </section>
      )}
      {slot.events === undefined ? (
        <>
          <p className="mc-muted">
            {l('此宏的内容暂时无法编辑。', 'This macro’s contents cannot be edited yet.')}
          </p>
          <MacroDraftDownloads cache={cache} slots={[slot.id]} />
        </>
      ) : (
        <>
          {!slot.editable && (
            <p className="mc-muted">{l('此宏当前只读。', 'This macro is currently read-only.')}</p>
          )}
          {slot.editable && (
            <MacroDraftImport
              store={store}
              slot={slot.id}
              scope={scope}
              enabled={editable}
              events={events}
              hasDraft={!!retained || dirty}
              onStage={draft => {
                if (!editable) return;
                stageImportedMacroDraft(cache, slot.id, draft);
                const next = cache.get(slot.id)!.events;
                eventsRef.current = next;
                setEvents(next);
                setPage(0);
                setConfirmDelete(false);
              }}
            />
          )}
          {slot.editable && !!slot.references && (dirty || slot.deletable === false) && (
            <p className="mc-muted">
              {dirty
                ? l(
                    `替换会影响 ${slot.references} 处按键绑定。`,
                    `Replacement affects ${slot.references} button binding${slot.references === 1 ? '' : 's'}.`
                  )
                : l(
                    `已绑定 ${slot.references} 处按键。`,
                    `Assigned to ${slot.references} button${slot.references === 1 ? '' : 's'}.`
                  )}
              {slot.deletable === false &&
                l('当前无法删除已绑定宏。', ' Referenced macros cannot currently be deleted.')}
            </p>
          )}
          {conflict && (
            <DraftConflict
              className="hc-macro-delete-confirm"
              enabled={editable}
              message={
                retained?.scope === undefined
                  ? l(
                      '导入或恢复的草稿尚未核对当前来源。',
                      'Review current contents before using this imported or recovered draft.'
                    )
                  : targetChanged
                    ? l(
                        '设备或配置目标已改变，草稿已保留。',
                        'The device or configuration target changed. Your draft is retained.'
                      )
                    : l(
                        '设备上的宏已改变，草稿已保留。核对后可继续使用草稿。',
                        'The stored macro changed. Review the retained draft before replacing it.'
                      )
              }
              detail={
                targetChanged ? l(`当前目标：${targetLabel}`, `Current target: ${targetLabel}`) : undefined
              }
              onReview={() => {
                reviewMacroDraft(cache, slot.id, slot.events!, scope);
                setReviewVersion(previous => previous + 1);
              }}
            >
              <details className="hc-macro-import-current">
                <summary>{l('当前读取的宏内容', 'Currently read macro contents')}</summary>
                <pre>{JSON.stringify(slot.events, null, 2)}</pre>
              </details>
              <MacroDraftDownloads cache={cache} slots={[slot.id]} />
            </DraftConflict>
          )}
          {!events.length && (
            <p className="hc-macro-empty">
              {slot.byteLength === 0
                ? l(
                    '添加事件后保存，再到「按键」中绑定。',
                    'Add and save events, then assign the macro under Buttons.'
                  )
                : l(
                    '草稿没有事件。添加事件后保存，或删除设备上的宏。',
                    'The draft has no events. Add events to save, or delete the stored macro.'
                  )}
            </p>
          )}
          <ol className="hc-macro-events" start={first + 1}>
            {events.slice(first, first + PAGE_SIZE).map((event, position) => {
              const index = first + position;
              if (pairedTiming && index % 2 === (beforeAction ? 0 : 1)) return null;
              const pairIndex = pairedTiming ? Math.floor(index / 2) * 2 : index,
                shownIndex = pairedTiming ? pairIndex / 2 : index,
                delayIndex = beforeAction ? pairIndex : pairIndex + 1,
                pairedDelay =
                  pairedTiming && events[delayIndex]?.type === 'delay'
                    ? (events[delayIndex] as Extract<DeviceMacroEvent, { type: 'delay' }>)
                    : undefined;
              return (
                <li key={index}>
                  <span className="hc-macro-index" aria-hidden="true">
                    {shownIndex + 1}
                  </span>
                  <div className={`hc-macro-event-fields${pairedTiming ? ' is-timed' : ''}`}>
                    <EventFields
                      event={event}
                      store={store}
                      index={shownIndex}
                      enabled={editable}
                      onChange={next =>
                        updateEvents(previous => previous.map((item, at) => (at === index ? next : item)))
                      }
                    />
                    {pairedDelay && (
                      <NumberField
                        label={beforeAction ? l('前等待', 'Before') : l('后等待', 'After')}
                        ariaLabel={
                          beforeAction
                            ? l(`事件 ${shownIndex + 1} 前等待`, `Delay before event ${shownIndex + 1}`)
                            : l(`事件 ${shownIndex + 1} 后等待`, `Delay after event ${shownIndex + 1}`)
                        }
                        value={pairedDelay.milliseconds}
                        min={store.delay.min}
                        max={store.delay.max}
                        unit="ms"
                        disabled={!editable}
                        onChange={milliseconds =>
                          updateEvents(previous =>
                            previous.map((item, at) =>
                              at === delayIndex ? { type: 'delay', milliseconds } : item
                            )
                          )
                        }
                      />
                    )}
                  </div>
                  <div className="hc-macro-event-actions">
                    <button
                      type="button"
                      className="mc-icon-button"
                      aria-label={l(`上移事件 ${shownIndex + 1}`, `Move event ${shownIndex + 1} up`)}
                      disabled={!editable || pairIndex === 0}
                      onClick={() => move(pairIndex, -1)}
                    >
                      <ArrowUp size={16} />
                    </button>
                    <button
                      type="button"
                      className="mc-icon-button"
                      aria-label={l(`下移事件 ${shownIndex + 1}`, `Move event ${shownIndex + 1} down`)}
                      disabled={!editable || pairIndex >= events.length - (pairedTiming ? 2 : 1)}
                      onClick={() => move(pairIndex, 1)}
                    >
                      <ArrowDown size={16} />
                    </button>
                    <button
                      type="button"
                      className="mc-icon-button"
                      aria-label={l(`删除事件 ${shownIndex + 1}`, `Remove event ${shownIndex + 1}`)}
                      disabled={!editable}
                      onClick={() =>
                        updateEvents(previous =>
                          previous.filter(
                            (_, at) => at < pairIndex || at >= pairIndex + (pairedTiming ? 2 : 1)
                          )
                        )
                      }
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>
          {pageCount > 1 && (
            <nav className="hc-macro-pages" aria-label={l('宏事件分页', 'Macro event pages')}>
              <button
                className="mc-button"
                type="button"
                disabled={currentPage === 0}
                onClick={() => setPage(currentPage - 1)}
              >
                {l('上一页', 'Previous')}
              </button>
              <span>
                {currentPage + 1} / {pageCount}
              </span>
              <button
                className="mc-button"
                type="button"
                disabled={currentPage >= pageCount - 1}
                onClick={() => setPage(currentPage + 1)}
              >
                {l('下一页', 'Next')}
              </button>
            </nav>
          )}
          <div className="hc-macro-additions">
            <span>{l('添加', 'Add')}</span>
            {additions
              .filter(item => item.events.length)
              .map(item => (
                <button
                  key={item.label}
                  className="mc-button"
                  type="button"
                  aria-label={l(`添加${item.label}`, `Add ${item.label.toLowerCase()}`)}
                  disabled={!canAppend(item.events)}
                  onClick={() => append(item.events)}
                >
                  {item.label}
                </button>
              ))}
          </div>
          {(bytes === null || bytes > store.maxBytes) && (
            <p className="hc-macro-error" role="status">
              {pairedTiming
                ? beforeAction
                  ? l(
                      '每个动作前需要一个等待事件；请检查顺序、时间和容量。',
                      'Each action needs a preceding delay. Check the order, timing and capacity.'
                    )
                  : l(
                      '每个动作后需要一个等待事件；请检查顺序、时间和容量。',
                      'Each action needs a following delay. Check the order, timing and capacity.'
                    )
                : l(
                    '请检查事件参数，并将宏保持在显示的容量限制内。',
                    'Check the event values and keep the macro within the displayed size limit.'
                  )}
            </p>
          )}
        </>
      )}
      <div className="hc-macro-save-actions">
        {slot.byteLength > 0 && (
          <button
            type="button"
            className="mc-button"
            disabled={!canDelete}
            onClick={() => setConfirmDelete(true)}
          >
            <Trash2 size={16} />
            {l('删除宏', 'Delete macro')}
          </button>
        )}
        {dirty && slot.events !== undefined && (
          <button type="button" className="mc-button" disabled={!editable} onClick={discard}>
            {l('取消修改', 'Discard changes')}
          </button>
        )}
        <button
          type="button"
          className="mc-button mc-button-primary"
          disabled={!canSave}
          onClick={() => {
            if (canSave) onApply(command);
          }}
        >
          <Check size={16} />
          {slot.byteLength > 0 ? l('替换设备上的宏', 'Replace stored macro') : l('保存宏', 'Save macro')}
        </button>
      </div>
      {confirmDelete && (
        <div
          className="hc-macro-delete-confirm"
          role="group"
          aria-label={l('确认删除宏', 'Confirm macro deletion')}
        >
          <p>
            {l(`删除设备上的宏 ${slot.id}？`, `Delete macro ${slot.id} from the device?`)}{' '}
            {slot.references === undefined
              ? l('相关按键绑定也会被清除。', 'Its button bindings will also be cleared.')
              : slot.references > 0
                ? l(
                    `同时清除 ${slot.references} 处按键绑定。`,
                    `${slot.references} button binding records will also be cleared.`
                  )
                : ''}
          </p>
          <div>
            <button
              type="button"
              className="mc-button"
              disabled={!enabled}
              onClick={() => setConfirmDelete(false)}
            >
              {l('取消', 'Cancel')}
            </button>
            <button
              type="button"
              className="mc-button"
              disabled={!canDelete}
              onClick={() => {
                if (canDelete) {
                  setConfirmDelete(false);
                  onApply(deletion);
                }
              }}
            >
              {l('确认删除', 'Confirm deletion')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function HardwareMacrosControl({
  state,
  enabled,
  onApply,
  cache,
  sessionId
}: {
  state: DeviceRuntimeState;
  enabled: boolean;
  onApply: ApplyCommand;
  cache: MacroDraftCache;
  sessionId: string;
}) {
  const l = useControlText();
  const store = state.macros!;
  const scope = macroDraftScope(state, sessionId);
  const [selected, setSelected] = useState(store.slots[0]?.id);
  const [query, setQuery] = useState('');
  const filtered = store.slots.filter(slot => String(slot.id).includes(query.trim()));
  const active = filtered.find(slot => slot.id === selected) ?? filtered[0];
  return (
    <section className="hc-macros" aria-label={l('设备宏', 'Device macros')}>
      <div className="hc-macro-slot-list">
        {store.slots.length > 12 && (
          <label className="hc-macro-slot-search">
            <Search size={14} />
            <input
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder={l('宏编号', 'Slot number')}
              aria-label={l('搜索宏编号', 'Search macro slots')}
            />
          </label>
        )}
        <div className="hc-macro-slots" role="group" aria-label={l('选择宏', 'Choose macro')}>
          {filtered.map(slot => {
            const label =
              l(`宏 ${slot.id}`, `Macro ${slot.id}`) +
              (slot.events === undefined
                ? l(' · 内容不可编辑', ' · Contents unavailable')
                : slot.byteLength === 0
                  ? l(' · 空', ' · Empty')
                  : '');
            return (
              <button
                type="button"
                key={slot.id}
                aria-pressed={active?.id === slot.id}
                title={label}
                onClick={() => setSelected(slot.id)}
              >
                {label}
              </button>
            );
          })}
          {!filtered.length && <p>{l('没有匹配的宏', 'No matching macros')}</p>}
        </div>
      </div>
      <div className="hc-macro-content">
        {active && (
          <MacroSlotEditor
            key={JSON.stringify([scope, active.id, active.events, active.byteLength, active.editable])}
            state={state}
            slot={active}
            enabled={enabled}
            onApply={onApply}
            cache={cache}
            scope={scope}
          />
        )}
        <MacroDraftDownloads
          cache={cache}
          slots={[...cache.keys()].filter(slot => !store.slots.some(saved => saved.id === slot))}
        />
      </div>
    </section>
  );
}

/** Draft export remains available while all device controls and current values are hidden. */
export function MacroDraftDownloads({ cache, slots }: { cache: MacroDraftCache; slots?: number[] }) {
  const l = useControlText();
  const exportContext = useContext(DraftExportContext);
  const snapshot = exportMacroDrafts(cache, slots);
  if (!snapshot.drafts.length) return null;
  return (
    <div className="hc-macro-drafts" data-retained-macro-drafts="true">
      <p className="mc-muted" role="status">
        {l(
          '草稿不代表设备当前内容；刷新页面前请下载。',
          'Drafts do not represent the device’s current contents; download them before reloading.'
        )}
      </p>
      <button
        type="button"
        className="mc-button"
        onClick={() =>
          downloadJson({ ...exportMacroDrafts(cache, slots), ...exportContext }, 'mouse-macro-drafts.json')
        }
      >
        <Download size={16} />
        {l('下载宏草稿 JSON', 'Download macro drafts JSON')}
      </button>
    </div>
  );
}
