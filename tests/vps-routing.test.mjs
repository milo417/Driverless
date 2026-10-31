import assert from 'node:assert/strict';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {JSDOM, VirtualConsole} from 'jsdom';

const root=fileURLToPath(new URL('..',import.meta.url));
const bundle=await build({absWorkingDir:root,bundle:true,write:false,format:'iife',platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"development"'},loader:{'.css':'empty'},stdin:{sourcefile:'vps-routing-check.tsx',resolveDir:root,loader:'tsx',contents:"import React from 'react'; import './vps/entry'; window.routeAct=React.act;"},plugins:[{name:'repo-alias',setup(builder){builder.onResolve({filter:/^@\//},args=>builder.resolve('./'+args.path.slice(2),{resolveDir:root,kind:args.kind}));}}]});

async function render(path) {
  const errors=[];const console=new VirtualConsole();console.on('jsdomError',error=>errors.push(String(error)));
  const dom=new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>',{url:'https://routing.test'+path,runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:console});const w=dom.window;
  Object.assign(w,{TextEncoder,TextDecoder,structuredClone});
  w.MessageChannel=class{port1={onmessage:null};port2={postMessage:()=>w.setTimeout(()=>this.port1.onmessage?.(),0)}};
  w.localStorage.setItem('driverless-language','en');w.scrollTo=()=>{};
  let requests=0;w.fetch=async()=>{requests++;throw Error('Unexpected API request from a documentation or missing page')};
  Object.defineProperty(w.navigator,'hid',{get(){throw Error('Unexpected hardware access from a documentation or missing page')}});
  w.eval(bundle.outputFiles[0].text);await w.routeAct(async()=>{await new Promise(done=>w.setTimeout(done,20))});
  return {w,requests,errors,close:()=>dom.window.close()};
}

for(const path of ['/docs/privacy','/docs/privacy/','/docs/%70rivacy','/d%6fcs/privacy'])test(`VPS renders the actual privacy chapter at ${path}`,async()=>{
  const f=await render(path);try{assert.equal(f.w.document.querySelector('h1')?.textContent,'Privacy');assert.ok(f.w.document.querySelector('.docs-page'));assert.equal(f.w.document.querySelector('.device-workspace'),null);assert.equal(f.requests,0);assert.deepEqual(f.errors,[])}finally{f.close()}
});
for(const path of ['/docs/not-a-real-page','/docs/privacy/extra','/docs%2fprivacy','/unknown-page','/docs/%FF'])test(`VPS missing page does not mount a mouse workspace at ${path}`,async()=>{
  const f=await render(path);try{assert.equal(f.w.document.querySelector('h1')?.textContent,'Page not found');assert.equal(f.w.document.querySelector('.device-workspace'),null);assert.equal(f.w.document.querySelector('.docs-page'),null);assert.equal(f.requests,0);assert.deepEqual(f.errors,[])}finally{f.close()}
});
