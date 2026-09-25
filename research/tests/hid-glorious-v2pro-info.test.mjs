import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {GloriousInfoDevice,GLORIOUS_INFO_MODEL_PIDS} from './helpers/glorious-v2pro-info-device.mjs';

const vite=await createServer({root:fileURLToPath(new URL('../..',import.meta.url)),configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false}});after(()=>vite.close());
const c=await vite.ssrLoadModule('/research/protocols/glorious-v2pro-info.ts');
const {matchGloriousV2ProInfo,createGloriousV2ProInfoSession}=await vite.ssrLoadModule('/research/protocols/glorious-v2pro-session.ts');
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
    const state=await s.connect();assert.equal(state.model,match.model);assert.equal(state.telemetry.firmware,'1.2.3.4');assert.equal(state.telemetry.batteryPercent,0);assert.equal(state.telemetry.charging,true);assert.equal(state.writeMode,'read-only');assert.equal(state.hardwareVerified,false);assert.equal(state.connection,'wired');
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
