import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {BequietInfoDevice,bequietInfoChannel,infoReply,batteryReply,sealFixture,fixtureCrc} from './helpers/bequiet-info-device.mjs';
const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,envDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});after(()=>vite.close());
const {matchBequietInfoAdapter,createBequietInfoSession,BEQUIET_INFO_CANDIDATES}=await vite.ssrLoadModule('/lib/protocols/bequiet-info-session.ts');
const {encodeBequietInfoGet,decodeBequietInfoReply,encodeBequietBatteryGet,decodeBequietBatteryReply,BEQUIET_BATTERY_FEATURE,BEQUIET_BATTERY_COMMAND}=await vite.ssrLoadModule('/lib/protocols/bequiet-info-codec.ts');
const client=(d,options={})=>createBequietInfoSession(d,{confirmRead:true,timeoutMs:35,...options});const turn=()=>new Promise(resolve=>setImmediate(resolve));
const onlyReads=d=>{const ids=new Set();for(const q of d.sends){assert.equal(q.length,64);assert.deepEqual([...q.slice(0,4)],[6,0,0,0]);assert.ok(q[5]===3||q[5]===9);assert.equal(q[6],1);assert.ok(q.slice(7,62).every(x=>x===0));assert.ok(q[4]>0&&!ids.has(q[4]));ids.add(q[4]);assert.equal(fixtureCrc(q.subarray(0,62)),q[62]|q[63]<<8);}};
test('be quiet codec matches independent original framing and rejects the correlated CRC-valid empty echo',()=>{
  const q=encodeBequietInfoGet(17);assert.deepEqual([...q.slice(0,7)],[6,0,0,0,17,3,1]);assert.equal(fixtureCrc(q.slice(0,62)),q[62]|q[63]<<8);assert.throws(()=>decodeBequietInfoReply(q,17,3),/eight-byte|echo/);
  for(const pid of [3,5]){const r=infoReply(q,Uint8Array.of(pid,0,2,1,0,0,0x34,1));assert.equal(decodeBequietInfoReply(r,17,pid).identity.length,8);assert.throws(()=>decodeBequietInfoReply(r,18,pid),/correlation/);}
  for(const id of [0,256,1.2,NaN])assert.throws(()=>encodeBequietInfoGet(id));
});
test('be quiet exact original childless ff00:1 Input0/Output0 64B and direct PID gates perform no I/O',()=>{
  assert.ok(Object.isFrozen(BEQUIET_INFO_CANDIDATES)&&BEQUIET_INFO_CANDIDATES.every(Object.isFrozen));
  const d=new BequietInfoDevice();assert.equal(matchBequietInfoAdapter(d).adapterId,'bequiet-info');assert.equal(d.opens,0);
  for(const change of [d=>d.vendorId++,d=>d.productId=4,d=>d.productId=6,d=>d.productId=7,d=>d.productId=8,d=>d.productId='3',d=>d.collections=[],d=>d.collections.push(bequietInfoChannel()),d=>d.collections=[null],d=>d.collections[0].children=[bequietInfoChannel()],d=>d.collections[0].usage=0,d=>d.collections[0].usagePage=0xff01,d=>d.collections[0].inputReports=[null],d=>d.collections[0].outputReports[0].items=[null],d=>d.collections[0].inputReports[0].items[0].reportSize=7,d=>d.collections[0].inputReports[0].items[0].reportCount=63,d=>d.collections[0].outputReports[0].reportId=1,d=>d.collections[0].outputReports.push(structuredClone(d.collections[0].outputReports[0])),d=>d.collections[0].featureReports=[{reportId:0,items:[{reportSize:8,reportCount:64}]}]]){
    const d=new BequietInfoDevice();change(d);assert.doesNotThrow(()=>assert.equal(matchBequietInfoAdapter(d),null));assert.throws(()=>client(d));assert.equal(d.opens,0);
  }
  for(const items of [[{reportSize:8,reportCount:32},{reportSize:8,reportCount:32}],[{reportSize:1,reportCount:512}],[{reportSize:16,reportCount:32}]]){const split=new BequietInfoDevice();split.collections[0].inputReports[0].items=items;assert.equal(matchBequietInfoAdapter(split),null);}
});
test('be quiet factory requires real transport APIs and read consent',async()=>{
  for(const name of ['open','close','sendReport','addEventListener','removeEventListener']){const d=new BequietInfoDevice();d[name]=undefined;assert.throws(()=>client(d));assert.equal(d.opens,0);}
  const d=new BequietInfoDevice(),s=createBequietInfoSession(d);try{await assert.rejects(s.connect(),/confirmation/);assert.equal(d.opens,0);}finally{await s.disconnect();assert.equal(d.closes,0);}
});
for(const pid of [3,5])test(`be quiet original PID${pid} identity/battery/identity reads publish nominal firmware and cached percent`,async()=>{
  const d=new BequietInfoDevice(pid),s=client(d);try{const state=await s.connect();assert.equal(state.adapterId,'bequiet-info');assert.equal(state.model,pid===3?'be quiet! Dark Perk Ergo':'be quiet! Dark Perk Sym');assert.equal(state.connection,'wired');assert.equal(state.hardwareVerified,false);assert.equal(state.writeMode,'read-only');assert.equal(state.telemetry.firmware,'1.34.0');assert.match(state.protocolVersion,/raw identity/);assert.deepEqual(d.sends.map(x=>x[4]),[1,2,3]);assert.deepEqual(d.sends.map(x=>x[5]),[3,9,3]);assert.equal(state.telemetry.batteryPercent,78);assert.equal(state.rawSnapshot.levelRaw,78);assert.equal(state.rawSnapshot.chargingRaw,1);assert.deepEqual(state.featureMeta,{telemetry:{batteryPercent:{schemaVersion:1,observation:'cached-response',evidenceIds:['research/artifacts/bequiet-info-admission-20261021.json','research/artifacts/bequiet-battery-readonly-20261021.json'],sourceFirmware:'1.34.0'}}});assert.deepEqual(JSON.parse(JSON.stringify(state.featureMeta)),state.featureMeta);
    for(const field of ['dpi','dpiTable','dpiStageControls','pollingRate','activeDpiStage','buttonActions','macros','settingGroups','identityVerified','evidenceLevel'])assert.equal(state[field],undefined);
    for(const field of ['dpiX','dpiY','activeProfile','pollingRateHz','charging'])assert.equal(state.telemetry[field],undefined);
    await assert.rejects(s.setDpi(800,{confirm:true}),/read-only/);await assert.rejects(s.setPollingRate(1000,{confirm:true}),/read-only/);assert.equal(d.sends.length,3);state.telemetry.firmware='mutated';assert.equal((await s.read()).telemetry.firmware,'1.34.0');onlyReads(d);
  }finally{await s.disconnect();assert.equal(d.opened,false);}
});
for(const index of [0,1,2,3,4,5,6,7])test(`be quiet original identity field${index} cannot be replaced by a stable unreviewed value`,async()=>{
  const d=new BequietInfoDevice(),s=client(d);d.identity[index]^=1;let published=0;s.addEventListener('statechange',()=>published++);try{await assert.rejects(s.connect(),/Unreviewed/);assert.equal(published,0);assert.equal(d.sends.length,1);}finally{await s.disconnect();}
});
for(const fault of ['short','prefix','crc','sequence','session','status','request','feature','command','length','echo','timeout','send-reject','hanging-send','cancel'])test(`be quiet ${fault} fails closed and rejects queued reads`,async()=>{
  const d=new BequietInfoDevice(),s=client(d);let published=0;s.addEventListener('statechange',()=>published++);
  d.onSend=q=>{if(fault==='send-reject')throw Error('Send rejected');if(fault==='hanging-send')return new Promise(()=>{});if(fault==='cancel'){s.cancel();return false;}if(fault==='echo'){d.emit(q);return false;}if(fault==='timeout')return false;};
  d.onReply=r=>{if(fault==='short'){d.emit(r.slice(0,63));return false;}if(fault==='prefix'){d.emit(Uint8Array.of(0,...r));return false;}if(fault==='crc'){r[62]^=1;return;}const index={sequence:1,session:2,status:3,request:4,feature:5,command:6,length:0}[fault];if(index!==undefined){r[index]^=1;sealFixture(r);}};
  try{const connecting=s.connect(),queued=s.read();await assert.rejects(connecting);await assert.rejects(queued);assert.equal(published,0);assert.equal(d.sends.length,1);const sent=d.sends.length;await assert.rejects(s.read());assert.equal(d.sends.length,sent);onlyReads(d);}finally{await s.disconnect();assert.equal(d.closes,1);}
});
test('be quiet unknown padding is preserved and compared rather than silently zeroed',async()=>{
  for(const drift of [false,true]){const d=new BequietInfoDevice(),s=client(d);d.onReply=r=>{r[30]=drift&&d.sends.length===3?8:7;sealFixture(r);};try{if(drift)await assert.rejects(s.connect(),/padding changed/);else await s.connect();}finally{await s.disconnect();}}
});
test('be quiet foreign device and report IDs cannot satisfy the original report0 query',async()=>{
  const d=new BequietInfoDevice(),s=client(d);d.onReply=r=>{d.emit(r,0,new BequietInfoDevice());d.emit(r,1);};try{await s.connect();onlyReads(d);}finally{await s.disconnect();}
});
test('be quiet synchronous identity reply still waits for successful send completion',async()=>{
  const d=new BequietInfoDevice(),s=client(d);d.onSend=q=>{d.emit(infoReply(q,d.identity));return new Promise(()=>{});};try{await assert.rejects(s.connect(),/timed out/);assert.equal(d.sends.length,1);}finally{await s.disconnect();}
});
test('be quiet late first reply cannot answer the second independently numbered query',async()=>{
  const d=new BequietInfoDevice(),s=client(d);d.onSend=()=>{if(d.sends.length===2){d.emit(infoReply(d.sends[0],d.identity));return false;}};try{await assert.rejects(s.connect(),/correlation/);assert.equal(d.sends.length,2);}finally{await s.disconnect();}
});
test('be quiet cancellation after final response prevents publication and removes listeners',async()=>{
  const d=new BequietInfoDevice(),hidApi=new EventTarget(),s=client(d,{hidApi});let published=0;s.addEventListener('statechange',()=>published++);d.onSend=q=>{d.emit(q[5]===9?batteryReply(q,d.level,d.charging):infoReply(q,d.identity));if(d.sends.length===3)s.cancel();return false;};try{await assert.rejects(s.connect(),/cancelled/);assert.equal(published,0);d.emit(new Uint8Array(64));onlyReads(d);}finally{await s.disconnect();}
});
test('be quiet shared ownership loser cannot close the winning HID handle',async()=>{
  const d=new BequietInfoDevice(),a=client(d),b=client(d);try{assert.deepEqual((await Promise.allSettled([a.connect(),b.connect()])).map(x=>x.status),['fulfilled','rejected']);await b.disconnect();assert.equal(d.closes,0);await a.read();}finally{await a.disconnect();await b.disconnect();}
});
test('be quiet rejected open releases ownership with no query',async()=>{
  const d=new BequietInfoDevice();d.onOpen=()=>{throw Error('Open rejected');};const a=client(d);try{await assert.rejects(a.connect(),/Open rejected/);await a.disconnect();assert.equal(d.closes,0);assert.equal(d.sends.length,0);d.onOpen=undefined;const b=client(d);try{await b.connect();}finally{await b.disconnect();}}finally{await a.disconnect();}
});
test('be quiet cancel during late open retains reservation until the late owned handle closes',async()=>{
  const d=new BequietInfoDevice();let release;d.onOpen=()=>new Promise(resolve=>{release=resolve;});const a=client(d),opening=a.connect();void opening.catch(()=>undefined);await turn();a.cancel();const b=client(d);try{await assert.rejects(b.connect(),/open|opening/);await b.disconnect();assert.equal(d.opens,1);assert.equal(d.closes,0);release();await assert.rejects(opening,/cancelled/);await a.disconnect();assert.equal(d.closes,1);assert.equal(d.sends.length,0);}finally{release?.();await a.disconnect();await b.disconnect();}
});
test('be quiet late open after timeout is closed before any replacement can open',async()=>{
  const d=new BequietInfoDevice();let release;d.onOpen=()=>new Promise(resolve=>{release=resolve;});const a=client(d);try{await assert.rejects(a.connect(),/timed out/);const b=client(d);try{await assert.rejects(b.connect(),/open|opening/);await b.disconnect();release();await a.disconnect();assert.equal(d.closes,1);assert.equal(d.sends.length,0);}finally{await b.disconnect();}}finally{release?.();await a.disconnect();}
});
test('be quiet close failure remains owned and retryable',async()=>{
  const d=new BequietInfoDevice(),a=client(d);await a.connect();d.onClose=()=>{throw Error('Close rejected');};try{await assert.rejects(a.disconnect(),/Close rejected/);const b=client(d);try{await assert.rejects(b.connect(),/open|opening/);await b.disconnect();assert.equal(d.closes,1);}finally{await b.disconnect();}d.onClose=undefined;await a.disconnect();assert.equal(d.closes,2);}finally{d.onClose=undefined;await a.disconnect();}
});
test('be quiet hanging close stays reserved and does not duplicate close after timeout',async()=>{
  const d=new BequietInfoDevice(),a=client(d);await a.connect();let release;d.onClose=()=>new Promise(resolve=>{release=resolve;});try{await assert.rejects(a.disconnect(),/close timed out/);const b=client(d);try{await assert.rejects(b.connect(),/open|opening/);await b.disconnect();assert.equal(d.closes,1);}finally{await b.disconnect();}release();await a.disconnect();assert.equal(d.closes,1);}finally{release?.();d.onClose=undefined;await a.disconnect();}
});
test('be quiet active HID identity/descriptor drift and matching unplug stop all later traffic',async()=>{
  for(const fault of ['identity','descriptor','unplug']){const d=new BequietInfoDevice(),hidApi=new EventTarget(),s=client(d,{hidApi});try{await s.connect();hidApi.dispatchEvent(Object.assign(new Event('disconnect'),{device:new BequietInfoDevice()}));await s.read();if(fault==='identity'){d.productId=5;d.identity[0]=5;}else if(fault==='descriptor')d.collections[0].inputReports[0].items[0].logicalMinimum=0;else hidApi.dispatchEvent(Object.assign(new Event('disconnect'),{device:d}));const sent=d.sends.length;await assert.rejects(s.read());assert.equal(d.sends.length,sent);}finally{await s.disconnect();}}
});
test('be quiet request IDs never wrap or repeat across replacement sessions on the same HID object',async()=>{
  const d=new BequietInfoDevice(),a=client(d);await a.connect();await a.disconnect();const b=client(d);try{await b.connect();assert.deepEqual(d.sends.map(q=>q[4]),[1,2,3,4,5,6]);for(let i=0;i<83;i++)await b.read();assert.equal(d.sends.length,255);await assert.rejects(b.read(),/exhausted/);assert.equal(d.sends.length,255);onlyReads(d);}finally{await b.disconnect();}
  const next=client(d);try{await assert.rejects(next.connect(),/exhausted.*Reconnect the device/);assert.equal(d.sends.length,255);assert.ok(matchBequietInfoAdapter(d),'ID exhaustion is a transport freshness limit, not a permanently unsupported model');}finally{await next.disconnect();}
  const reconnectedDevice=new BequietInfoDevice(),fresh=client(reconnectedDevice);try{await fresh.connect();assert.deepEqual(reconnectedDevice.sends.map(q=>q[4]),[1,2,3]);}finally{await fresh.disconnect();}
});
test('be quiet unsolicited report0 invalidates the session and read-before-connect never sends',async()=>{
  const idle=new BequietInfoDevice(),unopened=client(idle);try{await assert.rejects(unopened.read(),/Connect/);assert.equal(idle.opens,0);assert.equal(idle.sends.length,0);}finally{await unopened.disconnect();}
  const d=new BequietInfoDevice(),s=client(d);try{await s.connect();d.emit(infoReply(d.sends[1],d.identity));const sent=d.sends.length;await assert.rejects(s.read(),/Unexpected/);assert.equal(d.sends.length,sent);}finally{await s.disconnect();}
});
test('be quiet cancellation by a state observer cannot return a successful snapshot',async()=>{
  const d=new BequietInfoDevice(),s=client(d);s.addEventListener('statechange',()=>s.cancel());try{await assert.rejects(s.connect(),/cancelled/);assert.equal(d.sends.length,3);}finally{await s.disconnect();}
});


test('be quiet registry dispatches the exact source-scoped identity session',async()=>{
  const {createMouseSession,matchRuntimeAdapter}=await vite.ssrLoadModule('/lib/protocols/registry.ts');
  for(const pid of [3,5]){const d=new BequietInfoDevice(pid);assert.equal(matchRuntimeAdapter(d)?.adapterId,'bequiet-info');const s=createMouseSession(d,{confirmRead:true,timeoutMs:100});try{const state=await s.connect();assert.equal(state.adapterId,'bequiet-info');assert.equal(state.writeMode,'read-only');assert.equal(d.sends.length,3);onlyReads(d);}finally{await s.disconnect();}}
});

test('be quiet battery codec uses only the original fixed anonymous GET and preserves all byte values',()=>{
  assert.equal(BEQUIET_BATTERY_FEATURE,9);assert.equal(BEQUIET_BATTERY_COMMAND,1);
  for(let id=1;id<=255;id++){const q=encodeBequietBatteryGet(id);assert.deepEqual([...q.slice(0,7)],[6,0,0,0,id,9,1]);assert.ok(q.slice(7,62).every(byte=>byte===0));assert.equal(fixtureCrc(q.slice(0,62)),q[62]|q[63]<<8);assert.throws(()=>decodeBequietBatteryReply(q,id),/two-byte|echo/);}
  for(const id of [0,-1,256,1.5,NaN,Infinity]){assert.throws(()=>encodeBequietBatteryGet(id));assert.throws(()=>decodeBequietBatteryReply(new Uint8Array(64),id));}
  const q=encodeBequietBatteryGet(17),tail=Uint8Array.from({length:53},(_,i)=>i*7&255);
  for(let level=0;level<=255;level++)for(const charging of [0,1,2,3,255]){const r=batteryReply(q,level,charging,tail),decoded=decodeBequietBatteryReply(r,17);assert.equal(decoded.levelRaw,level);assert.equal(decoded.chargingRaw,charging);assert.equal(decoded.batteryPercent,level<=100?level:undefined);assert.deepEqual(decoded.batteryReport,r);assert.equal(decoded.charging,undefined);r[9]^=1;assert.equal(decoded.batteryReport[9],tail[0]);}
});

test('be quiet battery framing rejects short, prefixed, malformed and unassociated replies',()=>{
  const q=encodeBequietBatteryGet(12),valid=batteryReply(q,99,2);
  for(const r of [valid.slice(0,63),Uint8Array.of(0,...valid)])assert.throws(()=>decodeBequietBatteryReply(r,12),/length/);
  for(const [index,value]of [[0,6],[0,7],[0,9],[1,1],[2,1],[3,1],[4,0],[4,13],[5,3],[6,2]]){const r=valid.slice();r[index]=value;sealFixture(r);assert.throws(()=>decodeBequietBatteryReply(r,12),/correlation|status|two-byte|echo/);}
  const corrupt=valid.slice();corrupt[20]^=1;assert.throws(()=>decodeBequietBatteryReply(corrupt,12),/CRC/);
});

for(const fault of ['short','prefix','crc','sequence','session','status','request','feature','command','length','echo','timeout','send-reject','hanging-send','cancel'])test(`be quiet battery ${fault} stops before final identity and never publishes`,async()=>{
  const d=new BequietInfoDevice(),s=client(d);let published=0;s.addEventListener('statechange',()=>published++);
  d.onSend=q=>{if(q[5]!==9)return;if(fault==='send-reject')throw Error('Battery send rejected');if(fault==='hanging-send')return new Promise(()=>{});if(fault==='cancel'){s.cancel();return false;}if(fault==='echo'){d.emit(q);return false;}if(fault==='timeout')return false;};
  d.onReply=(r,q)=>{if(q[5]!==9)return;if(fault==='short'){d.emit(r.slice(0,63));return false;}if(fault==='prefix'){d.emit(Uint8Array.of(0,...r));return false;}if(fault==='crc'){r[62]^=1;return;}const index={sequence:1,session:2,status:3,request:4,feature:5,command:6,length:0}[fault];if(index!==undefined){r[index]^=1;sealFixture(r);}};
  try{const reading=s.connect(),queued=s.read();await assert.rejects(reading);await assert.rejects(queued);assert.equal(published,0);assert.deepEqual(d.sends.map(q=>q[5]),[3,9]);const sent=d.sends.length;await assert.rejects(s.read());assert.equal(d.sends.length,sent);onlyReads(d);}finally{await s.disconnect();assert.equal(d.closes,1);}
});

test('be quiet unknown battery codes degrade only percent; charge booleans are never invented',async()=>{
  for(const [level,charging]of [[0,0],[100,2],[99,2],[100,1],[50,3],[50,255],[101,0],[255,255]]){const d=new BequietInfoDevice(),s=client(d);d.level=level;d.charging=charging;try{const state=await s.connect();assert.equal(state.telemetry.batteryPercent,level<=100?level:undefined);assert.equal(state.telemetry.charging,undefined);assert.equal(state.rawSnapshot.levelRaw,level);assert.equal(state.rawSnapshot.chargingRaw,charging);assert.equal(state.featureIssues.some(issue=>issue.feature==='power'),level>100);assert.equal(state.writeMode,'read-only');if(level>100)assert.equal(state.featureMeta,undefined);else assert.equal(state.featureMeta.telemetry.batteryPercent.observation,'cached-response');assert.deepEqual(state.rawSnapshot.identityBody,[3,0,2,1,0,0,0x34,1]);assert.ok(Array.isArray(state.rawSnapshot.batteryReport));assert.equal(state.rawSnapshot.batteryReport.length,64);assert.deepEqual(JSON.parse(JSON.stringify(state.rawSnapshot)),state.rawSnapshot);onlyReads(d);}finally{await s.disconnect();}}
});

test('be quiet battery values and opaque tail may change without becoming immutable identity',async()=>{
  const d=new BequietInfoDevice(),s=client(d);let event;
  s.addEventListener('statechange',e=>{event=e.detail;e.detail.rawSnapshot.batteryReport[10]=255;e.detail.rawSnapshot.identityBody[0]=255;e.detail.telemetry.batteryPercent=255;e.detail.featureMeta.telemetry.batteryPercent.evidenceIds[0]='mutated-event';});
  d.batteryTail.fill(27);try{const first=await s.connect();assert.equal(first.telemetry.batteryPercent,78);assert.equal(first.rawSnapshot.batteryReport[10],27);assert.equal(first.rawSnapshot.identityBody[0],3);first.rawSnapshot.batteryReport.fill(0);first.rawSnapshot.identityBody.fill(0);first.telemetry.batteryPercent=0;first.featureMeta.telemetry.batteryPercent.evidenceIds[0]='mutated-return';d.level=79;d.charging=2;d.batteryTail.fill(38);const second=await s.read();assert.equal(second.telemetry.batteryPercent,79);assert.equal(second.featureMeta.telemetry.batteryPercent.evidenceIds[0],'research/artifacts/bequiet-info-admission-20261021.json');assert.equal(second.rawSnapshot.chargingRaw,2);assert.equal(second.rawSnapshot.batteryReport[10],38);assert.equal(second.rawSnapshot.identityBody[0],3);assert.notEqual(event.rawSnapshot.batteryReport[10],second.rawSnapshot.batteryReport[10]);assert.deepEqual(d.sends.map(q=>q[5]),[3,9,3,3,9,3]);onlyReads(d);}finally{await s.disconnect();}
});

test('be quiet changed final firmware or identity padding invalidates the bracketed battery sample',async()=>{
  for(const fault of ['firmware','padding']){const d=new BequietInfoDevice(),s=client(d);let published=0;s.addEventListener('statechange',()=>published++);d.onReply=r=>{if(d.sends.length!==3)return;if(fault==='firmware')r[13]^=1;else r[30]=42;sealFixture(r);};try{await assert.rejects(s.connect(),/Unreviewed|padding changed/);assert.equal(published,0);assert.deepEqual(d.sends.map(q=>q[5]),[3,9,3]);}finally{await s.disconnect();}}
});

test('be quiet valid foreign active-session battery notification retains strict failure behavior',async()=>{
  for(const when of ['pending','idle']){const d=new BequietInfoDevice(),s=client(d);let published=0;s.addEventListener('statechange',()=>published++);const notify=q=>{const r=batteryReply(q,80,1);r[2]=1;r[4]=0;return sealFixture(r);};if(when==='pending')d.onSend=q=>{if(q[5]===9){d.emit(notify(q));return false;}};try{if(when==='pending'){await assert.rejects(s.connect(),/correlation|status/);assert.equal(published,0);assert.equal(d.sends.length,2);}else{await s.connect();d.emit(notify(d.sends[1]));await assert.rejects(s.read(),/Unexpected/);assert.equal(d.sends.length,3);}}finally{await s.disconnect();}}
});

test('be quiet battery early reply cannot bypass a hanging or rejected send',async()=>{
  for(const reject of [false,true]){const d=new BequietInfoDevice(),s=client(d);d.onSend=q=>{if(q[5]===9){d.emit(batteryReply(q,d.level,d.charging));if(reject)throw Error('Battery send rejected after reply');return new Promise(()=>{});}};try{await assert.rejects(s.connect(),/timed out|send rejected/);assert.equal(d.sends.length,2);}finally{await s.disconnect();}}
});

test('be quiet duplicate battery response cannot answer the final identity request',async()=>{
  const d=new BequietInfoDevice(),s=client(d);d.onSend=()=>{if(d.sends.length===3){d.emit(batteryReply(d.sends[1],78,1));return false;}};try{await assert.rejects(s.connect(),/correlation/);assert.equal(d.sends.length,3);}finally{await s.disconnect();}
});

test('be quiet two remaining request IDs cannot start a partial new read cycle',async()=>{
  for(const failAt of [1,2]){const d=new BequietInfoDevice(),s=client(d);await s.connect();for(let i=0;i<83;i++)await s.read();assert.equal(d.sends.length,252);d.onSend=q=>{if(d.sends.length===252+failAt){d.emit(q);return false;}};try{await assert.rejects(s.read(),/echo|eight-byte|two-byte/);assert.equal(d.sends.length,252+failAt);}finally{await s.disconnect();}const replacement=client(d);try{await assert.rejects(replacement.connect(),/exhausted/);assert.equal(d.sends.length,252+failAt);}finally{await replacement.disconnect();}}
});

test('be quiet read-only API and fixture allow no lease, mode, settings or other writer traffic',async()=>{
  const d=new BequietInfoDevice(),s=client(d);try{await s.connect();const sent=d.sends.length;for(const method of ['setDpi','setPollingRate','setDpiStage','setDpiTable','setDpiColor','setSettingGroup','setActiveDpiStage','setLiftOffDistance','setDebounce','setMotionSync','setAngleSnapping','setAngleTuning','setSleepTimeout','setButtonMapping','setButtonAction','setKeyboardBinding','setButtonParameters','setMacro','deleteMacro','setMacroBinding']){if(typeof s[method]==='function')await assert.rejects(s[method](1,{confirm:true}),/read-only/);else assert.equal(s[method],undefined);}assert.equal(d.sends.length,sent);onlyReads(d);}finally{await s.disconnect();}
});


test('be quiet concurrent successful reads serialize complete identity/battery/identity cycles',async()=>{
  const d=new BequietInfoDevice(),s=client(d);try{const states=await Promise.all([s.connect(),s.read(),s.read()]);assert.equal(states.length,3);assert.deepEqual(d.sends.map(q=>q[5]),[3,9,3,3,9,3,3,9,3]);assert.deepEqual(d.sends.map(q=>q[4]),[1,2,3,4,5,6,7,8,9]);assert.equal(states[0].rawSnapshot.batteryReport[4],2);assert.equal(states[1].rawSnapshot.batteryReport[4],5);assert.equal(states[2].rawSnapshot.batteryReport[4],8);onlyReads(d);}finally{await s.disconnect();}
});

// Model an observed-close transition during the state observer itself; async
// close completion timing after the operation has returned is outside this test.
for(const method of ['connect','read'])test(`be quiet observed closed handle in ${method} state observer cannot return success`,async()=>{
  const d=new BequietInfoDevice(),s=client(d);
  try{
    if(method==='read')await s.connect();
    d.close=async()=>{d.closes++;d.opened=false;};
    s.addEventListener('statechange',()=>{void d.close();},{once:true});
    await assert.rejects(s[method](),/closed before publication/);
    assert.equal(d.opened,false);
    assert.equal(d.closes,1);
    assert.equal(d.sends.length,method==='connect'?3:6);
    const sent=d.sends.length;
    await assert.rejects(s.read(),/closed before publication/);
    assert.equal(d.sends.length,sent);
  }finally{await s.disconnect();}
});
