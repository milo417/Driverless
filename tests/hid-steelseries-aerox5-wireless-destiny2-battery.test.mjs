import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {Aerox5WirelessDestiny2Device,fastAerox5WirelessDestiny2Pacing} from './helpers/steelseries-aerox5-wireless-destiny2-device.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
const vite=await createServer({root,configFile:false,envDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});
after(()=>vite.close());const restorePacing=fastAerox5WirelessDestiny2Pacing();after(restorePacing);
const codec=await vite.ssrLoadModule('/lib/protocols/steelseries-aerox5-wireless-destiny2-codec.ts');
const {createSteelSeriesAerox5WirelessDestiny2Session}=await vite.ssrLoadModule('/lib/protocols/steelseries-aerox5-wireless-destiny2-session.ts');
const session=d=>createSteelSeriesAerox5WirelessDestiny2Session(d,{confirmRead:true,timeoutMs:70});

test('Aerox 5 Wireless Destiny 2 cached byte yields only source-qualified 0..100 estimates, with raw charge flag',()=>{
 for(let raw=0;raw<256;raw++){
  const actual=codec.aerox5WirelessDestiny2CachedBattery(raw),level=raw&127;
  assert.equal(actual.levelRaw,level);assert.equal(actual.charging,(raw&128)!==0);
  assert.equal(actual.percent,level>=1&&level<=21?5*(level-1):null);
 }
 for(const invalid of [-1,256,1.5,NaN,'1',null,undefined])assert.throws(()=>codec.aerox5WirelessDestiny2CachedBattery(invalid));
 assert.deepEqual(codec.aerox5WirelessDestiny2Read('battery'),Uint8Array.from({length:64},(_,i)=>i===0?0x92:0));
 assert.equal(codec.aerox5WirelessDestiny2BodyLength('battery'),2);
 assert.throws(()=>codec.aerox5WirelessDestiny2Read('power'));assert.throws(()=>codec.aerox5WirelessDestiny2Read('charge'));
});

test('Aerox 5 Wireless Destiny 2 0x92 appears before final version/build in both rounds, with latest volatile cache published',async()=>{
 const d=new Aerox5WirelessDestiny2Device(),s=session(d);
 d.onSend=q=>{if(q[0]===0x92)d.state.battery=d.sends.length===11?0x81:0x95;};
 try{
  const state=await s.connect(),raw=s.getRawSnapshot();
  assert.deepEqual(d.sends.map(q=>q[0]),[0x90,0x90,0xab,0xad,0xac,0xac,0xac,0xac,0xac,0xae,0x92,0x90,0x90,0x90,0x90,0xab,0xad,0xac,0xac,0xac,0xac,0xac,0xae,0x92,0x90,0x90]);
  assert.equal(d.sends.length,26);assert.equal(d.sends.some(q=>q[0]===0x93),false);assert.equal(d.featureCalls,0);
  assert.equal(raw.batteryRaw,0x95);assert.equal(raw.frames[10][0],0x92);assert.equal(raw.frames[10][1],0x95);
  assert.equal(state.telemetry.batteryPercent,100);assert.equal(state.telemetry.charging,true);
  assert.equal(state.writeMode,'read-only');assert.equal(state.hardwareVerified,false);
 }finally{await s.disconnect();}
});

for(const raw of [0,22,127,0x80,0x96,0xff])test(`Aerox 5 Wireless Destiny 2 unknown cached power ${raw} stays raw without guessed telemetry`,async()=>{
 const d=new Aerox5WirelessDestiny2Device();d.state.battery=raw;const s=session(d);
 try{const state=await s.connect(),snapshot=s.getRawSnapshot();
  assert.equal(snapshot.batteryRaw,raw);assert.equal(snapshot.frames[10][1],raw);
  assert.equal(state.telemetry.batteryPercent,undefined);assert.equal(state.telemetry.charging,undefined);
  assert.ok(state.featureIssues.some(issue=>issue.feature==='power'));
  assert.equal(d.sends.some(q=>q[0]===0x93),false);
 }finally{await s.disconnect();}
});

test('Aerox 5 Wireless Destiny 2 battery echo and full length remain mandatory; opaque tail remains intact',async()=>{
 const d=new Aerox5WirelessDestiny2Device(),s=session(d);
 d.onReply=(r,q)=>{if(q[0]===0x92){r[2]=0xfa;r[63]=0x5b;}};
 try{await s.connect();const snapshot=s.getRawSnapshot();assert.equal(snapshot.frames[10][2],0xfa);assert.equal(snapshot.frames[10][63],0x5b);}finally{await s.disconnect();}
 for(const fault of ['echo','short']){
  const bad=new Aerox5WirelessDestiny2Device(),reader=session(bad);let publications=0;reader.addEventListener('statechange',()=>publications++);
  bad.onReply=(r,q)=>{if(q[0]!==0x92)return;if(fault==='echo')r[0]=0x93;else{bad.emit(r.slice(0,63));return false;}};
  try{await assert.rejects(reader.connect());assert.equal(bad.sends.length,11);assert.equal(publications,0);assert.throws(()=>reader.getRawSnapshot());}finally{await reader.disconnect();}
 }
});


test('Aerox 3 own native raw1 is a known0percent cache; high flag retains0percent charging',async()=>{
 for(const raw of [1,129]){const d=new Aerox5WirelessDestiny2Device();d.state.battery=raw;const s=session(d);try{const state=await s.connect();assert.equal(state.telemetry.batteryPercent,0);assert.equal(state.telemetry.charging,raw===129);assert.equal(s.getRawSnapshot().batteryRaw,raw);assert.ok(d.nativeReceived.every((n,i)=>n.length===65&&n[0]===0&&n.slice(1).every((b,j)=>b===d.sends[i][j])));}finally{await s.disconnect();}}
});
test('Aerox 3 fixed normal report-ID stripping preserves opcode body and rejects extraSDK prefix',async()=>{
 const d=new Aerox5WirelessDestiny2Device(),s=session(d);try{await s.connect();assert.equal(d.nativeReceived.length,26);for(let i=0;i<26;i++){assert.equal(d.nativeReceived[i][0],0);assert.deepEqual(d.nativeReceived[i].slice(1),d.sends[i]);}await assert.rejects(d.sendReport(0,Uint8Array.of(0,...d.sends[0])));assert.equal(d.sends.length,26);}finally{await s.disconnect();}
});
test('Aerox 3 synchronous state observer handle close prevents successful completion',async()=>{
 const d=new Aerox5WirelessDestiny2Device(),s=session(d);s.addEventListener('statechange',()=>{d.opened=false;});try{await assert.rejects(s.connect(),/Connect/);assert.throws(()=>s.getRawSnapshot());}finally{await s.disconnect();}
});

test('Aerox3 own raw94 remains95percent with charging bittrue despite originalhost presentation charged',async()=>{const d=new Aerox5WirelessDestiny2Device();d.state.battery=0x94;const s=session(d);try{const state=await s.connect();assert.equal(state.telemetry.batteryPercent,95);assert.equal(state.telemetry.charging,true);assert.equal(s.getRawSnapshot().batteryRaw,0x94);}finally{await s.disconnect();}});

test('Aerox5WirelessDestiny2 literal unknowncache0 then known81 retains channel semantics without unreviewed GETs',async()=>{const d=new Aerox5WirelessDestiny2Device();d.state.battery=0;const s=session(d);try{let state=await s.connect();assert.equal(state.telemetry.batteryPercent,undefined);assert.equal(state.telemetry.charging,undefined);assert.equal(s.getRawSnapshot().batteryRaw,0);d.state.battery=0x81;state=await s.read();assert.equal(state.telemetry.batteryPercent,0);assert.equal(state.telemetry.charging,true);assert.equal(s.getRawSnapshot().batteryRaw,0x81);assert.ok(d.sends.every(q=>q[0]!==0x93));assert.equal(d.sends.length,52);}finally{await s.disconnect();}});
