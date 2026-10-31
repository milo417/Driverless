import assert from 'node:assert/strict';import test,{after} from 'node:test';import {fileURLToPath} from 'node:url';import {createServer} from 'vite';
import {PrimeMiniWirelessDevice,PRIME_MINI_WIRELESS_PAIRS,primeMiniWirelessFrame} from './helpers/steelseries-prime-mini-wireless-device.mjs';
const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,envDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});after(()=>vite.close());
const c=await vite.ssrLoadModule('/lib/protocols/steelseries-prime-mini-wireless-codec.ts');
const kinds=['version','build','polling','table','slot0','slot1','slot2','slot3','slot4','active','battery','version','build'];
const requests=[[0x90,0],[0x90,1],[0xab],[0xad],[0xac,0],[0xac,1],[0xac,2],[0xac,3],[0xac,4],[0xae],[0x92],[0x90,0],[0x90,1]];
const round=(d=new PrimeMiniWirelessDevice())=>kinds.map((_,i)=>d.response(primeMiniWirelessFrame(...requests[i])));
test('Prime Mini Wireless own exact 13GET sequence, noSDK prefix/init/Feature/write command',()=>{
 assert.deepEqual(c.PRIME_MINI_WIRELESS_SEQUENCE,kinds);assert.ok(Object.isFrozen(c.PRIME_MINI_WIRELESS_SEQUENCE));assert.ok(Object.isFrozen(c.PRIME_MINI_WIRELESS));assert.equal(c.PRIME_MINI_WIRELESS.productId,0x184a);assert.equal(c.PRIME_MINI_WIRELESS.featureBytes,512);
 for(let i=0;i<kinds.length;i++)assert.deepEqual(c.primeMiniWirelessRead(kinds[i]),primeMiniWirelessFrame(...requests[i]));
 for(const kind of ['firmware','slot','slot5','setup','E1','save','reset',0xe1,'__proto__','toString',undefined])assert.throws(()=>c.primeMiniWirelessRead(kind));
});
for(const kind of new Set(kinds))test(`Prime Mini Wireless ${kind} exact64 transport; opaque tail accepted/cloned at every byte`,()=>{
 const d=new PrimeMiniWirelessDevice(),good=d.response(primeMiniWirelessFrame(...requests[kinds.indexOf(kind)])),len=c.primeMiniWirelessBodyLength(kind);
 for(const n of [0,1,len,63,65])assert.throws(()=>c.primeMiniWirelessDecode(kind,new Uint8Array(n)));
 for(let i=len;i<64;i++){const b=good.slice();b[i]^=255;assert.deepEqual(c.primeMiniWirelessDecode(kind,b),b);}
 const store=new Uint8Array(83);store.set(good,9);const decoded=c.primeMiniWirelessDecode(kind,new DataView(store.buffer,9,64));store[9]^=255;assert.deepEqual(decoded,good);
});
test('Prime Mini Wireless exactFW version6/build41 includingNUL only; noecho/zero-tail/other string compatibility',()=>{
 for(const [kind,n]of [['version',6],['build',41]]){const d=new PrimeMiniWirelessDevice(),good=d.response(primeMiniWirelessFrame(0x90,kind==='version'?0:1));for(let i=0;i<n;i++){const b=good.slice();b[i]^=1;assert.throws(()=>c.primeMiniWirelessDecode(kind,b),/firmware/);}assert.throws(()=>c.primeMiniWirelessDecode(kind,primeMiniWirelessFrame(0x90,...good.slice(0,63))));}
 for(const kind of ['polling','table','slot0','active','battery']){const d=new PrimeMiniWirelessDevice(),f=d.response(primeMiniWirelessFrame(...requests[kinds.indexOf(kind)]));f[0]^=1;assert.throws(()=>c.primeMiniWirelessDecode(kind,f),/opcode/);}
 for(const v of [[],{},new Array(64)])assert.throws(()=>c.primeMiniWirelessDecode('active',v));assert.throws(()=>c.primeMiniWirelessDecode('constructor',primeMiniWirelessFrame()));
});
test('Prime Mini Wireless full snapshot preserves all5raw/unknowncount/active/poll yet cross-checks every slot including disabled',()=>{
 const d=new PrimeMiniWirelessDevice();d.state={count:255,active:254,stages:[1,255,3,17,99],polling:255,battery:11};const frames=round(d),s=c.primeMiniWirelessSnapshot(frames);assert.deepEqual(s.stageRaw,[1,255,3,17,99]);assert.equal(s.countRaw,255);assert.equal(s.activeRaw,254);assert.equal(s.pollingRaw,255);
 for(let slot=0;slot<5;slot++)for(const byte of [1,2]){const f=frames.map(b=>b.slice());f[4+slot][byte]^=1;assert.throws(()=>c.primeMiniWirelessSnapshot(f),/slot/);}
 const f=frames.map(b=>b.slice());f[9][1]^=1;assert.throws(()=>c.primeMiniWirelessSnapshot(f),/active/);
 for(const bad of [[],frames.slice(0,12),[...frames,frames[0]]])assert.throws(()=>c.primeMiniWirelessSnapshot(bad));frames[3][3]=222;assert.equal(s.stageRaw[0],1);assert.equal(s.frames[3][3],1);
});
test('Prime Mini Wireless 256 legal persistent initial histories remain stable by complete bodies, notfull64',()=>{
 for(let seed=0;seed<256;seed++){const d=new PrimeMiniWirelessDevice();d.scratch.fill(seed);const a=c.primeMiniWirelessSnapshot(round(d)),b=c.primeMiniWirelessSnapshot(round(d));assert.ok(c.primeMiniWirelessSameSnapshot(a,b));assert.notDeepEqual(a.frames[0],b.frames[0]);
 for(let i=0;i<13;i++){const mutated=structuredClone(b);const len=c.primeMiniWirelessBodyLength(kinds[i]);for(let n=len;n<64;n++)mutated.frames[i][n]^=255;assert.ok(c.primeMiniWirelessSameSnapshot(a,mutated));}
 }
 const a=c.primeMiniWirelessSnapshot(round());for(let i=0;i<13;i++)for(let n=0;n<c.primeMiniWirelessBodyLength(kinds[i]);n++){
  const b=structuredClone(a);b.frames[i][n]^=1;
  assert.equal(c.primeMiniWirelessSameSnapshot(a,b),i===10&&n===1);
 }
});
test('Prime Mini Wireless own independent180literal pairs, nonlinear holes and unknown nominalvalues',()=>{
 const known=new Map(PRIME_MINI_WIRELESS_PAIRS);assert.equal(known.size,180);
 for(const [raw,cpi]of PRIME_MINI_WIRELESS_PAIRS)assert.equal(c.primeMiniWirelessNominalDpi(raw),cpi);
 for(let raw=0;raw<256;raw++)assert.equal(c.primeMiniWirelessNominalDpi(raw),known.get(raw)??null);
 assert.equal(c.primeMiniWirelessNominalDpi(1),null);assert.equal(c.primeMiniWirelessNominalDpi(119),10000);assert.equal(c.primeMiniWirelessNominalDpi(214),18000);
 for(let raw=0;raw<256;raw++)assert.equal(c.primeMiniWirelessNominalPolling(raw),({0:1000,1:500,2:250,3:125})[raw]??null);
 for(const raw of [-1,NaN,Infinity,1.1,'0',null,undefined,{}]){assert.equal(c.primeMiniWirelessNominalDpi(raw),null);assert.equal(c.primeMiniWirelessNominalPolling(raw),null);}
});
