import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {PrimePlusDevice} from './helpers/steelseries-prime-plus-device.mjs';
const vite = await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,envDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});
after(()=>vite.close());
const {createSteelSeriesPrimePlusSession,matchSteelSeriesPrimePlusAdapter}=await vite.ssrLoadModule('/lib/protocols/steelseries-prime-plus-session.ts');
const session=device=>createSteelSeriesPrimePlusSession(device,{confirmRead:true,timeoutMs:100});

test('the distinct Prime+ original establishes all core callbacks and the independent fixture identity',async()=>{
 const original=JSON.parse(await readFile(new URL('../research/artifacts/steelseries-prime-plus-20261021.json',import.meta.url),'utf8'));
 assert.equal(original.originals[0].sha256,'9a31a6952db2895fb5cd4b355db54ecd8031c13dfc94043f7d6a9448d0bda815');
 assert.equal(Object.keys(original.commands).length,38);
 for(const [id,get,set]of [['61','0x800735c','0x8007800'],['66','0x800734c','0x80077d8'],['5d','0x80073f0','0x80073d8'],['53','0x8007490','0x8007868'],['10','0x800b9e4','0x8007544'],['59','0x8007544','0x800956c']])assert.deepEqual(original.commands[id],{get,set});
 const device=new PrimePlusDevice(); assert.equal(device.vendorId,original.scope.vendorId);assert.equal(device.productId,original.scope.productId);assert.equal(device.firmware,original.scope.firmware);
 assert.equal(original.usb.controlReportHex,'06c0ff0901a10106c1ff150026ff00750809f09540810209f19540910209f2968202b102c0');
 assert.equal(device.collections[0].featureReports[0].items[0].reportCount,642);
 assert.ok(matchSteelSeriesPrimePlusAdapter(device));
 for(const productId of [0x182d,0x182e,0x184d,0x182a]){device.productId=productId;assert.equal(matchSteelSeriesPrimePlusAdapter(device),null);}
});

for(const phase of ['inside-snapshot','before-setting','after-setting','after-save'])test(`Prime+ full firmware drift ${phase} blocks publication and further writes`,async()=>{
 const device=new PrimePlusDevice(),current=session(device);let published=0,versions=0;
 current.addEventListener('statechange',()=>published++);
 const drift=()=>{device.firmware='1.0.16+c4f2005';};
 try{
  if(phase==='inside-snapshot')device.onSend=request=>{if(request[0]===0x90&&++versions===2)drift();};
  else{
   await current.connect();
   if(phase==='before-setting')drift();
   else device.onSend=request=>{if(request[0]===(phase==='after-setting'?0x61:0x59))drift();};
  }
  await assert.rejects(phase==='inside-snapshot'?current.connect():current.setDpi(1600,{confirm:true}),/firmware/i);
  assert.equal(published,phase==='inside-snapshot'?0:1);
  assert.equal(device.sent.filter(bytes=>bytes[0]===0x61).length,['after-setting','after-save'].includes(phase)?1:0);
  assert.equal(device.saveCalls,phase==='after-save'?1:0);
  const traffic=device.sent.length;await assert.rejects(current.read());assert.equal(device.sent.length,traffic);
 }finally{await current.disconnect();}
});

test('Prime+ live descriptor drift blocks an edit before any setting or save traffic',async()=>{
 const device=new PrimePlusDevice(),current=session(device);
 try{
  await current.connect();device.collections[0].featureReports[0].items[0].reportCount=513;
  const before=device.sent.length;await assert.rejects(current.setPollingRate(500,{confirm:true}),/descriptor|identity/i);
  assert.equal(device.sent.length,before);assert.equal(device.writes().length,0);
 }finally{await current.disconnect();}
});
