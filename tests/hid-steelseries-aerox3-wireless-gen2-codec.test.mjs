import assert from 'node:assert/strict';import test,{after}from'node:test';import{createServer}from'vite';import{fileURLToPath}from'node:url';
import{Aerox3Gen2Device,aerox3Gen2Frame,AEROX3_GEN2_REQUESTS}from'./helpers/steelseries-aerox3-wireless-gen2-device.mjs';
const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,envDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});after(()=>vite.close());
const c=await vite.ssrLoadModule('/lib/protocols/steelseries-aerox3-wireless-gen2-codec.ts');
const kinds=['version','build','polling','table','slot0','slot1','slot2','slot3','slot4','active','battery','version','build'],lengths={version:32,build:64,polling:3,table:28,slot0:7,slot1:7,slot2:7,slot3:7,slot4:7,active:2,battery:3};
const round=(d=new Aerox3Gen2Device())=>AEROX3_GEN2_REQUESTS.map(q=>d.response(aerox3Gen2Frame(...q)));
test('own1892 exact13GET requests keep all reserved/token bytes zero; no other API',()=>{
 assert.equal(c.AEROX3_WIRELESS_GEN2.productId,0x1892);assert.equal(c.AEROX3_WIRELESS_GEN2.firmware,'1.1.6');assert.equal(c.AEROX3_WIRELESS_GEN2.build,'3447cdbab726948e0a8a071ad722b6981ce52374');assert.ok(Object.isFrozen(c.AEROX3_WIRELESS_GEN2));assert.deepEqual(c.AEROX3_WIRELESS_GEN2_SEQUENCE,kinds);
 for(let i=0;i<13;i++)assert.deepEqual(c.aerox3WirelessGen2Read(kinds[i]),aerox3Gen2Frame(...AEROX3_GEN2_REQUESTS[i]));
 for(const bad of['__proto__','constructor','slot5','save','reset','sample',0x91,0x93,null,undefined])assert.throws(()=>c.aerox3WirelessGen2Read(bad));
});
for(const kind of new Set(kinds))test(`own ${kind} exact64 echoed reply, padding mutation rejects, offset view clones`,()=>{
 const d=new Aerox3Gen2Device(),good=d.response(aerox3Gen2Frame(...AEROX3_GEN2_REQUESTS[kinds.indexOf(kind)]));assert.equal(c.aerox3WirelessGen2BodyLength(kind),lengths[kind]);
 for(const n of[0,1,31,32,63,65])assert.throws(()=>c.aerox3WirelessGen2Decode(kind,new Uint8Array(n)));
 const wrong=good.slice();wrong[0]^=1;assert.throws(()=>c.aerox3WirelessGen2Decode(kind,wrong),/opcode/);
 for(let i=lengths[kind];i<64;i++){const bad=good.slice();bad[i]=1;assert.throws(()=>c.aerox3WirelessGen2Decode(kind,bad));}
 const storage=new Uint8Array(85);storage.set(good,9);const decoded=c.aerox3WirelessGen2Decode(kind,new DataView(storage.buffer,9,64));storage[9]^=255;assert.deepEqual(decoded,good);
});
test('identity compares all64 bytes including NUL/reserved/request31/63 echoes; no stale olderfamily shape',()=>{
 const d=new Aerox3Gen2Device();for(const kind of['version','build']){const good=d.response(aerox3Gen2Frame(144,kind==='version'?0:1));for(let i=0;i<64;i++){const bad=good.slice();bad[i]^=1;assert.throws(()=>c.aerox3WirelessGen2Decode(kind,bad));}}
 assert.throws(()=>c.aerox3WirelessGen2Decode('version',new TextEncoder().encode('1.1.6\0')));
});
test('AD28/AC7 preserve all5 independentX/Y/extra rows and unknown fields with full byte checks',()=>{
 const d=new Aerox3Gen2Device();d.state.count=255;d.state.active=254;d.state.rows[4]={x:65535,y:0,extra:254};d.state.wireless=250;d.state.wired=255;d.state.status=255;d.state.percent=255;
 const frames=round(d),s=c.aerox3WirelessGen2Snapshot(frames);assert.deepEqual(s.stageRaw,d.state.rows);assert.equal(s.countRaw,255);assert.equal(s.activeRaw,254);assert.equal(s.wirelessPollingRaw,250);assert.equal(s.wiredPollingRaw,255);assert.equal(s.batteryStatusRaw,255);assert.equal(s.batteryValueRaw,255);
 for(let slot=0;slot<5;slot++)for(let n=1;n<7;n++){const bad=frames.map(b=>b.slice());bad[4+slot][n]^=1;assert.throws(()=>c.aerox3WirelessGen2Snapshot(bad),/slot/);}
 const bad=frames.map(b=>b.slice());bad[9][1]^=1;assert.throws(()=>c.aerox3WirelessGen2Snapshot(bad),/active/);
 for(const v of[[],frames.slice(0,12),[...frames,frames[0]]])assert.throws(()=>c.aerox3WirelessGen2Snapshot(v));frames[3][3]=0;assert.equal(s.stageRaw[0].x,400);
});
test('only battery logical bytes are volatile; every reserved/identity/settings byte remains strict',()=>{
 const a=c.aerox3WirelessGen2Snapshot(round());for(let row=0;row<13;row++)for(let n=0;n<64;n++){const b=structuredClone(a);b.frames[row][n]^=1;assert.equal(c.aerox3WirelessGen2SameSnapshot(a,b),row===10&&(n===1||n===2));}
});
test('own direct520DPI domain and all rawuint16 unknowns; wiredchannel2..5 only',()=>{
 const expected=new Set(Array.from({length:520},(_,i)=>50*(i+1)));for(let raw=0;raw<65536;raw++)assert.equal(c.aerox3WirelessGen2NominalDpi(raw),expected.has(raw)?raw:null);
 for(let raw=0;raw<256;raw++)assert.equal(c.aerox3WirelessGen2NominalWiredPolling(raw),({2:1000,3:500,4:250,5:125})[raw]??null);
 for(const raw of[-1,65536,NaN,Infinity,1.5,'50',null,undefined])assert.equal(c.aerox3WirelessGen2NominalDpi(raw),null);
});
test('battery uses separate percentage/status, all65536bytepairs, no status2=100 coercion',()=>{
 for(let status=0;status<256;status++)for(let value=0;value<256;value++)assert.deepEqual(c.aerox3WirelessGen2CachedBattery(status,value),status<=2&&value<=100?{percent:value,charging:status===1}:null);
 assert.deepEqual(c.aerox3WirelessGen2CachedBattery(2,99),{percent:99,charging:false});
 for(const bad of[-1,256,NaN,Infinity,1.5,'0',null,undefined]){assert.throws(()=>c.aerox3WirelessGen2CachedBattery(bad,0));assert.throws(()=>c.aerox3WirelessGen2CachedBattery(0,bad));}
});
