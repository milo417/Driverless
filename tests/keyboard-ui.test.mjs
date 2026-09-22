import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import test, {after} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({root, configFile:false, appType:'custom', resolve:{alias:{'@':root}}, optimizeDeps:{noDiscovery:true, include:[]}, server:{middlewareMode:true, hmr:false, ws:false}});
after(() => vite.close());
const {KeyboardWorkbench, KeyboardCanvas, KeyboardDraftRecovery, keyboardDraftMatchesReadback, retainKeyboardDraft, removeKeyboardDraft} = await vite.ssrLoadModule('/components/keyboard-workbench.tsx');
const {parseKeyboardLayout, createDemoKeymap, DEMO_KEYBOARD_DEFINITION, KEYCODE_OPTIONS, keycodeLabel} = await vite.ssrLoadModule('/lib/keyboard-layout.ts');
const matrix = {rows:3, cols:4};
const parse = keymap => parseKeyboardLayout({layouts:{keymap}}, matrix);
const render = initialDemo => renderToStaticMarkup(React.createElement(KeyboardWorkbench, {initialDemo}));

test('KLE coordinates identify electrical positions independently of visual order', () => {
  const layout = parse([[{c:'#aaa'}, '2,3', {w:2}, '0,1'], [{x:0.5}, '1,2']]);
  assert.equal(layout.kind, 'physical'); assert.equal(layout.width, 3); assert.equal(layout.height, 2);
  assert.deepEqual(layout.keys.map(({row, col, x, y, w}) => ({row, col, x, y, w})), [
    {row:2, col:3, x:0, y:0, w:1}, {row:0, col:1, x:1, y:0, w:2}, {row:1, col:2, x:0.5, y:1, w:1},
  ]);
});

test('safe spacing and variable key sizes render a complete local 60 percent demo', () => {
  const layout = parseKeyboardLayout(DEMO_KEYBOARD_DEFINITION, DEMO_KEYBOARD_DEFINITION.matrix);
  assert.equal(layout.kind, 'physical'); assert.equal(layout.width, 15); assert.equal(layout.height, 5); assert.equal(layout.keys.length, 61);
  assert.equal(layout.keys.find(key => key.row === 4 && key.col === 3).w, 6.25);
  const maps = createDemoKeymap(); assert.equal(maps.length, 4); assert.equal(maps[0][0][0], 41); assert.equal(maps[1][0][0], 1);
  maps[0][0][0] = 4; assert.equal(createDemoKeymap()[0][0][0], 41);
});

test('unsupported KLE shape and layout options explicitly fall back to matrix', () => {
  for (const rows of [ [[{x2:1}, '0,0']], [['0,0\n\n\n0,0']], [[{w2:1.5}, '0,0']], [[{d:true}, '0,0']], [[{y:Infinity}, '0,0']], [[{w:0}, '0,0']], [[{x:99}, '0,0']]]) {
    const result = parse(rows); assert.equal(result.kind, 'matrix'); assert.equal(result.keys.length, 12); assert.ok(result.reason);
  }
  assert.equal(parseKeyboardLayout({layouts:{labels:['Split backspace'], keymap:[['0,0']]}}, matrix).kind, 'matrix');
  assert.equal(parseKeyboardLayout({layouts:{labels:[], keymap:[['0,0']]}}, matrix).kind, 'physical');
});

test('duplicate matrix aliases, overlapping keys and out-of-range positions fail closed', () => {
  for (const rows of [[['0,0', '0,0']], [['0,0', '00,00']], [['0,0', {x:-1}, '0,1']], [['3,0']], [['0,4']], [['-1,0']], [[{h:3}, '0,0'], ['1,0']]]) assert.equal(parse(rows).kind, 'matrix');
  for (const size of [{rows:0, cols:1}, {rows:2, cols:1.5}, {rows:32, cols:32}]) assert.throws(() => parseKeyboardLayout({}, size));
});

test('no physical layout produces a visibly distinguishable electrical matrix', () => {
  const layout = parseKeyboardLayout({}, matrix); assert.equal(layout.kind, 'matrix'); assert.equal(layout.width, 4); assert.equal(layout.height, 3);
  assert.deepEqual(layout.keys.at(-1), {id:'2,3', row:2, col:3, x:3, y:2, w:1, h:1});
});

test('an Owlab Vento80 coordinate fragment retains the documented backslash matrix position', () => {
  const layout = parseKeyboardLayout({layouts:{keymap:[[{w:1.5}, '2,0', '2,1', '2,2', '2,3', '2,4', '2,5', '2,6', '2,7', '2,8', '2,9', '2,10', '2,11', '2,12', {w:1.5}, '3,12', {x:0.25}, '2,14', '2,15', '2,16']]}}, {rows:6, cols:17});
  assert.equal(layout.kind, 'physical'); assert.equal(layout.keys[13].row, 3); assert.equal(layout.keys[13].col, 12); assert.equal(layout.keys[13].w, 1.5);
});

test('key palette includes only stable basic keycodes and preserves unknown values for display', () => {
  assert.equal(new Set(KEYCODE_OPTIONS.map(key => key.value)).size, KEYCODE_OPTIONS.length);
  assert.ok(KEYCODE_OPTIONS.every(key => key.value <= 231 && key.value >= 0));
  assert.equal(keycodeLabel(4), 'A'); assert.equal(keycodeLabel(224), 'Ctrl'); assert.equal(keycodeLabel(0x7c00), '0x7C00'); assert.equal(keycodeLabel(undefined), '?');
});

test('unconnected panel offers Vial discovery and VIA import without inventing a live keymap', () => {
  const html = render(false);
  assert.match(html, /<h1>键盘<\/h1>/); assert.match(html, /VIA JSON/); assert.match(html, /VIA 9–13/);
  assert.match(html, /连接 Vial/); assert.doesNotMatch(html, /连接 VIA<\/button>/);
  assert.doesNotMatch(html, /kw-board"/); assert.doesNotMatch(html, /kw-change-preview/);
  assert.doesNotMatch(html, /<select|role="combobox"/);
  assert.match(html, /https:\/\/www\.usevia\.app\//);
});

test('demo page renders 61 physical keys, real layer controls and separate local copy', () => {
  const html = render(true);
  assert.equal((html.match(/class="kw-key(?: |")/g) ?? []).length, 61); assert.match(html, /60% 键盘/); assert.match(html, /应用到演示/);
  assert.match(html, /演示改动在刷新页面后清除。/); assert.match(html, /aria-label="选择键盘层"/);
  assert.doesNotMatch(html, /连接并读取/); assert.doesNotMatch(html, /确认保存/); assert.doesNotMatch(html, /固件更新|灯光预设|宏录制/);
});

test('canvas uses matrix coordinates for selection and exposes button accessibility state', () => {
  const layout = parse([['2,3', '0,1']]); const keymap = [[0, 4, 0, 0], [0, 0, 0, 0], [0, 0, 0, 42]];
  const html = renderToStaticMarkup(React.createElement(KeyboardCanvas, {layout, keymap, selected:{row:2, col:3}, onSelect() {}, en:true}));
  assert.match(html, /aria-label="Row 2, column 3, Backspace"/); assert.match(html, /aria-pressed="true"/); assert.match(html, />A<\/span>/);
});

test('saving to hardware is explicit and retains expected-value and readback guards', async () => {
  const source = await readFile(new URL('../components/keyboard-workbench.tsx', import.meta.url), 'utf8');
  assert.match(source, /保存到键盘/);
  assert.doesNotMatch(source, /<Dialog|<Checkbox|setConfirmed/);
  assert.match(source, /setKeycode\(change\.layer, change\.row, change\.col, change\.after, \{confirm:true, expectedKeycode:change\.before\}\)/);
  assert.match(source, /createViaSession\(matches\[0\], via, \{confirmRead:true, hidApi:hid\}\)/);
  assert.match(source, /createVialSession\(matches\[0\], \{confirmRead:true, hidApi:hid\}\)/);
  assert.match(source, /parseKeyboardLayout\(next\.definition, next\.matrix\)/);
  assert.match(source, /state\.keymap\[change\.layer\]\?\.\[change\.row\]\?\.\[change\.col\] !== change\.before/);
  assert.match(source, /if \(demo\) \{[\s\S]+setDemoMap\(next\)/); assert.match(source, /file\.size > 256 \* 1024/);
  assert.doesNotMatch(source, /innerHTML|eval\(|fetch\(/);
});


test('Vial Crkbd renders its physical split layout including the rotated thumb clusters', async () => {
  // vial-kb/vial-qmk dd43959ae5c08d8a28d38a1acf7b04e86b14a344, keyboards/crkbd/keymaps/vial/vial.json.
  const definition = JSON.parse(await readFile(new URL('./fixtures/crkbd-vial.json', import.meta.url), 'utf8'));
  const layout = parseKeyboardLayout(definition, definition.matrix);
  assert.equal(layout.kind, 'physical', layout.reason);
  assert.equal(layout.keys.length, 42);
  assert.deepEqual(layout.keys.filter(key => key.rotation).map(key => key.rotation), [15, 30, -30, -15]);
  assert.equal(layout.keys.find(key => key.id === '3,5').h, 1.5);
  assert.ok(layout.width > 15 && layout.width < 17);
  assert.ok(layout.height > 4 && layout.height < 6);
  const html = renderToStaticMarkup(React.createElement(KeyboardCanvas, {layout, selected:{row:3,col:5}, onSelect() {}}));
  assert.match(html, /transform:rotate\(30deg\);transform-origin:0 0/);
});

test('rotation origins reset both coordinates and the full rotated cap stays within bounds', () => {
  const layout = parse([[{r:90, rx:3, ry:2}, '0,0'], [{rx:5, x:1}, '0,1']]);
  assert.equal(layout.kind, 'physical', layout.reason);
  assert.deepEqual(layout.keys.map(key => [key.x, key.y, key.rotation]), [[1,0,90], [3,1,90]]);
  assert.equal(layout.width, 3); assert.equal(layout.height, 2);
  assert.equal(parse([[{r:Infinity}, '0,0']]).kind, 'matrix');
  assert.equal(parse([['0,0', {r:30}, '0,1']]).kind, 'matrix');
});

test('blank legends are harmless but encoder and variant labels are never exposed as ordinary keys', () => {
  assert.equal(parse([['0,0\n\n']]).kind, 'physical');
  assert.equal(parse([['0,0\n\n\n\ne']]).kind, 'matrix');
  assert.equal(parse([['0,0\n\n\n\n\n\n\n\n1,0']]).kind, 'matrix');
});


test('keyboard hardware and demo panels keep a direct link to the mouse driver', () => {
  for (const demo of [false, true]) {
    const header = render(demo).split('</header>')[0];
    assert.match(header, /<a href="\/mouse"><span class="nav-wide">鼠标<\/span><span class="nav-short">鼠标<\/span><\/a>/);
    assert.equal((header.match(/href="\/mouse"/g) ?? []).length, 1);
  }
});

test('an unfinished edit keeps its exact target as reference with no replay action', () => {
  const draft = {model:'Vial keypad', layer:2, row:3, col:4, target:58};
  const html = renderToStaticMarkup(React.createElement(KeyboardDraftRecovery, {draft, en:false, onDismiss() {throw Error('Rendering cannot mutate the device');}}));
  assert.match(html, /未完成的修改：Vial keypad · 层 2 · 行 3 · 列 4 → <strong>F1<\/strong>/);
  assert.equal((html.match(/<button/g) ?? []).length, 1);
  assert.match(html, />清除<\/button>/);
  assert.doesNotMatch(html, /重试|保存|应用|<input|<dialog/);
  const sameDevice = renderToStaticMarkup(React.createElement(KeyboardDraftRecovery, {draft, currentModel:'Vial keypad', en:true, onDismiss() {}}));
  assert.match(sameDevice, /Unfinished edit: Layer 2 · row 3 · column 4/);
  assert.doesNotMatch(sameDevice, /Vial keypad/);
});


test('palette buttons expose their visible label, keycode name and tooltip', () => {
  const html = render(true);
  assert.match(html, /<button[^>]*title="KC_BSPC"[^>]*><strong>Backspace<\/strong><span>KC_BSPC<\/span>/);
  assert.match(html, /<button[^>]*title="KC_LGUI"[^>]*><strong>Win \/ Cmd<\/strong><span>KC_LGUI<\/span>/);
});


test('refresh retains a pending key only while its model, layer, matrix target and original value survive', () => {
  const draft={model:'Vial keypad',layer:1,row:0,col:1,before:1,target:6};
  const next={model:'Vial keypad',layerCount:2,keymap:[[[4,5]],[[1,1]]]};
  const layout={keys:[{row:0,col:0},{row:0,col:1}]};
  assert.equal(keyboardDraftMatchesReadback(draft,next,layout),true);
  assert.equal(keyboardDraftMatchesReadback(draft,{...next,keymap:[[[8,9]],[[7,1]]]},layout),true,'unrelated keys can refresh');
  for(const changed of [{...next,model:'Other keypad'},{...next,layerCount:1},{...next,keymap:[[[4,5]],[[1,8]]]},{...next,keymap:[[[4,5]],[[1]]]}])assert.equal(keyboardDraftMatchesReadback(draft,changed,layout),false);
  assert.equal(keyboardDraftMatchesReadback(draft,next,{keys:[{row:0,col:0}]}),false);
  assert.equal(keyboardDraftMatchesReadback(draft,next,null),false);
  assert.equal(draft.target,6);assert.equal(draft.before,1);
});

test('demo export lives in the keymap heading without a hardware refresh action', () => {
  const html=render(true);
  const layoutPanel=html.match(/<section class="kw-layout-panel"[\s\S]*?<\/section>/)?.[0];
  assert.ok(layoutPanel);assert.match(layoutPanel,/<div class="kw-section-heading">[\s\S]*>导出键位<\/button>/);
  assert.doesNotMatch(layoutPanel,/重新读取/);
  const editor=html.match(/<section class="kw-editor"[\s\S]*?<\/section>/)?.[0];
  assert.ok(editor);assert.doesNotMatch(editor,/导出键位|重新读取/);
});


test('sequential pending keys retain every target and other saves cannot erase them', () => {
  const first={model:'Vial keypad',sessionId:1,layer:0,row:0,col:0,before:4,target:6};
  const second={...first,col:1,before:5,target:7};
  const third={...first,row:1,before:40,target:8};
  const pending=retainKeyboardDraft(retainKeyboardDraft([],first),second);
  assert.deepEqual(pending,[first,second]);
  assert.deepEqual(removeKeyboardDraft(pending,third),[first,second]);
  assert.deepEqual(removeKeyboardDraft(pending,{...first,layer:1}),[first,second]);
  assert.deepEqual(removeKeyboardDraft(pending,{...first,sessionId:2}),[first,second]);
  assert.deepEqual(removeKeyboardDraft(pending,first),[second]);
  const replacement={...first,target:9};
  assert.deepEqual(retainKeyboardDraft(pending,replacement),[second,replacement]);
  assert.deepEqual(pending,[first,second],'previous retained entries remain immutable');
});

test('compact recovery rows share the list heading and identify an earlier connection', () => {
  const html=renderToStaticMarkup(React.createElement(KeyboardDraftRecovery,{draft:{model:'Vial keypad',sessionId:1,layer:0,row:1,col:2,before:4,target:6},currentModel:'Vial keypad',currentSessionId:2,compact:true,en:false,onDismiss(){}}));
  assert.doesNotMatch(html,/未完成的修改|Vial keypad/);
  assert.match(html,/旧连接/);assert.match(html,/>C<\/strong>/);assert.match(html,/清除/);
});
