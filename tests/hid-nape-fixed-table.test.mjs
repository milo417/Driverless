import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {NapeBindingsDevice} from './helpers/nape-bindings-device.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
const vite=await createServer({root,resolve:{alias:{'@':root}},configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});
after(()=>vite.close());
const {createNapeSession}=await vite.ssrLoadModule('/lib/protocols/nape-session.ts');
const codec=await vite.ssrLoadModule('/lib/protocols/nape-codec.ts');
const {resolveMouseDriver}=await vite.ssrLoadModule('/lib/protocols/registry.ts');
const {canApplyHardwareCommand,canDispatchHardwareCommand,performHardwareCommand}=await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const {dpiTableSource,createDpiDraftStore}=await vite.ssrLoadModule('/lib/protocols/dpi-drafts.ts');
const row=x=>({x,y:x}),request=n=>Array.from({length:n},(_,i)=>row(i%2?450:4000));
const literal=(index,value)=>Uint8Array.from([0xa7,0x23,index,value%256,Math.floor(value/256),...Array(27).fill(0)]);
const isGet=p=>p[0]===0xa7&&p[1]===0x24;
const sets=d=>d.mutations.filter(p=>p[0]===0xa7&&p[1]===0x23);
class Mouse extends NapeBindingsDevice {
 constructor(receiver=false,count=3,active=1){
  super({receiver});this.count=count;this.active=active;this.layer=1;
  this.stages=Array.from({length:5},(_,i)=>i<count?400+100*i:[1,0,65535,401,32768][i]);
  this.onSend=async p=>{
   if(await this.hook?.(p)===false)return false;
   if(p[0]===0xa7&&p[1]===0x3c){const b=new Uint8Array(32);b.set([0xa7,0x3c,this.count]);this.emit(b);return false;}
   if(isGet(p)&&p[2]>=this.count&&this.missingHidden)return false;
  };
 }
 known(){return structuredClone({firmware:this.firmware,count:this.count,active:this.active,layer:this.layer,layerCount:this.layerCount,layerAngles:this.layerAngles,usb:this.usb,rf:this.rf,usbMask:this.usbMask,rfMask:this.rfMask,slots:this.slots,...this.memory()});}
}
const session=d=>createNapeSession(d,{confirmRead:true,timeoutMs:25,dpiReadIntervalMs:0});
const use=async(d,fn)=>{const s=session(d);try{return await fn(s,await s.connect());}finally{await s.disconnect();}};
const consent={confirm:true};

for(const receiver of [false,true])for(let count=1;count<=5;count++)for(let active=0;active<count;active++)test(`Nape table ${receiver?'receiver':'wired'} count${count} active${active}`,async()=>{
 const d=new Mouse(receiver,count,active);await use(d,async(s,state)=>{
  assert.equal(resolveMouseDriver(d)?.driver.id,'keychron-nape');assert.deepEqual(state.dpiTable,{min:400,max:4000,step:50,minStages:count,maxStages:count,axes:'linked'});
  assert.equal(state.telemetry.dpiStages.length,count);assert.equal(state.activeDpiStage.current,active+1);assert.equal(state.identityVerified,false);assert.equal(state.hardwareVerified,false);
  const memory=d.known(),hidden=d.stages.slice(count),cmd={kind:'dpiTable',stages:request(count)};
  assert.equal(canApplyHardwareCommand(state,cmd),true);assert.equal(canDispatchHardwareCommand(state,s,cmd),true);
  const after=await performHardwareCommand(s,cmd);assert.deepEqual(d.mutations,request(count).map((r,i)=>literal(i,r.x)));
  assert.deepEqual(d.known(),memory);assert.deepEqual(d.stages.slice(count),hidden);assert.deepEqual(after.telemetry.dpiStages,request(count));
  const writes=d.sent.map((p,i)=>p[0]===0xa7&&p[1]===0x23?i:-1).filter(i=>i>=0);
  for(let i=0;i<writes.length;i++){
   const between=d.sent.slice(writes[i]+1,writes[i+1]??d.sent.length);assert.deepEqual([...between[0].slice(0,3)],[0xa7,0x24,i]);
   assert.ok(between.filter(p=>p[0]===0xa1).length>=2);for(let index=0;index<5;index++)assert.ok(between.filter(p=>isGet(p)&&p[2]===index).length>=2);
  }
  await s.setDpiTable(request(count),consent);assert.equal(sets(d).length,count);
 });
});

test('Nape DPI raw words and packet literals separate hidden u16 from visible grid',()=>{
 const b=new Uint8Array(38);b.set([0xa7,0x24,0xff,0xff],3);const v=new DataView(b.buffer,3,32);
 assert.equal(codec.decodeNapeStoredDpiValue(v),65535);assert.throws(()=>codec.decodeNapeDpiValue(v));
 assert.deepEqual(codec.encodeNapeDpiStageValue(4,4000),Uint8Array.from([167,35,4,160,15,...Array(27).fill(0)]));
 for(let value=400;value<=4000;value+=50)assert.deepEqual(codec.captureNapeDpiTable([row(value)],1),[value]);
});

for(const receiver of [false,true])test(`Nape ${receiver} unavailable hidden words preserve scalar fallback and refresh retries`,async()=>{
 const d=new Mouse(receiver);d.missingHidden=true;await use(d,async(s,state)=>{
  assert.equal(state.dpiTable,undefined);const io=d.sent.length;await assert.rejects(s.setDpiTable(request(3),consent),/scope/);assert.equal(d.sent.length,io);
  await s.setDpiStage(1,1000,consent);await s.setPollingRate(500,consent);await s.setSettingGroup('trackballOrientation',{degrees:225},consent);await s.setSettingGroup('activeLayer',{layer:1},consent);
  assert.equal(d.stages[0],1000);d.missingHidden=false;const refreshed=await s.read();assert.ok(refreshed.dpiTable);
  await s.setDpiStage(1,1100,consent);await s.setDpiTable(request(3),consent);assert.deepEqual(d.stages.slice(3),[401,32768]);
 });
});
test('Nape hidden availability drop between initial snapshots withholds table without killing scalar connection',async()=>{
 const d=new Mouse();let hidden=0;d.hook=p=>{if(isGet(p)&&p[2]===3&&++hidden===2)return false;};
 await use(d,async(s,state)=>{assert.equal(state.dpiTable,undefined);await s.setDpiStage(1,900,consent);assert.equal(d.stages[0],900);});
});
for(const phase of ['preflight','after-first-set'])test(`Nape hidden availability ${phase} cannot remove table protection`,async()=>{
 const d=new Mouse();await use(d,async(s)=>{
  let published=0;s.addEventListener('statechange',()=>published++);
  if(phase==='preflight')d.missingHidden=true;else d.afterWrite=()=>{d.missingHidden=true;};
  await assert.rejects(s.setDpiTable(request(3),consent),/unavailable|stopped/);assert.equal(sets(d).length,phase==='preflight'?0:1);assert.equal(published,0);
  const io=d.sent.length;await assert.rejects(s.read());assert.equal(d.sent.length,io);
 });
});

const drifts=[['count',d=>d.count=2],['active',d=>d.active=0],['firmware',d=>d.firmware='different'],['layer',d=>d.layer=2],['layer-count',d=>d.layerCount=2],
 ['current-orientation',d=>d.layerAngles[1]=6],['other-orientation',d=>d.layerAngles[2]=7],['usb-rate',d=>d.usb=4],['rf-rate',d=>d.rf=3],['usb-mask',d=>d.usbMask=0x7f],['rf-mask',d=>d.rfMask=0x3f],
 ['receiver-identity',d=>{d.slots[1]={...d.slots[0]};d.slots[0].status=0;}],['buttons',d=>d.keymaps[2][6]++],['encoders',d=>d.encoders[2][1]++],['gestures',d=>d.gestures[3]++],
 ...Array.from({length:5},(_,i)=>[`stored-word${i}`,d=>d.stages[i]+=50])];
for(const phase of ['preflight','after-first-set'])for(const [name,change]of drifts)test(`Nape table ${phase} preserves ${name}`,async()=>{
 const d=new Mouse(true);await use(d,async(s)=>{
  let published=0;s.addEventListener('statechange',()=>published++);
  if(phase==='preflight')change(d);else d.afterWrite=()=>change(d);
  await assert.rejects(s.setDpiTable(request(3),consent));assert.equal(sets(d).length,phase==='preflight'?0:1);assert.equal(published,0);
 });
});

test('Nape table strict requests and consent reject before I/O',async()=>{const d=new Mouse();await use(d,async(s)=>{
 const io=d.sent.length;const bad=[null,[],Array(3),request(2),request(4)];
 const sparse=request(3);delete sparse[2];bad.push(sparse);
 for(const key of ['extra',Symbol('extra')]){const a=request(3);Object.defineProperty(a,key,{value:1});bad.push(a);const b=request(3);Object.defineProperty(b[0],key,{value:1});bad.push(b);}
 for(const x of [0,399,425,4001,NaN,Infinity,'400'])bad.push([row(x),row(800),row(1200)]);
 bad.push([{x:400,y:450},row(800),row(1200)]);
 for(const a of bad)await assert.rejects(s.setDpiTable(a,consent));await assert.rejects(s.setDpiTable(request(3)));assert.equal(d.sent.length,io);assert.equal(sets(d).length,0);
});});
test('Nape table captures length once, row references before getters, and every axis once',async()=>{
 const d=new Mouse();await use(d,async(s)=>{
  let lengths=0;const reads=Array.from({length:3},()=>[0,0]),a=request(3).map((r,i)=>({get x(){reads[i][0]++;if(i===0){a[2]=row(425);a.length=1;}return r.x;},get y(){reads[i][1]++;return r.y;}}));
  const p=new Proxy(a,{get(t,k,r){if(k==='length')lengths++;return Reflect.get(t,k,r);}});
  assert.deepEqual((await s.setDpiTable(p,consent)).telemetry.dpiStages,request(3));assert.equal(lengths,1);assert.ok(reads.every(r=>r[0]===1&&r[1]===1));
  const fail=new Error('axis failed');let pending;const io=d.sent.length;assert.doesNotThrow(()=>pending=s.setDpiTable([{get x(){throw fail;},y:400},row(800),row(1200)],consent));await assert.rejects(pending,e=>e===fail);assert.equal(d.sent.length,io);
 });
});
test('Nape table caller mutation and queued displayed snapshots remain isolated',async()=>{
 const d=new Mouse();await use(d,async(s)=>{const a=request(3),first=s.setDpiTable(a,consent);a[0].x=425;a.length=1;const second=s.setDpiTable([row(800),row(900),row(1000)],consent);
  const result=await Promise.allSettled([first,second]);assert.equal(result[0].status,'fulfilled');assert.deepEqual(result[0].value.telemetry.dpiStages,request(3));assert.equal(result[1].status,'rejected');assert.equal(sets(d).length,3);
 });
});
test('Nape table reentrant getter cannot authorize an edit after a queued refresh changes display',async()=>{
 const d=new Mouse();await use(d,async(s)=>{let reading;const a=request(3);a[0]={get x(){d.stages[0]=900;reading=s.read();return 4000;},y:4000};
  const operation=s.setDpiTable(a,consent);await reading;await assert.rejects(operation,/changed since display/);assert.equal(sets(d).length,0);
 });
});
for(const receiver of [false,true])test(`Nape table throwing consent ${receiver} rejects asynchronously without I/O or row access`,async()=>{
 const d=new Mouse(receiver);await use(d,async(s)=>{
  const failure=new Error('consent getter failed');let confirms=0,axes=0,pending;const a=request(3);a[0]={get x(){axes++;return 4000;},y:4000};const io=d.sent.length;
  assert.doesNotThrow(()=>{pending=s.setDpiTable(a,{get confirm(){confirms++;throw failure;}});});
  assert.ok(pending instanceof Promise);await assert.rejects(pending,e=>e===failure);assert.equal(confirms,1);assert.equal(axes,0);assert.equal(d.sent.length,io);
  assert.ok((await s.read()).dpiTable);await s.setDpiTable(request(3),consent);assert.equal(sets(d).length,3);
 });
});
test('Nape table reads consent once and does not inspect rows when unconfirmed',async()=>{
 const d=new Mouse();await use(d,async(s)=>{let confirms=0,rowAccesses=0;const a=new Proxy(request(3),{get(t,k,r){rowAccesses++;return Reflect.get(t,k,r);}}),io=d.sent.length;
  await assert.rejects(s.setDpiTable(a,{get confirm(){confirms++;return false;}}),/confirmation/);assert.equal(confirms,1);assert.equal(rowAccesses,0);assert.equal(d.sent.length,io);
  confirms=0;await s.setDpiTable(request(3),{get confirm(){confirms++;return true;}});assert.equal(confirms,1);
 });
});
for(const nested of ['read','scalar','cancel'])test(`Nape table consent reentrancy ${nested} retains the original display authority`,async()=>{
 const d=new Mouse();await use(d,async(s)=>{let operation,confirms=0;const io=d.sent.length;
  const outer=s.setDpiTable(request(3),{get confirm(){confirms++;if(nested==='read'){d.stages[0]=900;operation=s.read();}else if(nested==='scalar')operation=s.setDpiStage(1,900,consent);else s.cancel();return true;}});
  await operation;await assert.rejects(outer,nested==='cancel'?/cancel/:/changed since display/);assert.equal(confirms,1);assert.equal(sets(d).length,nested==='scalar'?1:0);if(nested==='cancel')assert.equal(d.sent.length,io);
 });
});
test('Nape table consent cannot clear the captured explicit-refresh requirement through a nested read',async()=>{
 const d=new Mouse();await use(d,async(s)=>{
  const queued=await Promise.allSettled([s.setDpiStage(1,900,consent),s.setDpiTable(request(3),consent)]);assert.equal(queued[0].status,'fulfilled');assert.equal(queued[1].status,'rejected');
  let reading,confirms=0;const mutations=d.mutations.length;
  const outer=s.setDpiTable(request(3),{get confirm(){confirms++;reading=s.read();return true;}});await reading;await assert.rejects(outer,/changed since display/);assert.equal(confirms,1);assert.equal(d.mutations.length,mutations);
  await s.read();await s.setDpiTable(request(3),consent);assert.equal(sets(d).length,4);
 });
});
for(const phase of ['getter','preflight','first-set','second-set','publication'])test(`Nape table cancel ${phase} stops I/O and success`,async()=>{
 const d=new Mouse();await use(d,async(s)=>{let stopped,published=0;const a=request(3);
  if(phase==='getter')a[0]={get x(){s.cancel();stopped=d.sent.length;return 4000;},y:4000};
  s.addEventListener('statechange',()=>{published++;if(phase==='publication'){s.cancel();stopped=d.sent.length;}});
  d.hook=p=>{if(phase==='preflight'&&p[0]===0xa1||phase==='first-set'&&p[0]===0xa7&&p[1]===0x23||phase==='second-set'&&p[0]===0xa7&&p[1]===0x23&&p[2]===1){s.cancel();stopped=d.sent.length;return false;}};
  await assert.rejects(s.setDpiTable(a,consent),/cancel/);assert.equal(d.sent.length,stopped);assert.equal(published,phase==='publication'?1:0);assert.equal(sets(d).length,phase==='publication'?3:phase==='second-set'?1:0);
  await assert.rejects(s.read());assert.equal(d.sent.length,stopped);
 });
});
for(const fault of ['ignore','second-send-fail','target-read','mapping-lost'])test(`Nape table partial ${fault} is never retried or rolled back`,async()=>{
 const d=new Mouse();await use(d,async(s)=>{let published=0;s.addEventListener('statechange',()=>published++);
  if(fault==='ignore')d.ignoreWrites=true;
  d.hook=p=>{if(fault==='second-send-fail'&&p[0]===0xa7&&p[1]===0x23&&p[2]===1)throw new Error('second failed');if(fault==='target-read'&&sets(d).length&&isGet(p))return false;};
  if(fault==='mapping-lost')d.afterWrite=()=>d.drop.add('buttons');
  await assert.rejects(s.setDpiTable(request(3),consent),/stopped|timed out|failed/);assert.equal(sets(d).length,1);assert.equal(published,0);
  assert.equal(d.sent.filter(p=>p[0]===0xa7&&[0x22,0x3d].includes(p[1])).length,0);const io=d.sent.length;await assert.rejects(s.read());assert.equal(d.sent.length,io);
 });
});

test('Nape all-five qualification retains source100ms pacing including completion',async()=>{
 const d=new Mouse(false,2,1),s=createNapeSession(d,{confirmRead:true,timeoutMs:100});const reads=[],polls=[];
 d.hook=p=>{if(isGet(p))reads.push({stage:p[2],at:performance.now()});if(p[0]===0xa7&&p[1]===0x0d)polls.push(performance.now());};
 try{await s.connect();assert.deepEqual(reads.map(r=>r.stage),[0,1,2,3,4,0,1,2,3,4]);
  for(let block=0;block<2;block++){for(let i=1;i<5;i++)assert.ok(reads[block*5+i].at-reads[block*5+i-1].at>=90);assert.ok(polls[block]-reads[block*5+4].at>=90);}
 }finally{await s.disconnect();}
 for(const value of [-1,1.5,1001,NaN])assert.throws(()=>createNapeSession(new Mouse(),{dpiReadIntervalMs:value}),/interval/);
});
test('Nape cancellation during source pacing stops the next hidden read',async()=>{
 const d=new Mouse(false,2,1),s=createNapeSession(d,{confirmRead:true,timeoutMs:100});let stopped;
 d.hook=p=>{if(isGet(p)&&p[2]===3)setTimeout(()=>{s.cancel();stopped=d.sent.length;},10);};
 try{await assert.rejects(s.connect(),/cancel/);assert.equal(d.sent.length,stopped);assert.equal(d.sent.filter(p=>isGet(p)&&p[2]===4).length,0);}finally{await s.disconnect();}
});

for(const receiver of [false,true])test(`Nape mounted shared fixed-count editor ${receiver} preserves hidden words`,async()=>{
 const React=(await import('react')).default,{JSDOM}=await import('jsdom'),dom=new JSDOM('<!doctype html><html><body><main id="fixed"></main></body></html>',{url:'https://nape-fixed.invalid/'});
 const keys=['window','document','HTMLElement','HTMLInputElement','Node','navigator','IS_REACT_ACT_ENVIRONMENT'],originals=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 const d=new Mouse(receiver,2,1),s=session(d);let mounted,pending;try{
  const state=await s.connect(),memory=d.known(),hidden=d.stages.slice(2);for(const k of keys)Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:k==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[k]});
  const {createRoot}=await import('react-dom/client'),{DpiTableControl}=await vite.ssrLoadModule('/components/mouse-controls/hardware-settings.tsx'),store=createDpiDraftStore(),node=dom.window.document.getElementById('fixed'),commands=[];
  for(const axis of ['x','y'])store.dispatch({type:'edit',source:dpiTableSource(state,'nape-fixed',{stage:1,axis}),raw:'4000'});
  mounted=createRoot(node);await React.act(async()=>mounted.render(React.createElement(DpiTableControl,{state,enabled:true,sessionId:'nape-fixed',draftStore:store,onApplyValue:()=>assert.fail('must preserve active'),onApply:command=>{assert.equal(canDispatchHardwareCommand(state,s,command),true);commands.push(command);pending=performHardwareCommand(s,command);return pending;}})));
  assert.equal(node.querySelectorAll('[data-stage]').length,2);const save=[...node.querySelectorAll('button')].find(b=>/保存全部|Save all/.test(b.textContent)),add=[...node.querySelectorAll('button')].find(b=>/添加档位|Add stage/.test(b.textContent));assert.equal(save.disabled,false);assert.equal(add.disabled,true);
  await React.act(async()=>{save.click();await pending;});assert.equal(commands.length,1);assert.equal(commands[0].stages.length,2);assert.deepEqual(sets(d),[literal(0,4000)]);assert.deepEqual(d.stages.slice(2),hidden);assert.deepEqual(d.known(),memory);
 }finally{if(mounted)await React.act(async()=>mounted.unmount());for(const[k,v]of originals){if(v)Object.defineProperty(globalThis,k,v);else delete globalThis[k];}dom.window.close();await s.disconnect();}
});
