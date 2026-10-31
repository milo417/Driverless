import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from './sqlite.mjs';
import { handleApi } from './api.mjs';
import { canonicalDevice,sha256,DEMO_DEVICE } from '../shared/device-schema.mjs';

const ADMIN_TOKEN='test-only-admin-credential-000000000000000000000';
const origin='https://mouselab.test';
test('concurrent conflicting IDs do not create orphan devices',async()=>{const {DB,call}=setup();try{const a=report();const b=structuredClone(a);b.device.productId=99;const responses=await Promise.all([call('/reports','POST',a),call('/reports','POST',b)]);assert.deepEqual(responses.map(r=>r.status).sort(),[201,409]);const data=await(await call('/devices')).json();assert.equal(data.stats.devices,1);assert.equal(data.stats.reports,1);}finally{DB.close();}});
function report(){return {schemaVersion:1,consentVersion:'device-report-v1',consent:true,submissionId:crypto.randomUUID(),device:{...structuredClone(DEMO_DEVICE),vendorId:4660,productId:5678,productName:'Test mouse'},context:{model:'Test model',connection:'receiver',firmware:'1.0',notes:'No identifying information'}};}
function setup(){const DB=openDatabase();const env={DB,ADMIN_TOKEN,RATE_LIMIT_SALT:'test-rate-salt',PUBLIC_ORIGIN:origin};const call=(path,method='GET',body,admin=false,headers={})=>handleApi(new Request(origin+'/api/v1'+path,{method,headers:{'Content-Type':'application/json','Origin':origin,...(admin?{Authorization:`Bearer ${ADMIN_TOKEN}`} : {}),...headers},...(body?{body:JSON.stringify(body)}:{})}),env);return {DB,env,call};}
test('report persists, same request is idempotent, matching structures merge',async()=>{const {DB,call}=setup();try{const r=report();assert.equal((await call('/reports','POST',r)).status,201);assert.equal((await call('/reports','POST',r)).status,200);const next={...r,submissionId:crypto.randomUUID()};assert.equal((await call('/reports','POST',next)).status,201);const data=await(await call('/devices')).json();assert.equal(data.stats.devices,1);assert.equal(data.stats.reports,2);assert.equal(data.devices[0].reports_count,2);assert.equal(data.devices[0].display_name,'USB 1234:162E');assert.equal(data.devices[0].status,'new');}finally{DB.close();}});
test('public listing excludes private report content and descriptors',async()=>{const {DB,call}=setup();try{await call('/reports','POST',report());const data=await(await call('/devices')).text();assert.ok(!data.includes('Test model'));assert.ok(!data.includes('No identifying'));assert.ok(!data.includes('descriptor_json'));assert.ok(!data.includes('evidence'));}finally{DB.close();}});
test('consent, schema version, unexpected keys, and demo data rejected',async()=>{const {DB,call}=setup();try{for(const mutate of [r=>({...r,consent:false}),r=>({...r,schemaVersion:2}),r=>({...r,serialNumber:'SECRET'}),r=>({...r,device:{...r.device,serialNumber:'SECRET'}}),r=>({...r,device:DEMO_DEVICE})]){assert.equal((await call('/reports','POST',mutate(report()))).status,400);}assert.equal((await(await call('/devices')).json()).stats.reports,0);}finally{DB.close();}});
test('negative IDs, excessive collections and oversized bodies rejected',async()=>{const {DB,call}=setup();try{const r=report();r.device.vendorId=-1;assert.equal((await call('/reports','POST',r)).status,400);const large=report();large.device.collections=Array.from({length:65},()=>large.device.collections[0]);assert.equal((await call('/reports','POST',large)).status,400);assert.equal((await call('/reports','POST',{...report(),extra:'x'.repeat(65537)})).status,413);}finally{DB.close();}});
test('cross-origin and absent-origin writes rejected',async()=>{const {DB,call,env}=setup();try{assert.equal((await call('/reports','POST',report(),false,{Origin:'https://attacker.test'})).status,403);assert.equal((await handleApi(new Request(origin+'/api/v1/reports',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(report())}),env)).status,403);}finally{DB.close();}});
test('admin endpoints require secret, including GET export',async()=>{const {DB,call}=setup();try{assert.equal((await call('/admin/devices')).status,401);assert.equal((await call('/admin/export')).status,401);assert.equal((await call('/admin/devices','GET',undefined,true)).status,200);assert.equal((await call('/admin/devices','GET',undefined,false,{Authorization:'Bearer wrong'})).status,401);}finally{DB.close();}});
test('review enforces evidence and optimistic concurrency, records history',async()=>{const {DB,call}=setup();try{const result=await(await call('/reports','POST',report())).json();const path='/admin/devices/'+result.fingerprint;const patch={version:0,status:'validated',displayName:'Reviewed device',protocol:'',testedFirmware:'',testedConnection:'unknown',evidence:''};assert.equal((await call(path,'PATCH',patch,true)).status,400);const valid={...patch,status:'analyzing',evidence:'Waiting for protocol references'};assert.equal((await call(path,'PATCH',valid,true)).status,200);assert.equal((await call(path,'PATCH',valid,true)).status,409);const detail=await(await call(path,'GET',undefined,true)).json();assert.equal(detail.history.length,1);assert.equal(detail.device.version,1);assert.equal(detail.reports.length,1);const verified={...valid,version:1,status:'validated',protocol:'Test protocol',testedFirmware:'1.0',testedConnection:'wired',evidence:'Unit-test evidence fixture only, no real hardware compatibility is claimed.'};assert.equal((await call(path,'PATCH',verified,true)).status,200);assert.equal((await(await call('/devices')).json()).hardwareControlAvailable,false);}finally{DB.close();}});
test('fingerprints ignore human labels, but distinguish descriptor formats',async()=>{const a=report().device;const b={...a,productName:'Other human label'};assert.equal(await sha256(canonicalDevice(a)),await sha256(canonicalDevice(b)));const c=structuredClone(a);c.collections[0].feature[0].items[0].count=32;assert.notEqual(await sha256(canonicalDevice(a)),await sha256(canonicalDevice(c)));});
test('IP is not stored in business rows; limiter stores rotating digests',async()=>{const {DB,call}=setup();try{await call('/reports','POST',report(),false,{'cf-connecting-ip':'203.0.113.55'});const limits=await DB.prepare('SELECT * FROM rate_limits').all();assert.equal(limits.results[0].key.length,64);assert.ok(!JSON.stringify(limits).includes('203.0.113.55'));const raw=await DB.prepare('SELECT * FROM reports').all();assert.ok(!JSON.stringify(raw).includes('203.0.113.55'));}finally{DB.close();}});
test('report limit persists in database',async()=>{const {DB,call}=setup();try{for(let i=0;i<20;i++)assert.equal((await call('/reports','POST',report())).status,201);assert.equal((await call('/reports','POST',report())).status,429);}finally{DB.close();}});
test('reusing an id for a different fingerprint conflicts',async()=>{const {DB,call}=setup();try{const r=report();await call('/reports','POST',r);r.device.productId=99;assert.equal((await call('/reports','POST',r)).status,409);assert.equal((await(await call('/devices')).json()).stats.devices,1);}finally{DB.close();}});
test('data survives close and reopening with migrations applied once',async()=>{const directory=mkdtempSync(join(tmpdir(),'mouselab-test-'));const path=join(directory,'test.sqlite');let DB=openDatabase(path);try{const req=new Request(origin+'/api/v1/reports',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin},body:JSON.stringify(report())});assert.equal((await handleApi(req,{DB,ADMIN_TOKEN,PUBLIC_ORIGIN:origin})).status,201);const migrations=(await DB.prepare('SELECT COUNT(*) AS count FROM _mouselab_migrations').first()).count;DB.close();DB=openDatabase(path);assert.equal((await DB.prepare('SELECT COUNT(*) AS count FROM reports').first()).count,1);assert.equal((await DB.prepare('SELECT COUNT(*) AS count FROM _mouselab_migrations').first()).count,migrations);}finally{DB.close();rmSync(directory,{recursive:true,force:true});}});

test('concurrent identical report retries return one created result and one duplicate',async()=>{
  const {DB,env,call}=setup();
  // Hold both completed initial reads before either request can begin its batch.
  // This deterministically exercises the check/insert race using real SQLite.
  let reads=0,release;
  const gate=new Promise(resolve=>{release=resolve;});
  env.DB={...DB,prepare(sql){
    const wrap=statement=>({...statement,bind(...values){return wrap(statement.bind(...values));},async first(){
      const row=await statement.first();
      if(sql.startsWith('SELECT fingerprint,product_name,model,connection,firmware,notes,consent_version FROM reports WHERE id=')&&reads<2){
        reads++;if(reads===2)release();await gate;
      }
      return row;
    }});
    return wrap(DB.prepare(sql));
  }};
  try{
    const input=report();
    const responses=await Promise.all([call('/reports','POST',input),call('/reports','POST',structuredClone(input))]);
    const results=await Promise.all(responses.map(async response=>({status:response.status,...await response.json()})));
    assert.deepEqual(results.map(result=>result.status).sort(),[200,201]);
    assert.deepEqual(results.map(result=>result.duplicate).sort(),[false,true]);
    assert.equal(results[0].fingerprint,results[1].fingerprint);
    assert.equal((await DB.prepare('SELECT COUNT(*) AS count FROM reports').first()).count,1);
    assert.equal((await DB.prepare('SELECT reports_count FROM devices').first()).reports_count,1);
  }finally{DB.close();}
});
