import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';

const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false}});
after(()=>vite.close());
const {DARMOSHARK_CANDIDATES,getDarmosharkCandidate}=await vite.ssrLoadModule('/lib/protocols/darmoshark-candidates.ts');
const {darmosharkButtonLayout}=await vite.ssrLoadModule('/lib/protocols/darmoshark-button-codec.ts');
const {DARMOSHARK_LIGHT_PIDS}=await vite.ssrLoadModule('/lib/protocols/darmoshark-light-codec.ts');
const evidence=JSON.parse(await readFile(new URL('./fixtures/darmoshark-model-definitions.json',import.meta.url),'utf8'));

test('Darmoshark admission and lighting populations match independent saved OEM definitions',()=>{
  assert.equal(evidence.models.length,16);
  assert.deepEqual(DARMOSHARK_CANDIDATES.map(row=>row.productId),evidence.models.map(row=>row.productId));
  assert.deepEqual(DARMOSHARK_LIGHT_PIDS,evidence.models.filter(row=>Array.isArray(row.light)&&row.light.length).map(row=>row.productId));
  assert.equal(DARMOSHARK_LIGHT_PIDS.length,14);
  assert.equal(new Set(DARMOSHARK_CANDIDATES.map(row=>row.productId)).size,16);
});

for(const source of evidence.models)test(`Darmoshark ${source.productId.toString(16)} uses its own declared wheel layout and capabilities`,()=>{
  const row=getDarmosharkCandidate(0x1915,source.productId);
  assert.ok(row);
  const up=source.keys.find(key=>key.name==='onRoller'),down=source.keys.find(key=>key.name==='underRoller');
  assert.ok(up?.custom&&down?.custom);
  assert.deepEqual(row.wheelIndices,[up.index,down.index]);
  assert.equal(row.hasLightDefinition,Array.isArray(source.light)&&source.light.length>0);
  assert.deepEqual([row.dpiMin,row.dpiMax],source.dpi);
  assert.equal(row.connection,'wired');
  assert.equal(row.dpiStep,50);
  const layout=darmosharkButtonLayout(source.productId);
  assert.deepEqual(layout.map(key=>key.index),[0,1,2,3,4,up.index,down.index]);
  assert.equal(layout[5].label.en,'Wheel up');assert.equal(layout[6].label.en,'Wheel down');
  assert.ok(layout.every(key=>source.keys.some(declared=>declared.index===key.index&&declared.custom)));
  assert.ok(source.sources.every(item=>/^[a-f0-9]{64}$/.test(item.sha256)));
});

test('unknown, receiver and internal firmware IDs never inherit a default Darmoshark layout',()=>{
  for(const pid of [-1,0,0x711,0x725,0x723,0xff12,0xfff0,0xffff,NaN,Infinity,0x72d+0.5]){
    assert.equal(getDarmosharkCandidate(0x1915,pid),undefined);
    assert.throws(()=>darmosharkButtonLayout(pid),/No verified Darmoshark button layout/);
  }
  assert.equal(getDarmosharkCandidate(0x3434,0x72d),undefined);
});

test('source model metadata is immutable and returned button labels do not share mutable state',()=>{
  assert.equal(Object.isFrozen(DARMOSHARK_CANDIDATES),true);
  assert.equal(Object.isFrozen(DARMOSHARK_LIGHT_PIDS),true);
  for(const row of DARMOSHARK_CANDIDATES){
    assert.equal(Object.isFrozen(row),true);assert.equal(Object.isFrozen(row.wheelIndices),true);
    assert.throws(()=>{row.wheelIndices[0]=99;},TypeError);
    const layout=darmosharkButtonLayout(row.productId);layout[5].index=99;layout[5].label.en='Changed';
    assert.equal(darmosharkButtonLayout(row.productId)[5].index,row.wheelIndices[0]);
    assert.equal(darmosharkButtonLayout(row.productId)[5].label.en,'Wheel up');
  }
});
