import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDatabase} from '../server/sqlite.mjs';
import {handleApi} from '../server/api.mjs';

const migrations=['0000_chubby_loki.sql','0001_support_evidence.sql','0002_compatibility.sql','0003_protocol_captures.sql'];
const fingerprint='a'.repeat(64);
const deviceSql="INSERT INTO devices (fingerprint,vendor_id,product_id,display_name,descriptor_json,first_seen,last_seen) VALUES (?,?,?,'Fixture','{}','2026-01-01','2026-01-02')";
function legacy(vendor=1,product=2){
 const directory=mkdtempSync(join(tmpdir(),'driverless-range-'));const path=join(directory,'fixture.sqlite');const db=new DatabaseSync(path);
 db.exec('PRAGMA foreign_keys=ON; CREATE TABLE _mouselab_migrations(name TEXT PRIMARY KEY,applied_at TEXT NOT NULL)');
 for(const name of migrations){db.exec(readFileSync(new URL('../drizzle/'+name,import.meta.url),'utf8'));db.prepare('INSERT INTO _mouselab_migrations VALUES (?,?)').run(name,'fixture');}
 db.prepare(deviceSql).run(fingerprint,vendor,product);
 db.exec(`INSERT INTO reports VALUES ('report','${fingerprint}','Product','Model','wired','1.0','Note','device-report-v1','2026-01-01'); INSERT INTO review_events VALUES ('review','${fingerprint}','new','analyzing','Evidence','2026-01-01'); INSERT INTO feature_evidence VALUES ('evidence','${fingerprint}','fixture','1','dpi','pass','offline-fixture','wired','1',NULL,'Note','2026-01-01','2026-01-01','hash')`);
 return {db,path,cleanup(){try{db.close();}catch{}rmSync(directory,{recursive:true,force:true});}};
}
const rows=db=>Object.fromEntries(['devices','reports','review_events','feature_evidence','_mouselab_migrations'].map(table=>[table,db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all().map(r=>({...r}))]));
const schema=db=>db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all().map(r=>({...r}));

test('B04-012: fresh SQLite enforces direct insert and update USB ranges',()=>{
 const db=openDatabase();try {
  for(const [vid,pid] of [[0,0],[65535,65535],[0,65535],[65535,0]])db.raw.prepare(deviceSql).run(`${vid}:${pid}`,vid,pid);
  for(const [vid,pid] of [[-1,0],[65536,0],[0,-1],[0,65536]]){
   assert.throws(()=>db.raw.prepare(deviceSql).run(`${vid}:${pid}`,vid,pid),/CHECK/);
   assert.throws(()=>db.raw.prepare('UPDATE devices SET vendor_id=?,product_id=? WHERE fingerprint=?').run(vid,pid,'0:0'),/CHECK/);
  }
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS n FROM devices').get().n,4);
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS n FROM _mouselab_migrations').get().n,5);
 }finally{db.close();}
});

test('B04-012: valid legacy rows, defaults, indexes and child references survive migration and reopen',()=>{
 const fixture=legacy(0,65535);let upgraded;
 try {
  const original=rows(fixture.db),columns=fixture.db.prepare('PRAGMA table_info(devices)').all(),indexes=fixture.db.prepare("SELECT name,sql FROM sqlite_master WHERE type='index' AND sql IS NOT NULL ORDER BY name").all();
  fixture.db.close();upgraded=openDatabase(fixture.path);
  const after=rows(upgraded.raw);for(const table of ['devices','reports','review_events','feature_evidence'])assert.deepEqual(after[table],original[table]);
  assert.deepEqual(upgraded.raw.prepare('PRAGMA table_info(devices)').all(),columns);
  assert.deepEqual(upgraded.raw.prepare("SELECT name,sql FROM sqlite_master WHERE type='index' AND sql IS NOT NULL ORDER BY name").all(),indexes);
  assert.deepEqual(upgraded.raw.prepare('PRAGMA foreign_key_check').all(),[]);
  for(const table of ['reports','review_events','feature_evidence'])assert.equal(upgraded.raw.prepare(`PRAGMA foreign_key_list(${table})`).get().table,'devices');
  assert.throws(()=>upgraded.raw.prepare('DELETE FROM devices WHERE fingerprint=?').run(fingerprint),/FOREIGN KEY/);
  const migrated=rows(upgraded.raw);assert.equal(migrated._mouselab_migrations.length,5);
  upgraded.close();upgraded=openDatabase(fixture.path);assert.deepEqual(rows(upgraded.raw),migrated);
  assert.equal(upgraded.raw.prepare('PRAGMA foreign_keys').get().foreign_keys,1);
  assert.equal(upgraded.raw.prepare('PRAGMA defer_foreign_keys').get().defer_foreign_keys,0);
 }finally{upgraded?.close();fixture.cleanup();}
});

test('B04-012: invalid legacy values fail atomically without deleting, normalizing or recording migration',()=>{
 for(const [vid,pid] of [[-1,2],[65536,2],[1,-1],[1,65536]]){
  const fixture=legacy(vid,pid);try {
   const original=rows(fixture.db),ddl=schema(fixture.db);fixture.db.close();
   for(let attempt=0;attempt<2;attempt++){
    assert.throws(()=>openDatabase(fixture.path),/0004.*CHECK|CHECK.*0004/);
    const inspect=new DatabaseSync(fixture.path);try{assert.deepEqual(rows(inspect),original);assert.deepEqual(schema(inspect),ddl);inspect.exec('BEGIN IMMEDIATE; ROLLBACK');}finally{inspect.close();}
   }
  }finally{fixture.cleanup();}
 }
});

test('B04-012: migrated SQLite keeps legal API reports and rejects invalid API IDs',async()=>{
 const DB=openDatabase();try {
  const origin='https://example.test';
  for(const [vid,pid,status] of [[0,65535,201],[65535,0,201],[-1,1,400],[1,65536,400]]){
   const body={schemaVersion:1,consentVersion:'device-report-v1',consent:true,submissionId:crypto.randomUUID(),device:{vendorId:vid,productId:pid,productName:'Fixture',collections:[{path:'0',usagePage:65535,usage:1,input:[],output:[],feature:[]}]},context:{model:'',connection:'wired',firmware:'',notes:''}};
   const response=await handleApi(new Request(origin+'/api/v1/reports',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)}),{DB,PUBLIC_ORIGIN:origin});assert.equal(response.status,status);
  }
 }finally{DB.close();}
});
