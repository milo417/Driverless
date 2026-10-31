import assert from 'node:assert/strict';import test,{after} from 'node:test';import {fileURLToPath} from 'node:url';import {createServer} from 'vite';
import {RIVAL5_DESTINY2_PAIRS,Rival5Destiny2Device,rival5Destiny2Frame} from './helpers/steelseries-rival5-destiny2-device.mjs';
const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,envDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});after(()=>vite.close());
const c=await vite.ssrLoadModule('/lib/protocols/steelseries-rival5-destiny2-codec.ts');
test('Rival5Destiny2 own180scalar pairs and76 byte holes; no host fallback or reordering',()=>{
 const known=new Map(RIVAL5_DESTINY2_PAIRS);assert.equal(known.size,180);let holes=0;
 for(const [raw,cpi]of RIVAL5_DESTINY2_PAIRS)assert.equal(c.rival5Destiny2NominalDpi(raw),cpi);
 for(let raw=0;raw<256;raw++){assert.equal(c.rival5Destiny2NominalDpi(raw),known.get(raw)??null);if(!known.has(raw))holes++;}assert.equal(holes,76);
 assert.deepEqual(RIVAL5_DESTINY2_PAIRS.map(x=>x[1]),Array.from({length:180},(_,i)=>(i+1)*100));
 assert.equal(c.rival5Destiny2NominalDpi(1),null);assert.equal(c.rival5Destiny2NominalDpi(119),10000);assert.equal(c.rival5Destiny2NominalDpi(214),18000);
});
test('Rival5Destiny2 native selector1..4 corroborates own host1000/500/250/125; no unknown default',()=>{
 for(let raw=0;raw<256;raw++)assert.equal(c.rival5Destiny2NominalPolling(raw),({1:1000,2:500,3:250,4:125})[raw]??null);
 for(const raw of [-1,NaN,Infinity,1.1,'1',null,undefined,{}]){assert.equal(c.rival5Destiny2NominalDpi(raw),null);assert.equal(c.rival5Destiny2NominalPolling(raw),null);}
});
test('Rival5Destiny2 literal packet fixtures bind echo/full label/zero padding and scalar offsets',()=>{
 const d=new Rival5Destiny2Device();
 const version=new Uint8Array(64);version.set([0x90,0x31,0x2e,0x30,0x2e,0x31,0x36,0x20,0x2b,0x33,0x34,0x34,0x64,0x34,0x38,0x36,0x36]);assert.deepEqual(d.response(rival5Destiny2Frame(0x90)),version);
 for(const [q,expected]of [[[0xab],[0xab,3]],[[0xad],[0xad,3,1,0,2,119,180,214]],[[0xac,0],[0xac,1,0]],[[0xac,2],[0xac,1,119]],[[0xac,4],[0xac,0,214]],[[0xae],[0xae,1]]])assert.deepEqual(d.response(rival5Destiny2Frame(...q)),rival5Destiny2Frame(...expected));
});
