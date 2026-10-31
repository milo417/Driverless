import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';

const root=fileURLToPath(new URL('..',import.meta.url));
const vite=await createServer({root,resolve:{alias:{'@':root}},configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});
after(()=>vite.close());
const {createKsnakeSession}=await vite.ssrLoadModule('/lib/protocols/ksnake-session.ts');
const report=()=>({reportId:0,items:[{reportSize:8,reportCount:64}]});
const collection=()=>({usagePage:0xff01,usage:16,children:[],inputReports:[report()],outputReports:[report()],featureReports:[]});
// Synthetic reply headers intentionally vary: no GET-header contract is claimed.
const configFixture=()=>{
  const bytes=new Uint8Array(64);bytes.set([0xaa,0x0e,0x73,0x2c,0x81,2,3,4]);
  bytes.set([2,4,6,3,0x20,3,0xb0,4,0x40,6,0x80,12,0x88,19,0xe0,46],9);
  bytes.set([0,1,53,2,10,0],48);bytes[55]=0x12;return bytes;
};
const keysFixture=()=>{
  const bytes=new Uint8Array(64);bytes.set([0xaa,8]);
  bytes.set([32,1,0,0,32,2,0,0,32,4,0,0,32,8,0,0,112,0,1,3,33,85,0,0,33,56,1,0],8);return bytes;
};
class Mouse extends EventTarget {
  vendorId=0xa8a5;productId=0x2255;productName='USB Receiver';collections=[collection()];
  opened=false;opens=0;closes=0;sends=[];config=configFixture();keys=keysFixture();
  async open(){this.opens++;if(this.onOpen)return this.onOpen();this.opened=true;}
  async close(){this.closes++;this.opened=false;}
  emit(bytes,options={}){
    const storage=new Uint8Array(bytes.length+8);storage.set(bytes,4);
    this.dispatchEvent(Object.assign(new Event('inputreport'),{device:this,reportId:0,data:new DataView(storage.buffer,4,bytes.length),...options}));
  }
  async sendReport(id,bytes){
    assert.equal(id,0);assert.equal(bytes.length,64);assert.equal(this.opened,true);this.sends.push(Uint8Array.from(bytes));
    if(this.onSend&&await this.onSend(bytes)===false)return;
    const command=bytes[1];
    if(command===14)this.emit(this.config);
    else if(command===8)this.emit(this.keys);
    else if(command===3){const reply=new Uint8Array(64);reply.set([50,49,55],23);this.emit(reply);}
    else if(command===48){const reply=new Uint8Array(64);reply[8]=81;this.emit(reply);}
    else if(command===15){
      if(!this.ignoreWrites){this.config.set(bytes.slice(9,25),9);this.config.set(bytes.slice(48,54),48);this.config[55]=(bytes[54]>>4)|((bytes[54]&15)<<4);}
      // ACK can be absent; only a separately issued GET proves the setting.
    }else if(command===9){if(!this.ignoreWrites)this.keys.set(bytes.slice(8,36),8);}
    else assert.fail(`Unexpected K-snake command ${command}`);
  }
}
const session=(mouse,extra={})=>createKsnakeSession(mouse,{confirmRead:true,timeoutMs:25,settleAfterWriteMs:0,...extra});
const consent={confirm:true};

const {canApplyHardwareCommand,canDispatchHardwareCommand,performHardwareCommand}=await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const {dpiTableSource,createDpiDraftStore}=await vite.ssrLoadModule('/lib/protocols/dpi-drafts.ts');
function tableMouse(vendorId=0xa8a5,count=5,active=3){
 const d=new Mouse();d.vendorId=vendorId;d.config[11]=count;d.config[12]=active;const view=new DataView(d.config.buffer);
 for(let i=0;i<6;i++)view.setUint16(13+2*i,i<count?400+100*i:[0,65535,123][i%3],true);
 d.config[8]=0xa7;d.config[25]=0x65;d.config[47]=0x82;d.config[54]=0xb3;d.config[63]=0xde;return d;
}
const pairs=(count,changed=true)=>Array.from({length:count},(_,i)=>({x:changed?(i%2?12000:200):400+100*i,y:changed?(i%2?12000:200):400+100*i}));
const writes=d=>d.sends.filter(q=>q[1]===15);
// Independent original 65-element SET construction followed by report-ID stripping.
function originalPacket(raw,request){
 const p=new Uint8Array(65);p.set([0,85,15,174,10,47,1,1]);p[10]=raw[9];p[11]=raw[10];p[12]=raw[11];p[13]=raw[12];
 for(let i=0;i<6;i++){const v=i<request.length?request[i].x:raw[13+2*i]|raw[14+2*i]<<8;p[14+2*i]=v&255;p[15+2*i]=v>>8;}
 p.set(raw.slice(48,54),49);p[55]=(raw[55]&15)<<4|raw[55]>>4;return p.slice(1);
}
for(const vendorId of [0xa8a4,0xa8a5])for(let count=1;count<=6;count++)for(let active=1;active<=count;active++)test(`Ksnake fixed ${vendorId.toString(16)} count${count} active${active} matches original and keeps hidden words`,async()=>{
 const d=tableMouse(vendorId,count,active),s=session(d);try{
  const state=await s.connect(),raw=d.config.slice(),request=pairs(count),expected=originalPacket(raw,request);
  assert.deepEqual(state.dpiTable,{min:200,max:12000,step:100,minStages:count,maxStages:count,axes:'linked'});assert.equal(state.telemetry.dpiStages.length,count);assert.equal(dpiTableSource(state,'fixture','count').value,count);
  const cmd={kind:'dpiTable',stages:request};assert.equal(canApplyHardwareCommand(state,cmd),true);assert.equal(canDispatchHardwareCommand(state,s,cmd),true);
  const after=await performHardwareCommand(s,cmd);assert.deepEqual(writes(d),[expected]);assert.deepEqual(after.telemetry.dpiStages,request);assert.equal(after.telemetry.activeStage,active);assert.equal(d.config[11],count);
  assert.deepEqual(d.config.slice(13+2*count,25),raw.slice(13+2*count,25));assert.deepEqual(d.config.slice(48),raw.slice(48));
  assert.ok([7,8,...Array.from({length:23},(_,i)=>25+i),...Array.from({length:9},(_,i)=>55+i)].every(i=>expected[i]===0));assert.equal(expected[54],0x21);
  const index=d.sends.findIndex(q=>q[1]===15);assert.ok(d.sends.slice(0,index).filter(q=>q[1]===14).length>=2);assert.ok(d.sends.slice(index+1).filter(q=>q[1]===14).length>=2);
  await s.setDpiTable(request,consent);assert.equal(writes(d).length,1);
 }finally{await s.disconnect();}
});
for(const vendorId of [0xa8a4,0xa8a5])for(const value of [250,11999])test(`Ksnake ${vendorId} current off-grid${value} withholds table`,async()=>{
 const d=tableMouse(vendorId);new DataView(d.config.buffer).setUint16(13,value,true);const s=session(d);try{const state=await s.connect(),io=d.sends.length;assert.equal(state.dpiTable,undefined);assert.equal(state.telemetry.dpiStages[0].x,value);assert.ok(state.dpi);await assert.rejects(s.setDpiTable(pairs(5),consent),/scope/);assert.equal(d.sends.length,io);}finally{await s.disconnect();}
});
for(const vendorId of [0xa8a4,0xa8a5])test(`Ksnake ${vendorId} malformed requests reject before I/O`,async()=>{
 const d=tableMouse(vendorId),s=session(d);try{await s.connect();const io=d.sends.length,sparse=pairs(5),extra=pairs(5);delete sparse[4];extra.extra=1;
  const bad=[null,[],Array(5),pairs(4),pairs(6),sparse,extra];for(const value of [0,199,250,12001,NaN,Infinity,'400'])bad.push(pairs(5).map((r,i)=>i?r:{x:value,y:value}));bad.push(pairs(5).map((r,i)=>i?r:{x:400,y:500}),pairs(5).map((r,i)=>i?r:{x:400,y:400,extra:1}));
  for(const request of bad)await assert.rejects(s.setDpiTable(request,consent));await assert.rejects(s.setDpiTable(pairs(5)));assert.equal(d.sends.length,io);assert.equal(writes(d).length,0);
 }finally{await s.disconnect();}
});
for(const vendorId of [0xa8a4,0xa8a5])test(`Ksnake ${vendorId} caller capture reads length and axes once`,async()=>{
 const d=tableMouse(vendorId),s=session(d);try{await s.connect();let lr=0,xr=0,yr=0;const request=pairs(5,false).map(r=>({get x(){xr++;return xr<=5?r.x:NaN;},get y(){yr++;return yr<=5?r.y:250;}}));
  const proxy=new Proxy(request,{get(target,key,receiver){if(key==='length')return ++lr===1?5:1;return Reflect.get(target,key,receiver);}});await s.setDpiTable(proxy,consent);assert.equal(lr,1);assert.equal(xr,5);assert.equal(yr,5);assert.equal(writes(d).length,0);
  const failure=new Error('axis failed'),throwing=pairs(5);throwing[0]={get x(){throw failure;},y:400};const io=d.sends.length;let pending;assert.doesNotThrow(()=>{pending=s.setDpiTable(throwing,consent);});await assert.rejects(pending,e=>e===failure);assert.equal(d.sends.length,io);
  const copied=pairs(5),expected=structuredClone(copied),operation=s.setDpiTable(copied,consent);copied[0].x=99999;copied.length=1;assert.deepEqual((await operation).telemetry.dpiStages,expected);assert.equal(writes(d).length,1);
 }finally{await s.disconnect();}
});
for(const mode of ['valid-tail','invalid-tail','sparse-tail','growth'])test(`Ksnake outer capture ${mode} cannot alter encoded rows`,async()=>{
 const d=tableMouse(),s=session(d);try{await s.connect();const request=pairs(5,false),expected=pairs(5,false);expected[0]={x:200,y:200};if(mode==='invalid-tail')request[4]={x:250,y:250};if(mode==='sparse-tail')delete request[4];let xr=0,yr=0;
  request[0]={get x(){xr++;if(mode==='growth')request.push({x:250,y:250});else{request[4]={x:NaN,y:NaN};request.length=1;}return 200;},get y(){yr++;return 200;}};const io=d.sends.length;
  if(mode==='invalid-tail'||mode==='sparse-tail'){await assert.rejects(s.setDpiTable(request,consent));assert.equal(d.sends.length,io);assert.equal(writes(d).length,0);}else{assert.deepEqual((await s.setDpiTable(request,consent)).telemetry.dpiStages,expected);assert.equal(xr,1);assert.equal(yr,1);assert.equal(writes(d).length,1);}
 }finally{await s.disconnect();}
});
for(const fault of ['count','active','visible','hidden','lighting','rate','sensor'])test(`Ksnake fresh table rejects stale ${fault}`,async()=>{
 const d=tableMouse(),s=session(d);try{await s.connect();if(fault==='count')d.config[11]=4;if(fault==='active')d.config[12]=2;if(fault==='visible')d.config[13]++;if(fault==='hidden')d.config[23]++;if(fault==='lighting')d.config[55]^=1;if(fault==='rate')d.config[10]=2;if(fault==='sensor')d.config[50]++;await assert.rejects(s.setDpiTable(pairs(5),consent),/changed/);assert.equal(writes(d).length,0);await s.read();}finally{await s.disconnect();}
});
test('Ksnake queued table cannot reuse an old displayed snapshot',async()=>{const d=tableMouse(),s=session(d);try{await s.connect();const r=await Promise.allSettled([s.setDpiTable(pairs(5),consent),s.setDpiTable(pairs(5,false),consent)]);assert.equal(r[0].status,'fulfilled');assert.equal(r[1].status,'rejected');assert.equal(writes(d).length,1);}finally{await s.disconnect();}});
for(const fault of ['ignored','hidden','sensor','count','active','lost-read','send-fail'])test(`Ksnake table ${fault} cannot publish success or repeat SET`,async()=>{
 const d=tableMouse(),s=session(d);let published=0,written=false;try{await s.connect();s.addEventListener('statechange',()=>published++);d.ignoreWrites=fault==='ignored';d.onSend=q=>{if(q[1]===15){written=true;if(fault==='send-fail')throw new Error('table send failed');}if(written&&q[1]===14){if(fault==='hidden')d.config[23]=99;if(fault==='sensor')d.config[50]=99;if(fault==='count')d.config[11]=4;if(fault==='active')d.config[12]=1;if(fault==='lost-read')return false;}};
  await assert.rejects(s.setDpiTable(pairs(5),consent),/readback|readable|send failed/);assert.equal(writes(d).length,1);assert.equal(published,0);const io=d.sends.length;await assert.rejects(s.read());assert.equal(d.sends.length,io);
 }finally{await s.disconnect();}
});
for(const phase of ['preflight','post-set','publication'])test(`Ksnake table cancellation ${phase} stops I/O and success`,async()=>{
 const d=tableMouse(),s=session(d);let stoppedAt,published=0;try{await s.connect();s.addEventListener('statechange',()=>{published++;if(phase==='publication'){s.cancel();stoppedAt=d.sends.length;}});d.onSend=q=>{if(phase==='preflight'&&q[1]===14||phase==='post-set'&&q[1]===15){s.cancel();stoppedAt=d.sends.length;}};await assert.rejects(s.setDpiTable(pairs(5),consent),/cancel/);assert.equal(writes(d).length,phase==='preflight'?0:1);assert.equal(published,phase==='publication'?1:0);assert.equal(d.sends.length,stoppedAt);await assert.rejects(s.read());assert.equal(d.sends.length,stoppedAt);}finally{await s.disconnect();}
});
for(const vendorId of [0xa8a4,0xa8a5])test(`Ksnake mounted ${vendorId} fixed-five editor dispatch preserves hidden sixth word`,async()=>{
 const React=(await import('react')).default,{JSDOM}=await import('jsdom'),dom=new JSDOM('<!doctype html><html><body><main id="fixed"></main></body></html>',{url:'https://fixed.invalid/'});
 const keys=['window','document','HTMLElement','HTMLInputElement','Node','navigator','IS_REACT_ACT_ENVIRONMENT'],originals=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 const d=tableMouse(vendorId),s=session(d);let mounted,pending;try{
  const state=await s.connect(),hidden=d.config.slice(23,25);
  for(const key of keys)Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:key==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[key]});
  const {createRoot}=await import('react-dom/client'),{DpiTableControl}=await vite.ssrLoadModule('/components/mouse-controls/hardware-settings.tsx'),store=createDpiDraftStore(),commands=[],node=dom.window.document.getElementById('fixed');
  for(const axis of ['x','y'])store.dispatch({type:'edit',source:dpiTableSource(state,'ksnake-ui',{stage:3,axis}),raw:'1200'});
  mounted=createRoot(node);await React.act(async()=>mounted.render(React.createElement(DpiTableControl,{state,enabled:true,sessionId:'ksnake-ui',draftStore:store,onApplyValue:()=>assert.fail('must not change active'),onApply:command=>{
   assert.equal(canApplyHardwareCommand(state,command),true);assert.equal(canDispatchHardwareCommand(state,s,command),true);commands.push(structuredClone(command));pending=performHardwareCommand(s,command);return pending;
  }})));
  assert.equal(node.querySelectorAll('[data-stage]').length,5);const save=[...node.querySelectorAll('button')].find(item=>/保存全部|Save all/.test(item.textContent)),add=[...node.querySelectorAll('button')].find(item=>/添加档位|Add stage/.test(item.textContent));assert.equal(save.disabled,false);assert.equal(add.disabled,true);
  await React.act(async()=>{save.click();await pending;});assert.equal(commands.length,1);assert.equal(commands[0].stages.length,5);assert.deepEqual(commands[0].stages[2],{x:1200,y:1200});assert.equal(writes(d).length,1);assert.deepEqual(d.config.slice(23,25),hidden);assert.equal(d.config[11],5);assert.equal(d.config[12],3);
 }finally{
  if(mounted)await React.act(async()=>mounted.unmount());for(const[key,descriptor]of originals){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}dom.window.close();await s.disconnect();
 }
});
