import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import test, { after } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { visibleMarkup } from './helpers/visible-markup.mjs';
import { macroFixture } from './helpers/macro-fixture.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({ appType: 'custom', configFile: false, root, optimizeDeps: { noDiscovery: true, include: [] }, resolve: { alias: { '@': root } }, server: { middlewareMode: true, hmr: false, ws: false } });
after(() => vite.close());
const { HardwareControls } = await vite.ssrLoadModule('/components/mouse-controls/hardware-controls.tsx');
const neverWrite = () => { throw new Error('Rendering controls must not write'); };
const renderRaw = (state, props = {}) => renderToStaticMarkup(React.createElement(HardwareControls, { state, connected: true, navigation: 'sidebar', onApply: neverWrite, onApplyCommand: neverWrite, ...props }));
const render = (state, props = {}) => visibleMarkup(renderRaw(state, props));
const inputs = html => html.match(/<(?:input|select)\b[^>]*>/g) || [];
const buttons = html => html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) || [];
const stageButtons = html => buttons(html).filter(button => /aria-label="档位 \d+，[^\"]+ DPI"/.test(button));
const choiceButtons = (html, label) => buttons(html.match(new RegExp(`<div[^>]*role="group"[^>]*aria-label="${label}"[^>]*>[\\s\\S]*?<\\/div>`))?.[0] ?? '');

async function withMountedControls(check) {
  const { JSDOM } = await import('jsdom');
  const dom = new JSDOM('<!doctype html><html><body><main id="controls"></main></body></html>', { url: 'https://controls.invalid/' });
  const globalKeys = ['window', 'document', 'HTMLElement', 'HTMLInputElement', 'Event', 'Node', 'navigator', 'IS_REACT_ACT_ENVIRONMENT'];
  const originals = new Map(globalKeys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  let mounted;
  try {
    for (const key of globalKeys) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: key === 'IS_REACT_ACT_ENVIRONMENT' ? true : dom.window[key] });
    const { createRoot } = await import('react-dom/client');
    const rootNode = dom.window.document.getElementById('controls');
    mounted = createRoot(rootNode);
    await check(rootNode, element => React.act(async () => mounted.render(element)), dom.window);
  } finally {
    if (mounted) await React.act(async () => mounted.unmount());
    for (const [key, descriptor] of originals) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; }
    dom.window.close();
  }
}

const groups = [
  { id: 'debounce', label: { zh: '四段去抖', en: 'Click debounce' }, section: 'buttons', fields: [
    { key: 'pressBefore', label: { zh: '按下前', en: 'Before press' }, kind: 'number', current: 0, min: 0, max: 50, step: 1, unit: 'ms' },
    { key: 'releaseBefore', label: { zh: '释放前', en: 'Before release' }, kind: 'number', current: 1, min: 0, max: 50, step: 1, unit: 'ms' },
    { key: 'pressAfter', label: { zh: '按下后', en: 'After press' }, kind: 'number', current: 2, min: 0, max: 50, step: 1, unit: 'ms' },
    { key: 'releaseAfter', label: { zh: '释放后', en: 'After release' }, kind: 'number', current: 3, min: 0, max: 50, step: 1, unit: 'ms' },
  ] },
  { id: 'competitiveMode', label: { zh: '竞技模式', en: 'Competitive mode' }, section: 'performance', fields: [
    { key: 'enabled', label: { zh: '开启竞技模式', en: 'Enable competitive mode' }, kind: 'boolean', current: 0 },
  ] },
  { id: 'dpiLighting', label: { zh: 'DPI 灯效', en: 'DPI lighting' }, section: 'lighting', fields: [
    { key: 'effect', label: { zh: '效果', en: 'Effect' }, kind: 'number', current: 4, options: [0, 4, 5], optionLabels: { 0: { zh: '关闭', en: 'Off' }, 4: { zh: '静态', en: 'Static' }, 5: { zh: '呼吸', en: 'Breathing' } } },
  ] },
];
const fixture = {
  adapterId: 'fixture', model: 'Fixture mouse', protocolVersion: 'fixture', hardwareVerified: false, writeMode: 'experimental-device',
  dpiTable: { min: 100, max: 26000, step: 100, minStages: 1, maxStages: 7, axes: 'independent' },
  activeDpiStage: { current: 2, options: [1, 2, 3] },
  dpiColors: { colors: [{ r: 255, g: 0, b: 0 }, { r: 0, g: 128, b: 255 }, { r: 0, g: 255, b: 0 }] },
  telemetry: { activeStage: 2, dpiStages: [{ x: 400, y: 500 }, { x: 800, y: 900 }, { x: 1600, y: 1600 }], firmware: 'fixture' },
  settingGroups: groups,
  buttonActions: {
    actions: [
      { id: 'left-click', label: { zh: '左键', en: 'Left click' }, category: 'mouse' },
      { id: 'scroll-up', label: { zh: '向上滚动', en: 'Scroll up' }, category: 'mouse' },
      { id: 'dpi-cycle', label: { zh: '循环 DPI', en: 'Cycle DPI' }, category: 'dpi' },
    ],
    buttons: [{ id: 1, current: 'left-click', options: ['left-click'] }, { id: 4, current: 'dpi-cycle', options: ['left-click', 'scroll-up', 'dpi-cycle'] }],
  },
};

test('native-unit sleep groups replace only their duplicate scalar control', () => {
  const sleep={id:'native-sleep',section:'power',replaces:'sleepTimeout',label:{zh:'原生休眠',en:'Native sleep'},fields:[
    {key:'seconds',kind:'number',label:{zh:'等待时间',en:'Timeout'},current:30,min:1,max:65025,step:1,unit:'s'}]};
  const state={...fixture,telemetry:{sleepTimeoutSeconds:30,batteryPercent:45},settingGroups:[sleep]};
  const html=render(state,{initialTab:'power'});
  assert.match(html,/原生休眠/);assert.match(html,/45%/);assert.doesNotMatch(html,/自动休眠/);
  assert.equal(inputs(html).filter(input=>/type="number"/.test(input)).length,1);
  assert.match(render({...state,settingGroups:[]},{initialTab:'power'}),/自动休眠/);
});
test('independent DPI and polling read failures remain visible without inventing controls', () => {
  const html=render({adapterId:'incott-gseries-config',model:'Synthetic Incott',protocolVersion:'fixture',hardwareVerified:false,writeMode:'experimental-device',
    featureIssues:[{feature:'dpi',message:'DPI readback unavailable'},{feature:'polling-rate',message:'Rate readback unavailable'}]});
  assert.match(html,/tab-performance/);assert.match(html,/DPI读取失败/);assert.match(html,/回报率读取失败/);
  assert.equal(inputs(html).length,0);
});
test('a profile read failure is shown under configuration and never enables a write', () => {
  const html=render({...fixture,writeMode:'read-only',featureIssues:[{feature:'profile',message:'Profile readback unavailable'}]},{initialTab:'config'});
  assert.match(html,/当前配置读取失败/);assert.doesNotMatch(html,/<button[^>]*(?<!disabled)>应用/);
});
test('capability navigation shows implemented sections and falls back from missing tabs', () => {
  const html = render(fixture);
  assert.match(html, /data-navigation="sidebar"/);
  assert.match(html, /aria-orientation="vertical"/);
  assert.equal((html.match(/role="tab"/g) || []).length, 4);
  for (const name of ['performance', 'buttons', 'lighting', 'config']) assert.match(html, new RegExp(`tab-${name}`));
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
    const selected = render({ ...fixture, activeDpiStage: { ...fixture.activeDpiStage, current: index + 1 }, telemetry: { ...fixture.telemetry, activeStage: index + 1 } });
    const fields = inputs(selected).filter(input => input.includes('type="number"'));
    assert.equal(fields.length, 2);
    assert.match(fields[0], new RegExp(`aria-label="档位 ${index + 1} X"[^>]*value="${row.x}"`));
    assert.match(fields[1], new RegExp(`aria-label="档位 ${index + 1} Y"[^>]*value="${row.y}"`));
  }
  assert.match(html, /同步 X \/ Y/);
  assert.match(html, /添加档位/);
  assert.match(html, /删除档位 3/);
  assert.doesNotMatch(html, /删除档位 1|删除档位 2/);
  assert.match(html, />保存<\/button>/);
  assert.match(html, /开启竞技模式/);
  const lastActive = render({ ...fixture, activeDpiStage: { current: 3, options: [1, 2, 3] }, telemetry: { ...fixture.telemetry, activeStage: 3 } });
  assert.match(lastActive, /<button[^>]*disabled=""[^>]*aria-label="删除档位 3"/);
});

test('multi-field settings render raw zero and exact independent debounce fields', () => {
  const html = render(fixture, { initialTab: 'buttons' });
  for (const label of ['按下前', '释放前', '按下后', '释放后']) assert.match(html, new RegExp(`aria-label="${label}"`));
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
  const state = { ...fixture, buttonActions: {
    actions: [
      { id: 'mouse.multi', label: { zh: '连击', en: 'Multiple clicks' }, category: 'mouse' },
      { id: 'dpi.lock', label: { zh: 'DPI 锁定', en: 'DPI lock' }, category: 'dpi' },
    ],
    parameters: [
      { actionId: 'mouse.multi', fields: [
        { key: 'count', label: { zh: '次数', en: 'Count' }, kind: 'number', min: 1, max: 255, step: 1 },
        { key: 'interval', label: { zh: '间隔', en: 'Interval' }, kind: 'number', min: 1, max: 1000, step: 1, unit: 'ms' },
      ] },
      { actionId: 'dpi.lock', fields: [{ key: 'dpi', label: { zh: 'DPI', en: 'DPI' }, kind: 'number', min: 50, max: 26000, step: 50 }] },
    ],
    buttons: [
      { id: 4, current: 'mouse.multi', options: ['mouse.multi', 'dpi.lock'], parameters: { count: 3, interval: 120 } },
      { id: 5, current: 'dpi.lock', options: ['dpi.lock'], parameters: { dpi: 650 } },
    ],
  } };
  const html = render(state, { initialTab: 'buttons' });
  assert.match(html, /aria-label="侧后键 次数"[^>]*min="1" max="255" step="1" value="3"/);
  assert.match(html, /aria-label="侧后键 间隔"[^>]*min="1" max="1000" step="1" value="120"/);
  assert.match(html, /aria-label="侧前键 DPI"[^>]*min="50" max="26000" step="50" value="650"/);
  const missing = { ...state, buttonActions: { ...state.buttonActions, buttons: [{ ...state.buttonActions.buttons[1], parameters: undefined }] } };
  const empty = inputs(render(missing, { initialTab: 'buttons' })).find(input => input.includes('aria-label="侧前键 DPI"'));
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
    for (const [state, extra] of [[fixture, { busy: true }], [{ ...fixture, writeMode: 'read-only' }, {}]]) {
      const html = render(state, { initialTab, ...extra });
      assert.ok(inputs(html).every(input => input.includes('disabled=""')));
      const actions = buttons(html).filter(button => !button.includes('role="tab"') && !stageButtons(html).includes(button));
      assert.ok(actions.every(button => button.includes('disabled=""')));
      if (extra.busy) assert.ok(stageButtons(html).every(button => button.includes('disabled=""')));
    }
    const disconnected = render(fixture, { initialTab, connected: false });
    assert.equal(inputs(disconnected).length, 0);
    assert.doesNotMatch(disconnected, /400|500|800|900|1600|#0080ff|四段去抖/);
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
  const group = {id:'dpiAxes',section:'performance',label:{zh:'独立 X/Y',en:'Independent X/Y'},description:{zh:'先同步所有档位并应用，再关闭独立轴。',en:'Link and apply all stages before disabling independent axes.'},fields:[{key:'independent',label:{zh:'启用独立轴',en:'Enable independent axes'},kind:'boolean',current:1,options:[1]}]};
  const html = render({...fixture,settingGroups:[group]});
  assert.match(html,/先同步所有档位并应用，再关闭独立轴/);
  assert.equal(inputs(html).filter(input=>input.includes('type="checkbox"')&&input.includes('disabled=""')).length,1);
  group.fields[0].options=[0,1];
  assert.equal(inputs(render({...fixture,settingGroups:[group]})).filter(input=>input.includes('type="checkbox"')&&input.includes('disabled=""')).length,0);
});


test('keyboard controls show the readback combination and only advertised keys and modifiers', () => {
  const state = { ...fixture, buttonActions: {
    actions: [...fixture.buttonActions.actions, { id: 'keyboard.combo', label: { zh: '键盘组合', en: 'Keyboard shortcut' }, category: 'keyboard' }],
    keyboard: { actionId: 'keyboard.combo', modifierMask: 15, usages: [{ usage: 4, label: { zh: 'A', en: 'A' } }, { usage: 6, label: { zh: 'C', en: 'C' } }] },
    buttons: [fixture.buttonActions.buttons[0], { id: 4, current: 'keyboard.combo', options: ['left-click', 'keyboard.combo'], keyboard: { usage: 6, modifiers: 5 } }],
  } };
  const html = render(state, { initialTab: 'buttons' });
  assert.match(html, /侧后键键盘按键/);
  assert.match(html, /<option value="6" selected="">C<\/option>/);
  assert.match(html, /aria-label="侧后键 左 Ctrl" checked=""/);
  assert.match(html, /aria-label="侧后键 左 Alt" checked=""/);
  assert.doesNotMatch(html, /右 Ctrl|Right Ctrl|输入原始|usage|opcode/);
  assert.equal(inputs(html).filter(input => input.includes('type="checkbox"')).length, 4);
  const locked = render(state, { initialTab: 'buttons', busy: true });
  assert.match(locked, /<fieldset class="hc-keyboard-modifiers" disabled=""/);
  assert.ok(inputs(locked).filter(input => input.startsWith('<select')).every(input => input.includes('disabled=""')));
});


test('a setting group color edits its exact RGB fields while retaining other group fields', () => {
  const rgb = { id: 'receiverColor', label: { zh: '接收器灯光', en: 'Receiver lighting' }, section: 'lighting', color: { r: 'red', g: 'green', b: 'blue' }, fields: [
    ...['red', 'green', 'blue'].map((key, index) => ({ key, label: { zh: key, en: key }, kind: 'number', min: 0, max: 255, step: 1, current: [0, 17, 255][index] })),
    { key: 'mode', label: { zh: '模式', en: 'Mode' }, kind: 'number', current: 2, options: [0, 2] },
  ] };
  const state = { ...fixture, dpiColors: undefined, settingGroups: [rgb] };
  const html = render(state, { initialTab: 'lighting' });
  assert.equal(inputs(html).filter(input => input.includes('type="color"')).length, 1);
  assert.equal(inputs(html).filter(input => input.includes('type="number"')).length, 0);
  assert.match(html, /aria-label="接收器灯光色值"[^>]*value="#0011ff"/);
  assert.match(choiceButtons(html, '模式')[1], /aria-pressed="true"[^>]*>2<\/button>/);
  const invalidHint = render({ ...state, settingGroups: [{ ...rgb, color: { r: 'red', g: 'red', b: 'blue' } }] }, { initialTab: 'lighting' });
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
    const locked = render(props.busy ? state : { ...state, writeMode: 'read-only' }, { ...props, initialTab: 'macros' });
    assert.ok(inputs(locked).filter(input => input.includes('type="number"')).every(input => input.includes('disabled=""')));
    assert.ok((locked.match(/<button\b[^>]*>/g) || []).filter(button => !button.includes('role="tab"') && !button.includes('title="宏')).every(button => button.includes('disabled=""')));
  }
});

test('a finite modifier list is rendered as an exact choice instead of unrestricted checkboxes', () => {
  const state = { ...fixture, buttonActions: {
    actions: [{ id: 'keyboard.combo', label: { zh: '键盘组合', en: 'Keyboard shortcut' }, category: 'keyboard' }],
    keyboard: { actionId: 'keyboard.combo', modifierMask: 15, modifierOptions: [0, 1, 2, 4, 8], usages: [{ usage: 4, label: { zh: 'A', en: 'A' } }] },
    buttons: [{ id: 4, current: 'keyboard.combo', options: ['keyboard.combo'], keyboard: { usage: 4, modifiers: 1 } }],
  } };
  const html = render(state, { initialTab: 'buttons' });
  assert.match(html, /侧后键修饰键/);
  assert.match(html, /<option value="1" selected="">左 Ctrl<\/option>/);
  assert.match(html, /<option value="0">无<\/option>/);
  assert.doesNotMatch(html, /hc-keyboard-modifiers|type="checkbox"|右 Ctrl/);
});

test('known failed feature reads keep their navigation without inventing editable values', () => {
  const state = { ...fixture, buttonActions: undefined, settingGroups: [], dpiColors: undefined,
    featureIssues: ['buttons', 'macros', 'power'].map(feature => ({ feature, message: 'Private protocol status 0xA3' })),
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
  const state=macroFixture();state.featureIssues=[{feature:'macros',kind:'limitation',message:'internal directory offset conflict',label:{zh:'宏内容可编辑，暂不支持更改宏绑定。',en:'Macro contents can be edited; binding changes are not yet available.'}}];
  const html=render(state,{initialTab:'macros'});
  assert.match(html,/宏内容可编辑，暂不支持更改宏绑定/);
  assert.doesNotMatch(html,/部分设置读取失败|重新读取设备|internal directory/);
  assert.match(html,/替换设备上的宏/);
});

test('per-button macro slots and explicit physical labels constrain the assignment editor', () => {
  const state = macroFixture();
  state.macros.slots[0].editable = false;
  state.buttonActions.buttons = [{ id: 4, label: { zh: '侧键 1', en: 'Side button 1' }, current: 'macro.binding',
    options: ['macro.binding'], macroSlots: [1], macro: { slot: 1, mode: 'repeat', repeat: 3 } }];
  const html = render(state, { initialTab: 'buttons' });
  assert.match(html, /侧键 1宏/);
  assert.doesNotMatch(html, /侧后键|宏 2|宏 3/);
  const slots = choiceButtons(html, '侧键 1宏');
  assert.equal(slots.length, 1);
  assert.doesNotMatch(slots[0], /disabled=""/);
});


test('nonuniform whole-table DPI drafts accept explicit values without native browser step mismatch', async () => {
  const { createDpiDraftStore, dpiTableSource } = await vite.ssrLoadModule('/lib/protocols/dpi-drafts.ts');
  const values = [100, 110, 400, 500, 800, 900, 1600, 10000, 10050, 30000, 30100, 42000];
  const state = { ...fixture, dpiTable: { ...fixture.dpiTable, max: 42000, values } };
  const source = dpiTableSource(state, 'nonuniform', { stage: 2, axis: 'x' });
  for (const [raw, accepted] of [['110', true], ['10050', true], ['30100', true], ['10010', false], ['30050', false], ['111', false], ['', false]]) {
    const store = createDpiDraftStore(); store.dispatch({ type: 'edit', source, raw });
    const html = render(state, { dpiDraftStore: store, dpiSessionId: 'nonuniform' });
    const x = inputs(html).find(input => input.includes('aria-label="档位 2 X"'));
    assert.match(x, /step="1"/); assert.match(x, new RegExp(`value="${raw}"`));
    const save = buttons(html).find(button => button.includes('保存全部'));
    assert.equal(x.includes('aria-invalid="true"'), !accepted);
    assert.equal(save.includes('disabled=""'), !accepted);
    assert.equal(inputs(html).filter(input => input.includes('type="number"')).length, 2, 'The explicit list stays a compact numeric editor');
  }
  const uniform = inputs(render(fixture)).find(input => input.includes('aria-label="档位 2 X"'));
  assert.match(uniform, /step="100"/);
  for (const props of [{ busy: true }, { readbackStale: true }]) {
    const html = render(state, props);
    assert.ok(inputs(html).every(input => input.includes('disabled=""')));
  }
});

test('changed explicit DPI values retain a draft for review and block the old submission', async () => {
  const { createDpiDraftStore, dpiTableSource } = await vite.ssrLoadModule('/lib/protocols/dpi-drafts.ts');
  const values = [100, 110, 400, 500, 800, 900, 1600, 10050];
  const state = { ...fixture, dpiTable: { ...fixture.dpiTable, values } };
  const store = createDpiDraftStore(), source = dpiTableSource(state, 'capability-change', { stage: 2, axis: 'x' });
  store.dispatch({ type: 'edit', source, raw: '110' });
  const props = { dpiDraftStore: store, dpiSessionId: 'capability-change' };
  assert.doesNotMatch(buttons(render(state, props)).find(button => button.includes('保存全部')), /disabled=""/);
  // Keep the draft value allowed: a changed capability still requires deliberate review.
  const changed = { ...state, dpiTable: { ...state.dpiTable, values: [...values, 10100] } };
  const html = render(changed, props), field = inputs(html).find(input => input.includes('aria-label="档位 2 X"'));
  assert.match(field, /value="110"/); assert.match(field, /aria-invalid="true"/);
  assert.match(html, /设备值或编辑规则已改变，草稿仍保留/);
  assert.match(buttons(html).find(button => button.includes('保存全部')), /disabled=""/);
  const missingCurrent = { ...state, dpiTable: { ...state.dpiTable, values: values.filter(value => value !== 900) } };
  assert.match(buttons(render(missingCurrent, props)).find(button => button.includes('保存全部')), /disabled=""/);
});

test('malformed explicit DPI metadata marks edited fields invalid and prevents saving', async () => {
  const { createDpiDraftStore, dpiTableSource } = await vite.ssrLoadModule('/lib/protocols/dpi-drafts.ts');
  for (const values of [[], null, [400, 500, 800, 900, 1600, 1600], [500, 400, 800, 900, 1600], [400, 500, 800, 900, 1600, NaN]]) {
    const state = { ...fixture, dpiTable: { ...fixture.dpiTable, values } };
    const store = createDpiDraftStore(), source = dpiTableSource(state, 'bad-values', { stage: 2, axis: 'x' });
    store.dispatch({ type: 'edit', source, raw: '400' });
    const html = render(state, { dpiDraftStore: store, dpiSessionId: 'bad-values' });
    assert.match(inputs(html).find(input => input.includes('aria-label="档位 2 X"')), /aria-invalid="true"/);
    assert.match(buttons(html).find(button => button.includes('保存全部')), /disabled=""/);
  }
});

test('fixed linked tables without active telemetry select stored rows without an Active badge', async () => {
  const { createDpiDraftStore, dpiTableSource } = await vite.ssrLoadModule('/lib/protocols/dpi-drafts.ts');
  const state = { ...fixture, activeDpiStage: undefined, dpiColors: undefined, settingGroups: [],
    dpiTable: { min: 100, max: 16000, step: 100, minStages: 4, maxStages: 4, axes: 'linked' },
    telemetry: { dpiStages: [400, 800, 1600, 3200].map(x => ({ x, y: x })) } };
  const store = createDpiDraftStore();
  for (const axis of ['x', 'y']) store.dispatch({ type: 'edit', source: dpiTableSource(state, 'fixed-unknown-active', { stage: 1, axis }), raw: '1200' });
  const html = render(state, { dpiDraftStore: store, dpiSessionId: 'fixed-unknown-active' });
  const rows = stageButtons(html); assert.equal(rows.length, 4);
  assert.match(rows[0], /aria-pressed="true"/); assert.ok(rows.every(row => !/当前|Active/.test(row)));
  assert.equal(inputs(html).filter(input => input.includes('type="number"')).length, 1);
  assert.match(inputs(html).find(input => input.includes('type="number"')), /aria-label="档位 1 X"[^>]*value="1200"/);
  assert.doesNotMatch(buttons(html).find(button => button.includes('保存全部')), /disabled=""/);
  assert.match(buttons(html).find(button => button.includes('添加档位')), /disabled=""/);
  assert.doesNotMatch(html, /删除档位|删除末档/);
});

test('mounted fixed-table editor saves a selected stored stage without inventing active DPI', async () => {
  await withMountedControls(async (rootNode, mount, window) => {
    const { DpiTableControl } = await vite.ssrLoadModule('/components/mouse-controls/hardware-settings.tsx');
    const state = { adapterId: 'asus-wired-config', model: 'Synthetic ASUS Keris', protocolVersion: 'fixture', hardwareVerified: false, writeMode: 'experimental-device',
      dpiTable: { min: 100, max: 16000, step: 100, minStages: 4, maxStages: 4, axes: 'linked' },
      telemetry: { dpiStages: [400, 800, 1600, 3200].map(x => ({ x, y: x })) } };
    const commands = [], selections = [];
    const props = { state, enabled: true, onApply: async command => {
      commands.push(structuredClone(command)); return { ...state, telemetry: { dpiStages: structuredClone(command.stages) } };
    }, onApplyValue: (...args) => selections.push(args) };
    await mount(React.createElement(DpiTableControl, props));
    const stage = rootNode.querySelector('[data-stage="3"]');
    await React.act(async () => stage.click());
    assert.equal(stage.getAttribute('aria-pressed'), 'true'); assert.equal(selections.length, 0);
    assert.ok([...rootNode.querySelectorAll('.mc-stage-state')].every(item => !/当前|Active/.test(item.textContent)));
    const input = rootNode.querySelector('input[aria-label="档位 3 X"]'); assert.ok(input); assert.equal(input.value, '1600'); assert.equal(input.disabled, false);
    await React.act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, '2400');
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    const save = [...rootNode.querySelectorAll('button')].find(item => /保存全部|Save all/.test(item.textContent));
    assert.equal(save.disabled, false); assert.equal(commands.length, 0);
    await React.act(async () => save.click());
    assert.deepEqual(commands, [{ kind: 'dpiTable', stages: [400, 800, 2400, 3200].map(x => ({ x, y: x })) }]);
    assert.equal(selections.length, 0); assert.equal(save.disabled, true);
    assert.ok([...rootNode.querySelectorAll('.mc-stage-state')].every(item => !/当前|Active/.test(item.textContent)));
  });
});

test('selecting a stored stage inspects it and activation is a separate gated action in both editors', async () => {
  await withMountedControls(async (rootNode, mount) => {
    const activateButton = () => [...rootNode.querySelectorAll('button')].find(button => button.textContent.includes('激活档位'));
    const stageTile = stage => rootNode.querySelector(`[data-stage="${stage}"]`);
    const click = button => React.act(async () => button.click());

    for (const [kind, state] of [
      ['table', fixture],
      ['scalar', { ...fixture, dpiTable: undefined, dpi: { current: 800, min: 100, max: 26000, step: 100, editableStages: [1, 2, 3] } }],
    ]) {
      const writes = [];
      const show = (next = state, extra = {}) => mount(React.createElement(HardwareControls, {
        key: kind, state: next, connected: true, onApply: (...args) => writes.push(args), onApplyCommand: neverWrite, ...extra,
      }));

      await show();
      assert.equal(activateButton(), undefined);
      await click(stageTile(3));
      assert.equal(stageTile(3).getAttribute('aria-pressed'), 'true');
      assert.equal(stageTile(2).querySelector('.mc-stage-state').textContent, '当前');
      assert.equal(rootNode.querySelector('.mc-dpi-editor input[type="number"]').value, '1600');
      assert.deepEqual(writes, []);
      assert.equal(activateButton()?.textContent.trim(), '激活档位 3');

      await show(state, { busy: true });
      assert.equal(activateButton()?.disabled, true);
      await click(activateButton());
      assert.deepEqual(writes, []);
      await show();
      await click(activateButton());
      assert.deepEqual(writes, [['activeDpiStage', 3]]);
      assert.equal(stageTile(2).querySelector('.mc-stage-state').textContent, '当前');

      await show({ ...state, writeMode: 'read-only' });
      assert.equal(activateButton(), undefined);
      await show({ ...state, activeDpiStage: undefined, telemetry: { ...state.telemetry, activeStage: undefined } });
      assert.equal(activateButton(), undefined);
      await show({ ...state, activeDpiStage: { current: 2, options: [1, 2] } });
      assert.equal(activateButton(), undefined);

      if (kind === 'table') {
        await show({ ...state, activeDpiStage: { current: 2, options: [1, 2, 3, 4] } });
        await click([...rootNode.querySelectorAll('button')].find(button => button.textContent.includes('添加档位')));
        assert.equal(stageTile(4).getAttribute('aria-pressed'), 'true');
        assert.equal(activateButton(), undefined);
      }
      assert.deepEqual(writes, [['activeDpiStage', 3]]);
    }
  });
});


test('adapter modifier category labels preserve exact bits in both editor forms', () => {
  const modifierLabels = { 1: { zh: 'Ctrl', en: 'Ctrl' }, 2: { zh: 'Shift', en: 'Shift' }, 4: { zh: 'Alt', en: 'Alt' }, 8: { zh: 'Win / ⌘', en: 'Win / ⌘' } };
  const state = { ...fixture, buttonActions: {
    actions: [{ id: 'keyboard.combo', label: { zh: '键盘组合', en: 'Keyboard shortcut' }, category: 'keyboard' }],
    keyboard: { actionId: 'keyboard.combo', modifierMask: 15, modifierLabels, usages: [{ usage: 4, label: { zh: 'A', en: 'A' } }] },
    buttons: [{ id: 4, current: 'keyboard.combo', options: ['keyboard.combo'], keyboard: { usage: 4, modifiers: 3 } }],
  } };
  const html = render(state, { initialTab: 'buttons' });
  assert.match(html, /aria-label="侧后键 Ctrl" checked=""/);
  assert.match(html, /aria-label="侧后键 Shift" checked=""/);
  assert.equal(inputs(html).filter(input => input.includes('type="checkbox"')).length, 4);
  assert.doesNotMatch(html, /左 Ctrl|左 Shift|右 Ctrl|Left Ctrl|Right Ctrl/);
  const finite = render({ ...state, buttonActions: { ...state.buttonActions, keyboard: { ...state.buttonActions.keyboard, modifierOptions: [0, 1, 3] } } }, { initialTab: 'buttons' });
  assert.match(finite, /<option value="3" selected="">Ctrl \+ Shift<\/option>/);
  assert.doesNotMatch(finite, /type="checkbox"|左 Ctrl|左 Shift/);
});

test('a preserved keyboard assignment cannot edit its binding when only repair is allowed', () => {
  const state = { ...fixture, buttonActions: {
    actions: [{ id: 'keyboard.combo', label: { zh: '键盘组合', en: 'Keyboard shortcut' }, category: 'keyboard' }, { id: 'left-click', label: { zh: '左键', en: 'Left click' }, category: 'mouse' }],
    keyboard: { actionId: 'keyboard.combo', modifierMask: 15, usages: [{ usage: 4, label: { zh: 'A', en: 'A' } }] },
    buttons: [{ id: 4, current: 'keyboard.combo', options: ['left-click'], keyboard: { usage: 4, modifiers: 1 } }],
  } };
  const html = render(state, { initialTab: 'buttons' });
  assert.match(html, /aria-label="侧后键键盘按键"[^>]*disabled=""/);
  assert.match(html, /<fieldset class="hc-keyboard-modifiers" disabled=""/);
  const action = inputs(html).find(input => input.startsWith('<select') && !input.includes('键盘按键'));
  assert.ok(action);
  assert.doesNotMatch(action, /disabled/);
  assert.match(html, /<option value="left-click">左键<\/option>/);
  const finite = render({ ...state, buttonActions: { ...state.buttonActions, keyboard: { ...state.buttonActions.keyboard, modifierOptions: [0, 1] } } }, { initialTab: 'buttons' });
  assert.match(finite, /aria-label="侧后键修饰键"[^>]*disabled=""/);
});
