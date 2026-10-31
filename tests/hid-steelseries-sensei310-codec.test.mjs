import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
const root=fileURLToPath(new URL('..',import.meta.url));
const vite=await createServer({root,configFile:false,envDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});
after(()=>vite.close());
const c=await vite.ssrLoadModule('/lib/protocols/steelseries-sensei310-codec.ts');
const frame=(...prefix)=>{const b=new Uint8Array(64);b.set(prefix);return b;};
test('Sensei 310 GET byte positions are literal and the boundary excludes every non-normal command',()=>{
  for(const [kind,opcode] of [['firmware',0x90],['status',0x92],['polling',0xd4],['active',0xd6],['mode',0xfd]])assert.deepEqual(c.sensei310Read(kind),frame(opcode));
  assert.deepEqual(c.sensei310Read('slot',1),frame(0xd3,0,1));assert.deepEqual(c.sensei310Read('slot',2),frame(0xd3,0,2));
  for(const kind of [0x53,0x54,0x56,0x59,0xa0,0x83,0x85,0xfe,0xff,'save','__proto__'])assert.throws(()=>c.sensei310Read(kind));
  for(const stage of [undefined,0,3,NaN,1.5,'1'])assert.throws(()=>c.sensei310Read('slot',stage));
  assert.throws(()=>c.sensei310Read('firmware',1));
});
test('Sensei 310 firmware exposes only the native two-byte revision, never package suffixes',()=>{
  assert.equal(c.sensei310DecodeFirmware(frame(0x24,1)).version,'1.36');assert.equal(c.SENSEI310.packageVersion,'1.36.0.0');
  assert.equal(c.sensei310DecodeFirmware(frame(0x25,1)).version,'1.37');
});
test('Sensei 310 raw status preserves both bytes and dynamic RGB without treating constant one as polling',()=>{
  const b=frame(1,2,0x07,0,0xff,0,11,22,33,44,55,66),decoded=c.sensei310DecodeStatus(b);
  assert.deepEqual(decoded.dpiUnits,[7,255]);assert.equal(decoded.activeStage,2);assert.deepEqual(decoded.frame,b);b[2]=99;assert.equal(decoded.frame[2],7);
  assert.equal(c.sensei310DecodeScalar(frame(3)).value,3);assert.equal(c.sensei310DecodeScalar(frame(255)).value,255);
});
test('Sensei 310 decoders respect offset views and reject malformed lengths, fields and padding',()=>{
  const storage=new Uint8Array(80);storage.set(frame(1,2,7,0,15,0),6);
  assert.deepEqual(c.sensei310DecodeStatus(new DataView(storage.buffer,6,64)).dpiUnits,[7,15]);
  for(const decode of [c.sensei310DecodeStatus,c.sensei310DecodeFirmware,c.sensei310DecodeScalar,c.sensei310DecodeActive])for(const length of [0,63,65])assert.throws(()=>decode(new Uint8Array(length)));
  for(const prefix of [[2,2,7,0,15,0],[1,0,7,0,15,0],[1,3,7,0,15,0],[1,2,7,1,15,0],[1,2,7,0,15,1]])assert.throws(()=>c.sensei310DecodeStatus(frame(...prefix)));
  for(const value of [0,3,255])assert.throws(()=>c.sensei310DecodeActive(frame(value)));
  const padded=frame(0x24,1);padded[63]=1;assert.throws(()=>c.sensei310DecodeFirmware(padded));
});

test('Sensei 310 maps exactly all 120 original nominal DPI levels and never extrapolates unknown raw bytes',()=>{
  const expected=[100,200,300,400,500,600,700,800,900,1000,1100,1200,1300,1400,1500,1600,1700,1800,1900,2000,2100,2200,2300,2400,2500,2600,2700,2800,2900,3000,3100,3200,3300,3400,3500,3600,3700,3800,3900,4000,4100,4200,4300,4400,4500,4600,4700,4800,4900,5000,5100,5200,5300,5400,5500,5600,5700,5800,5900,6000,6100,6200,6300,6400,6500,6600,6700,6800,6900,7000,7100,7200,7300,7400,7500,7600,7700,7800,7900,8000,8100,8200,8300,8400,8500,8600,8700,8800,8900,9000,9100,9200,9300,9400,9500,9600,9700,9800,9900,10000,10100,10200,10300,10400,10500,10600,10700,10800,10900,11000,11100,11200,11300,11400,11500,11600,11700,11800,11900,12000];
  assert.deepEqual(Array.from({length:120},(_,raw)=>c.sensei310NominalDpi(raw)),expected);
  assert.equal(c.sensei310NominalDpi(0),100);assert.equal(c.sensei310NominalDpi(119),12000);
  for(let raw=120;raw<=255;raw++)assert.equal(c.sensei310NominalDpi(raw),null);
  for(const raw of [-1,0.5,NaN,Infinity,'0',null,undefined,{}])assert.equal(c.sensei310NominalDpi(raw),null);
});
test('Sensei 310 polling telemetry admits only the four original nominal selectors',()=>{
  for(const [selector,hz] of [[1,1000],[2,500],[3,250],[4,125]])assert.equal(c.sensei310NominalPollingRate(selector),hz);
  for(const selector of [0,5,255,-1,1.5,NaN,Infinity,'1',null,undefined,{}])assert.equal(c.sensei310NominalPollingRate(selector),null);
});
