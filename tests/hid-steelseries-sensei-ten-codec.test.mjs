import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {senseiTenFirmware,senseiTenDpi,senseiTenPolling} from './helpers/steelseries-sensei-ten-device.mjs';
const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,envDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});after(()=>vite.close());
const c=await vite.ssrLoadModule('/lib/protocols/steelseries-sensei-ten-codec.ts');
test('Sensei Ten only three own report0 payload64 GETs and selector0',()=>{
  for(const [kind,opcode] of [['firmware',0x90],['dpi',0xd5],['polling',0xd4]]){const expected=new Uint8Array(64);expected[0]=opcode;assert.deepEqual(c.senseiTenRead(kind),expected);}
  for(const name of ['active','setup','save','reset','ff','__proto__','toString',0xff,undefined])assert.throws(()=>c.senseiTenRead(name));
  assert.equal(c.SENSEI_TEN.productId,0x1832);assert.equal(c.SENSEI_TEN.featureBytes,262);assert.equal(c.SENSEI_TEN.spacingMs,30);assert.ok(Object.isFrozen(c.SENSEI_TEN));
});
test('Sensei Ten native output replies have no opcode echo, own minor-major bytes and five live LE16 words',()=>{
  assert.deepEqual(c.senseiTenDecode('firmware',senseiTenFirmware()),senseiTenFirmware());
  const d=senseiTenDpi(31,5,[1,256,360,0,65535]);assert.deepEqual(c.senseiTenDecode('dpi',d),d);assert.deepEqual(Array.from({length:5},(_,i)=>c.senseiTenDpiFactor(d,i)),[1,256,360,0,65535]);
  const storage=new Uint8Array(80);storage.set(d,7);const result=c.senseiTenDecode('dpi',new DataView(storage.buffer,7,64));storage[7]=0;assert.equal(result[0],31);
});
for(const fault of ['short','long','echo','wrong-minor','wrong-major','padding','notification-f0','notification-ff','active0','active6'])test(`Sensei Ten decoder rejects ${fault}`,()=>{
  let kind='firmware',d=senseiTenFirmware();if(fault==='short')d=d.slice(0,63);if(fault==='long')d=new Uint8Array(65);if(fault==='echo')d[0]=0x90;if(fault==='wrong-minor')d[0]=12;if(fault==='wrong-major')d[1]=1;if(fault==='padding')d[63]=1;
  if(fault.startsWith('notification'))d.set([0xaa,0x55,fault.endsWith('f0')?0xf0:0xff]);
  if(fault.startsWith('active')){kind='dpi';d=senseiTenDpi();if(fault==='active0')d[1]=0;if(fault==='active6')d[1]=6;}
  assert.throws(()=>c.senseiTenDecode(kind,d));
});
test('Sensei Ten unknown factor and polling code stay raw without defaults; disabled is a separate mask',()=>{
  for(const [factor,dpi] of [[1,50],[8,400],[256,12800],[360,18000],[0,null],[361,null],[65535,null]])assert.equal(c.senseiTenNominalDpi(factor),dpi);
  for(const [code,hz] of [[1,1000],[2,500],[3,250],[4,125],[0,null],[5,null],[255,null]]){assert.equal(c.senseiTenDecode('polling',senseiTenPolling(code))[0],code);assert.equal(c.senseiTenNominalPolling(code),hz);}
  for(const mask of [0,1,5,30,0x81,255])assert.equal(c.senseiTenDecode('dpi',senseiTenDpi(mask,3,[8,0,77,65535,10]))[0],mask);
});
test('Sensei Ten complete raw snapshot comparison catches disabled data and each independent firmware boundary',()=>{
  const a={firmware:senseiTenFirmware(),firmwareTail:senseiTenFirmware(),dpi:senseiTenDpi(1,1),polling:senseiTenPolling()};assert.ok(c.senseiTenSameSnapshot(a,structuredClone(a)));
  for(const [key,index] of [['firmware',0],['firmwareTail',1],['dpi',10],['dpi',0],['polling',0]]){const b=structuredClone(a);b[key][index]^=1;assert.equal(c.senseiTenSameSnapshot(a,b),false);}
});
