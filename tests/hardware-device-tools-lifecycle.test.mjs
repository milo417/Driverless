import assert from 'node:assert/strict';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {JSDOM,VirtualConsole} from 'jsdom';
import {webcrypto} from 'node:crypto';

const root=fileURLToPath(new URL('..',import.meta.url));
// Real DevicePanel/HardwareSession/HardwareControls/DeviceResearch. Only the HID
// and external API boundary is synthetic; no devices or network are accessed.
const bundle=await build({absWorkingDir:root,bundle:true,write:false,format:'iife',platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"development"'},loader:{'.css':'empty'},stdin:{sourcefile:'device-tools-lifecycle.tsx',resolveDir:root,loader:'tsx',contents:`
 import React from 'react';import {createRoot} from 'react-dom/client';import {DevicePanel} from './components/device-panel';import {I18nProvider} from './lib/i18n';
 const root=createRoot(document.getElementById('root'));
 window.audit={act:React.act,render:()=>root.render(<I18nProvider><DevicePanel active={true} onSubmitted={()=>{throw Error('Unexpected submission')}} onNavigate={()=>{}}/></I18nProvider>),unmount:()=>root.unmount()};
`},plugins:[{name:'device-tools-boundary',setup(b){
 if(process.env.DEVICE_TOOLS_BASELINE)b.onLoad({filter:/\/components\/mouse-controls\/hardware-controls\.tsx$/},async()=>({resolveDir:root+'/components/mouse-controls',loader:'tsx',contents:await readFile(process.env.DEVICE_TOOLS_BASELINE,'utf8')}));
 b.onResolve({filter:/^@\/lib\/(?:hid(?:-client)?|api-client|download-json)$/},()=>({path:'hid',namespace:'tools-test'}));
 b.onLoad({filter:/.*/,namespace:'tools-test'},()=>({resolveDir:root,contents:`
 export const getHid=()=>window.bridge.hid;export const snapshotDevice=device=>window.bridge.snapshot(device);
 export const matchRuntimeAdapter=device=>({adapterId:'fixture',model:device.productName,connection:'wired',writeMode:'read-only',evidence:[]});
 export const prepareMouseChooserSelection=devices=>devices;export const loadMouseSessionFactory=async(device,options)=>(selected)=>createMouseSession(selected,options);
      export const createMouseSession=device=>window.bridge.create(device);
 export const api=()=>{throw Error('Unexpected external upload')};export const downloadJson=()=>{};
 `}));
 b.onResolve({filter:/^@\//},args=>b.resolve('./'+args.path.slice(2),{resolveDir:root,kind:args.kind}));
}}]});
function deferred(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no});return{promise,resolve,reject}}
function state(device,target){return{adapterId:'fixture',model:device.productName,protocolVersion:'fixture',hardwareVerified:false,writeMode:target?'experimental-device':'read-only',...(target?{settingsTarget:target,pollingRate:{current:1000,options:[500,1000]}}:{}),telemetry:{firmware:'1.0',dpiX:800,dpiY:800,pollingRateHz:1000}}}
async function fixture(){
 const errors=[],vc=new VirtualConsole();vc.on('jsdomError',x=>errors.push(String(x)));vc.on('error',x=>errors.push(String(x)));
 const dom=new JSDOM('<!doctype html><html><body><main id="root"></main></body></html>',{url:'https://synthetic.invalid/',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc});const w=dom.window;
 Object.assign(w,{TextEncoder,TextDecoder,structuredClone,isSecureContext:true,IS_REACT_ACT_ENVIRONMENT:true});Object.defineProperty(w,'crypto',{value:webcrypto});w.localStorage.setItem('driverless-language','zh');
 w.MessageChannel=class{port1={onmessage:null};port2={postMessage:()=>w.setTimeout(()=>this.port1.onmessage?.(),0)}};
 const first={vendorId:0x1209,productId:0x8001,productName:'First audit mouse',collections:[]};const second={...first,productName:'Second audit mouse'};
 const pending=deferred(),sessions=[];const hid=new w.EventTarget();hid.getDevices=async()=>[];let selected=first;hid.requestDevice=async()=>[selected];
 w.bridge={hid,snapshot:device=>({vendorId:device.vendorId,productId:device.productId,productName:device.productName,collections:[{path:'0',usagePage:0xffff,usage:1,input:[],output:[],feature:[{id:0,items:[{size:8,count:64}]}]}]}),create(device){
   const s=new w.EventTarget();s.cancel=()=>{s.cancelled=true};s.disconnect=async()=>{s.closed=true};s.connect=()=>sessions.length===1?pending.promise:Promise.resolve(state(device,'second-target'));sessions.push(s);return s;
 }};
 w.eval(bundle.outputFiles[0].text);const act=action=>w.audit.act(async()=>{await action?.()});const tick=()=>act(()=>new Promise(done=>w.setTimeout(done,10)));
 const button=label=>[...w.document.querySelectorAll('button')].find(x=>x.textContent.trim()===label||x.getAttribute('aria-label')===label);
 const click=async label=>{const b=button(label);assert.ok(b,label);assert.equal(b.disabled,false,label);await act(()=>b.click())};
 const openTools=()=>{for(const d of w.document.querySelectorAll('details'))d.open=true};
 const fill=async value=>{const input=w.document.querySelector('input#model');assert.ok(input);await act(()=>{Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(input,value);input.dispatchEvent(new w.Event('input',{bubbles:true}))});assert.match(w.document.body.textContent,new RegExp(value),'React report JSON reflects the input')};
 await act(()=>w.audit.render());await click('连接鼠标');await tick();assert.equal(sessions.length,1);openTools();await click('贡献设备资料');await tick();
 return{w,first,second,pending,sessions,act,tick,click,fill,openTools,selectSecond(){selected=second},model:()=>w.document.querySelector('input#model')?.value,dialog:()=>w.document.querySelector('[role=dialog]'),async close(){await act(()=>w.audit.unmount());dom.window.close();assert.deepEqual(errors,[])}};
}
for(const target of [undefined,'explicit-profile-1'])test(`same-device first read preserves an open report and typed model (${target??'no target'})`,async()=>{
 const f=await fixture();try{
  await f.fill('Typed before first read');const input=f.w.document.querySelector('input#model');
  await f.act(()=>f.pending.resolve(state(f.first,target)));await f.tick();
  assert.ok(f.dialog(),'read success must not close an open research dialog');assert.equal(f.model(),'Typed before first read');assert.equal(f.w.document.querySelector('input#model'),input,'same input subtree survives');
  await f.click('取消');await f.click('其他设置');f.openTools();await f.click('贡献设备资料');assert.equal(f.model(),'Typed before first read');
 }finally{await f.close()}
});
test('a failed first read preserves the report dialog and model',async()=>{
 const f=await fixture();try{await f.fill('Typed before read failure');const input=f.w.document.querySelector('input#model');await f.act(()=>f.pending.reject(new f.w.Error('Synthetic read failure')));await f.tick();assert.ok(f.dialog());assert.equal(f.model(),'Typed before read failure');assert.equal(f.w.document.querySelector('input#model'),input);assert.match(f.w.document.body.textContent,/Synthetic read failure/)}finally{await f.close()}
});
test('selecting a genuinely different device resets the research object and report input',async()=>{
 const f=await fixture();try{
  await f.click('取消');await f.act(()=>f.pending.resolve(state(f.first,'profile-1')));await f.tick();await f.click('其他设置');f.openTools();await f.click('贡献设备资料');await f.fill('Private first-device draft');await f.click('取消');
  f.selectSecond();await f.click('连接其他设备');await f.tick();assert.equal(f.sessions.length,2);
  // A different physical device gets its own host; the first one stays open for the device switcher.
  assert.equal(f.sessions[0].cancelled,undefined);assert.equal(f.sessions[0].closed,undefined);
  await f.click('其他设置');f.openTools();await f.click('贡献设备资料');await f.tick();assert.equal(f.model(),'');assert.match(f.dialog().textContent,/Second audit mouse/);assert.doesNotMatch(f.dialog().textContent,/Private first-device draft|First audit mouse/);
 }finally{await f.close()}
});
