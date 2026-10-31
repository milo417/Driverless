import assert from 'node:assert/strict';import test,{after} from 'node:test';import {fileURLToPath} from 'node:url';import {createServer} from 'vite';
import {rival600Frame} from './helpers/steelseries-rival600-device.mjs';
const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,envDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});after(()=>vite.close());
const c=await vite.ssrLoadModule('/lib/protocols/steelseries-rival600-codec.ts');
test('Rival600 own direct10/16/14 only, reportID excluded, all extra bytes zero',()=>{
 for(const [kind,opcode]of [['firmware',0x10],['active',0x16],['polling',0x14]])assert.deepEqual(c.rival600Read(kind),rival600Frame(opcode));
 for(const kind of ['dpi','slot','table','summary','sensor','setup','save','reset','__proto__','toString',0x13,0x12,0x60,0x1b,undefined])assert.throws(()=>c.rival600Read(kind));
 assert.equal(c.RIVAL600.productId,0x1724);assert.equal(c.RIVAL600.featureBytes,578);assert.equal(c.RIVAL600.payloadBytes,32);assert.ok(Object.isFrozen(c.RIVAL600));assert.equal(c.rival600NominalDpi,undefined);
});
test('Rival600 firmware is own no-echo34 02 weak reported2.52, never full package or image auth',()=>{
 assert.deepEqual(c.rival600Decode('firmware',rival600Frame(0x34,2)),rival600Frame(0x34,2));
 for(const prefix of [[0x10,0x34,2],[0,0x34,2],[0x34,3],[0x35,2],[2,0x34]])assert.throws(()=>c.rival600Decode('firmware',rival600Frame(...prefix)));
});
for(const kind of ['firmware','active','polling'])test(`Rival600 ${kind} exact32B and every proven zero-tail byte`,()=>{
 const good=kind==='firmware'?rival600Frame(0x34,2):rival600Frame(2);
 for(const n of [0,1,31,33,64])assert.throws(()=>c.rival600Decode(kind,new Uint8Array(n)));
 for(let index=kind==='firmware'?2:1;index<32;index++){const bad=good.slice();bad[index]=1;assert.throws(()=>c.rival600Decode(kind,bad));}
 const backing=new Uint8Array(51);backing.set(good,9);const result=c.rival600Decode(kind,new DataView(backing.buffer,9,32));assert.deepEqual(result,good);backing[9]^=255;assert.deepEqual(result,good);
});
test('Rival600 unknown active/poll bytes are raw; nominal polling only own bounded1..4',()=>{
 for(let raw=0;raw<256;raw++){assert.equal(c.rival600Decode('active',rival600Frame(raw))[0],raw);assert.equal(c.rival600Decode('polling',rival600Frame(raw))[0],raw);assert.equal(c.rival600NominalPolling(raw),({1:1000,2:500,3:250,4:125})[raw]??null);}
 for(const raw of [-1,1.5,NaN,Infinity,'1',null,undefined,{}])assert.equal(c.rival600NominalPolling(raw),null);
});
test('Rival600 all full raw frames including both firmware boundaries participate in stability',()=>{
 const a={firmware:rival600Frame(0x34,2),firmwareTail:rival600Frame(0x34,2),active:rival600Frame(1),polling:rival600Frame(2),activeRaw:1,pollingRaw:2};assert.ok(c.rival600SameSnapshot(a,structuredClone(a)));
 for(const key of ['firmware','firmwareTail','active','polling'])for(let byte=0;byte<32;byte++){const b=structuredClone(a);b[key][byte]^=1;assert.equal(c.rival600SameSnapshot(a,b),false);}
 for(const bad of [[],{},new Array(32)])assert.throws(()=>c.rival600Decode('active',bad));assert.throws(()=>c.rival600Decode('dpi',a.active));
});
