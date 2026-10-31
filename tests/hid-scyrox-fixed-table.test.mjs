import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {ScyroxSettingsDevice, SCYROX_SETTINGS_CASES} from './helpers/scyrox-settings-device.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
const vite=await createServer({root,resolve:{alias:{'@':root}},configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});
after(()=>vite.close());
const {createScyroxSession}=await vite.ssrLoadModule('/lib/protocols/scyrox-session.ts');
const {canApplyHardwareCommand,canDispatchHardwareCommand,performHardwareCommand}=await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const {dpiTableSource,dpiScalarSource,createDpiDraftStore}=await vite.ssrLoadModule('/lib/protocols/dpi-drafts.ts');
const consent={confirm:true};
const address=(sensor,index)=>(sensor==='3955'?6912:12)+index*(sensor==='3955'?6:4);
const unchanged=count=>Array.from({length:count},(_,i)=>({x:400*(i+1),y:400*(i+1)}));
const changed=(sensor,count)=>Array.from({length:count},()=>({x:sensor==='3955'?50000:30000,y:sensor==='3955'?50000:30000}));
const maxRecord=sensor=>sensor==='3955'?[167,97,167,97,17,52]:[87,87,136,31];
const minRecord=sensor=>sensor==='3955'?[0,0,0,0,0,85]:[0,0,0,85];
// Literal source-derived records above, and an independently framed report. No production encoder oracle.
function packet(sensor,index,record){const a=address(sensor,index),frame=new Uint8Array(16);frame.set([7,0,a>>8,a&255,record.length,...record]);frame[15]=(85-8-frame.slice(0,15).reduce((s,v)=>s+v,0))&255;return frame;}
function device({sensor='3950',count=3,active=2,...options}={}){
 const d=new ScyroxSettingsDevice({mid:sensor==='3955'?5:1,sensor,...options});d.scalar(2,count);d.scalar(4,active-1);
 for(let i=0;i<8;i++){
  if(i<count)d.dpi(i,400*(i+1),400*(i+1));
  else d.memory.fill(i%2?0xa5:0,address(sensor,i),address(sensor,i)+(sensor==='3955'?6:4));
 }
 return d;
}
const session=d=>createScyroxSession(d,{confirmRead:true,timeoutMs:100,settleMs:0});
async function connected(options={}){const d=device(options),s=session(d),state=await s.connect();return {d,s,state};}
function expectedMemory(d,sensor,request){const expected=d.memory.slice();request.forEach((_,i)=>expected.set(maxRecord(sensor),address(sensor,i)));return expected;}

for(const {mid,sensor} of SCYROX_SETTINGS_CASES)for(const receiver of [false,true])for(let count=1;count<=5;count++)for(let active=1;active<=count;active++)test(`Scyrox table MID${mid} ${receiver?'receiver':'wired'} count${count} active${active}`,async()=>{
 const {d,s,state}=await connected({mid,sensor,receiver,count,active,fixedProfile:(count+active)%2===0});
 try{
  assert.equal(state.dpiTable.minStages,count);assert.equal(state.dpiTable.maxStages,count);assert.equal(state.dpiTable.axes,'linked');
  if(sensor==='3955'){assert.equal(state.dpiTable.values.length,46000);assert.equal(state.dpiTable.values.includes(42001),false);assert.equal(state.dpiTable.values.at(-1),50000);}
  const requested=changed(sensor,count),expected=expectedMemory(d,sensor,requested),initial=d.io.length;
  const result=await s.setDpiTable(requested,consent);
  assert.deepEqual(d.memory,expected);assert.deepEqual(result.telemetry.dpiStages,requested);assert.equal(result.activeDpiStage.current,active);assert.equal(d.memory[2],count);assert.equal(d.memory[4],active-1);
  assert.equal(result.telemetry.activeProfile,(count+active)%2===0?undefined:2);assert.equal(d.writes().length,count);
  for(let i=0;i<count;i++)assert.deepEqual(d.writes()[i],packet(sensor,i,maxRecord(sensor)));
  const io=d.io.slice(initial),writePositions=io.flatMap((q,i)=>q[0]===7?[i]:[]);
  for(let i=0;i<writePositions.length;i++){
   const at=writePositions[i],next=writePositions[i+1]??io.length,between=io.slice(at+1,next);
   assert.equal(between[0][0],8);assert.equal(between[0][2]*256+between[0][3],address(sensor,i));assert.equal(between[0][4],maxRecord(sensor).length);
   assert.equal(between.filter(q=>q[0]===1).length,4);assert.equal(between.filter(q=>q[0]===14).length,4);assert.equal(between.filter(q=>q[0]===8).length,sensor==='3955'?151:141);
  }
 }finally{await s.disconnect();}
});
for(const sensor of ['3950','3955'])test(`${sensor} literal packet, semantic noop, and unchanged alternate encoding`,async()=>{
 const {d,s}=await connected({sensor,count:3,active:2});try{
  const min=sensor==='3950'?50:1,request=unchanged(3);request[0]={x:min,y:min};
  await s.setDpiTable(request,consent);
  assert.deepEqual([...d.writes()[0]],sensor==='3950'?[7,0,0,12,4,0,0,0,85,0,0,0,0,0,0,225]:[7,0,27,0,6,0,0,0,0,0,85,0,0,0,0,208]);
  assert.deepEqual(d.writes()[0],packet(sensor,0,minRecord(sensor)));
  // Mode1 raw(800/2/step)-1 is an alternate valid representation of unchanged 800.
  const alternate=sensor==='3950'?[7,7,17,54]:[143,1,143,1,17,36];
  d.memory.set(alternate,address(sensor,1));await s.read();
  const before=d.memory.slice(),count=d.writes().length;await s.setDpiTable(request,consent);assert.equal(d.writes().length,count);assert.deepEqual(d.memory,before);
  request[2]={x:sensor==='3950'?30000:50000,y:sensor==='3950'?30000:50000};await s.setDpiTable(request,consent);assert.deepEqual([...d.memory.slice(address(sensor,1),address(sensor,1)+alternate.length)],alternate);
 }finally{await s.disconnect();}
});
for(const sensor of ['3950','3955'])for(const count of [6,7,8])test(`${sensor} count${count} remains scalar-readable without table`,async()=>{
 const {d,s,state}=await connected({sensor,count,active:count});try{assert.equal(state.dpiTable,undefined);assert.ok(state.dpi);assert.equal(state.telemetry.dpiStages.length,count);const io=d.io.length;await assert.rejects(s.setDpiTable(changed(sensor,count),consent),/scope/);assert.equal(d.io.length,io);}finally{await s.disconnect();}
});
for(const sensor of ['3950','3955'])test(`${sensor} split observations keep scalar fallback and can become linked`,async()=>{
 const d=device({sensor});d.dpi(1,800,sensor==='3950'?1000:801);const s=session(d);try{let state=await s.connect();assert.equal(state.dpiTable,undefined);assert.ok(state.dpi);assert.notEqual(state.telemetry.dpiX,state.telemetry.dpiY);const io=d.io.length;await assert.rejects(s.setDpiTable(changed(sensor,3),consent),/scope/);assert.equal(d.io.length,io);state=await s.setDpiStage(2,800,consent);assert.equal(state.dpiTable.axes,'linked');}finally{await s.disconnect();}
});
for(const sensor of ['3950','3955'])test(`${sensor} strict malformed table requests reject before I/O`,async()=>{
 const {d,s}=await connected({sensor});try{
  const sparse=unchanged(3),extra=unchanged(3);delete sparse[2];extra.extra=1;
  const bad=[null,[],Array(3),unchanged(2),unchanged(4),sparse,extra];
  for(const value of [0,-1,1.5,NaN,Infinity,'800',sensor==='3950'?801:42001,sensor==='3950'?30050:50002])bad.push([{x:value,y:value},...unchanged(3).slice(1)]);
  for(const row of [{x:800,y:850},{x:800,y:800,extra:1},Object.assign(Object.create({}),{x:800,y:800}),{x:800},{y:800},null])bad.push([row,...unchanged(3).slice(1)]);
  const io=d.io.length;for(const request of bad)await assert.rejects(s.setDpiTable(request,consent));await assert.rejects(s.setDpiTable(unchanged(3)));assert.equal(d.io.length,io);assert.equal(d.writes().length,0);
 }finally{await s.disconnect();}
});
for(const sensor of ['3950','3955'])test(`${sensor} captures array length once, all row refs first, each axis once`,async()=>{
 const {d,s}=await connected({sensor});try{
  let lr=0,xr=0,yr=0;const request=unchanged(3).map(row=>({get x(){xr++;return row.x;},get y(){yr++;return row.y;}}));
  const proxy=new Proxy(request,{get(target,key,receiver){if(key==='length')return ++lr===1?3:1;return Reflect.get(target,key,receiver);}});await s.setDpiTable(proxy,consent);assert.equal(lr,1);assert.equal(xr,3);assert.equal(yr,3);
  const captured=unchanged(3),expected=unchanged(3);expected[0]={x:1600,y:1600};captured[0]={get x(){captured[2]={x:NaN,y:NaN};captured.length=1;return 1600;},get y(){return 1600;}};assert.deepEqual((await s.setDpiTable(captured,consent)).telemetry.dpiStages,expected);
  const later=changed(sensor,3),operation=s.setDpiTable(later,consent);later[0].x=0;later.length=0;assert.deepEqual((await operation).telemetry.dpiStages,changed(sensor,3));
  const failure=new Error('getter failure'),throwing=unchanged(3);throwing[0]={get x(){throw failure;},y:400};let pending;const io=d.io.length;assert.doesNotThrow(()=>pending=s.setDpiTable(throwing,consent));await assert.rejects(pending,e=>e===failure);assert.equal(d.io.length,io);
 }finally{await s.disconnect();}
});
for(const kind of ['axis','length','consent'])test(`Scyrox ${kind} reentrant getter pins prior private display`,async()=>{
 const {d,s}=await connected();let nested;try{
  const request=unchanged(3);let input=request,permission=consent;
  const reenter=()=>{nested=s.setDpiStage(1,1600,consent);};
  if(kind==='axis')request[0]={get x(){reenter();return 400;},y:400};
  if(kind==='length')input=new Proxy(request,{get(target,key,receiver){if(key==='length')reenter();return Reflect.get(target,key,receiver);}});
  if(kind==='consent')permission={get confirm(){reenter();return true;}};
  const table=s.setDpiTable(input,permission);await nested;await assert.rejects(table,/queued|Refresh/);assert.equal(d.writes().length,1);assert.equal(d.memory[12],31);
 }finally{await s.disconnect();}
});
for(const fault of ['count','active','visible','hidden','color','shortcut','macro','profile','pairing','mid','transport'])test(`Scyrox stale ${fault} prevents all table writes`,async()=>{
 const {d,s}=await connected();try{
  if(fault==='count')d.scalar(2,2);if(fault==='active')d.scalar(4,0);if(fault==='visible')d.dpi(0,800,800);if(fault==='hidden')d.memory[40]^=1;if(fault==='color')d.memory[44]^=1;if(fault==='shortcut')d.memory[300]^=1;if(fault==='macro')d.memory[768]^=1;if(fault==='profile')d.profile++;if(fault==='pairing')d.rfid[0]++;if(fault==='mid')d.mid=10;if(fault==='transport')d.transport=1;
  await assert.rejects(s.setDpiTable(changed('3950',3),consent),/changed|Refresh|profile/);assert.equal(d.writes().length,0);
 }finally{await s.disconnect();}
});
for(const sensor of ['3950','3955'])for(const ordinal of [1,2,3])for(const fault of ['ignore','other','hidden','color','shortcut','macro','count','active','profile','pairing','lost-read','send-fail'])test(`${sensor} record${ordinal} ${fault} stops partial save`,async()=>{
 const {d,s}=await connected({sensor});let published=0;try{
  s.addEventListener('statechange',()=>published++);let fired=false;
  d.onSend=q=>{
   if(q[0]===7&&d.writes().length===ordinal){if(fault==='send-fail')throw Error('injected send fail');if(fault==='ignore')d.ignoreWrite=true;}
   if(q[0]===8&&d.writes().length===ordinal&&!fired){fired=true;if(fault==='lost-read')return false;
    if(fault==='other')d.dpi((ordinal)%3,2000,2000);if(fault==='hidden')d.memory[address(sensor,7)]^=1;if(fault==='color')d.memory[44]^=1;if(fault==='shortcut')d.memory[300]^=1;if(fault==='macro')d.memory[768]^=1;if(fault==='count')d.scalar(2,2);if(fault==='active')d.scalar(4,0);if(fault==='profile')d.profile++;if(fault==='pairing')d.rfid[0]++;
   }
  };
  await assert.rejects(s.setDpiTable(changed(sensor,3),consent));assert.equal(d.writes().length,ordinal);assert.equal(published,0);
  const io=d.io.length;await assert.rejects(s.read());assert.equal(d.io.length,io);
 }finally{await s.disconnect();}
});
for(const phase of ['getter','preflight','post-set','post-get','publication'])test(`Scyrox cancellation ${phase}`,async()=>{
 const {d,s}=await connected();let stoppedAt,published=0;try{
  const request=changed('3950',3);if(phase==='getter')request[0]={get x(){s.cancel();stoppedAt=d.io.length;return 30000;},y:30000};
  s.addEventListener('statechange',()=>{published++;if(phase==='publication'){s.cancel();stoppedAt=d.io.length;}});
  d.onSend=q=>{if(phase==='preflight'&&q[0]===1||phase==='post-set'&&q[0]===7||phase==='post-get'&&q[0]===8&&d.writes().length){s.cancel();stoppedAt=d.io.length;}};
  await assert.rejects(s.setDpiTable(request,consent),/cancel/);assert.equal(d.io.length,stoppedAt);assert.equal(published,phase==='publication'?1:0);assert.equal(d.writes().length,['getter','preflight'].includes(phase)?0:phase==='publication'?3:1);
 }finally{await s.disconnect();}
});
test('Scyrox queued table cannot inherit an earlier completed table display',async()=>{const {d,s}=await connected();try{const results=await Promise.allSettled([s.setDpiTable(changed('3950',3),consent),s.setDpiTable(unchanged(3),consent)]);assert.equal(results[0].status,'fulfilled');assert.equal(results[1].status,'rejected');assert.equal(d.writes().length,3);}finally{await s.disconnect();}});
for(const sensor of ['3950','3955'])test(`${sensor} public state mutations cannot widen table policy`,async()=>{const {d,s,state}=await connected({sensor});try{state.dpiTable.maxStages=8;state.telemetry.dpiStages.push({x:1,y:1});const io=d.io.length;await assert.rejects(s.setDpiTable(changed(sensor,4),consent));assert.equal(d.io.length,io);await s.setDpiTable(changed(sensor,3),consent);assert.equal(d.writes().length,3);}finally{await s.disconnect();}});
for(const sensor of ['3950','3955'])for(const fixedProfile of [false,true])test(`${sensor} ${fixedProfile?'fixed':'mutable'} profile remains guarded`,async()=>{const {d,s}=await connected({sensor,fixedProfile});try{await s.setDpiTable(changed(sensor,3),consent);assert.equal(d.profile,2);assert.ok(d.io.every(q=>![5,6,9,15].includes(q[0])));}finally{await s.disconnect();}});

for(const sensor of ['3950','3955'])test(`${sensor} mounted shared table saves literal row and preserves hidden slots`,async()=>{
 const React=(await import('react')).default,{JSDOM}=await import('jsdom'),dom=new JSDOM('<!doctype html><html><body><main id="table"></main></body></html>',{url:'https://scyrox-table.invalid/'});
 const keys=['window','document','HTMLElement','HTMLInputElement','Node','navigator','IS_REACT_ACT_ENVIRONMENT'],originals=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 const {d,s,state}=await connected({sensor,count:5,active:2});let mounted,pending;try{
  for(const key of keys)Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:key==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[key]});
  const {createRoot}=await import('react-dom/client'),{DpiTableControl}=await vite.ssrLoadModule('/components/mouse-controls/hardware-settings.tsx'),store=createDpiDraftStore(),commands=[],node=dom.window.document.getElementById('table'),before=d.memory.slice();
  for(const axis of ['x','y'])store.dispatch({type:'edit',source:dpiTableSource(state,'scyrox-table-ui',{stage:3,axis}),raw:'1600'});
  mounted=createRoot(node);await React.act(async()=>mounted.render(React.createElement(DpiTableControl,{state,enabled:true,sessionId:'scyrox-table-ui',draftStore:store,onApplyValue:()=>assert.fail('table must preserve active'),onApply:command=>{assert.equal(canApplyHardwareCommand(state,command),true);assert.equal(canDispatchHardwareCommand(state,s,command),true);commands.push(structuredClone(command));pending=performHardwareCommand(s,command);return pending;}})));
  assert.equal(node.querySelectorAll('[data-stage]').length,5);const save=[...node.querySelectorAll('button')].find(item=>/保存全部|Save all/.test(item.textContent)),add=[...node.querySelectorAll('button')].find(item=>/添加档位|Add stage/.test(item.textContent));assert.equal(add.disabled,true);assert.equal(save.disabled,false);
  await React.act(async()=>{save.click();await pending;});assert.equal(commands.length,1);assert.equal(d.writes().length,1);assert.deepEqual(commands[0].stages[2],{x:1600,y:1600});
  before.set(sensor==='3950'?[31,31,0,23]:[63,6,63,6,0,203],address(sensor,2));assert.deepEqual(d.memory,before);assert.equal(d.memory[4],1);assert.equal(d.memory[2],5);
 }finally{if(mounted)await React.act(async()=>mounted.unmount());for(const[key,descriptor]of originals){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}dom.window.close();await s.disconnect();}
});
for(const sensor of ['3950','3955'])test(`${sensor} mounted shared controls preserve split scalar fallback`,async()=>{
 const React=(await import('react')).default,{JSDOM}=await import('jsdom'),dom=new JSDOM('<!doctype html><html><body><main id="split"></main></body></html>',{url:'https://scyrox-split.invalid/'});
 const keys=['window','document','HTMLElement','HTMLInputElement','Node','navigator','IS_REACT_ACT_ENVIRONMENT'],originals=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 const d=device({sensor}),s=session(d);let mounted,pending;try{
  d.dpi(1,800,sensor==='3950'?1000:801);const state=await s.connect();assert.equal(state.dpiTable,undefined);
  for(const key of keys)Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:key==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[key]});
  const {createRoot}=await import('react-dom/client'),{HardwareControls}=await vite.ssrLoadModule('/components/mouse-controls/hardware-controls.tsx'),store=createDpiDraftStore(),node=dom.window.document.getElementById('split'),before=d.memory.slice();
  store.dispatch({type:'edit',source:dpiScalarSource(state,'scyrox-split-ui',2),raw:'1600'});
  mounted=createRoot(node);await React.act(async()=>mounted.render(React.createElement(HardwareControls,{state,connected:true,dpiSessionId:'scyrox-split-ui',dpiDraftStore:store,onApplyCommand:()=>assert.fail('split fallback must not dispatch table'),onApply:(kind,value,stage)=>{assert.equal(kind,'dpiStage');assert.equal(stage,2);pending=s.setDpiStage(stage,value,consent);return pending;}})));
  assert.equal([...node.querySelectorAll('button')].some(button=>/保存全部|Save all/.test(button.textContent)),false);assert.ok(node.textContent.includes(sensor==='3950'?'Y 1,000':'Y 801'));
  const input=node.querySelector('input[aria-label="Stage 2 DPI"], input[aria-label="档位 2 DPI"]');assert.ok(input);assert.equal(input.value,'1600');assert.equal(input.disabled,false);
  const save=[...node.querySelectorAll('.mc-dpi-editor button')].find(button=>/^(保存|Save)$/.test(button.textContent));assert.equal(save.disabled,false);await React.act(async()=>{save.click();await pending;});
  assert.equal(d.writes().length,1);before.set(sensor==='3950'?[31,31,0,23]:[63,6,63,6,0,203],address(sensor,1));assert.deepEqual(d.memory,before);
 }finally{if(mounted)await React.act(async()=>mounted.unmount());for(const[key,descriptor]of originals){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}dom.window.close();await s.disconnect();}
});
for(const sensor of ['3950','3955'])test(`${sensor} table ignores invalid optional domains while preserving bytes`,async()=>{
 const d=device({sensor});for(const at of [10,76,78,80,82,169,173,183,189,191,225])d.memory[at+1]^=1;
 const s=session(d);try{const state=await s.connect(),before=d.memory.slice();assert.equal(state.liftOffDistance,undefined);assert.equal(state.debounce,undefined);assert.equal(state.sleepTimeout,undefined);assert.ok(state.dpiTable);const request=unchanged(3);request[0]={x:1600,y:1600};await s.setDpiTable(request,consent);before.set(sensor==='3950'?[31,31,0,23]:[63,6,63,6,0,203],address(sensor,0));assert.deepEqual(d.memory,before);}finally{await s.disconnect();}
});
