import assert from 'node:assert/strict';import test,{after} from 'node:test';import {fileURLToPath} from 'node:url';import {createServer} from 'vite';
import {Aerox5WirelessDestiny2Device,AEROX5_WIRELESS_DESTINY2_PAIRS,aerox5WirelessDestiny2Frame} from './helpers/steelseries-aerox5-wireless-destiny2-device.mjs';
const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,envDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});after(()=>vite.close());
const c=await vite.ssrLoadModule('/lib/protocols/steelseries-aerox5-wireless-destiny2-codec.ts');
const kinds=['version','build','polling','table','slot0','slot1','slot2','slot3','slot4','active','battery','version','build'];
const requests=[[0x90,0],[0x90,1],[0xab],[0xad],[0xac,0],[0xac,1],[0xac,2],[0xac,3],[0xac,4],[0xae],[0x92],[0x90,0],[0x90,1]];
const round=(d=new Aerox5WirelessDestiny2Device())=>kinds.map((_,i)=>d.response(aerox5WirelessDestiny2Frame(...requests[i])));
test('Aerox 5 Wireless Destiny 2 own exact 13GET sequence, noSDK prefix/init/Feature/write command',()=>{
 assert.deepEqual(c.AEROX5_WIRELESS_DESTINY2_SEQUENCE,kinds);assert.ok(Object.isFrozen(c.AEROX5_WIRELESS_DESTINY2_SEQUENCE));assert.ok(Object.isFrozen(c.AEROX5_WIRELESS_DESTINY2));assert.equal(c.AEROX5_WIRELESS_DESTINY2.productId,0x185e);assert.equal(c.AEROX5_WIRELESS_DESTINY2.featureBytes,512);
 for(let i=0;i<kinds.length;i++)assert.deepEqual(c.aerox5WirelessDestiny2Read(kinds[i]),aerox5WirelessDestiny2Frame(...requests[i]));
 for(const kind of ['firmware','slot','slot5','setup','E1','save','reset',0xe1,'__proto__','toString',undefined])assert.throws(()=>c.aerox5WirelessDestiny2Read(kind));
});
for(const kind of new Set(kinds))test(`Aerox 5 Wireless Destiny 2 ${kind} exact64 transport; opaque tail accepted/cloned at every byte`,()=>{
 const d=new Aerox5WirelessDestiny2Device(),good=d.response(aerox5WirelessDestiny2Frame(...requests[kinds.indexOf(kind)])),len=c.aerox5WirelessDestiny2BodyLength(kind);
 for(const n of [0,1,len,63,65])assert.throws(()=>c.aerox5WirelessDestiny2Decode(kind,new Uint8Array(n)));
 for(let i=len;i<64;i++){const b=good.slice();b[i]^=255;assert.deepEqual(c.aerox5WirelessDestiny2Decode(kind,b),b);}
 const store=new Uint8Array(83);store.set(good,9);const decoded=c.aerox5WirelessDestiny2Decode(kind,new DataView(store.buffer,9,64));store[9]^=255;assert.deepEqual(decoded,good);
});
test('Aerox 5 Wireless Destiny 2 exactFW version7/build41 includingNUL only; noecho/zero-tail/other string compatibility',()=>{
 for(const [kind,n]of [['version',7],['build',41]]){const d=new Aerox5WirelessDestiny2Device(),good=d.response(aerox5WirelessDestiny2Frame(0x90,kind==='version'?0:1));for(let i=0;i<n;i++){const b=good.slice();b[i]^=1;assert.throws(()=>c.aerox5WirelessDestiny2Decode(kind,b),/firmware/);}assert.throws(()=>c.aerox5WirelessDestiny2Decode(kind,aerox5WirelessDestiny2Frame(0x90,...good.slice(0,63))));}
 for(const kind of ['polling','table','slot0','active','battery']){const d=new Aerox5WirelessDestiny2Device(),f=d.response(aerox5WirelessDestiny2Frame(...requests[kinds.indexOf(kind)]));f[0]^=1;assert.throws(()=>c.aerox5WirelessDestiny2Decode(kind,f),/opcode/);}
 for(const v of [[],{},new Array(64)])assert.throws(()=>c.aerox5WirelessDestiny2Decode('active',v));assert.throws(()=>c.aerox5WirelessDestiny2Decode('constructor',aerox5WirelessDestiny2Frame()));
});
test('Aerox 5 Wireless Destiny 2 full snapshot preserves all5raw/unknowncount/active/poll yet cross-checks every slot including disabled',()=>{
 const d=new Aerox5WirelessDestiny2Device();d.state={count:255,active:254,stages:[1,255,3,17,99],polling:255,battery:11};const frames=round(d),s=c.aerox5WirelessDestiny2Snapshot(frames);assert.deepEqual(s.stageRaw,[1,255,3,17,99]);assert.equal(s.countRaw,255);assert.equal(s.activeRaw,254);assert.equal(s.pollingRaw,255);
 for(let slot=0;slot<5;slot++)for(const byte of [1,2]){const f=frames.map(b=>b.slice());f[4+slot][byte]^=1;assert.throws(()=>c.aerox5WirelessDestiny2Snapshot(f),/slot/);}
 const f=frames.map(b=>b.slice());f[9][1]^=1;assert.throws(()=>c.aerox5WirelessDestiny2Snapshot(f),/active/);
 for(const bad of [[],frames.slice(0,12),[...frames,frames[0]]])assert.throws(()=>c.aerox5WirelessDestiny2Snapshot(bad));frames[3][3]=222;assert.equal(s.stageRaw[0],1);assert.equal(s.frames[3][3],1);
});
test('Aerox 5 Wireless Destiny 2 256 legal persistent initial histories remain stable by complete bodies, notfull64',()=>{
 for(let seed=0;seed<256;seed++){const d=new Aerox5WirelessDestiny2Device();d.scratch.fill(seed);const a=c.aerox5WirelessDestiny2Snapshot(round(d)),b=c.aerox5WirelessDestiny2Snapshot(round(d));assert.ok(c.aerox5WirelessDestiny2SameSnapshot(a,b));assert.notDeepEqual(a.frames[0],b.frames[0]);
 for(let i=0;i<13;i++){const mutated=structuredClone(b);const len=c.aerox5WirelessDestiny2BodyLength(kinds[i]);for(let n=len;n<64;n++)mutated.frames[i][n]^=255;assert.ok(c.aerox5WirelessDestiny2SameSnapshot(a,mutated));}
 }
 const a=c.aerox5WirelessDestiny2Snapshot(round());for(let i=0;i<13;i++)for(let n=0;n<c.aerox5WirelessDestiny2BodyLength(kinds[i]);n++){
  const b=structuredClone(a);b.frames[i][n]^=1;
  assert.equal(c.aerox5WirelessDestiny2SameSnapshot(a,b),i===10&&n===1);
 }
});
test('Aerox 5 Wireless Destiny 2 own independent180literal pairs, nonlinear holes and unknown nominalvalues',()=>{
 const known=new Map(AEROX5_WIRELESS_DESTINY2_PAIRS);assert.equal(known.size,180);
 for(const [raw,cpi]of AEROX5_WIRELESS_DESTINY2_PAIRS)assert.equal(c.aerox5WirelessDestiny2NominalDpi(raw),cpi);
 for(let raw=0;raw<256;raw++)assert.equal(c.aerox5WirelessDestiny2NominalDpi(raw),known.get(raw)??null);
 assert.equal(c.aerox5WirelessDestiny2NominalDpi(1),null);assert.equal(c.aerox5WirelessDestiny2NominalDpi(119),10000);assert.equal(c.aerox5WirelessDestiny2NominalDpi(214),18000);
 for(let raw=0;raw<256;raw++)assert.equal(c.aerox5WirelessDestiny2NominalPolling(raw),({0:1000,1:500,2:250,3:125})[raw]??null);
 for(const raw of [-1,NaN,Infinity,1.1,'0',null,undefined,{}]){assert.equal(c.aerox5WirelessDestiny2NominalDpi(raw),null);assert.equal(c.aerox5WirelessDestiny2NominalPolling(raw),null);}
});
