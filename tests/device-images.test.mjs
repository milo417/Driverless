import assert from 'node:assert/strict';
import {readFile,stat} from 'node:fs/promises';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';

const root=fileURLToPath(new URL('..',import.meta.url));
const provenance=JSON.parse(await readFile(new URL('../lib/device-images-eloshapes.json',import.meta.url),'utf8'));
const vite=await createServer({root,configFile:false,appType:'custom',resolve:{alias:{'@':root}},optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false}});
const {DEVICE_IMAGE_CATALOG,resolveDeviceImage}=await vite.ssrLoadModule('/lib/device-images.ts');
test.after(()=>vite.close());

test('every mapped EloShapes image is local and carries provenance',async()=>{
  assert.ok(provenance.length>0);
  for(const entry of provenance){
    assert.match(entry.sourceUrl,/^https:\/\/www\.eloshapes\.com\/mouse\/compare\?p=/);
    assert.match(entry.imageFile,/^\/mice\/eloshapes\/[A-Za-z0-9+_.-]+$/);
    assert.ok(entry.name&&entry.handle&&entry.matchKeys.length);
    assert.ok((await stat(fileURLToPath(new URL(`../public${entry.imageFile}`,import.meta.url)))).size>100);
  }
});

test('resolver preserves existing photos and resolves exact supported models locally',()=>{
  assert.equal(DEVICE_IMAGE_CATALOG.length,9);
  assert.equal(resolveDeviceImage('Razer Viper V3 Pro')?.src,'/images/devices/razer-viper-v3-pro-white.webp');
  assert.equal(resolveDeviceImage('Keychron M6')?.src,'/mice/eloshapes/keychron-m6.webp');
  assert.match(resolveDeviceImage('Razer Viper Mini')?.src??'',/^\/mice\/eloshapes\//);
  assert.equal(resolveDeviceImage('Razer Viper Mini unknown edition'),null);
});

test('resolver does not guess Keychron or generic receiver identities',()=>{
  assert.equal(resolveDeviceImage('Keychron M8 8K Receiver'),null);
  assert.equal(resolveDeviceImage('Keychron M1'),null);
  assert.equal(resolveDeviceImage('USB Receiver'),null);
  assert.equal(resolveDeviceImage({model:'WLMOUSE Beast X',vendorId:0x1532,productId:0x00c1}),null);
});

test('known runtime receiver labels use the matching mouse body photo', () => {
  assert.equal(resolveDeviceImage('CRDRAKO KO-ONE 8K').src, resolveDeviceImage('CRDRAKO KO-ONE').src);
  assert.equal(resolveDeviceImage('Keychron M6 / Link-KM receiver candidate').src, resolveDeviceImage('Keychron M6').src);
});
