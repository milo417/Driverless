'use client';

import type {
  ButtonBinding,
  KeyModifier,
  MouseCapabilities,
  MouseConfig,
  PointerButton
} from '@/lib/mouse-config';
import { ChoiceField, SettingRow, SettingSection, ToggleField, useControlText } from './primitives';

export function ButtonMapping({
  config,
  capabilities,
  onChange
}: {
  config: MouseConfig;
  capabilities: MouseCapabilities['buttons'];
  onChange: (buttons: MouseConfig['buttons']) => void;
}) {
  const l = useControlText();
  const mouseOptions: { value: PointerButton; label: string }[] = [
    { value: 'left', label: l('左键', 'Left click') },
    { value: 'right', label: l('右键', 'Right click') },
    { value: 'middle', label: l('中键', 'Middle click') },
    { value: 'back', label: l('后退', 'Back') },
    { value: 'forward', label: l('前进', 'Forward') }
  ];
  const buttonNames = {
    left: l('左键', 'Left button'),
    right: l('右键', 'Right button'),
    middle: l('滚轮按下', 'Wheel click'),
    back: l('侧后键', 'Rear side button'),
    forward: l('侧前键', 'Front side button'),
    dpi: l('DPI 键', 'DPI button')
  };
  const actionNames: Record<ButtonBinding['type'], string> = {
    mouse: l('鼠标操作', 'Mouse action'),
    keyboard: l('键盘快捷键', 'Keyboard shortcut'),
    media: l('媒体控制', 'Media control'),
    dpi: l('DPI 操作', 'DPI action'),
    macro: l('执行宏', 'Macro'),
    disabled: l('禁用', 'Disabled')
  };
  const mediaOptions: { value: Extract<ButtonBinding, { type: 'media' }>['action']; label: string }[] = [
    { value: 'play-pause', label: l('播放 / 暂停', 'Play / pause') },
    { value: 'next', label: l('下一曲', 'Next track') },
    { value: 'previous', label: l('上一曲', 'Previous track') },
    { value: 'volume-up', label: l('增大音量', 'Volume up') },
    { value: 'volume-down', label: l('减小音量', 'Volume down') },
    { value: 'mute', label: l('静音', 'Mute') }
  ];
  const modifiers: KeyModifier[] = ['Control', 'Shift', 'Alt', 'Meta'];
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
    'F1',
    'F2',
    'F3',
    'F4',
    'F5',
    'F6',
    'F7',
    'F8',
    'F9',
    'F10',
    'F11',
    'F12'
  ];
  function defaultBinding(type: ButtonBinding['type']): ButtonBinding {
    switch (type) {
      case 'mouse':
        return { type, action: 'left' };
      case 'keyboard':
        return { type, key: 'A', modifiers: [] };
      case 'media':
        return { type, action: 'play-pause' };
      case 'dpi':
        return { type, action: 'cycle' };
      case 'macro':
        return { type, macroId: config.macros[0]?.id || '' };
      case 'disabled':
        return { type };
    }
  }
  return (
    <SettingSection
      title={l('按键映射', 'Button mapping')}
      description={l(
        '每个物理按键分别设置。至少保留一个左键点击；快捷键和宏只在本页预览。',
        'Assign each physical button. Keep at least one left-click action. Shortcuts and macros are previewed on this page only.'
      )}
    >
      <fieldset className="mc-fieldset" disabled={capabilities.access !== 'editable'}>
        {capabilities.ids.map(id => {
          const binding = config.buttons[id];
          const update = (next: ButtonBinding) => onChange({ ...config.buttons, [id]: next });
          return (
            <SettingRow key={id} title={buttonNames[id]}>
              <div className="mc-binding-fields">
                <ChoiceField
                  label={l('操作类型', 'Action type')}
                  value={binding.type}
                  options={capabilities.bindingTypes.map(type => ({ value: type, label: actionNames[type] }))}
                  onChange={type => update(defaultBinding(type))}
                />
                {binding.type === 'mouse' && (
                  <ChoiceField
                    label={l('鼠标操作', 'Mouse action')}
                    value={binding.action}
                    options={mouseOptions}
                    onChange={action => update({ type: 'mouse', action })}
                  />
                )}
                {binding.type === 'dpi' && (
                  <ChoiceField
                    label={l('DPI 操作', 'DPI action')}
                    value={binding.action}
                    options={[
                      { value: 'cycle', label: l('循环切换档位', 'Cycle stages') },
                      { value: 'up', label: l('提高一档', 'Next higher stage') },
                      { value: 'down', label: l('降低一档', 'Next lower stage') }
                    ]}
                    onChange={action => update({ type: 'dpi', action })}
                  />
                )}
                {binding.type === 'media' && (
                  <ChoiceField
                    label={l('媒体操作', 'Media action')}
                    value={binding.action}
                    options={mediaOptions}
                    onChange={action => update({ type: 'media', action })}
                  />
                )}
                {binding.type === 'keyboard' && (
                  <>
                    <ChoiceField
                      label={l('键盘按键', 'Keyboard key')}
                      value={binding.key}
                      options={keyOptions.map(key => ({ value: key, label: key }))}
                      onChange={key => update({ ...binding, key })}
                    />
                    <div className="mc-modifiers" role="group" aria-label={l('组合键', 'Modifiers')}>
                      {modifiers.map(modifier => (
                        <ToggleField
                          key={modifier}
                          label={
                            modifier === 'Control'
                              ? 'Ctrl'
                              : modifier === 'Meta'
                                ? l('⌘ / Win', '⌘ / Win')
                                : modifier
                          }
                          checked={binding.modifiers.includes(modifier)}
                          onChange={checked =>
                            update({
                              ...binding,
                              modifiers: checked
                                ? [...binding.modifiers, modifier]
                                : binding.modifiers.filter(value => value !== modifier)
                            })
                          }
                        />
                      ))}
                    </div>
                  </>
                )}
                {binding.type === 'macro' &&
                  (config.macros.length ? (
                    <ChoiceField
                      label={l('宏', 'Macro')}
                      value={binding.macroId}
                      options={[
                        { value: '', label: l('请选择宏', 'Choose a macro') },
                        ...config.macros.map(macro => ({
                          value: macro.id,
                          label: macro.name || l('未命名宏', 'Unnamed macro')
                        }))
                      ]}
                      onChange={macroId => update({ type: 'macro', macroId })}
                    />
                  ) : (
                    <p className="mc-inline-help">
                      {l('先在「宏」中新建一个动作列表。', 'Create an action list in Macros first.')}
                    </p>
                  ))}
              </div>
            </SettingRow>
          );
        })}
      </fieldset>
    </SettingSection>
  );
}
