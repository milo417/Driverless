import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
const root=fileURLToPath(new URL('..',import.meta.url));
const vite=await createServer({root,configFile:false,appType:'custom',resolve:{alias:{'@':root}},optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false}});
after(()=>vite.close());
const {ReadOnlyTelemetry}=await vite.ssrLoadModule('/components/hardware-session.tsx');
const {I18nProvider}=await vite.ssrLoadModule('/lib/i18n.tsx');
const render=telemetry=>renderToStaticMarkup(React.createElement(I18nProvider,null,React.createElement(ReadOnlyTelemetry,{telemetry})));
test('X-only HTM readback displays its observed value without inventing Y',()=>{
  const html=render({dpiX:800,activeProfile:2,pollingRateHz:1000});
  assert.match(html,/<dt>DPI X<\/dt><dd>800<\/dd>/);assert.doesNotMatch(html,/DPI X \/ Y|undefined|NaN/);assert.match(html,/1000 Hz/);assert.doesNotMatch(html,/<button|<input|<select/);
});
test('independent axes keep the existing readback table and unknown DPI remains absent',()=>{
  const html=render({dpiX:800,dpiY:1600,dpiStages:[{x:100,y:200},{x:800,y:1600}],activeStage:2});
  assert.match(html,/DPI X \/ Y/);assert.match(html,/800 \/ 1600/);assert.match(html,/<table>/);assert.doesNotMatch(render({activeProfile:2,pollingRateHz:500}),/DPI X/);
});
