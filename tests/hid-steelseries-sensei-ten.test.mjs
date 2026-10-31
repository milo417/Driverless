import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {SenseiTenDevice,senseiTenChannel,senseiTenDpi,senseiTenPolling} from './helpers/steelseries-sensei-ten-device.mjs';
const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,envDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});after(()=>vite.close());
const {matchSteelSeriesSenseiTenAdapter:match,createSteelSeriesSenseiTenSession:create}=await vite.ssrLoadModule('/lib/protocols/steelseries-sensei-ten-session.ts');
const client=(d,options={})=>create(d,{confirmRead:true,timeoutMs:40,...options});
const turn=()=>new Promise(resolve=>setImmediate(resolve));
const cycle=[0x90,0xd5,0xd4,0x90,0x90,0xd5,0xd4,0x90];
const onlyReads=d=>{for(const q of d.sends){assert.equal(q.length,64);assert.ok([0x90,0xd5,0xd4].includes(q[0]));assert.ok(q.subarray(1).every(v=>v===0));}};
test('Sensei Ten exact ordinary USB and complete original interface0 layout gate is read-only',()=>{
 const d=new SenseiTenDevice();assert.equal(match(d).adapterId,'steelseries-sensei-ten');assert.equal(match(d).writeMode,'read-only');assert.equal(match(d).connection,'wired');assert.equal(d.opens,0);
 for(const mutate of [d=>d.vendorId++,d=>d.productId=0x1833,d=>d.productId=0x1834,d=>d.productId=0x1835,d=>d.productId=0x1720,d=>d.productId='6194',d=>d.collections=[],d=>d.collections=[null],d=>d.collections.push(senseiTenChannel()),d=>d.collections[0].usagePage=0xffc1,d=>d.collections[0].usage=2,d=>d.collections[0].children=[senseiTenChannel()],d=>d.collections[0].inputReports=[null],d=>d.collections[0].outputReports=undefined,d=>d.collections[0].featureReports=[],d=>d.collections[0].featureReports[0].items[0].reportCount=64,d=>d.collections[0].featureReports[0].items[0].reportCount=514,d=>d.collections[0].inputReports[0].items=[null],d=>d.collections[0].inputReports[0].items[0].reportSize=7,d=>d.collections[0].outputReports[0].reportId=1,d=>d.collections[0].inputReports.push(d.collections[0].inputReports[0])]){
  const x=new SenseiTenDevice();mutate(x);assert.doesNotThrow(()=>assert.equal(match(x),null));assert.throws(()=>client(x));assert.equal(x.opens,0);assert.equal(x.sends.length,0);
 }
});
test('Sensei Ten strict own descriptor rejects same-capacity split/wrong-size items and malformed ancestors',()=>{
 const d=new SenseiTenDevice();d.collections[0].inputReports[0].items=[{reportSize:8,reportCount:32},{reportSize:8,reportCount:32}];assert.equal(match(d),null);
 const x=new SenseiTenDevice();x.collections[0].inputReports[0].items=[{reportSize:16,reportCount:32}];assert.equal(match(x),null);
 for(const value of [0,-1,1.5,NaN,Infinity,8193]){const d=new SenseiTenDevice();d.collections[0].inputReports[0].items[0].reportCount=value;assert.equal(match(d),null);}
 for(const usagePage of [1,7,13,0xffc0]){const d=new SenseiTenDevice();d.collections=[{usagePage,usage:1,children:d.collections,inputReports:[],outputReports:[],featureReports:[]}];assert.equal(match(d),null);}
});
test('Sensei Ten actual Output APIs, valid timeout and explicit consent are required before open',async()=>{
 for(const name of ['open','close','sendReport','addEventListener','removeEventListener']){const d=new SenseiTenDevice();d[name]=undefined;assert.ok(match(d));assert.throws(()=>client(d));assert.equal(d.opens,0);}
 for(const timeoutMs of [0,19,10001,NaN,1.2])assert.throws(()=>client(new SenseiTenDevice(),{timeoutMs}));
 const d=new SenseiTenDevice(),s=create(d);try{await assert.rejects(s.connect(),/confirmation/);assert.equal(d.opens,0);assert.equal(d.sends.length,0);}finally{await s.disconnect();assert.equal(d.closes,0);}
});
test('Sensei Ten own live two rounds and FW head/tail produce configured read-only telemetry',async()=>{
 const d=new SenseiTenDevice(),s=client(d);try{
  const state=await s.connect();assert.equal(state.writeMode,'read-only');assert.equal(state.hardwareVerified,false);assert.equal(state.identityVerified,undefined);assert.equal(state.evidenceLevel,undefined);
  assert.deepEqual(d.sends.map(q=>q[0]),cycle);assert.deepEqual(state.telemetry,{firmware:'0.11',activeStage:3,dpiX:1200,dpiY:1200,dpiStages:[400,800,1200,2400,3200].map(x=>({x,y:x})),pollingRateHz:500});
  for(const key of ['dpi','dpiTable','dpiStageControls','dpiControl','pollingRate','activeDpiStage','buttonActions','settingGroups','macros'])assert.equal(state[key],undefined);
  assert.ok(state.featureIssues.every(x=>x.kind==='limitation'&&x.label.zh&&x.label.en));
  for(let i=1;i<d.times.length;i++)assert.ok(d.times[i]-d.times[i-1]>=28,'own SCM 30ms spacing (timer tolerance2ms)');
  const raw=s.getRawSnapshot();raw.dpi[2]=255;raw.dpiFactors[0]=999;assert.equal(s.getRawSnapshot().dpiFactors[0],8);onlyReads(d);
 }finally{await s.disconnect();assert.equal(d.closes,1);}
});
test('Sensei Ten subsequent read and repeated owned connect fetch fresh independent snapshots',async()=>{
 const d=new SenseiTenDevice(),s=client(d);try{await s.connect();d.dpi=senseiTenDpi(3,2,[9,20,0,65535,77]);d.polling=senseiTenPolling(4);const [a,b]=await Promise.all([s.read(),s.connect()]);
  assert.equal(a.telemetry.dpiX,1000);assert.equal(a.telemetry.pollingRateHz,125);assert.deepEqual(a.telemetry.dpiStages,[450,1000].map(x=>({x,y:x})));assert.deepEqual(a,b);assert.equal(d.opens,1);assert.deepEqual(d.sends.map(q=>q[0]),[...cycle,...cycle,...cycle]);assert.deepEqual(s.getRawSnapshot().dpiFactors,[9,20,0,65535,77]);
 }finally{await s.disconnect();}
});
for(const [mask,active,factors,poll] of [[0,3,[8,16,24,48,64],0],[30,3,[8,16,24,48,64],5],[0x81,1,[8,16,24,48,64],255],[5,3,[8,16,24,48,64],2],[3,2,[8,0,24,48,64],2],[31,3,[8,16,361,48,64],2]])test(`Sensei Ten unknown or disabled state retained without defaults mask${mask}/poll${poll}`,async()=>{
 const d=new SenseiTenDevice();d.dpi=senseiTenDpi(mask,active,factors);d.polling=senseiTenPolling(poll);const s=client(d);
 try{const state=await s.connect(),raw=s.getRawSnapshot();assert.equal(raw.enableMask,mask);assert.deepEqual(raw.dpiFactors,factors);assert.equal(raw.pollingCode,poll);assert.equal(state.telemetry.dpiStages,undefined);
  if(mask===0){assert.equal(state.telemetry.activeStage,undefined);assert.equal(state.telemetry.dpiX,undefined);}if(factors[active-1]===0||factors[active-1]>360)assert.equal(state.telemetry.dpiX,undefined);if([0,5,255].includes(poll))assert.equal(state.telemetry.pollingRateHz,undefined);onlyReads(d);
 }finally{await s.disconnect();}
});
for(const at of [1,4,5,8])test(`Sensei Ten firmware at independent query${at} rejects wrong revision before publication`,async()=>{
 const d=new SenseiTenDevice(),s=client(d);let publishes=0;s.addEventListener('statechange',()=>publishes++);d.onReply=r=>{if(d.sends.length===at)r[0]=12;};
 try{await assert.rejects(s.connect(),/firmware/);assert.equal(d.sends.length,at);assert.equal(publishes,0);onlyReads(d);}finally{await s.disconnect();}
});
for(const fault of ['mask','active','disabled-word','polling'])test(`Sensei Ten full raw independent rounds reject ${fault} drift`,async()=>{
 const d=new SenseiTenDevice(),s=client(d);d.dpi=senseiTenDpi(3,2);let publishes=0;s.addEventListener('statechange',()=>publishes++);
 d.onReply=r=>{if(d.sends.length===6){if(fault==='mask')r[0]=7;if(fault==='active')r[1]=1;if(fault==='disabled-word')r[10]^=1;}if(d.sends.length===7&&fault==='polling')r[0]=4;};
 try{await assert.rejects(s.connect(),/changed/);assert.equal(publishes,0);assert.equal(d.sends.length,8);}finally{await s.disconnect();}
});
for(const fault of ['short','extra-report-prefix','nonzero-padding','AA55F0','AA55FF','wrong-report','bad-view','send-reject','timeout','hanging-send','cancel'])test(`Sensei Ten ${fault} is terminal with no later query or cached fallback`,async()=>{
 const d=new SenseiTenDevice(),s=client(d);let publishes=0;s.addEventListener('statechange',()=>publishes++);
 d.onSend=()=>{if(fault==='send-reject')throw new Error('synthetic send rejection');if(fault==='timeout')return false;if(fault==='hanging-send')return new Promise(()=>{});if(fault==='cancel'){s.cancel();return false;}};
 d.onReply=r=>{if(fault==='short'){d.emit(r.slice(0,63));return false;}if(fault==='extra-report-prefix'){d.emit(Uint8Array.of(0,...r));return false;}if(fault==='nonzero-padding')r[63]=1;if(fault==='AA55F0'||fault==='AA55FF')r.set([0xaa,0x55,fault.endsWith('F0')?0xf0:0xff]);if(fault==='wrong-report'){d.emit(r,1);return false;}if(fault==='bad-view'){d.dispatchEvent(Object.assign(new Event('inputreport'),{device:d,reportId:0,data:r}));return false;}};
 try{const a=s.connect(),b=s.read();await assert.rejects(a);await assert.rejects(b);assert.equal(publishes,0);assert.equal(d.sends.length,1);await assert.rejects(s.read());assert.equal(d.sends.length,1);assert.throws(()=>s.getRawSnapshot());onlyReads(d);}finally{await s.disconnect();assert.equal(d.closes,1);}
});
test('Sensei Ten valid synchronous reply cannot cover hanging send completion',async()=>{
 const d=new SenseiTenDevice(),s=client(d);d.onSend=()=>{d.emit(d.firmware);return new Promise(()=>{});};try{await assert.rejects(s.connect(),/timed out/);assert.equal(d.sends.length,1);}finally{await s.disconnect();}
});
test('Sensei Ten foreign events ignored but duplicate/idle control input terminates own handle',async()=>{
 const d=new SenseiTenDevice(),s=client(d);d.onReply=r=>d.emit(r,0,new SenseiTenDevice());try{await s.connect();d.emit(d.firmware);await assert.rejects(s.read(),/Unexpected/);assert.equal(d.sends.length,8);}finally{await s.disconnect();}
 const x=new SenseiTenDevice(),t=client(x);x.onReply=r=>x.emit(r);try{await assert.rejects(t.connect(),/Unexpected/);assert.equal(x.sends.length,1);}finally{await t.disconnect();}
});
for(const operation of ['connect','read','owned-connect'])test(`Sensei Ten synchronous publication cancel rejects ${operation}`,async()=>{
 const d=new SenseiTenDevice(),s=client(d);try{if(operation!=='connect')await s.connect();s.addEventListener('statechange',event=>{event.detail.telemetry.dpiX=999;s.cancel();},{once:true});await assert.rejects(operation==='read'?s.read():s.connect(),/cancelled/);assert.throws(()=>s.getRawSnapshot());}finally{await s.disconnect();}
});
test('Sensei Ten setters reject before I/O and expose no optional writer methods',async()=>{
 const d=new SenseiTenDevice(),s=client(d);try{await assert.rejects(s.setDpi(800,{confirm:true}),/read-only/);await assert.rejects(s.setPollingRate(1000,{confirm:true}),/read-only/);assert.equal(d.opens,0);await s.connect();const sent=d.sends.length;await assert.rejects(s.setDpi(800,{confirm:true}),/read-only/);await assert.rejects(s.setPollingRate(1000,{confirm:true}),/read-only/);assert.equal(d.sends.length,sent);for(const key of ['setActiveDpiStage','setDpiTable','setButtonAction','setMacro'])assert.equal(s[key],undefined);}finally{await s.disconnect();}
});
test('Sensei Ten read before connect and external pre-opened handle never cause traffic or foreign close',async()=>{
 for(const preopen of [false,true]){const d=new SenseiTenDevice();d.opened=preopen;const s=client(d);try{await assert.rejects(preopen?s.connect():s.read());assert.equal(d.opens,0);assert.equal(d.sends.length,0);}finally{await s.disconnect();assert.equal(d.closes,0);}}
});
test('Sensei Ten overlapping session loses without closing owner; reservations release after owner disconnect',async()=>{
 const d=new SenseiTenDevice(),a=client(d),b=client(d);try{const r=await Promise.allSettled([a.connect(),b.connect()]);assert.deepEqual(r.map(x=>x.status),['fulfilled','rejected']);await b.disconnect();assert.equal(d.closes,0);await a.read();}finally{await a.disconnect();await b.disconnect();}
 const c=client(d);try{await c.connect();assert.equal(d.opens,2);}finally{await c.disconnect();}
});
test('Sensei Ten rejected open releases reservation without traffic',async()=>{
 const d=new SenseiTenDevice();d.onOpen=()=>{throw new Error('Open rejected');};const a=client(d);try{await assert.rejects(a.connect(),/Open rejected/);await a.disconnect();assert.equal(d.closes,0);assert.equal(d.sends.length,0);d.onOpen=undefined;const b=client(d);try{await b.connect();}finally{await b.disconnect();}}finally{await a.disconnect();}
});
for(const fault of ['cancel','timeout'])test(`Sensei Ten late ${fault} open stays reserved until actual owned close`,async()=>{
 const d=new SenseiTenDevice();let release;d.onOpen=()=>new Promise(resolve=>{release=resolve;});const a=client(d),opening=a.connect();void opening.catch(()=>undefined);await turn();if(fault==='cancel')a.cancel();else await assert.rejects(opening,/timed out/);
 const b=client(d);try{await assert.rejects(b.connect(),/open|opening/);await b.disconnect();assert.equal(d.opens,1);assert.equal(d.closes,0);release();await assert.rejects(opening);await a.disconnect();assert.equal(d.closes,1);assert.equal(d.sends.length,0);}finally{release?.();await a.disconnect();await b.disconnect();}
});
test('Sensei Ten failed close remains reserved and retryable by owner',async()=>{
 const d=new SenseiTenDevice(),a=client(d);await a.connect();d.onClose=()=>{throw new Error('Close rejected');};try{await assert.rejects(a.disconnect(),/Close rejected/);const b=client(d);try{await assert.rejects(b.connect(),/open|opening/);await b.disconnect();assert.equal(d.closes,1);}finally{await b.disconnect();}d.onClose=undefined;await a.disconnect();assert.equal(d.closes,2);}finally{d.onClose=undefined;await a.disconnect();}
});
test('Sensei Ten pending close timeout retains reservation without duplicate close',async()=>{
 const d=new SenseiTenDevice(),a=client(d);await a.connect();let release;d.onClose=()=>new Promise(resolve=>{release=resolve;});try{await assert.rejects(a.disconnect(),/close timed out/);const b=client(d);try{await assert.rejects(b.connect(),/open|opening/);await b.disconnect();assert.equal(d.closes,1);}finally{await b.disconnect();}release();await a.disconnect();assert.equal(d.closes,1);}finally{release?.();await a.disconnect();}
});
for(const fault of ['identity','descriptor','unplug','closed'])test(`Sensei Ten ${fault} drift prevents subsequent traffic`,async()=>{
 const d=new SenseiTenDevice(),hidApi=new EventTarget(),s=client(d,{hidApi});try{await s.connect();hidApi.dispatchEvent(Object.assign(new Event('disconnect'),{device:new SenseiTenDevice()}));
  if(fault==='identity')d.productId=0x1834;if(fault==='descriptor')d.collections[0].inputReports[0].items[0].logicalMinimum=0;if(fault==='unplug')hidApi.dispatchEvent(Object.assign(new Event('disconnect'),{device:d}));if(fault==='closed')d.opened=false;
  await assert.rejects(s.read());assert.equal(d.sends.length,8);
 }finally{await s.disconnect();}
});
test('Sensei Ten cancellation during command spacing does not send next GET',async()=>{
 const d=new SenseiTenDevice(),s=client(d);d.onSend=()=>{queueMicrotask(()=>s.cancel());return false;};try{await assert.rejects(s.connect(),/cancelled/);assert.equal(d.sends.length,1);}finally{await s.disconnect();}
 const x=new SenseiTenDevice(),t=client(x);const opening=t.connect();await turn();t.cancel();try{await assert.rejects(opening,/cancelled/);assert.equal(x.sends.length,0);}finally{await t.disconnect();}
});
