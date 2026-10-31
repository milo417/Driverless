import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {DellMs3220InfoDevice,dellMs3220InfoChannel} from './helpers/dell-ms3220-info-device.mjs';
const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,envDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});
after(()=>vite.close());
const {matchDellMs3220InfoAdapter,createDellMs3220InfoSession}=await vite.ssrLoadModule('/lib/protocols/dell-ms3220-info-session.ts');
const client=(d,options={})=>createDellMs3220InfoSession(d,{confirmRead:true,timeoutMs:60,...options});
const turn=()=>new Promise(resolve=>setImmediate(resolve));
const onlyIdentity=d=>{for(const {id,bytes} of d.sends){assert.equal(id,8);assert.equal(bytes.length,31);assert.equal(bytes[0],1);assert.ok(bytes.slice(1).every(b=>b===0));}for(const {id,delay} of d.gets){assert.equal(id,8);assert.ok(delay>=8,`Missing native 10ms delay: ${delay}`);}};
test('Dell registered runtime and catalog metadata expose only the single wired identity reader',async()=>{
  const {MOUSE_DRIVERS,createMouseSession,matchRuntimeAdapter}=await vite.ssrLoadModule('/lib/protocols/registry.ts');
  const {ADAPTER_CANDIDATES,adapterFunctions}=await vite.ssrLoadModule('/lib/protocols/adapter-metadata.ts');
  const d=new DellMs3220InfoDevice();assert.equal(matchRuntimeAdapter(d).adapterId,'dell-ms3220-info');assert.equal(MOUSE_DRIVERS.filter(row=>row.id==='dell-ms3220-info').length,1);
  const candidates=ADAPTER_CANDIDATES.filter(row=>row.adapterId==='dell-ms3220-info');assert.equal(candidates.length,1);assert.deepEqual(candidates[0].features,['read-firmware']);assert.equal(candidates[0].writeMode,'read-only');assert.match(adapterFunctions(candidates[0],true),/raw firmware/);
  const s=createMouseSession(d,{confirmRead:true,timeoutMs:60});try{assert.equal((await s.connect()).telemetry.firmware,'0x1234 (raw word)');onlyIdentity(d);}finally{await s.disconnect();}
});
test('Dell native model mapping and actual top-level Feature8 gate require no I/O',()=>{
  const d=new DellMs3220InfoDevice();assert.equal(matchDellMs3220InfoAdapter(d).adapterId,'dell-ms3220-info');assert.equal(d.opens,0);assert.equal(d.sends.length,0);
  for(const mutate of [d=>d.vendorId++,d=>d.productId++,d=>d.productId='9486',d=>d.collections=[],d=>d.collections.push(dellMs3220InfoChannel()),d=>d.collections[0].usagePage=1,d=>d.collections[0].usage=2,
    d=>d.collections[0].featureReports[0].reportId=0x12,d=>d.collections[0].featureReports[0].items[0].reportCount=32,d=>d.collections[0].featureReports[0].items[0].reportCount=30,
    d=>d.collections[0].featureReports.push(structuredClone(d.collections[0].featureReports[0])),d=>d.collections[0].outputReports=[{reportId:8}],d=>d.collections[0].inputReports=[{reportId:8}],
    d=>d.collections[0].children=[null],d=>d.collections[0].featureReports=[null],d=>d.collections[0].featureReports[0].items=[null],d=>d.collections[0].usagePage=NaN,
    d=>d.collections=[{...dellMs3220InfoChannel(),featureReports:[],children:d.collections}],d=>d.collections[0].children=[d.collections[0]]]){
    const d=new DellMs3220InfoDevice();mutate(d);assert.equal(matchDellMs3220InfoAdapter(d),null);assert.throws(()=>client(d));assert.equal(d.opens,0);
  }
  d.collections[0].featureReports[0].items=[{reportSize:8,reportCount:15},{reportSize:8,reportCount:16}];assert.ok(matchDellMs3220InfoAdapter(d));
});
test('Dell factory checks actual Feature APIs; reads require consent and options are snapshotted',async()=>{
  for(const key of ['open','close','sendFeatureReport','receiveFeatureReport']){const d=new DellMs3220InfoDevice();d[key]=undefined;assert.throws(()=>client(d));}
  const d=new DellMs3220InfoDevice(),options={confirmRead:false,timeoutMs:60},s=createDellMs3220InfoSession(d,options);options.confirmRead=true;
  try{await assert.rejects(s.connect(),/confirmation/);assert.equal(d.opens,0);assert.equal(d.sends.length,0);}finally{await s.disconnect();}
});
test('Dell stable full identity double read publishes observed raw firmware and capability without controls',async()=>{
  const d=new DellMs3220InfoDevice(),s=client(d);try{
    let event;s.addEventListener('statechange',e=>{event=e.detail;e.detail.rawSnapshot.identityReport[31]=0;});
    const state=await s.connect();assert.equal(state.adapterId,'dell-ms3220-info');assert.equal(state.telemetry.firmware,'0x1234 (raw word)');assert.equal(state.rawSnapshot.firmwareWord,0x1234);assert.equal(state.rawSnapshot.capabilityByte,0xa5);assert.deepEqual(state.rawSnapshot.identityReport,Array.from(d.identity));assert.notDeepEqual(event.rawSnapshot.identityReport,state.rawSnapshot.identityReport);
    assert.equal(state.hardwareVerified,false);assert.equal(state.writeMode,'read-only');for(const key of ['dpi','dpiTable','pollingRate','buttonActions','macros','settingGroups'])assert.equal(state[key],undefined);
    assert.equal(d.sends.length,2);assert.equal(d.gets.length,2);await assert.rejects(s.setDpi(800,{confirm:true}),/read-only/);await assert.rejects(s.setPollingRate(1000,{confirm:true}),/read-only/);assert.equal(d.sends.length,2);
    d.identity[2]=0xff;d.identity[3]=0xff;assert.equal((await s.read()).telemetry.firmware,'0xffff (raw word)');onlyIdentity(d);
  }finally{await s.disconnect();assert.equal(d.closes,1);}
});
for(const fault of ['short31','long33','report','command','signature','not-view','shared-buffer'])test(`Dell ${fault} cannot be normalized into a valid identity`,async()=>{
  const d=new DellMs3220InfoDevice(),s=client(d);let events=0;s.addEventListener('statechange',()=>events++);
  d.onReceive=bytes=>{if(fault==='short31')return new DataView(bytes.slice(1).buffer);if(fault==='long33')return new DataView(new Uint8Array(33).buffer);if(fault==='not-view')return bytes;if(fault==='shared-buffer')return new DataView(new SharedArrayBuffer(32));if(fault==='report')bytes[0]=9;if(fault==='command')bytes[1]=0;if(fault==='signature')bytes[7]^=1;return new DataView(bytes.buffer);};
  try{await assert.rejects(s.connect());assert.equal(events,0);assert.equal(d.sends.length,1);await s.disconnect();const replacement=client(d);try{await assert.rejects(replacement.connect(),/quarantined/);assert.equal(d.opens,1);}finally{await replacement.disconnect();}onlyIdentity(d);}finally{await s.disconnect();}
});
for(const index of [2,3,4,11,12,31])test(`Dell byte ${index} drift across the complete two reports fails publication`,async()=>{
  const d=new DellMs3220InfoDevice(),s=client(d);let events=0;s.addEventListener('statechange',()=>events++);d.onReceive=bytes=>{if(d.gets.length===2)bytes[index]^=1;return new DataView(bytes.buffer);};
  try{await assert.rejects(s.connect(),/changed/);assert.equal(events,0);assert.equal(d.sends.length,2);onlyIdentity(d);}finally{await s.disconnect();}
});
for(const fault of ['send-reject','receive-reject','send-hang','receive-hang','cancel-send','cancel-receive','close-send','close-receive'])test(`Dell ${fault} kills queued traffic and quarantines the uncertain endpoint`,async()=>{
  const d=new DellMs3220InfoDevice(),s=client(d);let events=0;s.addEventListener('statechange',()=>events++);
  d.onSend=()=>{if(fault==='send-reject')throw new Error('Synthetic send rejection');if(fault==='send-hang')return new Promise(()=>{});if(fault==='cancel-send')s.cancel();if(fault==='close-send')d.opened=false;};
  d.onReceive=()=>{if(fault==='receive-reject')throw new Error('Synthetic receive rejection');if(fault==='receive-hang')return new Promise(()=>{});if(fault==='cancel-receive')s.cancel();if(fault==='close-receive')d.opened=false;};
  try{const first=s.connect(),queued=s.read();await assert.rejects(first);await assert.rejects(queued);assert.equal(events,0);assert.equal(d.sends.length,1);await s.disconnect();const replacement=client(d);try{await assert.rejects(replacement.connect(),/quarantined/);assert.equal(d.opens,1);}finally{await replacement.disconnect();}onlyIdentity(d);}finally{await s.disconnect();}
});
test('Dell cancellation during the native delay performs no late GET',async()=>{
  const d=new DellMs3220InfoDevice(),s=client(d);let sent;const ready=new Promise(resolve=>{sent=resolve;});d.onSend=()=>sent();const task=s.connect();void task.catch(()=>{});await ready;await turn();s.cancel();await assert.rejects(task,/cancelled/);await s.disconnect();await new Promise(resolve=>setTimeout(resolve,15));assert.equal(d.gets.length,0);
});
test('Dell closed handle and observer cancellation cannot return a successful snapshot',async()=>{
  for(const phase of ['before-read','final-get','observer-close','observer-cancel']){
    const d=new DellMs3220InfoDevice(),s=client(d);let events=0;s.addEventListener('statechange',()=>{events++;if(phase==='observer-close')d.opened=false;if(phase==='observer-cancel')s.cancel();});
    try{
      if(phase==='before-read'){await s.connect();d.opened=false;const sent=d.sends.length;await assert.rejects(s.read(),/closed/);assert.equal(d.sends.length,sent);}
      else {if(phase==='final-get')d.onReceive=()=>{if(d.gets.length===2)d.opened=false;};await assert.rejects(s.connect(),/closed|cancelled/);assert.equal(events,phase==='final-get'?0:1);}
      const sent=d.sends.length;await assert.rejects(s.read());assert.equal(d.sends.length,sent);
    }finally{await s.disconnect();}
  }
});
test('Dell successful disconnect permits a replacement but an ownership loser cannot close the winner',async()=>{
  const d=new DellMs3220InfoDevice(),a=client(d),b=client(d);try{
    const results=await Promise.allSettled([a.connect(),b.connect()]);assert.deepEqual(results.map(r=>r.status),['fulfilled','rejected']);await b.disconnect();assert.equal(d.closes,0);await a.disconnect();const c=client(d);try{await c.connect();assert.equal(d.opens,2);}finally{await c.disconnect();}
  }finally{await a.disconnect();await b.disconnect();}
});
test('Dell rejected and late opens retain correct ownership without identity traffic',async()=>{
  const d=new DellMs3220InfoDevice();d.onOpen=()=>{throw new Error('Open rejection');};const a=client(d);await assert.rejects(a.connect(),/Open rejection/);await a.disconnect();assert.equal(d.closes,0);d.onOpen=undefined;const b=client(d);await b.connect();await b.disconnect();
  const late=new DellMs3220InfoDevice();let release;late.onOpen=()=>new Promise(resolve=>{release=resolve;});const first=client(late),opening=first.connect();void opening.catch(()=>{});await turn();first.cancel();const other=client(late);await assert.rejects(other.connect(),/open|opening/);await other.disconnect();release();await assert.rejects(opening,/cancelled/);await first.disconnect();assert.equal(late.opens,1);assert.equal(late.closes,1);assert.equal(late.sends.length,0);
});
test('Dell uncertain late receive cannot enter a replacement session after close',async()=>{
  const d=new DellMs3220InfoDevice();let release,started;const ready=new Promise(resolve=>{started=resolve;});d.onReceive=()=>{started();return new Promise(resolve=>{release=resolve;});};const a=client(d),task=a.connect();void task.catch(()=>{});await ready;a.cancel();await assert.rejects(task,/cancelled/);await a.disconnect();const b=client(d);await assert.rejects(b.connect(),/quarantined/);release(new DataView(d.identity.slice().buffer));await turn();assert.equal(d.sends.length,1);await b.disconnect();
});
test('Dell failed and unfinished close remain reserved and retryable',async()=>{
  for(const mode of ['reject','hang']){
    const d=new DellMs3220InfoDevice(),s=client(d);await s.connect();let release;d.onClose=()=>{if(mode==='reject')throw new Error('Close rejection');return new Promise(resolve=>{release=resolve;});};await assert.rejects(s.disconnect(),/Close rejection|close timed out/);const replacement=client(d);await assert.rejects(replacement.connect(),/open|opening/);await replacement.disconnect();assert.equal(d.closes,1);if(mode==='hang')release();else d.onClose=undefined;await s.disconnect();assert.equal(d.closes,mode==='hang'?1:2);assert.equal(d.opened,false);
  }
});
test('Dell matching unplug and descriptor drift stop subsequent I/O',async()=>{
  for(const mode of ['unplug','descriptor']){const d=new DellMs3220InfoDevice(),hidApi=new EventTarget(),s=client(d,{hidApi});try{await s.connect();hidApi.dispatchEvent(Object.assign(new Event('disconnect'),{device:new DellMs3220InfoDevice()}));await s.read();if(mode==='unplug')hidApi.dispatchEvent(Object.assign(new Event('disconnect'),{device:d}));else d.collections[0].featureReports[0].items[0].logicalMinimum=0;const sent=d.sends.length;await assert.rejects(s.read());assert.equal(d.sends.length,sent);}finally{await s.disconnect();}}
});
