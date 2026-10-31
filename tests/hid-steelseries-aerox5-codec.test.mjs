import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {aerox5LiteralFrame as frame,aerox5FirmwareFrame,aerox5RoundRequests} from './helpers/steelseries-aerox5-device.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));
const vite=await createServer({root,configFile:false,envDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});
after(()=>vite.close());
const c=await vite.ssrLoadModule('/lib/protocols/steelseries-aerox5-codec.ts');
test('Aerox 5 own request whitelist exactly matches independent literal native frames and byte1 selectors',()=>{
  const expected=aerox5RoundRequests();
  assert.deepEqual(c.aerox5Read('firmware'),expected[0]);assert.deepEqual(c.aerox5Read('table'),expected[1]);
  for(let index=0;index<5;index++)assert.deepEqual(c.aerox5Read('slot',index),expected[2+index]);
  assert.deepEqual(c.aerox5Read('active'),expected[7]);assert.deepEqual(c.aerox5Read('polling'),expected[8]);
  for(const value of ['save','init','__proto__','toString',0x11,0x2d,0x2b,0x2e,0xaa,0xa0,0x07,null,undefined])assert.throws(()=>c.aerox5Read(value));
  for(const index of [-1,5,255,0.5,NaN,Infinity,'0',null,undefined])assert.throws(()=>c.aerox5Read('slot',index));
  for(const kind of ['firmware','table','active','polling'])assert.throws(()=>c.aerox5Read(kind,0));
});
test('Aerox 5 firmware requires literal full1.0.1 +local, does not accept bare version or call suffix a hash',()=>{
  const expected=aerox5FirmwareFrame();assert.equal(c.aerox5DecodeFirmware(expected).version,'1.0.1 +local');
  assert.equal(c.AEROX5.productId,0x1850);assert.deepEqual(c.aerox5DecodeFirmware(expected).frame,expected);
  for(const mutate of [b=>b.fill(0,6),b=>b[1]=0x32,b=>b[12]=0x64,b=>b[13]=0x78,b=>b[0]=0x10,b=>b[63]=1]){const bytes=expected.slice();mutate(bytes);assert.throws(()=>c.aerox5DecodeFirmware(bytes));}
});
test('Aerox 5 raw decoding retains all five slots including opaque disabled values',()=>{
  const original=frame(0xad,3,1,0,11,214,1,255),decoded=c.aerox5DecodeTable(original);
  assert.deepEqual(decoded.table,{count:3,active:1,codes:[0,11,214,1,255]});assert.deepEqual(decoded.frame,original);
  original[3]=123;assert.equal(decoded.table.codes[0],0);assert.equal(decoded.frame[3],0);
  assert.deepEqual(c.aerox5DecodeSlot(frame(0xac,0,255)),{frame:frame(0xac,0,255),enabled:false,code:255});
  assert.equal(c.aerox5DecodeActive(frame(0xae,4)).active,4);assert.equal(c.aerox5DecodePolling(frame(0xab,255)).selector,255);
  for(const [count,active]of [[0,0],[6,0],[255,0],[1,1],[3,3],[5,5],[5,255]])assert.throws(()=>c.aerox5DecodeTable(frame(0xad,count,active,0,11,214,1,255)));
  for(const value of [2,255])assert.throws(()=>c.aerox5DecodeSlot(frame(0xac,value,0)));
  for(const value of [5,255])assert.throws(()=>c.aerox5DecodeActive(frame(0xae,value)));
});
for(const [name,decode,valid,used]of [
  ['firmware',c.aerox5DecodeFirmware,aerox5FirmwareFrame(),13],['table',c.aerox5DecodeTable,frame(0xad,3,1,0,11,214,1,255),8],
  ['slot',c.aerox5DecodeSlot,frame(0xac,1,11),3],['active',c.aerox5DecodeActive,frame(0xae,1),2],['polling',c.aerox5DecodePolling,frame(0xab,2),2],
])test(`Aerox 5 ${name} closes normal reply lengths/echo/all padding and respects offset DataViews`,()=>{
  const storage=new Uint8Array(80);storage.set(valid,7);assert.deepEqual(decode(new DataView(storage.buffer,7,64)).frame,valid);
  for(const length of [0,1,63,65,514])assert.throws(()=>decode(new Uint8Array(length)));
  for(let index=used;index<64;index++){const bytes=valid.slice();bytes[index]=1;assert.throws(()=>decode(bytes));}
  const wrong=valid.slice();wrong[0]^=1;assert.throws(()=>decode(wrong));
  for(const value of [[],{},null,undefined,new ArrayBuffer(64),'90'])assert.throws(()=>decode(value));
});
test('Aerox 5 complete original converter8249 dictionary covers exactly180 nonlinear100..18000 entries',()=>{
  // Independent literal transcription of original module8249, not a production import/export or generated runtime table.
  const codes=[0,2,3,4,5,6,7,9,10,11,12,13,14,16,17,18,19,20,22,23,24,25,26,27,29,30,31,32,33,35,37,38,39,40,41,42,44,45,46,47,48,50,51,52,53,54,56,57,58,59,60,62,63,64,65,66,68,69,70,71,72,74,75,76,77,78,80,81,82,83,84,86,87,88,89,90,92,93,94,95,96,98,99,100,101,102,104,105,106,107,108,110,111,112,113,114,116,117,118,119,120,122,123,124,125,126,128,129,130,131,132,134,135,136,137,138,140,141,142,143,144,146,147,148,149,150,152,153,154,155,156,158,159,160,161,162,164,165,166,167,168,170,171,172,173,174,176,177,178,179,180,181,182,183,184,185,186,187,188,189,191,192,194,195,196,197,198,199,201,202,203,204,205,207,208,209,210,211,213,214];
  assert.equal(codes.length,180);for(let index=0;index<180;index++)assert.equal(c.aerox5NominalDpi(codes[index]),100*(index+1));
  for(let raw=0;raw<256;raw++)if(!codes.includes(raw))assert.equal(c.aerox5NominalDpi(raw),null);
  for(const raw of [-1,0.5,NaN,Infinity,'0',null,undefined,{}])assert.equal(c.aerox5NominalDpi(raw),null);
  assert.equal(c.aerox5NominalDpi(0),100);assert.equal(c.aerox5NominalDpi(214),18000);assert.equal(c.aerox5NominalDpi(1),null);
});
test('Aerox 5 only1..4 polling selectors get original nominal labels, never UI defaults',()=>{
  for(const [selector,hz]of [[1,1000],[2,500],[3,250],[4,125]])assert.equal(c.aerox5NominalPollingRate(selector),hz);
  for(const value of [0,5,255,-1,1.5,NaN,Infinity,'1',null,undefined,{}])assert.equal(c.aerox5NominalPollingRate(value),null);
});
test('Aerox 5 stability includes disabled raw bytes and every core field',()=>{
  const snapshot={firmware:'1.0.1 +local',table:{count:3,active:1,codes:[0,11,214,1,255]},pollingSelector:2};
  assert.equal(c.aerox5SameSettings(snapshot,structuredClone(snapshot)),true);
  for(const mutate of [b=>b.table.count=2,b=>b.table.active=0,b=>b.table.codes[4]=0,b=>b.pollingSelector=3,b=>b.firmware='1.0.2 +local',b=>b.table.codes.pop()]){
    const changed=structuredClone(snapshot);mutate(changed);assert.equal(c.aerox5SameSettings(snapshot,changed),false);
  }
});
