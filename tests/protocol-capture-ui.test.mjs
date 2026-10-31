import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import test, {after} from 'node:test';
import React from 'react';
import {JSDOM} from 'jsdom';
import {createServer} from 'vite';

const root=fileURLToPath(new URL('..',import.meta.url));
const vite=await createServer({appType:'custom',configFile:false,root,optimizeDeps:{noDiscovery:true,include:[]},resolve:{alias:{'@':root}},server:{middlewareMode:true,hmr:false,ws:false}});
after(()=>vite.close());
const {ProtocolCapturePanel}=await vite.ssrLoadModule('/components/protocol-capture.tsx');
const draftKey='driverless:protocol-capture-draft:v1';
// Independently assembled stopped vendor-channel captures, rather than recorder output.
const fixture=id=>({format:'driverless-hid-capture',version:1,captureId:id,startedAt:'2026-10-21T08:00:00.000Z',sourceOrigin:'https://synthetic.invalid',
  device:{vendorId:0x373e,productId:0x006a,collections:[{path:'0',usagePage:0xffff,usage:0,input:[],output:[],feature:[{id:0,items:[{size:8,count:64}]}]}]},
  stopReason:'manual',frames:[{sequence:0,elapsedMs:1,operation:'sendFeatureReport',reportId:0,label:'Synthetic settings',status:'ok',hex:'000002'}]});
const first=fixture('11111111-1111-4111-8111-111111111111');
const second=fixture('22222222-2222-4222-8222-222222222222');
const third=fixture('33333333-3333-4333-8333-333333333333');
function deferred(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return{promise,resolve,reject};}
async function mountPanel(device){
  const dom=new JSDOM('<!doctype html><html><body><main id="capture"></main></body></html>',{url:'https://synthetic.invalid/'});
  const keys=['window','document','HTMLElement','HTMLInputElement','Event','Node','navigator','location','fetch','IS_REACT_ACT_ENVIRONMENT'];
  const original=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const key of keys)Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:key==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[key]});
  const storage=dom.window.sessionStorage;
  storage.setItem(draftKey,JSON.stringify({version:1,reason:'import',savedAt:'2026-10-21T08:00:00.000Z',capture:first}));
  const requests=[];
  globalThis.fetch=(url,options)=>{
    assert.equal(url,'/api/v1/protocol-captures');
    const response=deferred();requests.push({body:JSON.parse(options.body),response});return response.promise;
  };
  const {createRoot}=await import('react-dom/client');
  const node=dom.window.document.getElementById('capture');const mounted=createRoot(node);let unmounted=false;
  await React.act(async()=>mounted.render(React.createElement(ProtocolCapturePanel,{device})));
  return{node,storage,requests,
    consent:()=>[...node.querySelectorAll('input[type=checkbox]')].at(-1)??null,
    upload:()=>[...node.querySelectorAll('button')].find(button=>/提交录制|正在提交/.test(button.textContent)),
    async import(value){
      const read=deferred(),input=node.querySelector('input[type=file]');
      assert.equal(input.disabled,false);
      await React.act(async()=>{Object.defineProperty(input,'files',{configurable:true,value:[{size:JSON.stringify(value).length,text:()=>read.promise}]});input.dispatchEvent(new dom.window.Event('change',{bubbles:true}));});
      return read;
    },
    async click(button){await React.act(async()=>button.click());},
    async unmount(){if(!unmounted){await React.act(async()=>mounted.unmount());unmounted=true;}},
    async close(){try{await React.act(async()=>{for(const request of requests)request.response.resolve({ok:true,json:async()=>({captureId:request.body.capture.captureId})});});if(!unmounted){await React.act(async()=>mounted.unmount());unmounted=true;}}finally{for(const [key,descriptor] of original){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}dom.window.close();}},
  };
}
for(const importOutcome of ['success','error'])for(const uploadOutcome of ['success','error']){
  test(`pending import ${importOutcome} cannot replace upload ${uploadOutcome} or hide its receipt`,async()=>{
    const ui=await mountPanel();
    try{
      const read=await ui.import(second);
      await ui.click(ui.consent());assert.equal(ui.upload().disabled,false);
      await ui.click(ui.upload());assert.equal(ui.requests.length,1);
      assert.deepEqual(ui.requests[0].body,{consent:true,consentVersion:'protocol-capture-v1',capture:first});
      await React.act(async()=>{if(importOutcome==='success')read.resolve(JSON.stringify(second));else read.reject(new Error('Late file read failure'));});
      assert.match(ui.node.textContent,new RegExp(first.captureId));assert.doesNotMatch(ui.node.textContent,new RegExp(second.captureId));
      assert.doesNotMatch(ui.node.textContent,/Late file read failure/);
      assert.equal(ui.consent().checked,true);assert.equal(ui.consent().disabled,true);assert.equal(ui.upload().disabled,true);
      assert.equal(JSON.parse(ui.storage.getItem(draftKey)).capture.captureId,first.captureId);
      await React.act(async()=>ui.requests[0].response.resolve({ok:uploadOutcome==='success',status:503,json:async()=>uploadOutcome==='success'?{captureId:first.captureId}:{error:'Synthetic upload failure'}}));
      assert.match(ui.node.textContent,uploadOutcome==='success'?new RegExp(`已提交录制 ${first.captureId}`):/Synthetic upload failure/);
      assert.equal(ui.upload().disabled,false);assert.equal(ui.requests.length,1);
    }finally{await ui.close();}
  });
}
test('a later file import wins and an older completion cannot revoke its newly granted consent',async()=>{
  const ui=await mountPanel();
  try{
    const oldRead=await ui.import(second),newRead=await ui.import(third);
    await React.act(async()=>newRead.resolve(JSON.stringify(third)));
    assert.match(ui.node.textContent,new RegExp(third.captureId));assert.equal(ui.consent().checked,false);
    await ui.click(ui.consent());
    await React.act(async()=>oldRead.resolve(JSON.stringify(second)));
    assert.match(ui.node.textContent,new RegExp(third.captureId));assert.doesNotMatch(ui.node.textContent,new RegExp(second.captureId));
    assert.equal(ui.consent().checked,true);assert.equal(JSON.parse(ui.storage.getItem(draftKey)).capture.captureId,third.captureId);assert.equal(ui.requests.length,0);
  }finally{await ui.close();}
});
test('clear cancels a pending import and its late failure cannot disturb a newly imported capture',async()=>{
  const ui=await mountPanel();
  try{
    const oldRead=await ui.import(second);
    await ui.click([...ui.node.querySelectorAll('button')].find(button=>button.textContent==='清除录制'));
    assert.equal(ui.storage.getItem(draftKey),null);assert.equal(ui.consent(),null);
    const newRead=await ui.import(third);await React.act(async()=>newRead.resolve(JSON.stringify(third)));
    await ui.click(ui.consent());
    await React.act(async()=>oldRead.reject(new Error('Cleared import failure')));
    assert.match(ui.node.textContent,new RegExp(third.captureId));assert.doesNotMatch(ui.node.textContent,/Cleared import failure/);
    assert.equal(ui.consent().checked,true);assert.equal(JSON.parse(ui.storage.getItem(draftKey)).capture.captureId,third.captureId);assert.equal(ui.requests.length,0);
  }finally{await ui.close();}
});
test('unmount cancels a pending file import without replacing the stopped navigation draft',async()=>{
  const ui=await mountPanel();
  try{
    const read=await ui.import(second);await ui.unmount();
    const saved=ui.storage.getItem(draftKey);assert.equal(JSON.parse(saved).capture.captureId,first.captureId);assert.equal(JSON.parse(saved).reason,'navigation');
    await React.act(async()=>read.resolve(JSON.stringify(second)));
    assert.equal(ui.storage.getItem(draftKey),saved);assert.equal(ui.requests.length,0);
  }finally{await ui.close();}
});

const hidReport=(reportId,usages)=>({reportId,items:[{reportSize:8,reportCount:4,...(usages?{usages}: {})}]});
const hidCollection=(usagePage,{input=[],output=[],feature=[]}={})=>({usagePage,usage:0,inputReports:input,outputReports:output,featureReports:feature,children:[]});
function syntheticDevice(collections){
  return Object.assign(new EventTarget(),{vendorId:0x1e7d,productId:0x2e2c,productName:'Synthetic channel fixture',collections,
    sendReport(){throw new Error('Unexpected HID IO');},sendFeatureReport(){throw new Error('Unexpected HID IO');},receiveFeatureReport(){throw new Error('Unexpected HID IO');}});
}
const startButton=ui=>[...ui.node.querySelectorAll('button')].find(button=>button.textContent==='开始录制');
for(const [name,collections] of [
  ['standard-root features without vendor field usages',[hidCollection(0x000b,{feature:[4,5,6,9].map(id=>hidReport(id))})]],
  ['mixed vendor and standard field usages',[hidCollection(0x000c,{feature:[hidReport(4,[0xff000001,0x00090001])]})]],
  ['a report ID shared with an unproven standard collection',[hidCollection(0xffff,{feature:[hidReport(4)]}),hidCollection(0x000b,{feature:[hidReport(4)]})]],
]){
  test(`${name} cannot start an empty recording; import and export stay available`,async()=>{
    const ui=await mountPanel(syntheticDevice(collections));
    try{
      assert.equal(startButton(ui).disabled,true);assert.match(ui.node.textContent,/此接口没有可安全录制的厂商配置报告/);
      await ui.click(startButton(ui));assert.doesNotMatch(ui.node.textContent,/正在录制/);
      const read=await ui.import(second);await React.act(async()=>read.resolve(JSON.stringify(second)));
      assert.match(ui.node.textContent,new RegExp(second.captureId));assert.equal(ui.consent().checked,false);
      const exportButton=[...ui.node.querySelectorAll('button')].find(button=>button.textContent==='导出录制');
      assert.ok(exportButton);assert.equal(exportButton.disabled,false);assert.equal(startButton(ui).disabled,true);assert.equal(ui.requests.length,0);
    }finally{await ui.close();}
  });
}
for(const [name,collections] of [
  ['exclusive vendor output',[hidCollection(0xffff,{output:[hidReport(4)]})]],
  ['exclusive vendor feature',[hidCollection(0xffff,{feature:[hidReport(4)]})]],
  ['explicit vendor feature fields in a standard root',[hidCollection(0x000c,{feature:[hidReport(4,[0xff000001])]})]],
]){
  test(`${name} keeps recording available without issuing HID IO`,async()=>{
    const ui=await mountPanel(syntheticDevice(collections));
    try{
      assert.equal(startButton(ui).disabled,false);assert.doesNotMatch(ui.node.textContent,/没有可安全录制/);
      await ui.click(startButton(ui));assert.match(ui.node.textContent,/正在录制/);
      await ui.click([...ui.node.querySelectorAll('button')].find(button=>button.textContent==='停止录制'));
      assert.equal(startButton(ui).disabled,false);assert.equal(ui.requests.length,0);
    }finally{await ui.close();}
  });
}
test('a vendor-input-only interface requires explicit input consent before recording',async()=>{
  const ui=await mountPanel(syntheticDevice([hidCollection(0xffff,{input:[hidReport(7)]})]));
  try{
    assert.equal(startButton(ui).disabled,true);assert.match(ui.node.textContent,/仅提供可选的厂商输入响应/);
    const inputOptIn=ui.node.querySelector('input[type=checkbox]');assert.equal(inputOptIn.checked,false);
    await ui.click(inputOptIn);assert.equal(startButton(ui).disabled,false);assert.doesNotMatch(ui.node.textContent,/仅提供可选的厂商输入响应/);
    await ui.click(startButton(ui));assert.match(ui.node.textContent,/正在录制/);assert.equal(inputOptIn.disabled,true);
    await ui.click([...ui.node.querySelectorAll('button')].find(button=>button.textContent==='停止录制'));
    await ui.click(inputOptIn);assert.equal(startButton(ui).disabled,true);assert.equal(ui.requests.length,0);
  }finally{await ui.close();}
});
