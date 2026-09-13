import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {fileURLToPath} from 'node:url';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
import {macroFixture} from './helpers/macro-fixture.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({root, configFile:false, appType:'custom', resolve:{alias:{'@':root}}, optimizeDeps:{noDiscovery:true, include:[]}, server:{middlewareMode:true, hmr:false, ws:false}});
after(() => vite.close());
const {HardwareMacrosControl} = await vite.ssrLoadModule('/components/mouse-controls/hardware-macros.tsx');
const render = (state = macroFixture(), props = {}) => renderToStaticMarkup(React.createElement(HardwareMacrosControl, {state, enabled:true, cache:new Map(), onApply() {throw Error('Rendering must not write');}, ...props}));
const list = html => html.split('class="hc-macro-slots"')[1].split('</div>')[0];
const editor = html => html.split('class="hc-macro-content"')[1];

test('macro slots are direct choices and only the active editor is mounted', () => {
  const html = render();
  assert.equal((list(html).match(/<button/g) ?? []).length, 3);
  assert.match(list(html), /aria-pressed="true"[^>]*>宏 1<\/button>/);
  assert.match(list(html), /宏 2 · 空/); assert.match(list(html), /宏 3 · 内容不可编辑/);
  assert.doesNotMatch(list(html), /<select/);
  assert.equal((html.match(/data-macro-slot=/g) ?? []).length, 1);
  assert.match(html, /data-macro-slot="1"/); assert.doesNotMatch(html, /<h3|<div hidden=/);
  assert.match(html, /6 个事件/); assert.match(html, /12 \/ 4090 B/);
});

test('small action choices are buttons while long key and modifier dictionaries remain selectable', () => {
  const html = render();
  assert.match(html, /aria-label="事件 1 · 动作"[^>]*><button[^>]*aria-pressed="true"[^>]*>按下<\/button>/);
  assert.match(html, /aria-label="事件 6 · 滚轮"/);
  assert.equal((editor(html).match(/<select/g) ?? []).length, 4);
  assert.match(html, /aria-label="事件 2 · 等待"[^>]*value="100"/);
});

test('read-only and busy states preserve slot browsing but disable all event changes', () => {
  for (const props of [{enabled:false}, {state:{...macroFixture(), writeMode:'read-only'}}]) {
    const {state = macroFixture(), ...options} = props;
    const html = render(state, options);
    assert.doesNotMatch(list(html), /disabled=/);
    assert.ok((editor(html).match(/<button\b[^>]*>/g) ?? []).every(button => button.includes('disabled=""')));
    assert.ok((editor(html).match(/<(?:input|select)\b[^>]*>/g) ?? []).every(input => input.includes('disabled=""')));
  }
});

test('empty and opaque slots are distinct and retained drafts remain downloadable', () => {
  const state = macroFixture(); state.macros.slots.reverse();
  const cache = new Map([[3, {baseline:[], events:[{type:'delay', milliseconds:100}]}]]);
  const html = render(state, {cache});
  assert.match(html, /data-macro-slot="3"/); assert.match(html, /此宏的内容暂时无法编辑/);
  assert.match(html, /data-retained-macro-drafts="true"/); assert.match(html, /下载宏草稿 JSON/);
  assert.doesNotMatch(html, /<input|<select/);
  const empty = macroFixture(); empty.macros.slots = [empty.macros.slots[1]];
  const emptyHtml = render(empty);
  assert.match(emptyHtml, /aria-label="添加按键"/); assert.match(emptyHtml, /aria-label="添加等待"/);
  assert.doesNotMatch(emptyHtml, /删除宏<\/button>/);
});

test('large stores expose slot search without rendering every stored event editor', () => {
  const state = macroFixture();
  state.macros.slots = Array.from({length:128}, (_, i) => ({id:i + 1, byteLength:2, editable:true, events:[{type:'delay', milliseconds:100}]}));
  const html = render(state);
  assert.match(html, /aria-label="搜索宏编号"/);
  assert.equal((html.match(/data-macro-slot=/g) ?? []).length, 1);
  assert.equal((html.match(/class="hc-macro-index"/g) ?? []).length, 1);
});

test('long event sequences retain pagination and only render the current page', () => {
  const state = macroFixture(); state.macros.slots[0].events = Array.from({length:100}, () => ({type:'delay', milliseconds:100})); state.macros.slots[0].byteLength = 200;
  const html = render(state);
  assert.equal((html.match(/class="hc-macro-index"/g) ?? []).length, 40);
  assert.match(html, /aria-label="宏事件分页"/); assert.match(html, /<span>1 \/ 3<\/span>/);
});

for(const kind of ['eeprom16','ninjutso'])test(`${kind} keeps embedded timing in the matching action row`,()=>{
  const state=macroFixture(),delay={type:'delay',milliseconds:100},press={type:'key',usage:4,pressed:true},release={type:'key',usage:4,pressed:false};
  state.macros.storageLayout=kind==='eeprom16'?{kind,wheel:'none',minDelayMs:0}:{kind};
  state.macros.slots[0].events=kind==='eeprom16'?[press,delay,release,delay]:[delay,press,delay,release];
  const html=render(state);
  assert.equal((html.match(/class="hc-macro-index"/g)??[]).length,2);
  assert.match(html,new RegExp(`aria-label="事件 1 ${kind==='eeprom16'?'后':'前'}等待"`));
  assert.doesNotMatch(html,/aria-label="添加等待"/);
  if(kind==='eeprom16')assert.doesNotMatch(html,/aria-label="添加滚轮"/);
});
