import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {PrimeWirelessDevice} from './helpers/steelseries-prime-wireless-device.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
const vite=await createServer({root,configFile:false,envDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});
after(()=>vite.close());
const codec=await vite.ssrLoadModule('/lib/protocols/steelseries-prime-wireless-codec.ts');
const {createSteelSeriesPrimeWirelessSession}=await vite.ssrLoadModule('/lib/protocols/steelseries-prime-wireless-session.ts');
const session=d=>createSteelSeriesPrimeWirelessSession(d,{confirmRead:true,timeoutMs:70});

test('Prime Wireless cached byte yields only source-qualified 0..100 estimates, with raw charge flag',()=>{
 for(let raw=0;raw<256;raw++){
  const actual=codec.primeWirelessCachedBattery(raw),level=raw&127;
  assert.equal(actual.levelRaw,level);assert.equal(actual.charging,(raw&128)!==0);
  assert.equal(actual.percent,level>=1&&level<=21?5*(level-1):null);
 }
 for(const invalid of [-1,256,1.5,NaN,'1',null,undefined])assert.throws(()=>codec.primeWirelessCachedBattery(invalid));
 assert.deepEqual(codec.primeWirelessRead('battery'),Uint8Array.from({length:64},(_,i)=>i===0?0x92:0));
 assert.equal(codec.primeWirelessBodyLength('battery'),2);
 assert.throws(()=>codec.primeWirelessRead('power'));assert.throws(()=>codec.primeWirelessRead('charge'));
});

test('Prime Wireless 0x92 appears before final version/build in both rounds, with latest volatile cache published',async()=>{
 const d=new PrimeWirelessDevice(),s=session(d);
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

for(const raw of [0,22,127,0x80,0x96,0xff])test(`Prime Wireless unknown cached power ${raw} stays raw without guessed telemetry`,async()=>{
 const d=new PrimeWirelessDevice();d.state.battery=raw;const s=session(d);
 try{const state=await s.connect(),snapshot=s.getRawSnapshot();
  assert.equal(snapshot.batteryRaw,raw);assert.equal(snapshot.frames[10][1],raw);
  assert.equal(state.telemetry.batteryPercent,undefined);assert.equal(state.telemetry.charging,undefined);
  assert.ok(state.featureIssues.some(issue=>issue.feature==='power'));
  assert.equal(d.sends.some(q=>q[0]===0x93),false);
 }finally{await s.disconnect();}
});

test('Prime Wireless battery echo and full length remain mandatory; opaque tail remains intact',async()=>{
 const d=new PrimeWirelessDevice(),s=session(d);
 d.onReply=(r,q)=>{if(q[0]===0x92){r[2]=0xfa;r[63]=0x5b;}};
 try{await s.connect();const snapshot=s.getRawSnapshot();assert.equal(snapshot.frames[10][2],0xfa);assert.equal(snapshot.frames[10][63],0x5b);}finally{await s.disconnect();}
 for(const fault of ['echo','short']){
  const bad=new PrimeWirelessDevice(),reader=session(bad);let publications=0;reader.addEventListener('statechange',()=>publications++);
  bad.onReply=(r,q)=>{if(q[0]!==0x92)return;if(fault==='echo')r[0]=0x93;else{bad.emit(r.slice(0,63));return false;}};
  try{await assert.rejects(reader.connect());assert.equal(bad.sends.length,11);assert.equal(publications,0);assert.throws(()=>reader.getRawSnapshot());}finally{await reader.disconnect();}
 }
});
