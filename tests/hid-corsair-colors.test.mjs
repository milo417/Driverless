import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
import {visibleMarkup} from './helpers/visible-markup.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
const vite=await createServer({root,configFile:false,appType:'custom',resolve:{alias:{'@':root}},optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false}});
after(()=>vite.close());
const {createCorsairSession}=await vite.ssrLoadModule('/lib/protocols/corsair-session.ts');
const {canApplyHardwareCommand,canDispatchHardwareCommand,performHardwareCommand}=await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const {HardwareControls}=await vite.ssrLoadModule('/components/mouse-controls/hardware-controls.tsx');
const descriptor=()=>({usagePage:0xffc2,usage:4,inputReports:[],outputReports:[],children:[],featureReports:[{reportId:0,items:[{reportSize:8,reportCount:64}]}]});
const consent={confirm:true};
const groupId=stage=>`corsair-dpi-${stage}-color`;
const colors=state=>state.settingGroups?.filter(group=>group.section==='lighting')??[];

// GET values use big endian; SET values use little endian.
class Device extends EventTarget {
  vendorId=0x1b1c;productId=0x1b5c;collections=[descriptor()];opened=false;
  mask=15;active=1;lift=3;snap=0;sent=[];gets=[];writes=[];prefixed=false;
  stages=[{x:400,y:400,rgb:[255,255,0]},{x:800,y:800,rgb:[0,191,255]},{x:2400,y:2600,rgb:[61,78,99]},{x:5700,y:5700,rgb:[0,40,240]},{x:0,y:0,rgb:[0,0,0]},{x:0,y:0,rgb:[0,0,0]}];
  async open(){this.opened=true;}
  async close(){this.opened=false;}
  async sendFeatureReport(id,data){
    assert.equal(id,0);assert.equal(this.opened,true);assert.equal(data.length,64);
    const request=Uint8Array.from(data);this.sent.push(request);this.last=request;
    if(request[0]===7){
      this.writes.push(request);assert.equal(request[1],0x13);assert.ok(request[2]>=0xd1&&request[2]<=0xd5);
      if(!this.ignore){
        const slot=request[2]&15,v=new DataView(request.buffer);assert.ok(this.mask&(1<<slot));
        this.stages[slot]={x:v.getUint16(5,true),y:v.getUint16(7,true),rgb:[...request.slice(9,12)]};
        assert.equal(request[4],Number(this.stages[slot].x!==this.stages[slot].y));
      }
    }else assert.equal(request[0],14);
    if(this.onSend)await this.onSend(request);
  }
  reply(request){
    const bytes=new Uint8Array(64);bytes.set(request.slice(0,4));const view=new DataView(bytes.buffer);
    if(request[1]===1){view.setUint16(8,0x341,true);view.setUint16(10,0x308,true);view.setUint16(12,this.vendorId,true);view.setUint16(14,this.productId,true);bytes[16]=1;}
    else{
      assert.equal(request[1],0x13);
      if(request[2]===5)bytes[4]=this.mask;
      else if(request[2]===3)bytes[4]=this.lift;
      else if(request[2]===4)bytes[4]=this.snap;
      else{
        const slot=request[2]===2?this.active:request[2]&15,stage=this.stages[slot];
        bytes[4]=request[2]===2?slot:0;view.setUint16(5,stage.x);view.setUint16(7,stage.y);bytes.set(stage.rgb,9);
      }
    }
    return bytes;
  }
  async receiveFeatureReport(id){
    assert.equal(id,0);assert.equal(this.last[0],14,'Only independent GET replies are read');this.gets.push(this.last);
    const bytes=this.onRead?await this.onRead(this.last):this.reply(this.last);
    const payload=this.prefixed?Uint8Array.from([0,...bytes]):bytes;
    const storage=new Uint8Array(payload.length+9);storage.set(payload,5);return new DataView(storage.buffer,5,payload.length);
  }
}
const session=(device,options={})=>createCorsairSession(device,{confirmRead:true,settleMs:0,timeoutMs:100,...options});
const command=(stage,r,g,b)=>({kind:'settingGroup',groupId:groupId(stage),values:{r,g,b}});
const never=()=>assert.fail('Rendering must not write');
const render=(state,props={})=>visibleMarkup(renderToStaticMarkup(React.createElement(HardwareControls,{state,connected:true,initialTab:'lighting',onApply:never,onApplyCommand:never,...props})));

test('NIGHTSWORD exposes color editors only for enabled numbered slots, including sparse masks',async()=>{
  for(const mask of [15,11,1]){
    const d=new Device();d.mask=mask;d.active=mask===1?0:1;const s=session(d);
    try{
      const state=await s.connect(),slots=[1,2,3].filter(slot=>mask&(1<<slot));
      assert.deepEqual(colors(state).map(group=>group.id),slots.map(groupId));
      for(const group of colors(state))assert.deepEqual(group.color,{r:'r',g:'g',b:'b'});
      assert.equal(state.writeMode,'experimental-volatile');assert.equal(state.hardwareVerified,false);
      assert.equal(d.writes.length,0);
    }finally{await s.disconnect();}
  }
});

test('NIGHTSWORD color write preserves independent DPI axes, Sniper and every other observed setting',async()=>{
  const d=new Device();d.prefixed=true;const s=session(d);
  try{
    const initial=await s.connect(),before=structuredClone(d.stages),cmd=command(2,0,128,255),gets=d.gets.length;
    assert.equal(canApplyHardwareCommand(initial,cmd),true);assert.equal(canDispatchHardwareCommand(initial,s,cmd),true);
    const state=await performHardwareCommand(s,cmd);
    const expected=structuredClone(before);expected[2].rgb=[0,128,255];assert.deepEqual(d.stages,expected);
    assert.equal(d.active,1);assert.equal(d.mask,15);assert.equal(d.lift,3);assert.equal(d.snap,0);
    assert.deepEqual([...d.writes[0].slice(0,12)],[7,19,210,0,1,96,9,40,10,0,128,255]);
    assert.ok(d.writes[0].slice(12).every(byte=>byte===0));assert.equal(d.writes.length,1);
    assert.equal(d.gets.length-gets,44);
    const savedGroup=colors(state).find(group=>group.id===groupId(2));
    assert.deepEqual(savedGroup.fields.map(field=>field.current),[0,128,255]);
  }finally{await s.disconnect();}
});

test('NIGHTSWORD color editing during held Sniper state leaves Sniper and the active selection intact',async()=>{
  const d=new Device();d.active=0;const s=session(d);
  try{
    const state=await s.connect(),sniper=structuredClone(d.stages[0]);assert.equal(state.dpi,undefined);
    await s.setSettingGroup(groupId(3),{r:0,g:0,b:0},consent);
    assert.equal(d.active,0);assert.deepEqual(d.stages[0],sniper);assert.deepEqual(d.stages[3].rgb,[0,0,0]);
  }finally{await s.disconnect();}
});

test('NIGHTSWORD absent consent, invalid colors and disabled slots produce zero I/O',async()=>{
  const d=new Device(),s=session(d);
  try{
    await s.connect();const sent=d.sent.length;
    for(const values of [null,{},[1,2,3],{r:1,g:2},{r:1,g:2,b:3,x:4},{r:256,g:2,b:3},{r:-1,g:2,b:3},{r:0.5,g:2,b:3},{r:NaN,g:2,b:3},{r:'1',g:2,b:3},Object.create({r:1,g:2,b:3})])await assert.rejects(s.setSettingGroup(groupId(1),values,consent));
    await assert.rejects(s.setSettingGroup(groupId(1),{r:1,g:2,b:3}));
    for(const slot of [0,4,5,6])await assert.rejects(s.setSettingGroup(groupId(slot),{r:1,g:2,b:3},consent));
    assert.equal(d.sent.length,sent);assert.equal(d.writes.length,0);
  }finally{await s.disconnect();}
});

test('NIGHTSWORD color no-op does not write and a submitted color cannot be changed by its caller',async()=>{
  const d=new Device(),s=session(d);
  try{
    await s.connect();await s.setSettingGroup(groupId(1),{r:0,g:191,b:255},consent);assert.equal(d.writes.length,0);
    const values={r:1,g:2,b:3},pending=s.setSettingGroup(groupId(2),values,consent);values.r=255;values.g=255;values.b=255;
    await pending;assert.deepEqual(d.stages[2].rgb,[1,2,3]);assert.equal(d.writes.length,1);
  }finally{await s.disconnect();}
});

for(const fault of ['stale','ignored','other-slot','cancel','timeout'])test(`NIGHTSWORD color ${fault} cannot confirm an unverified change`,async()=>{
  const d=new Device(),s=session(d,{timeoutMs:40});let publications=0;
  s.addEventListener('statechange',()=>publications++);
  try{
    await s.connect();
    if(fault==='stale')d.stages[3].rgb[1]=255;
    if(fault==='ignored')d.ignore=true;
    d.onSend=request=>{if(request[0]===7){if(fault==='other-slot')d.stages[0].rgb[0]=0;if(fault==='cancel')s.cancel();}};
    if(fault==='timeout')d.onRead=request=>d.writes.length?new Promise(()=>{}):d.reply(request);
    await assert.rejects(s.setSettingGroup(groupId(2),{r:1,g:2,b:3},consent));
    assert.equal(publications,1);assert.equal(d.writes.length,fault==='stale'?0:1);
  }finally{await s.disconnect();}
});

test('NIGHTSWORD queued colors cannot silently adopt a preceding edit',async()=>{
  const d=new Device(),s=session(d);
  try{
    await s.connect();const results=await Promise.allSettled([s.setSettingGroup(groupId(1),{r:1,g:2,b:3},consent),s.setSettingGroup(groupId(2),{r:4,g:5,b:6},consent)]);
    assert.equal(results[0].status,'fulfilled');assert.equal(results[1].status,'rejected');assert.equal(d.writes.length,1);
    assert.deepEqual(d.stages[2].rgb,[61,78,99]);
  }finally{await s.disconnect();}
});

test('NIGHTSWORD shared lighting panel preserves real slot labels, color values and busy/read-only locks',async()=>{
  const d=new Device();d.mask=11;const s=session(d);
  try{
    const state=await s.connect(),sent=d.sent.length,html=render(state);
    assert.match(html,/档位 1 指示灯/);assert.match(html,/档位 3 指示灯/);assert.doesNotMatch(html,/档位 2 指示灯/);
    assert.match(html,/value="#00bfff"/);assert.match(html,/value="#0028f0"/);assert.match(html,/不写入板载配置/);
    for(const locked of [render(state,{busy:true}),render({...state,writeMode:'read-only'})]){
      const inputs=locked.match(/<input\b[^>]*type="color"[^>]*>/g)||[];assert.equal(inputs.length,2);
      for(const input of inputs)assert.match(input,/disabled=""/);
    }
    assert.equal(d.sent.length,sent);
  }finally{await s.disconnect();}
});
