import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { openPostgres, postgresStatement } from './postgres.mjs';
import { handleApi } from './api.mjs';
import { importCompatibility, listCompatibility } from './compatibility.mjs';
import { DEMO_DEVICE } from '../shared/device-schema.mjs';

test('PostgreSQL binding preserves SQL literals/comments and binds changes count', () => {
  const result = postgresStatement("SELECT '?' AS literal, ? AS value /* ? */ -- ?\n WHERE changes()=1", ["';DROP TABLE devices;--"], 2);
  assert.equal(result.text,"SELECT '?' AS literal, $1 AS value /* ? */ -- ?\n WHERE $2=1");
  assert.deepEqual(result.values,["';DROP TABLE devices;--",2]);
  assert.throws(() => postgresStatement('SELECT ?,?', [1]), /parameter count/);
});

test('PostgreSQL real database: migrations, report races, atomic reviews and catalog rollback', {skip:!process.env.TEST_DATABASE_URL,timeout:45000}, async () => {
  const schema = `mouselab_test_${crypto.randomUUID().replaceAll('-','')}`;
  const DB = await openPostgres(process.env.TEST_DATABASE_URL,{schema,max:8});
  const token = 'test-only-admin-token-000000000000000000000000';
  const origin = 'https://mouselab.test';
  const env = {DB,ADMIN_TOKEN:token,RATE_LIMIT_SALT:'test-only-salt',PUBLIC_ORIGIN:origin};
  const call = (path,method='GET',body,admin=false) => handleApi(new Request(origin+'/api/v1'+path,{method,headers:{Origin:origin,'Content-Type':'application/json',...(admin?{Authorization:`Bearer ${token}`}:{})},...(body?{body:JSON.stringify(body)}:{})}),env);
  const report = () => ({schemaVersion:1,consentVersion:'device-report-v1',consent:true,submissionId:crypto.randomUUID(),device:{...structuredClone(DEMO_DEVICE),vendorId:4660,productId:5678,productName:'Private test label'},context:{model:'Private model',connection:'receiver',firmware:'1.0',notes:'Private test note'}});
  try {
    const a = report(), b = structuredClone(a); b.device.productId = 99;
    assert.deepEqual((await Promise.all([call('/reports','POST',a),call('/reports','POST',b)])).map(response=>response.status).sort(),[201,409]);
    const first = await (await call('/devices')).json();
    assert.equal(first.stats.devices,1); assert.equal(first.stats.reports,1);
    const winning = first.devices[0].product_id === a.device.productId ? a : b;
    assert.equal((await call('/reports','POST',winning)).status,200);
    // Distinct ids for the same hardware contend on the aggregate count.
    const concurrent = await Promise.all(Array.from({length:4},()=>call('/reports','POST',{...winning,submissionId:crypto.randomUUID()})));
    assert.ok(concurrent.every(response => response.status === 201));
    const after = await (await call('/devices')).json();
    assert.equal(after.stats.devices,1); assert.equal(after.stats.reports,5); assert.equal(after.devices[0].reports_count,5);
    assert.ok(!JSON.stringify(after).includes('Private'));
    const path = '/admin/devices/'+after.devices[0].fingerprint;
    assert.equal((await call(path)).status,401);
    const patch = {version:0,status:'analyzing',displayName:'Reviewed test',protocol:'',testedFirmware:'',testedConnection:'unknown',evidence:'Integration test only'};
    const reviews = await Promise.all([call(path,'PATCH',patch,true),call(path,'PATCH',patch,true)]);
    assert.deepEqual(reviews.map(response=>response.status).sort(),[200,409]);
    const detail = await (await call(path,'GET',undefined,true)).json();
    assert.equal(detail.history.length,1); assert.equal(detail.device.version,1);
    const catalog = {schemaVersion:1,id:'pg-fixture',repository:'https://github.com/example/protocol',commit:'a'.repeat(40),fetchedAt:'2026-09-06T00:00:00.000Z',license:{status:'not-declared'},records:[{id:'mouse',brand:'Test',model:'Mouse',protocol:'test-protocol',identifiers:[{vendorId:4660,productId:5678}],sourceUrl:'https://github.com/example/protocol',upstreamStatus:'verified',upstreamVerified:true,mouseLabStatus:'catalog-only'}]};
    assert.equal((await importCompatibility(DB,catalog)).unchanged,false);
    assert.equal((await importCompatibility(DB,catalog)).unchanged,true);
    assert.equal((await listCompatibility(DB,new URLSearchParams('vendorId=4660'))).devices.length,1);
    await assert.rejects(DB.batch([DB.prepare('DELETE FROM compatibility_devices'),DB.prepare('INSERT INTO nonexistent_table VALUES (?)').bind(1)]));
    assert.equal((await listCompatibility(DB)).stats.devices,1);
    const vendor={...catalog,id:'vendor-fixture',sourceKind:'vendor-public-snapshot',repository:null,commit:null,revision:`sha256:${'b'.repeat(64)}`,sourceUrls:['https://vendor.example/driver']};
    assert.equal((await importCompatibility(DB,vendor)).unchanged,false);
    assert.equal((await importCompatibility(DB,vendor)).unchanged,true);
    const combined=await listCompatibility(DB);
    assert.equal(combined.stats.devices,2);
    assert.equal(combined.sources.find(source=>source.id==='vendor-fixture').commit,null);
    const descriptor={vendorId:winning.device.vendorId,productId:winning.device.productId,collections:winning.device.collections};
    const lookup={schemaVersion:1,consentVersion:'support-lookup-v1',consent:true,device:descriptor};
    const matched=await(await call('/support/match','POST',lookup)).json();
    assert.equal(matched.knownDescriptor,true);assert.equal(matched.reportsCount,5);assert.equal(matched.hardwareControlAvailable,false);
    const evidence={schemaVersion:1,id:crypto.randomUUID(),protocol:'test-protocol',adapterVersion:'0.1.0',feature:'battery',
      outcome:'pass',kind:'offline-fixture',connection:'receiver',firmware:'Private evidence firmware',notes:'Private evidence note',testedAt:'2026-09-01T00:00:00.000Z'};
    const evidencePath=path+'/evidence';
    assert.equal((await call(evidencePath,'POST',evidence)).status,401);
    const evidenceResponses=await Promise.all([call(evidencePath,'POST',evidence,true),call(evidencePath,'POST',evidence,true)]);
    assert.deepEqual(evidenceResponses.map(response=>response.status).sort(),[200,201]);
    assert.equal((await call(evidencePath,'POST',{...evidence,outcome:'fail'},true)).status,409);
    const withEvidence=await(await call('/support/match','POST',lookup)).json();
    assert.equal(withEvidence.registryStatus,'analyzing');assert.equal(withEvidence.evidence[0].kind,'offline-fixture');
    assert.equal(withEvidence.evidence[0].count,1);assert.ok(!JSON.stringify(withEvidence).includes('Private'));
    assert.equal((await call('/admin/research-queue')).status,401);
    const queue=await(await call('/admin/research-queue','GET',undefined,true)).json();
    assert.equal(queue.pagination.total,1);assert.equal(queue.devices[0].reportsCount,5);
    assert.equal(queue.privacy.privateContextIncluded,false);assert.ok(!JSON.stringify(queue).includes('Private'));
    const privateQueue=await(await call('/admin/research-queue?includePrivate=true','GET',undefined,true)).json();
    assert.equal(privateQueue.devices[0].privateContext.featureEvidence[0].notes,'Private evidence note');
    const reopened = await openPostgres(process.env.TEST_DATABASE_URL,{schema});
    try { assert.equal((await reopened.prepare('SELECT COUNT(*) AS count FROM _mouselab_migrations').first()).count,4); }
    finally { await reopened.close(); }
  } finally {
    await DB.close();
    const cleanup = new pg.Client({connectionString:process.env.TEST_DATABASE_URL});
    await cleanup.connect();
    try { await cleanup.query(`DROP SCHEMA "${schema}" CASCADE`); }
    finally { await cleanup.end(); }
  }
});

test('PostgreSQL real database: identical concurrent report retries have one creation result', {skip:!process.env.TEST_DATABASE_URL,timeout:30000}, async () => {
  const schema = `mouselab_test_${crypto.randomUUID().replaceAll('-','')}`;
  const DB = await openPostgres(process.env.TEST_DATABASE_URL,{schema,max:8});
  const origin = 'https://mouselab.test';
  let reads = 0, release;
  const gate = new Promise(resolve => {release=resolve;});
  const observed = {...DB,prepare(sql) {
    const wrap = statement => ({...statement,bind(...values) {return wrap(statement.bind(...values));},async first() {
      const row = await statement.first();
      // Both requests must observe the absent UUID before either INSERT batch.
      if (sql.startsWith('SELECT fingerprint,product_name,model,connection,firmware,notes,consent_version FROM reports WHERE id=') && reads<2) {
        reads++; if (reads===2) release(); await gate;
      }
      return row;
    }});
    return wrap(DB.prepare(sql));
  }};
  const input = {schemaVersion:1,consentVersion:'device-report-v1',consent:true,submissionId:crypto.randomUUID(),
    device:{...structuredClone(DEMO_DEVICE),vendorId:4660,productId:5678,productName:'Synthetic retry fixture'},
    context:{model:'Synthetic model',connection:'wired',firmware:'1.0',notes:''}};
  const env = {DB:observed,PUBLIC_ORIGIN:origin,RATE_LIMIT_SALT:'test-only-idempotency-salt'};
  const submit = () => handleApi(new Request(origin+'/api/v1/reports',{method:'POST',
    headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(input)}),env);
  try {
    const responses = await Promise.all([submit(),submit()]);
    const results = await Promise.all(responses.map(async response => ({status:response.status,...await response.json()})));
    assert.equal(reads,2);
    assert.deepEqual(results.map(result=>result.status).sort(),[200,201]);
    assert.deepEqual(results.map(result=>result.duplicate).sort(),[false,true]);
    assert.equal(results[0].fingerprint,results[1].fingerprint);
    assert.equal((await DB.prepare('SELECT COUNT(*) AS count FROM reports').first()).count,1);
    assert.equal((await DB.prepare('SELECT COUNT(*) AS count FROM devices').first()).count,1);
    assert.equal((await DB.prepare('SELECT reports_count FROM devices').first()).reports_count,1);
  } finally {
    await DB.close();
    const cleanup = new pg.Client({connectionString:process.env.TEST_DATABASE_URL});
    await cleanup.connect();
    try {await cleanup.query(`DROP SCHEMA "${schema}" CASCADE`);}
    finally {await cleanup.end();}
  }
});
