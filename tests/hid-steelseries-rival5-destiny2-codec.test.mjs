import assert from 'node:assert/strict';import test,{after} from 'node:test';import {fileURLToPath} from 'node:url';import {createServer} from 'vite';
import {Rival5Destiny2Device,rival5Destiny2Frame} from './helpers/steelseries-rival5-destiny2-device.mjs';
const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,envDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});after(()=>vite.close());
const c=await vite.ssrLoadModule('/lib/protocols/steelseries-rival5-destiny2-codec.ts');
const kinds=['version','polling','table','slot0','slot1','slot2','slot3','slot4','active','version'];
const requests=[[0x90],[0xab],[0xad],[0xac,0],[0xac,1],[0xac,2],[0xac,3],[0xac,4],[0xae],[0x90]];
const round=(d=new Rival5Destiny2Device())=>requests.map(q=>d.response(rival5Destiny2Frame(...q)));
test('Rival5Destiny2 own10GET allowlist fullzero64; noAA/92/build/init/Feature/write',()=>{
 assert.deepEqual(c.RIVAL5_DESTINY2_SEQUENCE,kinds);assert.ok(Object.isFrozen(c.RIVAL5_DESTINY2_SEQUENCE));assert.ok(Object.isFrozen(c.RIVAL5_DESTINY2));assert.equal(c.RIVAL5_DESTINY2.productId,0x183e);assert.equal(c.RIVAL5_DESTINY2.firmware,'1.0.16 +344d4866');
 for(let i=0;i<kinds.length;i++)assert.deepEqual(c.rival5Destiny2Read(kinds[i]),rival5Destiny2Frame(...requests[i]));
 for(const kind of ['build','battery','buttons','slot','slot5','setup','save','reset',0xaa,0x92,'__proto__','toString',undefined])assert.throws(()=>c.rival5Destiny2Read(kind));
});
for(const kind of new Set(kinds))test(`Rival5Destiny2 ${kind} exact64, echoed opcode, every padding byte zero, cloned bounded views`,()=>{
 const d=new Rival5Destiny2Device(),good=d.response(rival5Destiny2Frame(...requests[kinds.indexOf(kind)])),len=c.rival5Destiny2BodyLength(kind);
 for(const n of [0,1,len,63,65])assert.throws(()=>c.rival5Destiny2Decode(kind,new Uint8Array(n)));
 const opcode=good.slice();opcode[0]^=1;assert.throws(()=>c.rival5Destiny2Decode(kind,opcode),/opcode/);
 for(let i=len;i<64;i++){const b=good.slice();b[i]=1;assert.throws(()=>c.rival5Destiny2Decode(kind,b),/padding/);}
 const store=new Uint8Array(83);store.set(good,9);const decoded=c.rival5Destiny2Decode(kind,new DataView(store.buffer,9,64));store[9]^=255;assert.deepEqual(decoded,good);
 for(const v of [[],{},new Array(64)])assert.throws(()=>c.rival5Destiny2Decode(kind,v));
});
test('Rival5Destiny2 full echoed90 plus16ASCII identity gate; no truncated/display-only labels',()=>{
 const good=new Rival5Destiny2Device().response(rival5Destiny2Frame(0x90));assert.equal(good[0],0x90);assert.equal(new TextDecoder().decode(good.slice(1,17)),'1.0.16 +344d4866');assert.ok(good.slice(17).every(x=>x===0));
 for(let i=1;i<17;i++){const b=good.slice();b[i]^=1;assert.throws(()=>c.rival5Destiny2Decode('version',b),/firmware/);}
 for(const label of ['1.0.16','1.0.16 +344d4867','1.0.16 +344d4866 ']){const b=rival5Destiny2Frame(0x90,...new TextEncoder().encode(label));assert.throws(()=>c.rival5Destiny2Decode('version',b));}
 assert.throws(()=>c.rival5Destiny2Decode('constructor',good));
});
test('Rival5Destiny2 valid count1..5 and active<count, cross-check all5 slots including disabled',()=>{
 const d=new Rival5Destiny2Device(),frames=round(d),s=c.rival5Destiny2Snapshot(frames);assert.deepEqual(s.stageRaw,[0,2,119,180,214]);assert.equal(s.pollingRaw,3);
 for(const count of [0,6,255]){d.state.count=count;assert.throws(()=>c.rival5Destiny2Snapshot(round(d)),/count/);}d.state.count=3;
 for(const active of [3,255]){d.state.active=active;assert.throws(()=>c.rival5Destiny2Snapshot(round(d)),/active/);}d.state.active=1;
 for(let slot=0;slot<5;slot++)for(const byte of [1,2]){const f=frames.map(b=>b.slice());f[3+slot][byte]^=1;assert.throws(()=>c.rival5Destiny2Snapshot(f),/slot/);}
 const f=frames.map(b=>b.slice());f[8][1]^=1;assert.throws(()=>c.rival5Destiny2Snapshot(f),/active/);
 for(const bad of [[],frames.slice(0,9),[...frames,frames[0]]])assert.throws(()=>c.rival5Destiny2Snapshot(bad));
 frames[2][3]=222;assert.equal(s.stageRaw[0],0);assert.equal(s.frames[2][3],0);
});
test('Rival5Destiny2 stable two rounds compare every64 byte including padding; no malformed-length success',()=>{
 const a=c.rival5Destiny2Snapshot(round()),b=c.rival5Destiny2Snapshot(round());assert.ok(c.rival5Destiny2SameSnapshot(a,b));
 for(let n=0;n<10;n++)for(let i=0;i<64;i++){const changed=structuredClone(b);changed.frames[n][i]^=1;assert.equal(c.rival5Destiny2SameSnapshot(a,changed),false);}
 for(const n of [0,9,11]){const changed=structuredClone(b);changed.frames.length=n;assert.equal(c.rival5Destiny2SameSnapshot(a,changed),false);}
 const changed=structuredClone(b);changed.frames[0]=new Uint8Array(63);assert.equal(c.rival5Destiny2SameSnapshot(a,changed),false);
});
