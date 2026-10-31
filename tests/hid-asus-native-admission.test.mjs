import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
const vite = await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false}});
after(()=>vite.close());
const {matchAsusAdapter,createAsusSession} = await vite.ssrLoadModule('/lib/protocols/asus-session.ts');
const report = () => ({reportId:0,items:[{reportSize:8,reportCount:64}]});
const descriptor = () => ({usagePage:0xff01,usage:1,children:[],featureReports:[],inputReports:[report()],outputReports:[report()]});
// Original AacMouseHal enumeration rows bind these exact USB IDs to FF01/1.
for (const productId of [0x195c,0x1877,0x18cd]) test(`ASUS original HAL usage predicate rejects foreign channels for ${productId.toString(16)}`,()=>{
  const device = {vendorId:0x0b05,productId,collections:[descriptor()]};
  assert.equal(matchAsusAdapter(device)?.adapterId,'asus-wired-config');
  for (const [usagePage,usage] of [[0xff00,1],[0xff02,1],[0xffff,1],[0xff01,0],[0xff01,2],[0xff01,NaN]]) {
    const wrong = {...device,collections:[{...descriptor(),usagePage,usage}]};
    assert.equal(matchAsusAdapter(wrong),null,`${usagePage}/${usage}`);
    assert.throws(()=>createAsusSession(wrong,{confirmRead:true}),/Unsupported/);
  }
  // A numbered report may exist in original caps, but this runtime has only
  // reviewed the live unnumbered subset and must not silently broaden it.
  const numbered = structuredClone(device);
  numbered.collections[0].inputReports[0].reportId=1;
  numbered.collections[0].outputReports[0].reportId=1;
  assert.equal(matchAsusAdapter(numbered),null);
});
