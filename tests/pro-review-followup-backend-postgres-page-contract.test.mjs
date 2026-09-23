import test from 'node:test';
import assert from 'node:assert/strict';
import {createTestDatabase} from './helpers/test-database.mjs';
import {importCompatibility,listCompatibility} from '../server/compatibility.mjs';

const fixture=(id,count=1)=>({schemaVersion:1,id,repository:'https://example.test/catalog',commit:'a'.repeat(40),fetchedAt:'2026-09-01T00:00:00.000Z',license:{notice:'fixture'},records:Array.from({length:count},(_,index)=>({id:`record-${index}`,brand:'Example',model:`Mouse ${index}`,protocol:'fixture',identifiers:[{vendorId:1,productId:index}],sourceUrl:'https://example.test/source',upstreamStatus:'not-stated',upstreamVerified:null,mouseLabStatus:'catalog-only'}))});

test('B04-010 PostgreSQL: bounded metadata, global counts, independent source pages and revision fencing',{timeout:45000},async()=>{
  const database=await createTestDatabase();
  await database.migrate();
  const DB=await database.open({max:2});
  try {
    await importCompatibility(DB,fixture('a',2));
    await importCompatibility(DB,fixture('b',1));
    await importCompatibility(DB,fixture('z-empty',0));
    const params=new URLSearchParams('limit=1&sources=page&sourceLimit=1');
    const first=await listCompatibility(DB,params);
    assert.equal(first.devices.length,1);assert.equal(first.sources.length,1);
    assert.deepEqual(first.sourcePagination,{offset:0,limit:1,total:3,hasMore:true});
    assert.equal(first.stats.sources,3);assert.equal(first.stats.devices,3);
    assert.equal(typeof first.pagination.total,'number');
    assert.match(first.catalogRevision,/^sha256:[a-f0-9]{64}$/);
    const all=[];
    for(let offset=0;offset<3;offset++){
      const query=new URLSearchParams(params);query.set('sourceOffset',String(offset));query.set('catalogRevision',first.catalogRevision);
      const page=await listCompatibility(DB,query);all.push(...page.sources);
      assert.deepEqual(page.devices,first.devices);assert.equal(page.sourcePagination.hasMore,offset<2);
    }
    const legacy=await listCompatibility(DB,new URLSearchParams('limit=1'));
    assert.deepEqual(all,legacy.sources);assert.equal(legacy.sourcePagination,undefined);
    const filtered=new URLSearchParams(params);filtered.set('query','absent');
    const empty=await listCompatibility(DB,filtered);
    assert.equal(empty.pagination.total,0);assert.equal(empty.stats.sources,3);
    const change=fixture('z-empty',0);change.license.notice='changed';await importCompatibility(DB,change);
    const latest=await listCompatibility(DB,params);
    assert.deepEqual(latest.sources,first.sources);assert.notEqual(latest.catalogRevision,first.catalogRevision);
    params.set('catalogRevision',first.catalogRevision);
    await assert.rejects(listCompatibility(DB,params),{status:409});
    assert.equal(latest.hardwareControlAvailable,false);
  } finally {
    await DB.close();
    await database.drop();
  }
});
