import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
const root=fileURLToPath(new URL('..',import.meta.url));
const vite=await createServer({root,resolve:{alias:{'@':root}},configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});
after(()=>vite.close());
const {createNinjutsoSession,matchNinjutsoAdapter}=await vite.ssrLoadModule('/lib/protocols/ninjutso-session.ts');
const {canApplyHardwareCommand,canDispatchHardwareCommand,performHardwareCommand}=await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const {dpiTableSource,dpiScalarSource,createDpiDraftStore}=await vite.ssrLoadModule('/lib/protocols/dpi-drafts.ts');
const {canApplyHardwareValue,canDispatchHardwareWrite,performHardwareWrite}=await vite.ssrLoadModule('/lib/protocols/control-actions.ts');
const consent={confirm:true},pids=[0xae11,0xae12,0xae13,0xae14,0xae15,0xae16,0xae1c,0xae8c,0xae8a],receivers=[0xae1c,0xae8c,0xae8a];
const pairs=values=>values.map(x=>({x,y:x})),initial=count=>pairs([400,800,1600,3200].slice(0,count)),changed=(count,max)=>pairs([100,max,1650,3200].slice(0,count));
const channel=size=>({usagePage:0xff00,usage:1,inputReports:[],outputReports:[],children:[],featureReports:[{reportId:5,items:[{reportSize:8,reportCount:31}]},{reportId:4,items:[{reportSize:8,reportCount:size}]}]});
function checksum(raw){const total=raw.slice(0,-3).reduce((sum,byte)=>sum+byte,0);raw[raw.length-2]=total&255;raw[raw.length-1]=total>>8;return raw;}
function view(raw,noPrefix){const bytes=noPrefix?raw.slice(1):raw,container=new Uint8Array(bytes.length+15);container.fill(0xfe);container.set(bytes,7);return new DataView(container.buffer,7,bytes.length);}
// Synthetic direct source model; no production codec is the fixture/packet oracle.
class TableDevice extends EventTarget {
 constructor({pid=0xae8c,size=73,count=3,active=2,profile=1,noPrefix=false}={}){
  super();Object.assign(this,{vendorId:0x1915,productId:pid,productName:'Ignored label',collections:[channel(size)],opened:false,sends:[],receives:[],closes:0,profile,noPrefix});
  this.mousePid=pid===0xae8a?0xae14:receivers.includes(pid)?0xae11:pid;this.maximum=this.mousePid>=0xae14?30000:26000;this.firmware=[5,1,1,0xae];this.mouseFirmware=[6,1,17,0xae];this.online=1;
  this.raw=new Uint8Array(size+1);this.raw[0]=4;this.raw[1]=38;this.raw.set([this.mousePid&255,this.mousePid>>8,71,42,6,9,3],9);this.raw[16]=83;this.raw[18]=18;this.raw[19]=1;this.raw[20]=count;
  this.raw.set([7,0,15,0,31,0,63,0].slice(0,count*2),21);this.raw[29]=active-1;this.raw.set([1,2,1,0,2],30);this.raw[this.raw.length-3]=211;
  this.macros=new Map();for(let id=0;id<6;id++)this.macros.set((id<<3)|profile,id===2?[2,128,10,0,4,0,5,0,4]:[0]);
 }
 async open(){this.opened=true;}
 async close(){this.opened=false;this.closes++;}
 writes(){return this.sends.filter(q=>q.id===5&&[1,5,6,7,10,12,14,23,25,29,36,45].includes(q.data[0]));}
 async sendFeatureReport(id,input){
  assert.equal(this.opened,true);const data=[...input],q={id,data};this.sends.push(q);assert.equal(data.length,id===5?31:this.raw.length-1);await this.onSend?.(q);
  if(id===5&&data[0]===5){assert.deepEqual(data.slice(0,8),[5,0,0,1,0,this.profile,22,0]);assert.ok(data[8]>=1&&data[8]<=4);assert.ok(data.slice(17).every(v=>v===0));if(!this.ignoreWrite){this.raw[20]=data[8];this.raw.set(data.slice(9,17),21);}await this.afterWrite?.(q);}
  else if(id===5&&data[0]===14)this.raw[29]=data[8];
  else assert.ok([9,13,16,21,38,40].includes(data[0]),'No unreviewed operation');
 }
 async receiveFeatureReport(id){
  const q=this.sends.at(-1);assert.equal(q.id,id);assert.ok([9,13,16,21,38,40].includes(q.data[0]),'SET is never an ACK');this.receives.push(q);let raw;
  if(id===4&&q.data[0]===38){assert.equal(q.data[5],this.profile);raw=checksum(this.raw.slice());}
  else if(id===4){assert.equal(q.data[0],16);assert.equal(q.data[5]&7,this.profile);raw=new Uint8Array(this.raw.length);raw[0]=4;raw.set(q.data.slice(0,8),1);const data=this.macros.get(q.data[5])??[0],offset=q.data[1]*64;raw.set(data.slice(offset,q.data.length===703?data.length:offset+64),9);}
  else{raw=new Uint8Array(32);raw[0]=5;raw[1]=q.data[0];const values={9:q.data[6]===4?this.firmware:this.mouseFirmware,13:[this.profile],21:[83,0,0,this.online],40:[this.mousePid&255,this.mousePid>>8]};raw.set(values[q.data[0]],9);}
  if(this.onRead)raw=await this.onRead(raw,q);return view(raw,this.noPrefix);
 }
}
const session=d=>createNinjutsoSession(d,{confirmRead:true,timeoutMs:100,commandIntervalMs:0});
async function connected(options){const d=new TableDevice(options),s=session(d),state=await s.connect();return {d,s,state};}
// Literal reviewed words:100=01 00,26000=07 02,30000=57 02,1650=20 00,3200=3F 00.
function expectedPacket(count,profile,max){const words=[1,0,max===30000?87:7,2,32,0,63,0];words.fill(0,count*2);return {id:5,data:[5,0,0,1,0,profile,22,0,count,...words,...Array(14).fill(0)]};}
function assertCompleteReads(io,d){
 assert.equal(io.filter(q=>q.id===4&&q.data[0]===38).length,2);const addresses=io.filter(q=>q.id===4&&q.data[0]===16).map(q=>q.data[5]);
 for(let id=0;id<6;id++)assert.equal(addresses.filter(a=>a===(id<<3|d.profile)).length,d.raw.length===74?4:2);
 assert.equal(io.filter(q=>q.id===5&&q.data[0]===13).length,2);assert.equal(io.filter(q=>q.id===5&&q.data[0]===9).length,receivers.includes(d.productId)?4:2);
}
for(const pid of pids)for(const size of [73,703])for(const profile of [0,1,2])for(let count=1;count<=4;count++)for(let active=1;active<=count;active++)test(`Ninjutso table ${pid.toString(16)} size${size} profile${profile} count${count} active${active}`,async()=>{
 const {d,s,state}=await connected({pid,size,profile,count,active,noPrefix:(count+active)%2===0});try{
  assert.deepEqual(state.dpiTable,{min:100,max:d.maximum,step:50,minStages:count,maxStages:count,axes:'linked'});const before=d.raw.slice(),macros=structuredClone(d.macros),start=d.sends.length,request=changed(count,d.maximum),after=await s.setDpiTable(request,consent);
  assert.deepEqual(d.writes(),[expectedPacket(count,profile,d.maximum)]);before.set(expectedPacket(count,profile,d.maximum).data.slice(9,9+2*count),21);assert.deepEqual(d.raw,before);assert.deepEqual(d.macros,macros);assert.deepEqual(after.telemetry.dpiStages,request);assert.equal(after.activeDpiStage.current,active);assert.equal(after.telemetry.activeProfile,profile);assert.equal(after.hardwareVerified,false);
  const io=d.sends.slice(start),at=io.findIndex(q=>q.id===5&&q.data[0]===5);assertCompleteReads(io.slice(0,at),d);assertCompleteReads(io.slice(at+1),d);
 }finally{await s.disconnect();}
});
for(const size of [73,703])test(`Ninjutso size${size} no-op publishes fresh complete reads without SET`,async()=>{
 const {d,s}=await connected({size});try{let published=0;s.addEventListener('statechange',()=>published++);const start=d.sends.length,before=d.raw.slice();d.raw[16]=84;d.raw[17]=1;const result=await s.setDpiTable(initial(3),consent);assert.equal(result.telemetry.batteryPercent,84);assert.equal(result.telemetry.charging,true);assert.equal(published,1);assert.equal(d.writes().length,0);assertCompleteReads(d.sends.slice(start),d);before[16]=84;before[17]=1;assert.deepEqual(d.raw,before);}finally{await s.disconnect();}
});
for(const size of [73,703])for(const fault of ['dormant','visible50'])test(`Ninjutso size${size} ${fault} table fallback retains scalar policy`,async()=>{
 const d=new TableDevice({size});if(fault==='dormant')d.raw[27]=5;else d.raw.fill(0,21,23);const s=session(d);try{const state=await s.connect(),start=d.sends.length;assert.equal(state.dpiTable,undefined);assert.equal(!!state.dpi,fault==='visible50');assert.equal(state.activeDpiStage.current,2);assert.equal(state.telemetry.dpiStages[0].x,fault==='visible50'?50:400);await assert.rejects(s.setDpiTable(changed(3,d.maximum),consent),/scope/);assert.equal(d.sends.length,start);
  if(fault==='visible50'){assert.equal(state.dpi.min,100);const after=await s.setDpiStage(1,100,consent);assert.equal(after.dpiTable.min,100);assert.equal(d.raw[21],1);}else{await s.setActiveDpiStage(1,consent);assert.equal(d.raw[27],5);assert.equal(d.writes()[0].data[0],14);}
 }finally{await s.disconnect();}
});
test('Ninjutso strict table shape/domain/consent/display validation has zero I/O',async()=>{
 const d=new TableDevice(),s=session(d);try{await assert.rejects(s.setDpiTable(initial(3),consent),/scope/);assert.equal(d.sends.length,0);await s.connect();const sparse=initial(3),extra=initial(3);delete sparse[2];extra.extra=1;const bad=[null,[],Array(3),initial(2),initial(4),sparse,extra];
  for(const x of [0,50,99,101,26050,30000,NaN,Infinity,1.5,'800',null])bad.push([{x,y:x},...initial(3).slice(1)]);for(const row of [null,[],{x:800},{y:800},{x:800,y:850},{x:800,y:800,z:0},Object.assign(Object.create({}),{x:800,y:800})])bad.push([row,...initial(3).slice(1)]);
  const start=d.sends.length;for(const rows of bad)await assert.rejects(s.setDpiTable(rows,consent));for(const permission of [undefined,null,{},false,{confirm:1},{confirm:false}])await assert.rejects(s.setDpiTable(initial(3),permission));assert.equal(d.sends.length,start);assert.equal(d.writes().length,0);
 }finally{await s.disconnect();}
});
test('Ninjutso captures length/consent/axes once and all row refs before axes',async()=>{
 const {d,s}=await connected();try{let lengths=0,permissions=0,xs=0,ys=0;const rows=initial(3).map(row=>({get x(){xs++;return row.x;},get y(){ys++;return row.y;}})),input=new Proxy(rows,{get(target,key,receiver){if(key==='length')return ++lengths===1?3:1;return Reflect.get(target,key,receiver);}});await s.setDpiTable(input,{get confirm(){permissions++;return true;}});assert.equal(lengths,1);assert.equal(permissions,1);assert.equal(xs,3);assert.equal(ys,3);
  const request=initial(3),expected=initial(3);expected[0]={x:1200,y:1200};request[0]={get x(){request[2]={x:NaN,y:NaN};request.length=1;return 1200;},get y(){return 1200;}};assert.deepEqual((await s.setDpiTable(request,consent)).telemetry.dpiStages,expected);
  const mutable=changed(3,d.maximum),pending=s.setDpiTable(mutable,consent);mutable[0].x=0;mutable.length=0;assert.deepEqual((await pending).telemetry.dpiStages,changed(3,d.maximum));
 }finally{await s.disconnect();}
});
for(const kind of ['consent','length','row','axis','keys','prototype'])test(`Ninjutso ${kind} exceptions become rejected Promise without I/O`,async()=>{
 const {d,s}=await connected();try{const failure=Error('injected getter'),fail=()=>{throw failure;};let input=initial(3),permission=consent;
  if(kind==='consent')permission={get confirm(){fail();}};if(kind==='length')input=new Proxy(input,{get(target,key,receiver){return key==='length'?fail():Reflect.get(target,key,receiver);}});if(kind==='row')Object.defineProperty(input,1,{get:fail});if(kind==='axis')input[0]={get x(){fail();},y:400};if(kind==='keys')input[0]=new Proxy(input[0],{ownKeys:fail});if(kind==='prototype')input[0]=new Proxy(input[0],{getPrototypeOf:fail});
  let pending;const start=d.sends.length;assert.doesNotThrow(()=>{pending=s.setDpiTable(input,permission);});assert.ok(pending instanceof Promise);await assert.rejects(pending,e=>e===failure);assert.equal(d.sends.length,start);
 }finally{await s.disconnect();}
});
for(const kind of ['consent','length','row','axis'])test(`Ninjutso ${kind} reentrancy pins private display before getter`,async()=>{
 const {d,s}=await connected();let nested;try{const reenter=()=>{nested=s.setDpiStage(1,1200,consent);};let input=initial(3),permission=consent;
  if(kind==='consent')permission={get confirm(){reenter();return true;}};if(kind==='length')input=new Proxy(input,{get(target,key,receiver){if(key==='length')reenter();return Reflect.get(target,key,receiver);}});if(kind==='row')Object.defineProperty(input,0,{get(){reenter();return {x:400,y:400};}});if(kind==='axis')input[0]={get x(){reenter();return 400;},y:400};
  const pending=s.setDpiTable(input,permission);await nested;await assert.rejects(pending,/changed since/);assert.equal(d.writes().length,1);assert.equal(d.raw[21],23);
 }finally{await s.disconnect();}
});
function drift(d,fault){
 if(fault==='count')d.raw[20]=2;if(fault==='active')d.raw[29]=0;if(fault==='visible'||fault==='otherWord')d.raw[21]++;if(fault==='dormant')d.raw[27]++;if(fault==='gap')d.raw[d.raw.length-3]++;if(fault==='unknown')d.raw[12]++;if(fault==='button')d.raw[40]++;if(fault==='macro')d.macros.set((3<<3)|d.profile,[2,128,0,0,5,0,0,0,5]);if(fault==='profile')d.profile=2;if(fault==='paired')d.mousePid=0xae12;if(fault==='mouseFirmware')d.mouseFirmware[0]++;if(fault==='endpointFirmware')d.firmware[0]++;if(fault==='descriptor')d.collections[0].usagePage=1;if(fault==='offline')d.online=0;
}
for(const fault of ['count','active','visible','dormant','gap','unknown','macro','profile','paired','mouseFirmware','endpointFirmware','descriptor','offline'])test(`Ninjutso stale ${fault} stops table before SET`,async()=>{
 const {d,s}=await connected();try{drift(d,fault);await assert.rejects(s.setDpiTable(changed(3,d.maximum),consent));assert.equal(d.writes().length,0);}finally{await s.disconnect();}
});
for(const size of [73,703])for(const fault of ['ignored','otherWord','dormant','count','active','gap','button','unknown','macro','profile','paired','mouseFirmware','endpointFirmware','sendFailure','partialFailure','readFailure','checksum','unstable'])test(`Ninjutso size${size} ${fault} readback stops without publish/retry`,async()=>{
 const {d,s}=await connected({size});let published=0;try{s.addEventListener('statechange',()=>published++);if(fault==='ignored')d.ignoreWrite=true;d.afterWrite=()=>{drift(d,fault);if(fault==='sendFailure')throw Error('send failure');if(fault==='partialFailure'){d.raw.set([1,0,15,0,31,0],21);throw Error('partial failure');}};let reads=0;d.onRead=(raw,q)=>{if(d.writes().length&&q.id===4&&q.data[0]===38){reads++;if(fault==='readFailure')throw Error('read failure');if(fault==='checksum')raw[12]++;if(fault==='unstable'&&reads===2){raw[12]++;checksum(raw);}}return raw;};
  await assert.rejects(s.setDpiTable(changed(3,d.maximum),consent));assert.equal(d.writes().length,1);assert.equal(published,0);const start=d.sends.length;await assert.rejects(s.read());assert.equal(d.sends.length,start);
 }finally{await s.disconnect();}
});
for(const phase of ['consent','axis','preflight','post-set','post-get','publication'])test(`Ninjutso table cancellation ${phase}`,async()=>{
 const {d,s}=await connected();let published=0,stopped;try{let permission=consent;const rows=changed(3,d.maximum),stop=()=>{s.cancel();stopped=d.sends.length;};if(phase==='consent')permission={get confirm(){stop();return true;}};if(phase==='axis')rows[0]={get x(){stop();return 100;},y:100};d.onSend=q=>{if(phase==='preflight'&&q.id===5&&q.data[0]===9||phase==='post-set'&&q.id===5&&q.data[0]===5)stop();};d.onRead=(raw,q)=>{if(phase==='post-get'&&d.writes().length&&q.id===4&&q.data[0]===38)stop();return raw;};s.addEventListener('statechange',()=>{published++;if(phase==='publication')stop();});
  await assert.rejects(s.setDpiTable(rows,permission),/cancel/);assert.equal(d.sends.length,stopped);assert.equal(published,phase==='publication'?1:0);assert.equal(d.writes().length,['consent','axis','preflight'].includes(phase)?0:1);
 }finally{await s.disconnect();}
});
test('Ninjutso queued table cannot adopt an earlier completed edit',async()=>{const {d,s}=await connected();try{const result=await Promise.allSettled([s.setDpiTable(changed(3,d.maximum),consent),s.setDpiTable(initial(3),consent)]);assert.equal(result[0].status,'fulfilled');assert.equal(result[1].status,'rejected');assert.equal(d.writes().length,1);}finally{await s.disconnect();}});
test('Ninjutso returned state mutations cannot widen private table count/range',async()=>{const {d,s,state}=await connected();try{state.dpiTable.max=50000;state.dpiTable.min=50;state.dpiTable.maxStages=4;state.telemetry.dpiStages.push({x:400,y:400});const start=d.sends.length;await assert.rejects(s.setDpiTable(initial(4),consent));await assert.rejects(s.setDpiTable(pairs([50,800,1600]),consent));assert.equal(d.sends.length,start);await s.setDpiTable(changed(3,d.maximum),consent);assert.equal(d.writes().length,1);}finally{await s.disconnect();}});
test('Ninjutso unknown optional domains stay opaque through table save',async()=>{const d=new TableDevice();d.raw.set([77,78,79,0,80],30);const s=session(d);try{const state=await s.connect();assert.equal(state.motionSync,undefined);assert.equal(state.liftOffDistance,undefined);assert.equal(state.settingGroups,undefined);assert.ok(state.dpiTable);const before=d.raw.slice();await s.setDpiTable(changed(3,d.maximum),consent);before.set([1,0,7,2,32,0],21);assert.deepEqual(d.raw,before);}finally{await s.disconnect();}});
test('Ninjutso candidate, descriptor and receiver-pair exclusions stay unchanged',async()=>{
 for(const change of [d=>d.productId=0xae17,d=>d.vendorId=0x093a,d=>d.collections[0].usagePage=1,d=>d.collections.push(channel(73)),d=>d.collections[0].featureReports[0].items[0].reportCount=32,d=>d.collections[0].featureReports[1].items[0].reportCount=74]){const d=new TableDevice();change(d);assert.equal(matchNinjutsoAdapter(d),null);assert.throws(()=>session(d));assert.equal(d.sends.length,0);}
 for(const [pid,paired] of [[0xae1c,0xae14],[0xae8c,0xae14],[0xae8a,0xae11],[0xae8a,0xae17]]){const d=new TableDevice({pid});d.mousePid=paired;const s=session(d);try{await assert.rejects(s.connect());assert.equal(d.writes().length,0);}finally{await s.disconnect();}}
});
for(const pid of [0xae11,0xae8a])for(const size of [73,703])test(`Ninjutso ${pid.toString(16)} size${size} mounted shared table saves one packet and retains selection`,async()=>{
 const React=(await import('react')).default,{JSDOM}=await import('jsdom'),dom=new JSDOM('<!doctype html><html><body><main id="table"></main></body></html>',{url:'https://ninjutso-table.invalid/'}),keys=['window','document','HTMLElement','HTMLInputElement','Node','navigator','IS_REACT_ACT_ENVIRONMENT'],originals=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 const {d,s,state}=await connected({pid,size});let mounted,pending;try{
  for(const key of keys)Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:key==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[key]});
  const {createRoot}=await import('react-dom/client'),{DpiTableControl}=await vite.ssrLoadModule('/components/mouse-controls/hardware-settings.tsx'),store=createDpiDraftStore(),commands=[],node=dom.window.document.getElementById('table'),before=d.raw.slice();
  for(const axis of ['x','y'])store.dispatch({type:'edit',source:dpiTableSource(state,'ninjutso-table-ui',{stage:3,axis}),raw:'1650'});
  mounted=createRoot(node);await React.act(async()=>mounted.render(React.createElement(DpiTableControl,{state,enabled:true,sessionId:'ninjutso-table-ui',draftStore:store,onApplyValue:()=>assert.fail('table must retain active selection'),onApply:command=>{assert.equal(canApplyHardwareCommand(state,command),true);assert.equal(canDispatchHardwareCommand(state,s,command),true);commands.push(structuredClone(command));pending=performHardwareCommand(s,command);return pending;}})));
  assert.equal(node.querySelectorAll('[data-stage]').length,3);const save=[...node.querySelectorAll('button')].find(button=>/保存全部|Save all/.test(button.textContent)),add=[...node.querySelectorAll('button')].find(button=>/添加档位|Add stage/.test(button.textContent));assert.equal(add.disabled,true);assert.equal(save.disabled,false);for(const button of node.querySelectorAll('button[aria-label*="Remove"],button[aria-label*="删除"]'))assert.equal(button.disabled,true);
  await React.act(async()=>{save.click();await pending;});assert.equal(commands.length,1);assert.deepEqual(commands[0].stages,pairs([400,800,1650]));assert.deepEqual(d.writes(),[{id:5,data:[5,0,0,1,0,1,22,0,3,7,0,15,0,32,0,0,0,...Array(14).fill(0)]}]);before[25]=32;assert.deepEqual(d.raw,before);assert.equal(d.raw[20],3);assert.equal(d.raw[29],1);
 }finally{if(mounted)await React.act(async()=>mounted.unmount());for(const [key,descriptor]of originals){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}dom.window.close();await s.disconnect();}
});
for(const pid of [0xae11,0xae14])test(`Ninjutso ${pid.toString(16)} mounted shared visible50 scalar fallback stays usable`,async()=>{
 const React=(await import('react')).default,{JSDOM}=await import('jsdom'),dom=new JSDOM('<!doctype html><html><body><main id="fallback"></main></body></html>',{url:'https://ninjutso-fallback.invalid/'}),keys=['window','document','HTMLElement','HTMLInputElement','Node','navigator','IS_REACT_ACT_ENVIRONMENT'],originals=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 const d=new TableDevice({pid});d.raw.fill(0,21,23);const s=session(d);let mounted,pending;try{
  const state=await s.connect();assert.equal(state.dpiTable,undefined);assert.equal(state.dpi.min,100);
  for(const key of keys)Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:key==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[key]});
  const {createRoot}=await import('react-dom/client'),{HardwareControls}=await vite.ssrLoadModule('/components/mouse-controls/hardware-controls.tsx'),store=createDpiDraftStore(),node=dom.window.document.getElementById('fallback'),before=d.raw.slice();
  store.dispatch({type:'edit',source:dpiScalarSource(state,'ninjutso-fallback-ui',2),raw:'1200'});
  mounted=createRoot(node);await React.act(async()=>mounted.render(React.createElement(HardwareControls,{state,connected:true,dpiSessionId:'ninjutso-fallback-ui',dpiDraftStore:store,onApplyCommand:()=>assert.fail('fallback must not dispatch a table'),onApply:(kind,value,stage)=>{assert.equal(kind,'dpiStage');assert.equal(stage,2);pending=s.setDpiStage(stage,value,consent);return pending;}})));
  assert.equal([...node.querySelectorAll('button')].some(button=>/保存全部|Save all/.test(button.textContent)),false);const input=node.querySelector('input[aria-label="Stage 2 DPI"],input[aria-label="档位 2 DPI"]');assert.ok(input);assert.equal(input.value,'1200');assert.equal(input.disabled,false);
  const save=[...node.querySelectorAll('.mc-dpi-editor button')].find(button=>/^(保存|Save)$/.test(button.textContent));assert.equal(save.disabled,false);await React.act(async()=>{save.click();await pending;});assert.equal(d.writes().length,1);before[23]=23;assert.deepEqual(d.raw,before);assert.equal(d.raw[21],0);assert.equal(d.raw[20],3);assert.equal(d.raw[29],1);
 }finally{if(mounted)await React.act(async()=>mounted.unmount());for(const [key,descriptor]of originals){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}dom.window.close();await s.disconnect();}
});

for(const pid of [0xae11,0xae14])for(const size of [73,703])for(const all50 of [false,true])test(`Ninjutso active50 repair ${pid.toString(16)} size${size} ${all50?'all50':'mixed'} through mounted generic controls`,async()=>{
 const React=(await import('react')).default,{JSDOM}=await import('jsdom'),dom=new JSDOM('<!doctype html><html><body><main id="repair"></main></body></html>',{url:'https://ninjutso-active50.invalid/'}),keys=['window','document','HTMLElement','HTMLInputElement','Node','navigator','IS_REACT_ACT_ENVIRONMENT'],originals=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 const d=new TableDevice({pid,size});if(all50)d.raw.fill(0,21,27);else d.raw.fill(0,23,25);const s=session(d);let mounted,pending,state;try{
  state=await s.connect();assert.equal(state.dpi.current,50);assert.equal(state.dpi.min,100);assert.equal(state.telemetry.dpiX,50);assert.equal(state.telemetry.dpiY,50);assert.equal(state.telemetry.dpiStages[1].x,50);assert.equal(state.dpiTable,undefined);
  const before=d.raw.slice(),macros=structuredClone(d.macros),commands=[];
  for(const key of keys)Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:key==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[key]});
  const {createRoot}=await import('react-dom/client'),{HardwareControls}=await vite.ssrLoadModule('/components/mouse-controls/hardware-controls.tsx'),store=createDpiDraftStore(),node=dom.window.document.getElementById('repair');
  mounted=createRoot(node);const render=()=>mounted.render(React.createElement(HardwareControls,{state,connected:true,dpiSessionId:'ninjutso-active50-ui',dpiDraftStore:store,onApplyCommand:()=>assert.fail('50-DPI observations cannot dispatch a table'),onApply:(kind,value,stage)=>{
   assert.equal(kind,'dpiStage');assert.equal(stage,2);assert.equal(canApplyHardwareValue(state,kind,value,stage),true);assert.equal(canDispatchHardwareWrite(state,s,kind,value,stage),true);commands.push({kind,value,stage});pending=performHardwareWrite(s,kind,value,stage).then(next=>{state=next;return next;});return pending;
  }}));
  await React.act(async()=>render());let input=node.querySelector('input[aria-label="Stage 2 DPI"],input[aria-label="档位 2 DPI"]');assert.ok(input);assert.equal(input.value,'50');assert.equal(input.min,'100');assert.equal(input.max,String(d.maximum));assert.equal(input.step,'50');assert.equal(input.disabled,false);
  let save=[...node.querySelectorAll('.mc-dpi-editor button')].find(button=>/^(保存|Save)$/.test(button.textContent));assert.equal(save.disabled,true);
  assert.equal(canApplyHardwareValue(state,'dpiStage',50,2),false);assert.equal(canDispatchHardwareWrite(state,s,'dpiStage',50,2),false);const invalidStart=d.sends.length;await assert.rejects(performHardwareWrite(s,'dpiStage',50,2));assert.equal(d.sends.length,invalidStart);
  await React.act(async()=>store.dispatch({type:'edit',source:dpiScalarSource(state,'ninjutso-active50-ui',2),raw:'100'}));
  input=node.querySelector('input[aria-label="Stage 2 DPI"],input[aria-label="档位 2 DPI"]');assert.equal(input.value,'100');save=[...node.querySelectorAll('.mc-dpi-editor button')].find(button=>/^(保存|Save)$/.test(button.textContent));
  // V1 regression: valid repair is disabled because dpi.current=50 is below min100.
  assert.equal(save.disabled,false,'A valid >=100 repair of observed active50 must be saveable');
  assert.deepEqual(state.dpiStageControls,{min:100,max:d.maximum,step:50,axes:'xy',stages:state.telemetry.dpiStages.map((row,index)=>({stage:index+1,value:row.x}))});
  const start=d.sends.length;await React.act(async()=>{save.click();await pending;});assert.deepEqual(commands,[{kind:'dpiStage',value:100,stage:2}]);assert.equal(d.writes().length,1);before.set([1,0],23);assert.deepEqual(d.raw,before);assert.deepEqual(d.macros,macros);assert.equal(state.activeDpiStage.current,2);assert.equal(state.telemetry.activeProfile,1);assert.equal(state.dpi.current,100);
  const io=d.sends.slice(start),at=io.findIndex(q=>q.id===5&&q.data[0]===5);assertCompleteReads(io.slice(0,at),d);assertCompleteReads(io.slice(at+1),d);
  assert.deepEqual(d.writes()[0],{id:5,data:[5,0,0,1,0,1,22,0,3,...(all50?[0,0,1,0,0,0,0,0]:[7,0,1,0,31,0,0,0]),...Array(14).fill(0)]});
  await React.act(async()=>render());assert.equal(!!state.dpiTable,!all50);
  if(all50){
   assert.equal(state.telemetry.dpiStages.filter(row=>row.x===50).length,2);assert.ok(state.dpiStageControls);assert.equal([...node.querySelectorAll('button')].some(button=>/保存全部|Save all/.test(button.textContent)),false);
   // Use the same generic per-stage dispatcher for inactive repairs. Selecting
   // another stage in the picker is a separate active-selection action.
   for(const stage of [1,3]){
    assert.equal(canApplyHardwareValue(state,'dpiStage',100,stage),true);assert.equal(canDispatchHardwareWrite(state,s,'dpiStage',100,stage),true);const offset=21+2*(stage-1),count=d.writes().length;
    await React.act(async()=>{state=await performHardwareWrite(s,'dpiStage',100,stage);render();});before.set([1,0],offset);assert.deepEqual(d.raw,before);assert.deepEqual(d.macros,macros);assert.equal(d.writes().length,count+1);assert.equal(state.activeDpiStage.current,2);assert.equal(d.raw[20],3);assert.equal(d.raw[29],1);
    assert.equal(!!state.dpiTable,stage===3);if(stage===1)assert.ok(state.dpiStageControls);
   }
  }
  assert.deepEqual(state.dpiTable,{min:100,max:d.maximum,step:50,minStages:3,maxStages:3,axes:'linked'});assert.equal(state.dpiStageControls,undefined);assert.equal([...node.querySelectorAll('button')].some(button=>/保存全部|Save all/.test(button.textContent)),true);assert.equal(state.telemetry.dpiStages.some(row=>row.x===50),false);assert.equal(d.raw[27],0);assert.equal(d.raw[28],0);
 }finally{if(mounted)await React.act(async()=>mounted.unmount());for(const [key,descriptor]of originals){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}dom.window.close();await s.disconnect();}
});
for(const pid of [0xae11,0xae14])for(const size of [73,703])test(`Ninjutso active50 repair remains withheld for dormant data ${pid.toString(16)} size${size}`,async()=>{
 const d=new TableDevice({pid,size});d.raw.fill(0,23,25);d.raw[27]=5;const s=session(d);try{const state=await s.connect();assert.equal(state.dpi,undefined);assert.equal(state.dpiStageControls,undefined);assert.equal(state.dpiTable,undefined);assert.equal(state.telemetry.dpiX,50);assert.equal(state.telemetry.dpiStages[1].x,50);assert.equal(canApplyHardwareValue(state,'dpiStage',100,2),false);const start=d.sends.length;await assert.rejects(performHardwareWrite(s,'dpiStage',100,2));assert.equal(d.sends.length,start);assert.equal(d.writes().length,0);assert.equal(d.raw[27],5);}finally{await s.disconnect();}
});
