import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
const root=fileURLToPath(new URL('..',import.meta.url));
const vite=await createServer({root,resolve:{alias:{'@':root}},configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});
after(()=>vite.close());
const {VALKYRIE_CANDIDATES}=await vite.ssrLoadModule('/lib/protocols/valkyrie-candidates.ts');
const codec=await vite.ssrLoadModule('/lib/protocols/valkyrie-codec.ts');
const {createValkyrieSession}=await vite.ssrLoadModule('/lib/protocols/valkyrie-session.ts');
const consent={confirm:true};
const descriptor=()=>({usagePage:0xffff,usage:2,inputReports:[],outputReports:[],featureReports:[{reportId:0,items:[{reportSize:8,reportCount:64}]}],children:[]});
const viewOf=bytes=>{const backing=new Uint8Array(bytes.length+9);backing.fill(0xa5);backing.set(bytes,4);return new DataView(backing.buffer,4,bytes.length);};
// Independent device-side wire fixture. No production encoder/decoder is used.
class Device extends EventTarget {
  vendorId=0x374a;productId;productName='Synthetic Valkyrie';collections=[descriptor()];opened=false;opens=0;closes=0;sends=[];writes=[];profile=2;active=1;firmware=0x1709;rateCode=1;lodCode=1;angle=0;motion=1;ripple=0;
  constructor(candidate=VALKYRIE_CANDIDATES[0]){
    super();this.productId=candidate.productId;this.modelId=candidate.modelIds[0];this.candidate=candidate;
    this.dpi=new Uint8Array(64);this.dpi.set([0x90,0xa5,this.active,0xc7,0x18,0x2b,0x3c,0x4d]);
    const view=new DataView(this.dpi.buffer),xs=[400,800,1600,0,3200,6400,0,0],ys=[400,800,1200,0,3200,6400,0,0];
    for(let i=0;i<8;i++){view.setUint16(8+i*2,xs[i],true);view.setUint16(24+i*2,ys[i],true);this.dpi.set([i+1,0x55+i,0x90+i],40+i*3);}
  }
  async open(){this.opens++;if(this.onOpen)return this.onOpen();this.opened=true;}
  async close(){this.closes++;if(this.onClose)return this.onClose();this.opened=false;}
  async sendFeatureReport(id,data){
    assert.equal(id,0);assert.equal(this.opened,true);const q=Uint8Array.from(data);assert.equal(q.length,64);
    assert.equal((q.slice(0,8).reduce((sum,value)=>sum+value,0)&255),255);this.sends.push(q);this.command=q;
    if(q[0]<0x80){
      this.writes.push(q);
      if(!this.ignoreSet){
        if(q[0]===0x10){assert.equal(q[1],this.profile);assert.equal(q[3],6);assert.ok(q.slice(4,7).every(v=>v===0));this.active=q[2];this.dpi[2]=this.active;this.dpi.set(q.slice(8),8);}
        else {assert.ok(q.slice(2,7).every(v=>v===0));assert.ok(q.slice(8).every(v=>v===0));
          if(q[0]===8)this.rateCode=q[1];else if(q[0]===0x11)this.lodCode=q[1];else if(q[0]===0x12)this.angle=q[1];else if(q[0]===0x13)this.ripple=q[1];else if(q[0]===0x14)this.motion=q[1];else assert.fail('Unreviewed SET');
        }
      }
    }
    if(this.onSend)return this.onSend(q);
  }
  async receiveFeatureReport(id){
    assert.equal(id,0);const q=this.command;assert.ok(q[0]>=0x80);let reply=new Uint8Array(64);reply[0]=q[0];
    if(q[0]===0x8f){const view=new DataView(reply.buffer);view.setUint32(1,this.modelId,true);view.setUint16(5,this.firmware,true);}
    else if(q[0]===0x82)reply[1]=this.profile;
    else if(q[0]===0x90){assert.equal(q[1],this.profile);reply=Uint8Array.from(this.dpi);reply[2]=this.active;}
    else if(q[0]===0x88)reply[1]=this.rateCode;
    else if(q[0]===0x91)reply[1]=this.lodCode;
    else if(q[0]===0x92)reply[1]=this.angle;
    else if(q[0]===0x93)reply[1]=this.ripple;
    else if(q[0]===0x94)reply[1]=this.motion;
    else assert.fail('Unreviewed GET');
    if(this.onReceive){const override=await this.onReceive(q,reply);if(override!==undefined)reply=override;}
    return viewOf(reply);
  }
}
const session=(device,extra={})=>createValkyrieSession(device,{confirmRead:true,timeoutMs:80,commandDelayMs:0,settleAfterWriteMs:0,...extra});


const {canApplyHardwareCommand,canDispatchHardwareCommand,performHardwareCommand}=await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const {createDpiDraftStore,dpiTableSource}=await vite.ssrLoadModule('/lib/protocols/dpi-drafts.ts');
const hidden=[20,21,22,23,36,37,38,39,58,59,60,61,62,63];
const rows=(candidate,changed=true)=>[400,800,1600,3200,6400,candidate.dpiMax].map((x,i)=>({x:changed?x+(!i?50:0):x,y:candidate.independentAxes?(changed?x-50:x):changed?x+(!i?50:0):x}));
function complete(candidate=VALKYRIE_CANDIDATES[0]){
  const d=new Device(candidate),view=new DataView(d.dpi.buffer);
  for(const [i,row] of rows(candidate,false).entries()){view.setUint16(8+i*2,row.x,true);view.setUint16(24+i*2,row.y,true);}
  for(const offset of hidden)d.dpi[offset]=0;
  return d;
}
function originalPacket(d,stages){
  const p=new Uint8Array(64),v=new DataView(p.buffer);p[0]=16;p[1]=d.profile;p[2]=d.active;p[3]=stages.length;
  p[7]=255-(p.slice(0,7).reduce((sum,b)=>sum+b,0)&255);
  for(let i=0;i<stages.length;i++){v.setUint16(8+2*i,stages[i].x,true);v.setUint16(24+2*i,stages[i].y,true);p.set(d.dpi.slice(40+3*i,43+3*i),40+3*i);}
  return p;
}
for(const candidate of VALKYRIE_CANDIDATES)for(const id of candidate.modelIds)test(`fixed6 ${id} independent original packet, API dispatch, fixed UI data and no-op`,async()=>{
  const d=complete(candidate);d.modelId=id;const s=session(d);
  try{
    const state=await s.connect(),before=d.dpi.slice(),request=rows(candidate),expected=originalPacket(d,request);
    assert.deepEqual(state.dpiTable,{min:50,max:candidate.dpiMax,step:50,minStages:6,maxStages:6,axes:candidate.independentAxes?'independent':'linked'});
    assert.deepEqual(state.telemetry.dpiStages,rows(candidate,false));assert.equal(dpiTableSource(state,'fixture','count').value,6);
    const command={kind:'dpiTable',stages:request};assert.equal(canApplyHardwareCommand(state,command),true);assert.equal(canDispatchHardwareCommand(state,s,command),true);
    const after=await performHardwareCommand(s,command);
    assert.deepEqual(d.writes,[expected]);assert.deepEqual(after.telemetry.dpiStages,request);assert.equal(after.telemetry.activeStage,2);assert.equal(after.telemetry.activeProfile,3);
    assert.deepEqual(d.dpi.slice(40),before.slice(40));assert.deepEqual(d.dpi.slice(0,8),before.slice(0,8));assert.ok(hidden.every(i=>d.writes[0][i]===0));
    const index=d.sends.findIndex(q=>q[0]===16);assert.ok(d.sends.slice(0,index).some(q=>q[0]===144));assert.ok(d.sends.slice(index+1).some(q=>q[0]===144));
    await s.setDpiTable(request,consent);assert.equal(d.writes.length,1);
  }finally{await s.disconnect();}
});
for(const candidate of VALKYRIE_CANDIDATES)for(const offset of hidden)test(`fixed6 ${candidate.modelIds[0]} rejects hidden byte ${offset} without truncating observed8`,async()=>{
  const d=complete(candidate);d.dpi[offset]=1;const s=session(d);
  try{const state=await s.connect(),io=d.sends.length;assert.equal(state.dpiTable,undefined);assert.equal(state.telemetry.dpiStages.length,8);assert.equal(canApplyHardwareCommand(state,{kind:'dpiTable',stages:rows(candidate)}),false);await assert.rejects(s.setDpiTable(rows(candidate),consent),/scope/);assert.equal(d.sends.length,io);assert.equal(d.writes.length,0);}finally{await s.disconnect();}
});
for(const candidate of VALKYRIE_CANDIDATES)for(const fault of ['disabled','bad-x','bad-y','over-max','zero-colors','active6','active7',...(candidate.independentAxes?[]:['split'])])test(`fixed6 current ${candidate.modelIds[0]} ${fault} withholds capability`,async()=>{
  const d=complete(candidate),v=new DataView(d.dpi.buffer);
  if(fault==='disabled')v.setUint16(8,0,true);if(fault==='bad-x')v.setUint16(8,75,true);if(fault==='bad-y')v.setUint16(24,75,true);if(fault==='over-max')v.setUint16(8,candidate.dpiMax+50,true);
  if(fault==='zero-colors')d.dpi.fill(0,40);if(fault==='split')v.setUint16(24,800,true);if(fault==='active6')d.active=6;if(fault==='active7')d.active=7;
  const s=session(d);try{const state=await s.connect(),io=d.sends.length;assert.equal(state.dpiTable,undefined);assert.equal(state.telemetry.dpiStages.length,8);await assert.rejects(s.setDpiTable(rows(candidate),consent));assert.equal(d.sends.length,io);}finally{await s.disconnect();}
});
for(const candidate of VALKYRIE_CANDIDATES)test(`fixed6 ${candidate.modelIds[0]} malformed requests, consent and captured accessors`,async()=>{
  const d=complete(candidate),s=session(d);try{
    const state=await s.connect(),io=d.sends.length;
    const bad=[null,[],Array(6),rows(candidate).slice(0,5),[...rows(candidate),{x:50,y:50}],rows(candidate).map((r,i)=>i? r:{x:75,y:50}),rows(candidate).map((r,i)=>i?r:{x:candidate.dpiMax+50,y:50}),rows(candidate).map((r,i)=>i?r:{x:50,y:NaN}),rows(candidate).map((r,i)=>i?r:{x:50,y:50,extra:1})];
    const extra=rows(candidate);extra.extra=1;bad.push(extra);const sparse=rows(candidate);delete sparse[5];bad.push(sparse);
    if(!candidate.independentAxes)bad.push(rows(candidate).map((r,i)=>i?r:{x:50,y:100}));
    for(const request of bad)await assert.rejects(s.setDpiTable(request,consent));await assert.rejects(s.setDpiTable(rows(candidate)));assert.equal(d.sends.length,io);
    let xReads=0,yReads=0;const request=structuredClone(state.telemetry.dpiStages);request[0]={get x(){xReads++;request.length=1;return 400;},get y(){yReads++;return 400;}};
    await s.setDpiTable(request,consent);assert.equal(xReads,1);assert.equal(yReads,1);assert.equal(d.writes.length,0);
    const failure=new Error('accessor failure'),throwing=rows(candidate);throwing[0]={get x(){throw failure;},y:400};const before=d.sends.length;let pending;assert.doesNotThrow(()=>{pending=s.setDpiTable(throwing,consent);});await assert.rejects(pending,e=>e===failure);assert.equal(d.sends.length,before);
    const copied=rows(candidate),expected=structuredClone(copied),operation=s.setDpiTable(copied,consent);copied[0].x=99999;copied[5]={x:NaN,y:NaN};copied.push({x:50,y:50});
    const after=await operation;assert.deepEqual(after.telemetry.dpiStages,expected);assert.equal(d.writes.length,1);
  }finally{await s.disconnect();}
});
for(const fault of ['profile','active','rgb','hidden','rate','axes'])test(`fixed6 fresh snapshot rejects stale ${fault} before SET`,async()=>{
 const d=complete(),s=session(d);try{await s.connect();if(fault==='profile')d.profile++;if(fault==='active')d.active++;if(fault==='rgb')d.dpi[40]++;if(fault==='hidden')d.dpi[63]++;if(fault==='rate')d.rateCode=2;if(fault==='axes')d.dpi[8]++;
 await assert.rejects(s.setDpiTable(rows(d.candidate),consent),/changed/);assert.equal(d.writes.length,0);await s.read();}finally{await s.disconnect();}
});
test('fixed6 queued requests retain copied rows and cannot reuse an old displayed table',async()=>{
 const d=complete(),s=session(d);try{await s.connect();const first=s.setDpiTable(rows(d.candidate),consent),second=s.setDpiTable(rows(d.candidate,false),consent);const results=await Promise.allSettled([first,second]);assert.equal(results[0].status,'fulfilled');assert.equal(results[1].status,'rejected');assert.equal(d.writes.length,1);}finally{await s.disconnect();}
});
for(const fault of ['ignored','rgb','hidden','rate','profile','model','lost-read','send-fail'])test(`fixed6 ${fault} never publishes unverified success or retries SET`,async()=>{
 const d=complete(),s=session(d);let published=0,written=false;try{await s.connect();s.addEventListener('statechange',()=>published++);d.ignoreSet=fault==='ignored';d.onSend=q=>{if(q[0]===16){written=true;if(fault==='rgb')d.dpi[40]++;if(fault==='hidden')d.dpi[63]++;if(fault==='rate')d.rateCode=2;if(fault==='profile')d.profile++;if(fault==='model')d.modelId=3090;if(fault==='send-fail')throw new Error('send failed');}};d.onReceive=(q,reply)=>{if(written&&fault==='lost-read')reply[0]=255;};
 await assert.rejects(s.setDpiTable(rows(d.candidate),consent),/readback|verified|send failed/);assert.equal(d.writes.length,1);assert.equal(published,0);const io=d.sends.length;await assert.rejects(s.read());assert.equal(d.sends.length,io);}finally{await s.disconnect();}
});
for(const phase of ['preflight','post-set','publication'])test(`fixed6 cancellation ${phase} stops I/O and success`,async()=>{
 const d=complete(),s=session(d);try{await s.connect();let published=0,stoppedAt;s.addEventListener('statechange',()=>{published++;if(phase==='publication'){s.cancel();stoppedAt=d.sends.length;}});d.onSend=q=>{if(phase==='preflight'&&q[0]===143||phase==='post-set'&&q[0]===16){s.cancel();stoppedAt=d.sends.length;}};
 await assert.rejects(s.setDpiTable(rows(d.candidate),consent),/cancel/);assert.equal(d.writes.length,phase==='preflight'?0:1);assert.equal(published,phase==='publication'?1:0);assert.equal(d.sends.length,stoppedAt);await assert.rejects(s.read());assert.equal(d.sends.length,stoppedAt);}finally{await s.disconnect();}
});

for(const candidate of VALKYRIE_CANDIDATES)test(`fixed6 mounted ${candidate.modelIds[0]} editor saves through canApply and session dispatch`,async()=>{
 const React=(await import('react')).default,{JSDOM}=await import('jsdom');
 const dom=new JSDOM('<!doctype html><html><body><main id="fixed"></main></body></html>',{url:'https://fixed.invalid/'});
 const keys=['window','document','HTMLElement','HTMLInputElement','Event','Node','navigator','IS_REACT_ACT_ENVIRONMENT'],originals=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 const d=complete(candidate),s=session(d);let mounted;
 try{
  const state=await s.connect();
  for(const key of keys)Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:key==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[key]});
  const {createRoot}=await import('react-dom/client'),{DpiTableControl}=await vite.ssrLoadModule('/components/mouse-controls/hardware-settings.tsx');
  const store=createDpiDraftStore(),commands=[],node=dom.window.document.getElementById('fixed');
  for(const axis of ['x','y'])store.dispatch({type:'edit',source:dpiTableSource(state,'fixed-ui',{stage:2,axis}),raw:'1200'});
  mounted=createRoot(node);
  await React.act(async()=>mounted.render(React.createElement(DpiTableControl,{state,enabled:true,sessionId:'fixed-ui',draftStore:store,onApplyValue:()=>assert.fail('UI must preserve active selection'),onApply:async command=>{
   assert.equal(canApplyHardwareCommand(state,command),true);assert.equal(canDispatchHardwareCommand(state,s,command),true);commands.push(structuredClone(command));return performHardwareCommand(s,command);
  }})));
  assert.equal(node.querySelectorAll('[data-stage]').length,6);
  const save=[...node.querySelectorAll('button')].find(item=>/保存全部|Save all/.test(item.textContent));assert.ok(save);assert.equal(save.disabled,false);
  const add=[...node.querySelectorAll('button')].find(item=>/添加档位|Add stage/.test(item.textContent));assert.ok(add);assert.equal(add.disabled,true);
  await React.act(async()=>save.click());
  assert.equal(commands.length,1);assert.equal(commands[0].stages.length,6);assert.deepEqual(commands[0].stages[1],{x:1200,y:1200});assert.equal(d.writes.length,1);assert.equal(d.active,1);
 }finally{
  if(mounted)await React.act(async()=>mounted.unmount());
  for(const [key,descriptor]of originals){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}dom.window.close();await s.disconnect();
 }
});

for(const candidate of VALKYRIE_CANDIDATES)for(let active=0;active<6;active++)test(`fixed6 ${candidate.modelIds[0]} active ${active} and own min/max boundaries stay unchanged`,async()=>{
 const d=complete(candidate);d.active=active;const s=session(d);try{
  const state=await s.connect(),request=rows(candidate,false).map((_,i)=>({x:i%2?candidate.dpiMax:50,y:candidate.independentAxes?(i%2?50:candidate.dpiMax):(i%2?candidate.dpiMax:50)}));
  assert.equal(state.dpiTable.minStages,6);const expected=originalPacket(d,request),after=await s.setDpiTable(request,consent);assert.equal(after.telemetry.activeStage,active+1);assert.equal(d.active,active);assert.deepEqual(d.writes,[expected]);
 }finally{await s.disconnect();}
});

test('fixed6 captures caller length and every axis exactly once before queueing',async()=>{
 const d=complete(),s=session(d);try{
  const state=await s.connect();let lengthReads=0,xReads=0,yReads=0;
  const table=state.telemetry.dpiStages.map(row=>({get x(){xReads++;return row.x;},get y(){yReads++;return row.y;}}));
  const request=new Proxy(table,{get(target,key,receiver){if(key==='length'){lengthReads++;return lengthReads===1?6:1;}return Reflect.get(target,key,receiver);}});
  await s.setDpiTable(request,consent);assert.equal(lengthReads,1);assert.equal(xReads,6);assert.equal(yReads,6);assert.equal(d.writes.length,0);
 }finally{await s.disconnect();}
});

for(const candidate of VALKYRIE_CANDIDATES)test(`fixed6 pure helper ${candidate.modelIds[0]} captures length and each axis once`,()=>{
 const d=complete(candidate),baseline=d.dpi.slice(),dpi=codec.decodeValkyrieDpi(d.dpi);let lengthReads=0,xReads=0,yReads=0;
 const request=rows(candidate,false).map(row=>({get x(){xReads++;return xReads<=6?row.x:75;},get y(){yReads++;return yReads<=6?row.y:NaN;}}));
 const proxied=new Proxy(request,{get(target,key,receiver){if(key==='length'){lengthReads++;return lengthReads===1?6:1;}return Reflect.get(target,key,receiver);}});
 const patched=codec.patchValkyrieDpiTable(dpi,proxied,candidate);
 assert.equal(lengthReads,1);assert.equal(xReads,6);assert.equal(yReads,6);assert.deepEqual(patched.raw,baseline);assert.deepEqual(dpi.raw,baseline);assert.deepEqual(d.dpi,baseline);
});
for(const candidate of VALKYRIE_CANDIDATES)for(const mode of ['valid-tail','invalid-tail','sparse-tail','growth'])test(`fixed6 pure helper ${candidate.modelIds[0]} outer capture ${mode} cannot alter the encoded rows`,()=>{
 const d=complete(candidate),baseline=d.dpi.slice(),dpi=codec.decodeValkyrieDpi(d.dpi),request=rows(candidate,false),expected=rows(candidate,false);let xReads=0,yReads=0;
 expected[0]={x:450,y:450};
 if(mode==='invalid-tail')request[5]={x:75,y:75};if(mode==='sparse-tail')delete request[5];
 request[0]={get x(){xReads++;if(mode==='growth')request.push({x:NaN,y:NaN});else{request[5]={x:NaN,y:NaN};request.length=1;}return xReads===1?450:75;},get y(){yReads++;return yReads===1?450:NaN;}};
 if(mode==='invalid-tail'||mode==='sparse-tail')assert.throws(()=>codec.patchValkyrieDpiTable(dpi,request,candidate));
 else{
  const patched=codec.patchValkyrieDpiTable(dpi,request,candidate),expectedRaw=baseline.slice(),view=new DataView(expectedRaw.buffer);
  expected.forEach((row,index)=>{view.setUint16(8+2*index,row.x,true);view.setUint16(24+2*index,row.y,true);});
  assert.deepEqual(patched.raw,expectedRaw);assert.equal(patched.active,dpi.active);assert.equal(patched.stages.length,8);assert.equal(xReads,1);assert.equal(yReads,1);
 }
 assert.deepEqual(dpi.raw,baseline);assert.deepEqual(d.dpi,baseline);
});
for(const candidate of VALKYRIE_CANDIDATES)test(`fixed6 pure helper ${candidate.modelIds[0]} rejects invalid captured values without baseline mutation`,()=>{
 const d=complete(candidate),baseline=d.dpi.slice(),dpi=codec.decodeValkyrieDpi(d.dpi);
 for(const value of [NaN,Infinity,0,75,candidate.dpiMax+50,65586,'400']){
  const request=rows(candidate,false);let xReads=0,yReads=0;
  request[0]={get x(){xReads++;return xReads===1?value:400;},get y(){yReads++;return 400;}};
  assert.throws(()=>codec.patchValkyrieDpiTable(dpi,request,candidate));assert.equal(xReads,1);assert.equal(yReads,1);assert.deepEqual(dpi.raw,baseline);assert.deepEqual(d.dpi,baseline);
 }
 const request=rows(candidate,false),failure=new Error('pure caller axis failed');request[0]={get x(){throw failure;},y:400};assert.throws(()=>codec.patchValkyrieDpiTable(dpi,request,candidate),error=>error===failure);assert.deepEqual(dpi.raw,baseline);
});
