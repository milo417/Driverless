import assert from 'node:assert/strict';import test,{after} from 'node:test';import {fileURLToPath} from 'node:url';import {createServer} from 'vite';
import {Aerox9WirelessWeDevice,AEROX9_WIRELESS_WE_PAIRS,aerox9WirelessWeFrame} from './helpers/steelseries-aerox9-wireless-we-device.mjs';
const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,envDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});after(()=>vite.close());
const c=await vite.ssrLoadModule('/lib/protocols/steelseries-aerox9-wireless-we-codec.ts');
const kinds=['version','build','polling','table','slot0','slot1','slot2','slot3','slot4','active','battery','version','build'];
const requests=[[0x90,0],[0x90,1],[0xab],[0xad],[0xac,0],[0xac,1],[0xac,2],[0xac,3],[0xac,4],[0xae],[0x92],[0x90,0],[0x90,1]];
const round=(d=new Aerox9WirelessWeDevice())=>kinds.map((_,i)=>d.response(aerox9WirelessWeFrame(...requests[i])));
test('Aerox 9 Wireless WE own exact 13GET sequence, noSDK prefix/init/Feature/write command',()=>{
 assert.deepEqual(c.AEROX9_WIRELESS_WE_SEQUENCE,kinds);assert.ok(Object.isFrozen(c.AEROX9_WIRELESS_WE_SEQUENCE));assert.ok(Object.isFrozen(c.AEROX9_WIRELESS_WE));assert.equal(c.AEROX9_WIRELESS_WE.productId,0x1876);assert.equal(c.AEROX9_WIRELESS_WE.featureBytes,512);
 for(let i=0;i<kinds.length;i++)assert.deepEqual(c.aerox9WirelessWeRead(kinds[i]),aerox9WirelessWeFrame(...requests[i]));
 for(const kind of ['firmware','slot','slot5','setup','E1','save','reset',0xe1,'__proto__','toString',undefined])assert.throws(()=>c.aerox9WirelessWeRead(kind));
});
for(const kind of new Set(kinds))test(`Aerox 9 Wireless WE ${kind} exact64 transport; opaque tail accepted/cloned at every byte`,()=>{
 const d=new Aerox9WirelessWeDevice(),good=d.response(aerox9WirelessWeFrame(...requests[kinds.indexOf(kind)])),len=c.aerox9WirelessWeBodyLength(kind);
 for(const n of [0,1,len,63,65])assert.throws(()=>c.aerox9WirelessWeDecode(kind,new Uint8Array(n)));
 for(let i=len;i<64;i++){const b=good.slice();b[i]^=255;assert.deepEqual(c.aerox9WirelessWeDecode(kind,b),b);}
 const store=new Uint8Array(83);store.set(good,9);const decoded=c.aerox9WirelessWeDecode(kind,new DataView(store.buffer,9,64));store[9]^=255;assert.deepEqual(decoded,good);
});
test('Aerox 9 Wireless WE exactFW version6/build41 includingNUL only; noecho/zero-tail/other string compatibility',()=>{
 for(const [kind,n]of [['version',6],['build',41]]){const d=new Aerox9WirelessWeDevice(),good=d.response(aerox9WirelessWeFrame(0x90,kind==='version'?0:1));for(let i=0;i<n;i++){const b=good.slice();b[i]^=1;assert.throws(()=>c.aerox9WirelessWeDecode(kind,b),/firmware/);}assert.throws(()=>c.aerox9WirelessWeDecode(kind,aerox9WirelessWeFrame(0x90,...good.slice(0,63))));}
 for(const kind of ['polling','table','slot0','active','battery']){const d=new Aerox9WirelessWeDevice(),f=d.response(aerox9WirelessWeFrame(...requests[kinds.indexOf(kind)]));f[0]^=1;assert.throws(()=>c.aerox9WirelessWeDecode(kind,f),/opcode/);}
 for(const v of [[],{},new Array(64)])assert.throws(()=>c.aerox9WirelessWeDecode('active',v));assert.throws(()=>c.aerox9WirelessWeDecode('constructor',aerox9WirelessWeFrame()));
});
test('Aerox 9 Wireless WE full snapshot preserves all5raw/unknowncount/active/poll yet cross-checks every slot including disabled',()=>{
 const d=new Aerox9WirelessWeDevice();d.state={count:255,active:254,stages:[1,255,3,17,99],polling:255,battery:11};const frames=round(d),s=c.aerox9WirelessWeSnapshot(frames);assert.deepEqual(s.stageRaw,[1,255,3,17,99]);assert.equal(s.countRaw,255);assert.equal(s.activeRaw,254);assert.equal(s.pollingRaw,255);
 for(let slot=0;slot<5;slot++)for(const byte of [1,2]){const f=frames.map(b=>b.slice());f[4+slot][byte]^=1;assert.throws(()=>c.aerox9WirelessWeSnapshot(f),/slot/);}
 const f=frames.map(b=>b.slice());f[9][1]^=1;assert.throws(()=>c.aerox9WirelessWeSnapshot(f),/active/);
 for(const bad of [[],frames.slice(0,12),[...frames,frames[0]]])assert.throws(()=>c.aerox9WirelessWeSnapshot(bad));frames[3][3]=222;assert.equal(s.stageRaw[0],1);assert.equal(s.frames[3][3],1);
});
test('Aerox 9 Wireless WE 256 legal persistent initial histories remain stable by complete bodies, notfull64',()=>{
 for(let seed=0;seed<256;seed++){const d=new Aerox9WirelessWeDevice();d.scratch.fill(seed);const a=c.aerox9WirelessWeSnapshot(round(d)),b=c.aerox9WirelessWeSnapshot(round(d));assert.ok(c.aerox9WirelessWeSameSnapshot(a,b));assert.notDeepEqual(a.frames[0],b.frames[0]);
 for(let i=0;i<13;i++){const mutated=structuredClone(b);const len=c.aerox9WirelessWeBodyLength(kinds[i]);for(let n=len;n<64;n++)mutated.frames[i][n]^=255;assert.ok(c.aerox9WirelessWeSameSnapshot(a,mutated));}
 }
 const a=c.aerox9WirelessWeSnapshot(round());for(let i=0;i<13;i++)for(let n=0;n<c.aerox9WirelessWeBodyLength(kinds[i]);n++){
  const b=structuredClone(a);b.frames[i][n]^=1;
  assert.equal(c.aerox9WirelessWeSameSnapshot(a,b),i===10&&n===1);
 }
});
test('Aerox 9 Wireless WE own independent180literal pairs, nonlinear holes and unknown nominalvalues',()=>{
 const known=new Map(AEROX9_WIRELESS_WE_PAIRS);assert.equal(known.size,180);
 for(const [raw,cpi]of AEROX9_WIRELESS_WE_PAIRS)assert.equal(c.aerox9WirelessWeNominalDpi(raw),cpi);
 for(let raw=0;raw<256;raw++)assert.equal(c.aerox9WirelessWeNominalDpi(raw),known.get(raw)??null);
 assert.equal(c.aerox9WirelessWeNominalDpi(1),null);assert.equal(c.aerox9WirelessWeNominalDpi(119),10000);assert.equal(c.aerox9WirelessWeNominalDpi(214),18000);
 for(let raw=0;raw<256;raw++)assert.equal(c.aerox9WirelessWeNominalPolling(raw),({0:1000,1:500,2:250,3:125})[raw]??null);
 for(const raw of [-1,NaN,Infinity,1.1,'0',null,undefined,{}]){assert.equal(c.aerox9WirelessWeNominalDpi(raw),null);assert.equal(c.aerox9WirelessWeNominalPolling(raw),null);}
});
