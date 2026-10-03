import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createAliasedTestServer } from './helpers/vite.mjs';
import { visibleMarkup } from './helpers/visible-markup.mjs';
import { macroFixture } from './helpers/macro-fixture.mjs';

const vite = await createAliasedTestServer(import.meta.url);
after(() => vite.close());
const { HardwareControls } = await vite.ssrLoadModule('/components/mouse-controls/hardware-controls.tsx');
const { hardwareControlsProps } = await vite.ssrLoadModule('/tests/helpers/hardware-controls-props.ts');
const renderRaw = (state, props = {}) =>
  renderToStaticMarkup(
    React.createElement(HardwareControls, { ...hardwareControlsProps(), state, connected: true, ...props })
  );
const render = (state, props = {}) => visibleMarkup(renderRaw(state, props));
const inputs = html => html.match(/<(?:input|select)\b[^>]*>/g) || [];
const buttons = html => html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) || [];
const stageButtons = html => buttons(html).filter(button => /aria-label="档位 \d+，[^\"]+ DPI"/.test(button));
const choiceButtons = (html, label) =>
  buttons(
    html.match(new RegExp(`<div[^>]*role="group"[^>]*aria-label="${label}"[^>]*>[\\s\\S]*?<\\/div>`))?.[0] ??
      ''
  );
const groups = [
  {
    id: 'debounce',
    label: { zh: '四段去抖', en: 'Click debounce' },
    section: 'buttons',
    fields: [
      {
        key: 'pressBefore',
        label: { zh: '按下前', en: 'Before press' },
        kind: 'number',
        current: 0,
        min: 0,
        max: 50,
        step: 1,
        unit: 'ms'
      },
      {
        key: 'releaseBefore',
        label: { zh: '释放前', en: 'Before release' },
        kind: 'number',
        current: 1,
        min: 0,
        max: 50,
        step: 1,
        unit: 'ms'
      },
      {
        key: 'pressAfter',
        label: { zh: '按下后', en: 'After press' },
        kind: 'number',
        current: 2,
        min: 0,
        max: 50,
        step: 1,
        unit: 'ms'
      },
      {
        key: 'releaseAfter',
        label: { zh: '释放后', en: 'After release' },
        kind: 'number',
        current: 3,
        min: 0,
        max: 50,
        step: 1,
        unit: 'ms'
      }
    ]
  },
  {
    id: 'competitiveMode',
    label: { zh: '竞技模式', en: 'Competitive mode' },
    section: 'performance',
    fields: [
      {
        key: 'enabled',
        label: { zh: '开启竞技模式', en: 'Enable competitive mode' },
        kind: 'boolean',
        current: 0
      }
    ]
  },
  {
    id: 'dpiLighting',
    label: { zh: 'DPI 灯效', en: 'DPI lighting' },
    section: 'lighting',
    fields: [
      {
        key: 'effect',
        label: { zh: '效果', en: 'Effect' },
        kind: 'number',
        current: 4,
        options: [0, 4, 5],
        optionLabels: {
          0: { zh: '关闭', en: 'Off' },
          4: { zh: '静态', en: 'Static' },
          5: { zh: '呼吸', en: 'Breathing' }
        }
      }
    ]
  }
];
const fixture = {
  adapterId: 'fixture',
  model: 'Fixture mouse',
  protocolVersion: 'fixture',
  hardwareVerified: false,
  writeMode: 'experimental-device',
  dpiTable: { min: 100, max: 26000, step: 100, minStages: 1, maxStages: 7, axes: 'independent' },
  activeDpiStage: { current: 2, options: [1, 2, 3] },
  dpiColors: {
    colors: [
      { r: 255, g: 0, b: 0 },
      { r: 0, g: 128, b: 255 },
      { r: 0, g: 255, b: 0 }
    ]
  },
  telemetry: {
    activeStage: 2,
    dpiStages: [
      { x: 400, y: 500 },
      { x: 800, y: 900 },
      { x: 1600, y: 1600 }
    ],
    firmware: 'fixture'
  },
  settingGroups: groups,
  buttonActions: {
    actions: [
      { id: 'left-click', label: { zh: '左键', en: 'Left click' }, category: 'mouse' },
      { id: 'scroll-up', label: { zh: '向上滚动', en: 'Scroll up' }, category: 'mouse' },
      { id: 'dpi-cycle', label: { zh: '循环 DPI', en: 'Cycle DPI' }, category: 'dpi' }
    ],
    buttons: [
      { id: 1, current: 'left-click', options: ['left-click'] },
      { id: 4, current: 'dpi-cycle', options: ['left-click', 'scroll-up', 'dpi-cycle'] }
    ]
  }
};

test('native-unit sleep groups replace only their duplicate scalar control', () => {
  const sleep = {
    id: 'native-sleep',
    section: 'power',
    replaces: 'sleepTimeout',
    label: { zh: '原生休眠', en: 'Native sleep' },
    fields: [
      {
        key: 'seconds',
        kind: 'number',
        label: { zh: '等待时间', en: 'Timeout' },
        current: 30,
        min: 1,
        max: 65025,
        step: 1,
        unit: 's'
      }
    ]
  };
  const state = {
    ...fixture,
    telemetry: { sleepTimeoutSeconds: 30, batteryPercent: 45 },
    settingGroups: [sleep]
  };
  const html = render(state, { initialTab: 'power' });
  assert.match(html, /原生休眠/);
  assert.match(html, /45%/);
  assert.doesNotMatch(html, /自动休眠/);
  assert.equal(inputs(html).filter(input => /type="number"/.test(input)).length, 1);
  assert.match(render({ ...state, settingGroups: [] }, { initialTab: 'power' }), /自动休眠/);
});
test('independent DPI and polling read failures remain visible without inventing controls', () => {
  const html = render({
    adapterId: 'incott-gseries-config',
    model: 'Synthetic Incott',
    protocolVersion: 'fixture',
    hardwareVerified: false,
    writeMode: 'experimental-device',
    featureIssues: [
      { feature: 'dpi', message: 'DPI readback unavailable' },
      { feature: 'polling-rate', message: 'Rate readback unavailable' }
    ]
  });
  assert.match(html, /tab-performance/);
  assert.match(html, /DPI读取失败/);
  assert.match(html, /回报率读取失败/);
  assert.equal(inputs(html).length, 0);
});
test('a profile read failure is shown under configuration and never enables a write', () => {
  const html = render(
    {
      ...fixture,
      writeMode: 'read-only',
      featureIssues: [{ feature: 'profile', message: 'Profile readback unavailable' }]
    },
    { initialTab: 'config' }
  );
  assert.match(html, /当前配置读取失败/);
  assert.doesNotMatch(html, /<button[^>]*(?<!disabled)>应用/);
});
test('capability navigation shows implemented sections and falls back from missing tabs', () => {
  const html = render(fixture);
  assert.equal((html.match(/role="tab"/g) || []).length, 4);
  for (const name of ['performance', 'buttons', 'lighting', 'config'])
    assert.match(html, new RegExp(`tab-${name}`));
  assert.doesNotMatch(html, /tab-macros|tab-power|宏编辑器|低电量阈值|配置管理/);
  assert.match(render(fixture, { initialTab: 'macros' }), /panel-performance" role="tabpanel"/);
});

test('whole-table controls display both device axes and count operations without inventing Y', () => {
  const html = render(fixture);
  const numbers = inputs(html).filter(input => input.includes('type="number"'));
  assert.equal(numbers.length, 2);
  assert.match(numbers[0], /aria-label="档位 2 X"[^>]*value="800"/);
  assert.match(numbers[1], /aria-label="档位 2 Y"[^>]*value="900"/);
  assert.ok(numbers.every(input => !input.includes('disabled=""')));
  const stages = stageButtons(html);
  assert.equal(stages.length, 3);
  assert.match(stages[1], /aria-pressed="true"/);
  for (const [index, row] of fixture.telemetry.dpiStages.entries()) {
    assert.match(stages[index], new RegExp(`aria-label="档位 ${index + 1}，${row.x} DPI"`));
    const selected = render({
      ...fixture,
      activeDpiStage: { ...fixture.activeDpiStage, current: index + 1 },
      telemetry: { ...fixture.telemetry, activeStage: index + 1 }
    });
    const fields = inputs(selected).filter(input => input.includes('type="number"'));
    assert.equal(fields.length, 2);
    assert.match(fields[0], new RegExp(`aria-label="档位 ${index + 1} X"[^>]*value="${row.x}"`));
    assert.match(fields[1], new RegExp(`aria-label="档位 ${index + 1} Y"[^>]*value="${row.y}"`));
  }
  assert.match(html, /同步 X \/ Y/);
  assert.match(html, /添加档位/);
  assert.match(html, /删除档位 3/);
  assert.doesNotMatch(html, /删除档位 1|删除档位 2/);
  assert.match(html, />保存全部<\/button>/);
  assert.match(html, /开启竞技模式/);
  const lastActive = render({
    ...fixture,
    activeDpiStage: { current: 3, options: [1, 2, 3] },
    telemetry: { ...fixture.telemetry, activeStage: 3 }
  });
  assert.match(lastActive, /<button[^>]*disabled=""[^>]*aria-label="删除档位 3"/);
});

test('multi-field settings render raw zero and exact independent debounce fields', () => {
  const html = render(fixture, { initialTab: 'buttons' });
  for (const label of ['按下前', '释放前', '按下后', '释放后'])
    assert.match(html, new RegExp(`aria-label="${label}"`));
  const fields = inputs(html).filter(input => input.includes('type="number"'));
  assert.equal(fields.length, 4);
  assert.match(fields[0], /min="0" max="50" step="1" value="0"/);
  assert.doesNotMatch(html, /开启竞技模式|aria-label="DPI 档位"/);
  assert.match(html, />保存<\/button>/);
});

test('named button actions use their own semantic options and preserve the restricted left button', () => {
  const html = render(fixture, { initialTab: 'buttons' });
  const selects = html.match(/<select\b[^>]*>[\s\S]*?<\/select>/g) || [];
  assert.equal(selects.length, 2);
  assert.match(selects[0], /value="left-click" selected=""/);
  assert.doesNotMatch(selects[0], /scroll-up|dpi-cycle/);
  assert.match(selects[1], /value="dpi-cycle" selected=""/);
  assert.match(selects[1], /向上滚动/);
  assert.doesNotMatch(html, /DPI 键动作/);
});

test('numeric button parameters display exact saved values and independent bounds', () => {
  const state = {
    ...fixture,
    buttonActions: {
      actions: [
        { id: 'mouse.multi', label: { zh: '连击', en: 'Multiple clicks' }, category: 'mouse' },
        { id: 'dpi.lock', label: { zh: 'DPI 锁定', en: 'DPI lock' }, category: 'dpi' }
      ],
      parameters: [
        {
          actionId: 'mouse.multi',
          fields: [
            { key: 'count', label: { zh: '次数', en: 'Count' }, kind: 'number', min: 1, max: 255, step: 1 },
            {
              key: 'interval',
              label: { zh: '间隔', en: 'Interval' },
              kind: 'number',
              min: 1,
              max: 1000,
              step: 1,
              unit: 'ms'
            }
          ]
        },
        {
          actionId: 'dpi.lock',
          fields: [
            { key: 'dpi', label: { zh: 'DPI', en: 'DPI' }, kind: 'number', min: 50, max: 26000, step: 50 }
          ]
        }
      ],
      buttons: [
        {
          id: 4,
          current: 'mouse.multi',
          options: ['mouse.multi', 'dpi.lock'],
          parameters: { count: 3, interval: 120 }
        },
        { id: 5, current: 'dpi.lock', options: ['dpi.lock'], parameters: { dpi: 650 } }
      ]
    }
  };
  const html = render(state, { initialTab: 'buttons' });
  assert.match(html, /aria-label="侧后键 次数"[^>]*min="1" max="255" step="1" value="3"/);
  assert.match(html, /aria-label="侧后键 间隔"[^>]*min="1" max="1000" step="1" value="120"/);
  assert.match(html, /aria-label="侧前键 DPI"[^>]*min="50" max="26000" step="50" value="650"/);
  const missing = {
    ...state,
    buttonActions: {
      ...state.buttonActions,
      buttons: [{ ...state.buttonActions.buttons[1], parameters: undefined }]
    }
  };
  const empty = inputs(render(missing, { initialTab: 'buttons' })).find(input =>
    input.includes('aria-label="侧前键 DPI"')
  );
  assert.match(empty, /value=""/);
  assert.match(empty, /aria-invalid="true"/);
  const locked = render(state, { initialTab: 'buttons', busy: true });
  assert.ok(inputs(locked).every(input => input.includes('disabled=""')));
});

test('indicator colors and lighting option labels represent actual capabilities', () => {
  const html = render(fixture, { initialTab: 'lighting' });
  const colors = inputs(html).filter(input => input.includes('type="color"'));
  assert.equal(colors.length, 3);
  assert.match(colors[1], /value="#0080ff"/);
  const effects = choiceButtons(html, '效果');
  assert.equal(effects.length, 3);
  assert.match(effects[1], /aria-pressed="true"[^>]*>静态<\/button>/);
  assert.match(effects[2], /aria-pressed="false"[^>]*>呼吸<\/button>/);
  assert.doesNotMatch(html, /灯区亮度|效果速度/);
});

test('busy and read-only states lock structured controls and disconnection removes device values', () => {
  for (const initialTab of ['performance', 'buttons', 'lighting']) {
    for (const [state, extra] of [
      [fixture, { busy: true }],
      [{ ...fixture, writeMode: 'read-only' }, {}]
    ]) {
      const html = render(state, { initialTab, ...extra });
      assert.ok(inputs(html).every(input => input.includes('disabled=""')));
      const actions = buttons(html).filter(
        button => !button.includes('role="tab"') && !stageButtons(html).includes(button)
      );
      assert.ok(actions.every(button => button.includes('disabled=""')));
      if (extra.busy) assert.ok(stageButtons(html).every(button => button.includes('disabled=""')));
    }
    const disconnected = render(fixture, { initialTab, connected: false });
    assert.equal(inputs(disconnected).length, 0);
    assert.doesNotMatch(disconnected, /400|500|800|900|1600|#0080ff|四段去抖/);
  }
});

test('fresh read-only sessions explain their scope above every settings category, including while busy', () => {
  const state = {
    ...fixture,
    writeMode: 'read-only',
    macros: macroFixture().macros,
    sleepTimeout: { current: 30, min: 1, max: 60, step: 1 },
    featureIssues: [
      { feature: 'polling-rate', message: 'Private read failure' },
      {
        feature: 'lighting',
        kind: 'limitation',
        message: 'Private implementation detail',
        label: { zh: '灯光设置暂不可修改。', en: 'Lighting settings cannot currently be changed.' }
      }
    ]
  };
  const note = '<p class="hc-controls-empty">本次会话为只读，无法修改设置。</p>';
  for (const busy of [false, true]) {
    for (const initialTab of ['performance', 'buttons', 'macros', 'lighting', 'power', 'config']) {
      const html = render(state, { initialTab, busy });
      assert.equal(html.split(note).length - 1, 1);
      assert.ok(html.indexOf(note) < html.indexOf('role="tablist"'));
      assert.ok(inputs(html).every(input => input.includes('disabled=""')));
      if (initialTab === 'performance') assert.match(html, /回报率读取失败/);
      if (initialTab === 'lighting') assert.match(html, /灯光设置暂不可修改/);
      assert.doesNotMatch(html, /Private read failure|Private implementation detail/);
    }
  }
});

test('the read-only explanation is absent without a fresh connected read-only runtime state', () => {
  const readonly = { ...fixture, writeMode: 'read-only' };
  for (const [state, props] of [
    [fixture, {}],
    [fixture, { busy: true }],
    [readonly, { connected: false }],
    [readonly, { readbackStale: true }],
    [readonly, { connected: false, readbackStale: true }],
    [null, {}]
  ]) {
    assert.doesNotMatch(render(state, props), /本次会话为只读|This session is read-only/);
  }
});

test('category panels stay mounted to preserve independent unsaved drafts', () => {
  const html = renderRaw(fixture);
  assert.match(html, /<div hidden="" class="mc-tab-panel"[^>]*panel-buttons/);
  assert.match(html, /<div hidden="" class="mc-tab-panel"[^>]*panel-lighting/);
  assert.match(html, /aria-label="按下前"/);
  assert.match(html, /value="#0080ff"/);
  assert.equal((html.match(/role="tabpanel"/g) || []).length, 4);
});

test('a restricted boolean explains its prerequisite and disables the unavailable transition', () => {
  const group = {
    id: 'dpiAxes',
    section: 'performance',
    label: { zh: '独立 X/Y', en: 'Independent X/Y' },
    description: {
      zh: '先同步所有档位并应用，再关闭独立轴。',
      en: 'Link and apply all stages before disabling independent axes.'
    },
    fields: [
      {
        key: 'independent',
        label: { zh: '启用独立轴', en: 'Enable independent axes' },
        kind: 'boolean',
        current: 1,
        options: [1]
      }
    ]
  };
  const html = render({ ...fixture, settingGroups: [group] });
  assert.match(html, /先同步所有档位并应用，再关闭独立轴/);
  assert.equal(
    inputs(html).filter(input => input.includes('type="checkbox"') && input.includes('disabled=""')).length,
    1
  );
  group.fields[0].options = [0, 1];
  assert.equal(
    inputs(render({ ...fixture, settingGroups: [group] })).filter(
      input => input.includes('type="checkbox"') && input.includes('disabled=""')
    ).length,
    0
  );
});

test('keyboard controls show the readback combination and only advertised keys and modifiers', () => {
  const state = {
    ...fixture,
    buttonActions: {
      actions: [
        ...fixture.buttonActions.actions,
        { id: 'keyboard.combo', label: { zh: '键盘组合', en: 'Keyboard shortcut' }, category: 'keyboard' }
      ],
      keyboard: {
        actionId: 'keyboard.combo',
        modifierMask: 15,
        usages: [
          { usage: 4, label: { zh: 'A', en: 'A' } },
          { usage: 6, label: { zh: 'C', en: 'C' } }
        ]
      },
      buttons: [
        fixture.buttonActions.buttons[0],
        {
          id: 4,
          current: 'keyboard.combo',
          options: ['left-click', 'keyboard.combo'],
          keyboard: { usage: 6, modifiers: 5 }
        }
      ]
    }
  };
  const html = render(state, { initialTab: 'buttons' });
  assert.match(html, /侧后键键盘按键/);
  assert.match(html, /<option value="6" selected="">C<\/option>/);
  assert.match(html, /aria-label="侧后键 左 Ctrl" checked=""/);
  assert.match(html, /aria-label="侧后键 左 Alt" checked=""/);
  assert.doesNotMatch(html, /右 Ctrl|Right Ctrl|输入原始|usage|opcode/);
  assert.equal(inputs(html).filter(input => input.includes('type="checkbox"')).length, 4);
  const locked = render(state, { initialTab: 'buttons', busy: true });
  assert.match(locked, /<fieldset class="hc-keyboard-modifiers" disabled=""/);
  assert.ok(
    inputs(locked)
      .filter(input => input.startsWith('<select'))
      .every(input => input.includes('disabled=""'))
  );
});

test('a setting group color edits its exact RGB fields while retaining other group fields', () => {
  const rgb = {
    id: 'receiverColor',
    label: { zh: '接收器灯光', en: 'Receiver lighting' },
    section: 'lighting',
    color: { r: 'red', g: 'green', b: 'blue' },
    fields: [
      ...['red', 'green', 'blue'].map((key, index) => ({
        key,
        label: { zh: key, en: key },
        kind: 'number',
        min: 0,
        max: 255,
        step: 1,
        current: [0, 17, 255][index]
      })),
      { key: 'mode', label: { zh: '模式', en: 'Mode' }, kind: 'number', current: 2, options: [0, 2] }
    ]
  };
  const state = { ...fixture, dpiColors: undefined, settingGroups: [rgb] };
  const html = render(state, { initialTab: 'lighting' });
  assert.equal(inputs(html).filter(input => input.includes('type="color"')).length, 1);
  assert.equal(inputs(html).filter(input => input.includes('type="number"')).length, 0);
  assert.match(html, /aria-label="接收器灯光色值"[^>]*value="#0011ff"/);
  assert.match(choiceButtons(html, '模式')[1], /aria-pressed="true"[^>]*>2<\/button>/);
  const invalidHint = render(
    { ...state, settingGroups: [{ ...rgb, color: { r: 'red', g: 'red', b: 'blue' } }] },
    { initialTab: 'lighting' }
  );
  assert.equal(inputs(invalidHint).filter(input => input.includes('type="color"')).length, 0);
  assert.equal(inputs(invalidHint).filter(input => input.includes('type="number"')).length, 3);
});

test('macro capabilities expose actual stored events, empty slots and parameterized bindings', () => {
  const state = macroFixture();
  const html = render(state, { initialTab: 'macros' });
  assert.match(html, /tab-macros/);
  assert.match(html, /6 个事件/);
  assert.match(html, /12 \/ 4090 B/);
  assert.match(html, /事件 2 · 等待/);
  assert.match(html, /替换设备上的宏/);
  assert.match(html, /宏 2 · 空/);
  assert.match(html, /宏 3 · 内容不可编辑/);
  assert.doesNotMatch(html, /此宏为空|此宏的内容暂时无法编辑|宏名称|录制/);
  const raw = renderRaw(state, { initialTab: 'macros' });
  assert.equal((raw.match(/class="hc-macro-editor"/g) || []).length, 1);
  assert.doesNotMatch(raw, /data-macro-slot="2"|此宏的内容暂时无法编辑/);
  const buttons = render(state, { initialTab: 'buttons' });
  assert.match(buttons, /侧后键宏执行方式/);
  assert.match(choiceButtons(buttons, '侧后键宏执行方式')[0], /aria-pressed="true"[^>]*>次数<\/button>/);
  assert.match(buttons, /aria-label="侧后键重复次数"[^>]*value="3"/);
  assert.match(choiceButtons(buttons, '侧后键宏')[1], /disabled=""[^>]*>宏 2 · 空<\/button>/);
  for (const props of [{ busy: true }, {}]) {
    const locked = render(props.busy ? state : { ...state, writeMode: 'read-only' }, {
      ...props,
      initialTab: 'macros'
    });
    assert.ok(
      inputs(locked)
        .filter(input => input.includes('type="number"'))
        .every(input => input.includes('disabled=""'))
    );
    assert.ok(
      (locked.match(/<button\b[^>]*>/g) || [])
        .filter(button => !button.includes('role="tab"') && !button.includes('title="宏'))
        .every(button => button.includes('disabled=""'))
    );
  }
});

test('a finite modifier list is rendered as an exact choice instead of unrestricted checkboxes', () => {
  const state = {
    ...fixture,
    buttonActions: {
      actions: [
        { id: 'keyboard.combo', label: { zh: '键盘组合', en: 'Keyboard shortcut' }, category: 'keyboard' }
      ],
      keyboard: {
        actionId: 'keyboard.combo',
        modifierMask: 15,
        modifierOptions: [0, 1, 2, 4, 8],
        usages: [{ usage: 4, label: { zh: 'A', en: 'A' } }]
      },
      buttons: [
        {
          id: 4,
          current: 'keyboard.combo',
          options: ['keyboard.combo'],
          keyboard: { usage: 4, modifiers: 1 }
        }
      ]
    }
  };
  const html = render(state, { initialTab: 'buttons' });
  assert.match(html, /侧后键修饰键/);
  assert.match(html, /<option value="1" selected="">左 Ctrl<\/option>/);
  assert.match(html, /<option value="0">无<\/option>/);
  assert.doesNotMatch(html, /hc-keyboard-modifiers|type="checkbox"|右 Ctrl/);
});

test('known failed feature reads keep their navigation without inventing editable values', () => {
  const state = {
    ...fixture,
    buttonActions: undefined,
    settingGroups: [],
    dpiColors: undefined,
    featureIssues: ['buttons', 'macros', 'power'].map(feature => ({
      feature,
      message: 'Private protocol status 0xA3'
    }))
  };
  for (const initialTab of ['buttons', 'macros', 'power']) {
    const html = render(state, { initialTab });
    assert.match(html, new RegExp(`panel-${initialTab}" role="tabpanel"`));
    assert.match(html, /部分设置读取失败/);
    assert.doesNotMatch(html, /Private protocol|0xA3|不支持|宏 1/);
    assert.equal(inputs(html).length, 0);
  }
});

test('implementation limits retain their precise explanation without suggesting another read', () => {
  const state = macroFixture();
  state.featureIssues = [
    {
      feature: 'macros',
      kind: 'limitation',
      message: 'internal directory offset conflict',
      label: {
        zh: '宏内容可编辑，暂不支持更改宏绑定。',
        en: 'Macro contents can be edited; binding changes are not yet available.'
      }
    }
  ];
  const html = render(state, { initialTab: 'macros' });
  assert.match(html, /宏内容可编辑，暂不支持更改宏绑定/);
  assert.doesNotMatch(html, /部分设置读取失败|重新读取设备|internal directory/);
  assert.match(html, /替换设备上的宏/);
});

test('per-button macro slots and explicit physical labels constrain the assignment editor', () => {
  const state = macroFixture();
  state.macros.slots[0].editable = false;
  state.buttonActions.buttons = [
    {
      id: 4,
      label: { zh: '侧键 1', en: 'Side button 1' },
      current: 'macro.binding',
      options: ['macro.binding'],
      macroSlots: [1],
      macro: { slot: 1, mode: 'repeat', repeat: 3 }
    }
  ];
  const html = render(state, { initialTab: 'buttons' });
  assert.match(html, /侧键 1宏/);
  assert.doesNotMatch(html, /侧后键|宏 2|宏 3/);
  const slots = choiceButtons(html, '侧键 1宏');
  assert.equal(slots.length, 1);
  assert.doesNotMatch(slots[0], /disabled=""/);
});

test('Smart Reel renders in Performance using the existing immediate boolean switch', () => {
  const group = {
    id: 'scrollSmartReel',
    label: { zh: '智能滚轮', en: 'Smart Reel' },
    section: 'performance',
    description: {
      zh: '自动切换有段落感和自由滚动模式。',
      en: 'Automatically switch between tactile and free-spin scrolling.'
    },
    fields: [
      { key: 'enabled', label: { zh: '启用', en: 'Enabled' }, kind: 'boolean', current: 1, options: [0, 1] }
    ]
  };
  const html = render({ ...fixture, settingGroups: [group] }, { initialTab: 'performance' });
  assert.match(html, /智能滚轮/);
  assert.match(html, /自动切换有段落感和自由滚动模式/);
  assert.ok(inputs(html).some(input => input.includes('type="checkbox"') && input.includes('checked=""')));
  assert.match(html, /type="checkbox" role="switch" aria-label="启用" checked=""/);
});

test('Incott Motion Sync uses the existing boolean switch with readback and availability', () => {
  for (const current of [false, true]) {
    const state = { ...fixture, motionSync: { current } };
    const toggle = inputs(render(state)).find(input => input.includes('aria-label="启用 Motion Sync"'));
    assert.ok(toggle);
    assert.match(toggle, /type="checkbox" role="switch"/);
    assert.equal(toggle.includes('checked=""'), current);
    const locked = inputs(render(state, { busy: true })).find(input =>
      input.includes('aria-label="启用 Motion Sync"')
    );
    assert.match(locked, /disabled=""/);
  }
  assert.doesNotMatch(render({ ...fixture, motionSync: undefined }), /aria-label="启用 Motion Sync"/);
});
