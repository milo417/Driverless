import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {cp,mkdtemp,readFile,readdir,rename,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {StaticTypeScriptData} from '../scripts/lib/static-typescript-data.mjs';
const read=async p=>JSON.parse(await readFile(new URL(`../${p}`,import.meta.url),'utf8'));
const catalog=await read('data/upstream/openmouse-catalog.json');
const discovery=await read('data/upstream/openmouse-discovery.json');
const comparison=await read('research/protocol-extraction/openmouse/comparison.json');
const staticFixtureRoot=await mkdtemp(path.join(tmpdir(),'driverless-openmouse-static-'));
await cp(fileURLToPath(new URL('fixtures/openmouse-static',import.meta.url)),staticFixtureRoot,{recursive:true});
for(const relative of await readdir(staticFixtureRoot,{recursive:true})) {
  if(relative.endsWith('.ts.txt')) await rename(path.join(staticFixtureRoot,relative),path.join(staticFixtureRoot,relative.slice(0,-4)));
}
after(()=>rm(staticFixtureRoot,{recursive:true,force:true}));
const staticFixture=(name)=>path.join(staticFixtureRoot,name);

test('static catalog evaluator resolves pinned package roots without executing them',()=>{
  const data=new StaticTypeScriptData([
    {package:'@fixture/main',dir:staticFixture('main')},
    {package:'@fixture/dependency',dir:staticFixture('dependency')},
  ]);
  const products=data.declaration('@fixture/main','src/catalog.ts','PRODUCTS');
  assert.deepEqual(JSON.parse(JSON.stringify([...products])),[
    [0x1001,{name:'Local mouse',receiver:false}],
    [0x3333,{name:'External mouse',vendorId:0x2222}],
  ]);
  assert.deepEqual([...data.usedFiles.get('@fixture/dependency')].sort(),['src/ids/index.ts','src/ids/values.ts']);
});

test('static catalog evaluator fails clearly on circular declarations',()=>{
  const data=new StaticTypeScriptData([{package:'@fixture/circular',dir:staticFixture('circular')}]);
  assert.throws(()=>data.declaration('@fixture/circular','src/index.ts','FIRST'),/Circular static declaration/);
});

test('static catalog evaluator rejects executable initializers without running them',()=>{
  const data=new StaticTypeScriptData([{package:'@fixture/main',dir:staticFixture('main')}]);
  assert.throws(()=>data.declaration('@fixture/main','src/danger.ts','BAD'),/Unsupported non-data syntax/);
});

test('GearHub separates shared USB transports from mouse reply identities',()=>{
  const rows=catalog.records.filter(x=>x.protocol==='gearhub-v5');
  assert.equal(rows.length,4);
  const transports=rows.filter(x=>x.identityKind==='vendor-declared-transport');
  assert.deepEqual(transports.flatMap(x=>x.identifiers.map(i=>[i.vendorId,i.productId])).sort((a,b)=>a[1]-b[1]),[[0x3151,0x4026],[0x3151,0x402d]]);
  const models=rows.filter(x=>x.identityKind==='protocol-identity');
  assert.deepEqual(models.map(x=>[x.brand,x.model,x.protocolIdentity.deviceId]),[['Attack Shark','R2',1893],['Lingbao','M5 Pro',2285]]);
  assert.ok(models.every(x=>x.identifiers.length===0));
  assert.ok(rows.every(x=>x.mouseLabStatus==='catalog-only'&&x.upstreamVerified===null));
  assert.ok(catalog.records.some(x=>x.protocol==='fantech'&&x.identifiers.some(i=>i.vendorId===0x3151)));
});

test('new identities and registry counts retain source provenance without inventing verification',()=>{
  assert.equal(catalog.commit,'3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4');
  assert.equal(catalog.counts.records,catalog.records.length);
  assert.equal(catalog.counts.driverRegistryEntries,discovery.driverRegistry.length);
  assert.equal(catalog.counts.discoveryFilters,discovery.filters.length);
  assert.equal(catalog.license.status,'not-declared');
  const newRows=catalog.records.filter(x=>['Corsair','Microsoft'].includes(x.brand));
  assert.equal(newRows.length,3);
  assert.ok(newRows.every(x=>x.sourceUrl.includes(catalog.commit)&&x.upstreamVerified===null&&x.mouseLabStatus==='catalog-only'));
  assert.ok(!discovery.driverRegistry.some(x=>/Valkyrie/.test(x.matcherExpression)));
});

test('comparison balances every old and new identity, and preserves renamed shared Endgame models',()=>{
  const {delta,oldCounts,currentCounts}=comparison;
  assert.equal(delta.unchanged+delta.changed.length+delta.removed.length,oldCounts.records);
  assert.equal(delta.unchanged+delta.changed.length+delta.added.length,currentCounts.records);
  assert.deepEqual([delta.added.length,delta.removed.length,delta.changed.length,delta.unchanged],[7,2,2,336]);
  assert.ok(delta.changed.every(x=>x.before.id===x.after.id&&x.after.model==='Endgame Gear OP1w/XM2w 4K v2'));
  assert.equal(comparison.upstream.aheadBy,42);
  assert.equal(comparison.upstream.files.length,50);
  assert.match(comparison.archiveSha256,/^[a-f0-9]{64}$/);
  assert.ok(comparison.sourceManifest.some(x=>x.path==='src/drivers/orbital/host-protocol.js'));
});

test('review migration changes pointers only and preserves all original evidence',async()=>{
  const originalBytes=await readFile(new URL('../research/artifacts/verified-driver-reviews.json',import.meta.url));
  const original=JSON.parse(originalBytes);
  const migrated=await read('research/protocol-extraction/openmouse/current-driver-reviews.json');
  const migration=await read('research/protocol-extraction/openmouse/review-migration.json');
  assert.equal(migration.sourceSha256,createHash('sha256').update(originalBytes).digest('hex'));
  assert.equal(migration.mappings.length,13);
  assert.equal(migration.totalReviewModels,22);
  const mappings=new Map(migration.mappings.map(m=>[m.to,m.from]));
  const restored=structuredClone(migrated);
  for(const review of restored.reviews) for(const model of review.models) model.sourceRowId=mappings.get(model.sourceRowId)??model.sourceRowId;
  assert.deepEqual(restored,original);
  assert.equal(migration.hardwarePromotion,false);
});

test('summary separates static import counts from runtime and hardware outcomes',async()=>{
  const summary=await read('research/protocol-extraction/index.json');
  assert.equal(summary.openmouse.sourceCatalogRecords,catalog.records.length);
  assert.equal(summary.openmouse.protocolFamilies,comparison.families.length);
  assert.equal(summary.openmouse.reviewedFacts,14);
  assert.equal(summary.openmouse.newHardwareVerifiedModels,0);
  assert.equal(summary.openmouse.newRuntimeAdapters,0);
  assert.match(summary.scope,/separately performed KO-ONE live validation/);
  for(const key of ['openmouseCatalog','openmouseComparison','openmouseFacts','openmouseReviewMigration']) {
    const bytes=await readFile(new URL(`../${summary.lineage[key].path}`,import.meta.url));
    assert.equal(summary.lineage[key].sha256,createHash('sha256').update(bytes).digest('hex'));
  }
});
