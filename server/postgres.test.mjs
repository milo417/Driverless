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
    const reopened = await openPostgres(process.env.TEST_DATABASE_URL,{schema});
    try { assert.equal((await reopened.prepare('SELECT COUNT(*) AS count FROM _mouselab_migrations').first()).count,2); }
    finally { await reopened.close(); }
  } finally {
    await DB.close();
    const cleanup = new pg.Client({connectionString:process.env.TEST_DATABASE_URL});
    await cleanup.connect();
    try { await cleanup.query(`DROP SCHEMA "${schema}" CASCADE`); }
    finally { await cleanup.end(); }
  }
});
