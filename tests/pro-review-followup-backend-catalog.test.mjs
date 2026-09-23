import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {openTestDatabase} from './helpers/test-database.mjs';
import {importCompatibility,listCompatibility} from '../server/compatibility.mjs';
import {handleApi} from '../server/api.mjs';

// Loader logic is real; unrelated adapter imports are not needed here.
const source=readFileSync(new URL('../lib/catalog-view.ts',import.meta.url),'utf8')
  .replace(/^import .*$/gm,'')+'\n';
const compiled=ts.transpileModule('const ADAPTER_CANDIDATES=[];\n'+source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText;
const {loadCompleteCatalog}=await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
const fixture=(id,count=1)=>({schemaVersion:1,id,repository:'https://example.test/catalog',commit:'a'.repeat(40),fetchedAt:'2026-09-01T00:00:00.000Z',license:{notice:'x'.repeat(2048)},records:Array.from({length:count},(_,index)=>({id:`record-${index}`,brand:'Example',model:`Mouse ${String(index).padStart(4,'0')}`,protocol:'fixture',identifiers:[{vendorId:1,productId:index}],sourceUrl:'https://example.test/source',upstreamStatus:'not-stated',upstreamVerified:null,mouseLabStatus:'catalog-only'}))});
const page=(values={})=>new URLSearchParams({limit:'1',sources:'page',sourceLimit:'2',...values});

test('B04-010: optional source pages bound metadata while legacy stays complete',async()=>{
 const DB=await openTestDatabase();try {
  for(let i=0;i<12;i++)await importCompatibility(DB,fixture(`source-${String(i).padStart(2,'0')}`,i===11?0:1));
  const legacy=await listCompatibility(DB,new URLSearchParams('limit=1'));
  const first=await listCompatibility(DB,page());
  assert.equal(legacy.sources.length,12);assert.equal(legacy.sourcePagination,undefined);
  assert.equal(first.sources.length,2);assert.deepEqual(first.sourcePagination,{offset:0,limit:2,total:12,hasMore:true});
  assert.equal(first.stats.sources,12);assert.equal(first.pagination.total,11);
  assert.match(first.catalogRevision,/^sha256:[a-f0-9]{64}$/);
  const all=[];
  for(let offset=0;offset<12;offset+=2){const next=await listCompatibility(DB,page({sourceOffset:String(offset),catalogRevision:first.catalogRevision}));all.push(...next.sources);assert.equal(next.devices[0].id,first.devices[0].id);assert.equal(next.devices[0].sourceId,first.devices[0].sourceId);}
  assert.deepEqual(all,legacy.sources);assert.equal(new Set(all.map(s=>s.id)).size,12);
  const last=await listCompatibility(DB,page({sourceOffset:'10'}));assert.equal(last.sourcePagination.hasMore,false);
  const moved=await listCompatibility(DB,page({offset:'1'}));assert.deepEqual(moved.sources,first.sources);
  const size=Buffer.byteLength(JSON.stringify(first));
  for(let i=12;i<36;i++)await importCompatibility(DB,fixture(`source-${String(i).padStart(2,'0')}`));
  const larger=await listCompatibility(DB,page());
  assert.equal(larger.sources.length,2);assert.equal(larger.stats.sources,36);
  assert.ok(Buffer.byteLength(JSON.stringify(larger))<size+200);
  console.log(JSON.stringify({smallSources:12,largeSources:36,smallResponseBytes:size,largeResponseBytes:Buffer.byteLength(JSON.stringify(larger))}));
  assert.equal(first.hardwareControlAvailable,false);
 }finally{await DB.close();}
});

test('B04-010: new mode rejects invalid paging and preserves both API aliases',async()=>{
 const DB=await openTestDatabase();try {
  await importCompatibility(DB,fixture('fixture'));
  for(const query of ['sources=bad','sources=page&sourceLimit=0','sources=page&sourceLimit=201','sources=page&sourceOffset=-1','sources=page&catalogRevision=bad'])await assert.rejects(listCompatibility(DB,new URLSearchParams(query)),{status:400});
  for(const route of ['/api/v1/compatibility','/api/compatibility']){
   const response=await handleApi(new Request(`https://example.test${route}?${page()}`),{DB});
   assert.equal(response.status,200);assert.equal((await response.json()).sourcePagination.total,1);
  }
 }finally{await DB.close();}
});

test('B04-010: filtered pages retain global source count and unseen-source changes invalidate the revision',async()=>{
 const DB=await openTestDatabase();try {
  await importCompatibility(DB,fixture('a'));await importCompatibility(DB,fixture('z-empty',0));
  const first=await listCompatibility(DB,page({query:'absent',sourceLimit:'1'}));
  assert.equal(first.devices.length,0);assert.equal(first.stats.sources,2);
  const change=fixture('z-empty',0);change.license.notice='changed';await importCompatibility(DB,change);
  const second=await listCompatibility(DB,page({query:'absent',sourceLimit:'1'}));
  assert.deepEqual(first.sources,second.sources);assert.notEqual(first.catalogRevision,second.catalogRevision);
  await assert.rejects(listCompatibility(DB,page({catalogRevision:first.catalogRevision})),{status:409});
 }finally{await DB.close();}
});

test('B04-010: revision fencing rejects an import during page construction',async()=>{
 const DB=await openTestDatabase();try {
  await importCompatibility(DB,fixture('a'));let changed=false;
  const wrapped={prepare(sql){const prepare=(args=[])=>({bind(...values){return prepare(values);},async all(){const result=await DB.prepare(sql).bind(...args).all();if(sql.includes('SELECT d.source_id,d.record_json')&&!changed){changed=true;await importCompatibility(DB,{...fixture('a'),commit:'b'.repeat(40)});}return result;},first(){return DB.prepare(sql).bind(...args).first();}});return prepare();}};
  await assert.rejects(listCompatibility(wrapped,page()),{status:409});
 }finally{await DB.close();}
});

test('B04-010: opted-in loader pages devices with bounded metadata and rejects revision changes',async()=>{
 const DB=await openTestDatabase();try {
  await importCompatibility(DB,fixture('many',205));await importCompatibility(DB,fixture('z-empty',0));
  const calls=[];const complete=await loadCompleteCatalog(params=>{calls.push(params);return listCompatibility(DB,params);},{sources:'page'});
  assert.equal(complete.devices.length,205);assert.equal(complete.stats.sources,2);assert.equal(complete.sources.length,1);
  assert.equal(complete.sourcePagination.hasMore,true);assert.equal(complete.pagination.hasMore,false);
  assert.ok(calls.every(p=>p.get('sources')==='page'&&p.get('sourceLimit')==='1'));
  assert.equal(calls[1].get('catalogRevision'),complete.catalogRevision);
  let calls2=0;
  await assert.rejects(loadCompleteCatalog(async params=>{if(calls2++)await importCompatibility(DB,{...fixture('z-empty',0),commit:'c'.repeat(40)});return listCompatibility(DB,params);},{sources:'page'}),/changed|变更|变化|改变|更新/i);
 }finally{await DB.close();}
});

test('B04-010: legacy loader keeps its request contract and rejects incomplete or changed snapshots',async()=>{
 const records=Array.from({length:201},(_,id)=>({id:String(id),sourceId:'a'}));
 const response=offset=>({devices:records.slice(offset,offset+200),sources:[{id:'a',commit:'one'}],stats:{devices:201,sources:1,upstreamVerified:0,mouseLabValidated:0},pagination:{offset,limit:200,total:201,hasMore:offset===0},hardwareControlAvailable:false});
 const fetchPage=async params=>{assert.deepEqual([...params.keys()],['limit','offset']);return response(Number(params.get('offset')));};
 assert.equal((await loadCompleteCatalog(fetchPage)).devices.length,201);
 for(const kind of ['duplicate','gap','revision','total','offset'])await assert.rejects(loadCompleteCatalog(async params=>{const offset=Number(params.get('offset'));const r=response(offset);if(offset){if(kind==='duplicate')r.devices=[records[0]];if(kind==='gap')r.devices=[];if(kind==='revision')r.sources[0].commit='two';if(kind==='total')r.pagination.total++;if(kind==='offset')r.pagination.offset++;}return r;}),/Incomplete|changed/);
});

test('B04-010: opt-in falls back to an older server without hiding source changes',async()=>{
 const records=Array.from({length:201},(_,id)=>({id:String(id),sourceId:'a'}));
 const response=offset=>({devices:records.slice(offset,offset+200),sources:[{id:'a',commit:'one'}],stats:{devices:201,sources:1,upstreamVerified:0,mouseLabValidated:0},pagination:{offset,limit:200,total:201,hasMore:offset===0},hardwareControlAvailable:false});
 const fetchPage=async params=>{assert.equal(params.get('sources'),'page');return response(Number(params.get('offset')));};
 const result=await loadCompleteCatalog(fetchPage,{sources:'page'});
 assert.equal(result.devices.length,201);assert.equal(result.sources.length,1);assert.equal(result.sourcePagination,undefined);
 await assert.rejects(loadCompleteCatalog(async params=>{const offset=Number(params.get('offset'));const r=response(offset);if(offset)r.sources[0].commit='changed';return r;},{sources:'page'}),/Catalog changed/);
});

test('B04-010: partial sources require a valid revision and matching global count',async()=>{
 const base={devices:[],sources:[],stats:{devices:0,sources:2,upstreamVerified:0,mouseLabValidated:0},pagination:{offset:0,limit:200,total:0,hasMore:false},sourcePagination:{offset:0,limit:1,total:2,hasMore:true},hardwareControlAvailable:false};
 for(const extra of [{},{catalogRevision:'invalid'},{catalogRevision:`sha256:${'a'.repeat(64)}`,sourcePagination:{...base.sourcePagination,total:1}}])await assert.rejects(loadCompleteCatalog(async()=>({...base,...extra}),{sources:'page'}),/Invalid catalog source snapshot/);
});

test('B04-010: the actual support SSR caller requests bounded metadata',async t=>{
 const DB=await openTestDatabase();try {
  for(const id of ['a','b','c'])await importCompatibility(DB,fixture(id));
  const calls=[];
  t.mock.method(globalThis,'fetch',async(target,options)=>{calls.push({target:new URL(target),options});return handleApi(new Request(target,options),{DB});});
  const original=readFileSync(new URL('../app/support/page.tsx',import.meta.url),'utf8').replace(/^import .*$/gm,'');
  const prelude='const getServerRuntimeEnv=()=>({BACKEND_ORIGIN:"https://backend.test",ORIGIN_SHARED_SECRET:"test-only"});const Workbench="Workbench";const React={createElement(type,props){return {type,props}}};\n';
  const js=ts.transpileModule(prelude+original,{compilerOptions:{jsx:ts.JsxEmit.React,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText;
  const {default:Page}=await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
  const result=await Page({searchParams:Promise.resolve({query:'0001:0000'})});
  assert.equal(calls.length,1);const params=calls[0].target.searchParams;
  assert.equal(params.get('sources'),'page');assert.equal(params.get('sourceLimit'),'1');assert.equal(params.get('limit'),'40');
  assert.equal(params.get('vendorId'),'0x0001');assert.equal(params.get('productId'),'0x0000');
  assert.equal(result.props.initialCatalog.sources.length,1);assert.equal(result.props.initialCatalog.stats.sources,3);
  assert.equal(result.props.initialCatalog.sourcePagination.hasMore,true);assert.equal(result.props.initialCatalog.hardwareControlAvailable,false);
 }finally{await DB.close();}
});
