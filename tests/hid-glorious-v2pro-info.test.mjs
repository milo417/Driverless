import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {GloriousInfoDevice,GLORIOUS_INFO_MODEL_PIDS} from './helpers/glorious-v2pro-info-device.mjs';

const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false}});after(()=>vite.close());
const c=await vite.ssrLoadModule('/lib/protocols/glorious-v2pro-info.ts');
const {matchGloriousV2ProInfo,createGloriousV2ProInfoSession}=await vite.ssrLoadModule('/lib/protocols/glorious-v2pro-session.ts');
const client=(d,options={})=>createGloriousV2ProInfoSession(d,{confirmRead:true,timeoutMs:60,...options});
const view=(bytes)=>new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);

test('V2Pro admission is eleven cable identities, with shared, receiver and bootloader identities excluded',()=>{
  assert.deepEqual(c.GLORIOUS_V2PRO_INFO_CANDIDATES.map(x=>x.productId),GLORIOUS_INFO_MODEL_PIDS);
  for(const [vid,pid] of [[0x258a,0x2014],[0x258a,0x2022],[0x258a,0x2036],[0x3794,0xa300],[0x3794,0xa100],[0x320f,0x8888],[0x258a,0x9999]]){const d=new GloriousInfoDevice();d.vendorId=vid;d.productId=pid;assert.equal(matchGloriousV2ProInfo(d),null);assert.throws(()=>client(d));assert.equal(d.opens,0);}
  for(const mutate of [d=>d.productId='8209',d=>d.collections[0].usage=1,d=>d.collections[0].usagePage=0xff01,d=>d.collections[0].featureReports[0].items[0].reportCount=65,d=>d.collections.push(structuredClone(d.collections[0])),d=>d.collections[0].children.push(structuredClone(d.collections[0]))]){const d=new GloriousInfoDevice();mutate(d);assert.equal(matchGloriousV2ProInfo(d),null);assert.equal(d.sends.length,0);}
});
test('V2Pro information packets preserve exact native report-zero framing',()=>{
  assert.deepEqual([...c.encodeGloriousV2ProInfo('firmware')],[0,0,2,3,0,129]);assert.deepEqual([...c.encodeGloriousV2ProInfo('battery')],[0,0,2,2,0,131]);
  for(const value of ['dpi','save','reset',null])assert.throws(()=>c.encodeGloriousV2ProInfo(value));
});
for(const pid of GLORIOUS_INFO_MODEL_PIDS)test(`V2Pro ${pid.toString(16)} reports only independently queried firmware and real zero battery`,async()=>{
  const d=new GloriousInfoDevice();d.productId=pid;d.prefix=pid%2===1;const s=client(d);try{
    const match=matchGloriousV2ProInfo(d);assert.equal(match.writeMode,'read-only');assert.equal(d.sends.length,0);
    const state=await s.connect();assert.equal(state.model,match.model);assert.equal(state.telemetry.firmware,'1.2.3.4');assert.equal(state.telemetry.batteryPercent,0);assert.equal(state.telemetry.charging,true);assert.equal(state.writeMode,'read-only');assert.equal(state.hardwareVerified,false);assert.equal(state.identityVerified,undefined);assert.equal(state.evidenceLevel,undefined);assert.equal(state.connection,'wired');
    for(const field of ['dpi','dpiTable','dpiStageControls','pollingRate','activeDpiStage','buttonActions','macros','settingGroups'])assert.equal(state[field],undefined);
    const n=d.sends.length;await assert.rejects(s.setDpi(800,{confirm:true}));await assert.rejects(s.setPollingRate(1000,{confirm:true}));assert.equal(d.sends.length,n);assert.equal(n,3);assert.equal(d.receives,3);
  }finally{await s.disconnect();assert.equal(d.opened,false);}
});
test('V2Pro strict status, lengths, command and percentage checks do not alter input or invent charging',()=>{
  const data=new Uint8Array(64);data[0]=0xa1;data[5]=0x83;data[7]=0;data[6]=9;assert.deepEqual(c.decodeGloriousV2ProBattery(view(data)),{percent:0});assert.equal(data[7],0);
  for(const status of [0xa0,0xa2,0xa3,0xa4,0]){const x=data.slice();x[0]=status;assert.throws(()=>c.decodeGloriousV2ProBattery(view(x)));assert.throws(()=>c.decodeGloriousV2ProFirmware(view(x)));}
  for(const length of [0,9,63,66])assert.throws(()=>c.decodeGloriousV2ProBattery(view(new Uint8Array(length))));
  for(const value of [101,255]){const x=data.slice();x[7]=value;assert.throws(()=>c.decodeGloriousV2ProBattery(view(x)));}
  const wrong=data.slice();wrong[5]=0x81;assert.throws(()=>c.decodeGloriousV2ProBattery(view(wrong)));
  const wrongId=Uint8Array.of(4,...data);assert.throws(()=>c.decodeGloriousV2ProBattery(view(wrongId)));
});
for(const fault of ['bad-status','bad-command','short','out-of-range'])test(`V2Pro battery ${fault} stays unavailable, firmware remains visible, and refresh can recover`,async()=>{
  const d=new GloriousInfoDevice(),s=client(d);d.onReceive=(b,kind)=>{if(kind==='battery'){if(fault==='bad-status')b[0]=0xa4;if(fault==='bad-command')b[5]=0x81;if(fault==='out-of-range')b[7]=255;if(fault==='short')return view(b.slice(0,7));}return view(b);};
  try{const state=await s.connect();assert.equal(state.telemetry.firmware,'1.2.3.4');assert.equal(state.telemetry.batteryPercent,undefined);assert.ok(state.featureIssues.some(i=>i.feature==='power'));d.onReceive=undefined;d.battery=72;const next=await s.read();assert.equal(next.telemetry.batteryPercent,72);assert.equal(next.featureIssues.some(i=>i.feature==='power'),false);}finally{await s.disconnect();}
});
for(const fault of ['firmware-drift','send-failure','get-failure','hanging-send','cancel'])test(`V2Pro ${fault} publishes no success and performs no implicit retry`,async()=>{
  const d=new GloriousInfoDevice(),s=client(d);let publications=0;s.addEventListener('statechange',()=>publications++);
  if(fault==='firmware-drift')d.onReceive=(b,kind)=>{if(kind==='firmware'&&d.receives===3)b[6]++;return view(b);};
  if(fault==='send-failure')d.onSend=()=>{throw Error('Failed send');};if(fault==='get-failure')d.onReceive=()=>{throw Error('Failed GET');};
  if(fault==='hanging-send')d.onSend=()=>new Promise(()=>{});if(fault==='cancel')d.onSend=()=>s.cancel();
  try{await assert.rejects(s.connect());assert.equal(publications,0);const n=d.sends.length;await assert.rejects(s.read());assert.equal(d.sends.length,n);assert.ok(n<=3);}finally{await s.disconnect();}
});
test('V2Pro ownership and changed descriptors prevent cross-session reads',async()=>{
  const d=new GloriousInfoDevice(),a=client(d),b=client(d);try{await a.connect();await assert.rejects(b.connect());assert.equal(d.opened,true);const n=d.sends.length;d.collections[0].usage=1;await assert.rejects(a.read());assert.equal(d.sends.length,n);}finally{await b.disconnect();await a.disconnect();}
});
test('V2Pro requires consent before any device opens',async()=>{const d=new GloriousInfoDevice(),s=createGloriousV2ProInfoSession(d);try{await assert.rejects(s.connect());assert.equal(d.opens,0);assert.equal(d.sends.length,0);}finally{await s.disconnect();}});

const turn=()=>new Promise(resolve=>setImmediate(resolve));
const informationOnly=device=>{
  for(const request of device.sends)assert.ok(request.length===6&&request[0]===0&&request[1]===0&&request[2]===2&&request[4]===0&&(request[3]===3&&request[5]===0x81||request[3]===2&&request[5]===0x83));
};
test('V2Pro failed open releases its reservation without closing a foreign handle or sending a request',async()=>{
  const d=new GloriousInfoDevice();d.onOpen=()=>{throw new Error('Synthetic open failed');};const first=client(d);
  try{await assert.rejects(first.connect(),/open failed/);await first.disconnect();assert.equal(d.opened,false);assert.equal(d.sends.length,0);assert.equal(d.closes,0);
    d.onOpen=undefined;const second=client(d);try{await second.connect();assert.equal(d.opens,2);informationOnly(d);}finally{await second.disconnect();}
  }finally{await first.disconnect();}
});
test('V2Pro cancellation during delayed open retains ownership until the late handle closes exactly once',async()=>{
  const d=new GloriousInfoDevice();let release;d.onOpen=()=>new Promise(resolve=>{release=resolve;});
  const first=client(d),connecting=first.connect();void connecting.catch(()=>undefined);await turn();first.cancel();
  const second=client(d);
  try{await assert.rejects(second.connect(),/open|opening/);await second.disconnect();assert.equal(d.opens,1);assert.equal(d.closes,0);assert.equal(d.sends.length,0);
    release();await assert.rejects(connecting,/cancelled/);await first.disconnect();assert.equal(d.opened,false);assert.equal(d.closes,1);assert.equal(d.sends.length,0);
  }finally{release?.();await first.disconnect();await second.disconnect();}
});
test('V2Pro timed-out open keeps the reservation until late success is cleaned up',async()=>{
  const d=new GloriousInfoDevice();let release;d.onOpen=()=>new Promise(resolve=>{release=resolve;});const first=client(d,{timeoutMs:25});
  try{await assert.rejects(first.connect(),/timed out/);const second=client(d);try{await assert.rejects(second.connect(),/open|opening/);await second.disconnect();assert.equal(d.opens,1);assert.equal(d.closes,0);}finally{await second.disconnect();}
    release();await first.disconnect();assert.equal(d.opened,false);assert.equal(d.closes,1);assert.equal(d.sends.length,0);
  }finally{release?.();await first.disconnect();}
});
test('V2Pro failed close keeps ownership and the same session can retry without reopening',async()=>{
  const d=new GloriousInfoDevice(),first=client(d);await first.connect();d.onClose=()=>{throw new Error('Synthetic close failed');};
  try{await assert.rejects(first.disconnect(),/close failed/);assert.equal(d.opened,true);const losing=client(d);try{await assert.rejects(losing.connect(),/open|opening/);await losing.disconnect();assert.equal(d.closes,1);assert.equal(d.opens,1);}finally{await losing.disconnect();}
    d.onClose=undefined;await first.disconnect();assert.equal(d.opened,false);assert.equal(d.closes,2);
    const next=client(d);try{await next.connect();assert.equal(d.opens,2);informationOnly(d);}finally{await next.disconnect();}
  }finally{d.onClose=undefined;await first.disconnect();}
});
test('V2Pro hanging close retains ownership after timeout and does not start a second close',async()=>{
  const d=new GloriousInfoDevice(),first=client(d,{timeoutMs:25});await first.connect();let release;d.onClose=()=>new Promise(resolve=>{release=resolve;});
  try{await assert.rejects(first.disconnect(),/close timed out/);assert.equal(d.opened,true);assert.equal(d.closes,1);
    const losing=client(d);try{await assert.rejects(losing.connect(),/open|opening/);await losing.disconnect();assert.equal(d.closes,1);assert.equal(d.opens,1);}finally{await losing.disconnect();}
    await assert.rejects(first.disconnect(),/close timed out/);assert.equal(d.closes,1);release();await first.disconnect();assert.equal(d.opened,false);assert.equal(d.closes,1);
  }finally{release?.();d.onClose=undefined;await first.disconnect();}
});
for(const failure of ['battery-send-reject','battery-get-reject','battery-get-timeout'])test(`V2Pro genuine ${failure} is terminal and cannot be downgraded to optional power data`,async()=>{
  const d=new GloriousInfoDevice(),s=client(d,{timeoutMs:25});let published=0;s.addEventListener('statechange',()=>published++);
  if(failure==='battery-send-reject')d.onSend=packet=>{if(packet[5]===0x83)throw new Error('Synthetic battery send rejected');};
  if(failure==='battery-get-reject')d.onReceive=(bytes,kind)=>{if(kind==='battery')throw new Error('Synthetic battery GET rejected');return view(bytes);};
  if(failure==='battery-get-timeout')d.onReceive=(bytes,kind)=>kind==='battery'?new Promise(()=>{}):view(bytes);
  try{const connecting=s.connect(),queued=s.read();await assert.rejects(connecting);await assert.rejects(queued);assert.equal(published,0);assert.equal(d.sends.length,2);informationOnly(d);const count=d.sends.length;await assert.rejects(s.read());assert.equal(d.sends.length,count);}
  finally{await s.disconnect();assert.equal(d.opened,false);assert.equal(d.closes,1);}
});
for(const failure of ['status','wrong-report-prefix','short'])test(`V2Pro malformed initial firmware ${failure} cannot establish admission`,async()=>{
  const d=new GloriousInfoDevice(),s=client(d);let published=0;s.addEventListener('statechange',()=>published++);
  d.onReceive=bytes=>{if(failure==='status')bytes[0]=0xa4;return failure==='short'?view(bytes.slice(0,10)):failure==='wrong-report-prefix'?view(Uint8Array.of(4,...bytes)):view(bytes);};
  try{await assert.rejects(s.connect());assert.equal(published,0);assert.equal(d.sends.length,1);informationOnly(d);await assert.rejects(s.read());}
  finally{await s.disconnect();assert.equal(d.opened,false);}
});
test('V2Pro unrelated unplug is ignored, while matching unplug invalidates queued reads',async()=>{
  const d=new GloriousInfoDevice(),hidApi=new EventTarget(),s=client(d,{hidApi});
  try{await s.connect();hidApi.dispatchEvent(Object.assign(new Event('disconnect'),{device:new GloriousInfoDevice()}));await s.read();
    let release;d.onReceive=()=>new Promise(resolve=>{release=resolve;});const reading=s.read(),queued=s.read();void reading.catch(()=>undefined);void queued.catch(()=>undefined);
    while(!release)await turn();hidApi.dispatchEvent(Object.assign(new Event('disconnect'),{device:d}));await assert.rejects(reading,/disconnected/);await assert.rejects(queued,/disconnected/);const sends=d.sends.length;release(view(new Uint8Array(64)));await turn();await assert.rejects(s.read());assert.equal(d.sends.length,sends);informationOnly(d);
  }finally{await s.disconnect();assert.equal(d.opened,false);}
});
test('V2Pro returned and event telemetry remain isolated from later device reads',async()=>{
  const d=new GloriousInfoDevice(),s=client(d);s.addEventListener('statechange',event=>{event.detail.telemetry.firmware='injected';event.detail.telemetry.batteryPercent=99;});
  try{const first=await s.connect();assert.equal(first.telemetry.firmware,'1.2.3.4');assert.equal(first.telemetry.batteryPercent,0);first.telemetry.firmware='changed';first.telemetry.batteryPercent=88;d.battery=52;const next=await s.read();assert.equal(next.telemetry.firmware,'1.2.3.4');assert.equal(next.telemetry.batteryPercent,52);informationOnly(d);}
  finally{await s.disconnect();}
});

for(const placement of ['initial','final'])test(`V2Pro known battery response cannot satisfy ${placement} firmware admission`,async()=>{
  const battery=new Uint8Array(64);battery[0]=0xa1;battery[5]=0x83;battery[6]=1;battery[7]=72;
  assert.throws(()=>c.decodeGloriousV2ProFirmware(view(battery)),/battery|firmware/i);
  const d=new GloriousInfoDevice(),s=client(d);let published=0;s.addEventListener('statechange',()=>published++);
  d.onReceive=(bytes,kind)=>kind==='firmware'&&(placement==='initial'||d.receives===3)?view(battery.slice()):view(bytes);
  try{await assert.rejects(s.connect(),/battery|firmware/i);assert.equal(published,0);assert.equal(d.sends.length,placement==='initial'?1:3);const sends=d.sends.length;await assert.rejects(s.read());assert.equal(d.sends.length,sends);informationOnly(d);}
  finally{await s.disconnect();assert.equal(d.opened,false);}
});
test('V2Pro firmware header uncertainty does not invent an unproven 81-only native contract',()=>{
  // Original firmware parser establishes A1 + bytes6..9; only known battery83
  // is specifically excluded.81 in this fixture is synthetic, not hardware proof.
  for(const header of [0,0x55,0x81,0xff]){const bytes=new Uint8Array(64);bytes[0]=0xa1;bytes[5]=header;bytes.set([1,2,3,4],6);assert.equal(c.decodeGloriousV2ProFirmware(view(bytes)),'1.2.3.4');}
});
test('V2Pro protected ancestors cannot admit a vendor child with the control report',()=>{
  for(const usagePage of [1,7,13,0xfeff]){const d=new GloriousInfoDevice(),child=structuredClone(d.collections[0]);d.collections=[{usagePage,usage:1,children:[child],featureReports:[],inputReports:[],outputReports:[]}];
    assert.equal(matchGloriousV2ProInfo(d),null);assert.throws(()=>client(d));assert.equal(d.opens,0);assert.equal(d.sends.length,0);}
});
test('V2Pro malformed descriptor nodes, reports and items return no match without throwing or opening',()=>{
  for(const mutate of [
    d=>d.collections=[null],d=>d.collections[0].children=null,d=>d.collections[0].featureReports=[null],
    d=>d.collections[0].featureReports[0].items=[null],d=>d.collections[0].featureReports[0].items=[],
    d=>d.collections[0].featureReports[0].items[0].reportSize=NaN,d=>d.collections[0].featureReports[0].items[0].reportCount=0,
    d=>d.collections[0].featureReports[0].reportId='0',d=>d.collections[0].usagePage=NaN,
    d=>d.collections[0].usage=-1,d=>d.collections[0].featureReports[0].items[0].reportCount=513,
  ]){const d=new GloriousInfoDevice();mutate(d);assert.doesNotThrow(()=>assert.equal(matchGloriousV2ProInfo(d),null));assert.throws(()=>client(d));assert.equal(d.opens,0);assert.equal(d.sends.length,0);}
});
test('V2Pro a split-item64-byte Feature layout remains a descriptor-only match',()=>{
  const d=new GloriousInfoDevice();d.collections[0].featureReports[0].items=[{reportSize:8,reportCount:32},{reportSize:8,reportCount:32}];
  assert.equal(matchGloriousV2ProInfo(d).adapterId,'glorious-v2pro-info');assert.equal(d.opens,0);assert.equal(d.sends.length,0);
});
test('V2Pro descriptor-only matching does no API calls while the factory requires every Feature API',()=>{
  for(const method of ['open','close','sendFeatureReport','receiveFeatureReport']){const d=new GloriousInfoDevice();d[method]=undefined;
    assert.equal(matchGloriousV2ProInfo(d).adapterId,'glorious-v2pro-info');assert.throws(()=>client(d));assert.equal(d.opens,0);assert.equal(d.sends.length,0);}
});
test('V2Pro valid-shaped descriptor drift invalidates the existing session before another request',async()=>{
  const d=new GloriousInfoDevice(),s=client(d);try{await s.connect();d.collections[0].featureReports[0].items[0].logicalMinimum=0;assert.ok(matchGloriousV2ProInfo(d));const sends=d.sends.length;await assert.rejects(s.read(),/descriptor/);assert.equal(d.sends.length,sends);}finally{await s.disconnect();assert.equal(d.opened,false);}
});
