import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDatabase} from '../server/sqlite.mjs';

const names=['0000_chubby_loki.sql','0001_support_evidence.sql','0002_compatibility.sql','0003_protocol_captures.sql'];
const children=['reports','review_events','feature_evidence'];
const tables=['devices',...children,'_mouselab_migrations'];
const insert="INSERT INTO devices(fingerprint,vendor_id,product_id,display_name,descriptor_json,first_seen,last_seen) VALUES ('p',?,2,'Fixture','{}','first','last')";
function legacy(vendor=1, orphan) {
  const directory=mkdtempSync(join(tmpdir(),'driverless-sqlite-guard-'));
  const path=join(directory,'fixture.sqlite');
  const db=new DatabaseSync(path);
  try {
    db.exec('PRAGMA foreign_keys=ON; CREATE TABLE _mouselab_migrations(name TEXT PRIMARY KEY,applied_at TEXT NOT NULL)');
    for(const name of names){db.exec(readFileSync(new URL('../drizzle/'+name,import.meta.url),'utf8'));db.prepare('INSERT INTO _mouselab_migrations VALUES (?,?)').run(name,'fixture');}
    db.prepare(insert).run(vendor);
    db.exec("INSERT INTO reports VALUES ('r','p','Product','Model','wired','1','Note','device-report-v1','first'); INSERT INTO review_events VALUES ('v','p','new','analyzing','Evidence','first'); INSERT INTO feature_evidence VALUES ('e','p','fixture','1','dpi','pass','offline-fixture','wired','1',NULL,'Note','first','first','hash')");
    if(orphan){
      // Corrupt only the isolated historical fixture.
      db.exec('PRAGMA foreign_keys=OFF');
      db.exec(`UPDATE ${orphan} SET fingerprint='lost'`);
      db.exec('PRAGMA foreign_keys=ON');
    }
  } finally {db.close();}
  return {path,dispose:()=>rmSync(directory,{recursive:true,force:true})};
}
function snapshot(db) {
  return JSON.stringify({
    rows:Object.fromEntries(tables.map(table=>[table,db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all()])),
    schema:db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all(),
    fks:Object.fromEntries(children.map(table=>[table,db.prepare(`PRAGMA foreign_key_list(${table})`).all()])),
  });
}
const inspect=path=>{const db=new DatabaseSync(path);try{return snapshot(db);}finally{db.close();}};

for(const [kind,ddl] of [
  ['extra column',"ALTER TABLE devices ADD COLUMN private_extension TEXT DEFAULT 'keep me'"],
  ['custom index','CREATE INDEX custom_device_index ON devices(product_id)'],
  ['custom trigger',"CREATE TRIGGER custom_device_trigger AFTER UPDATE ON devices BEGIN SELECT 1; END"],
  ['same-name wrong-column index','DROP INDEX idx_devices_last_seen; CREATE INDEX idx_devices_last_seen ON devices(product_id)'],
  ['same-name unique index','DROP INDEX idx_devices_last_seen; CREATE UNIQUE INDEX idx_devices_last_seen ON devices(last_seen)'],
  ['same-name partial index',"DROP INDEX idx_devices_last_seen; CREATE INDEX idx_devices_last_seen ON devices(last_seen) WHERE status='new'"],
  ['same-name descending index','DROP INDEX idx_devices_last_seen; CREATE INDEX idx_devices_last_seen ON devices(last_seen DESC)'],
  ['same-name collation index','DROP INDEX idx_devices_last_seen; CREATE INDEX idx_devices_last_seen ON devices(last_seen COLLATE NOCASE)'],
  ['same-name expression index','DROP INDEX idx_devices_last_seen; CREATE INDEX idx_devices_last_seen ON devices(lower(last_seen))'],
  ['same-name trigger',"CREATE TRIGGER idx_devices_last_seen AFTER UPDATE ON devices BEGIN SELECT 1; END"],
])test(`B04-012 guardrails: ${kind} is rejected before a destructive rebuild`,()=>{
  const fixture=legacy();
  try {
    const setup=new DatabaseSync(fixture.path);try{setup.exec(ddl);}finally{setup.close();}
    const before=inspect(fixture.path);
    let opened;
    try {assert.throws(()=>{opened=openDatabase(fixture.path);},/0004.*migration_0004_custom_schema/);}
    finally {opened?.close();}
    assert.equal(inspect(fixture.path),before);
  } finally {fixture.dispose();}
});

for(const child of children)test(`B04-012 guardrails: ${child} orphan fails atomically, closes the handle and remains repairable`,t=>{
  const fixture=legacy(1,child);
  const before=inspect(fixture.path);
  const realClose=DatabaseSync.prototype.close;
  let failedHandle,flags;
  t.mock.method(DatabaseSync.prototype,'close',function(){
    failedHandle=this;
    flags={foreign_keys:this.prepare('PRAGMA foreign_keys').get().foreign_keys,defer_foreign_keys:this.prepare('PRAGMA defer_foreign_keys').get().defer_foreign_keys};
    return realClose.call(this);
  });
  try {
    assert.throws(()=>openDatabase(fixture.path),/0004.*migration_0004_foreign_keys/);
    assert.deepEqual(flags,{foreign_keys:1,defer_foreign_keys:0});
    assert.throws(()=>failedHandle.prepare('SELECT 1'),/not open|closed/i);
    t.mock.restoreAll();
    assert.equal(inspect(fixture.path),before);
    const repair=new DatabaseSync(fixture.path);
    try {repair.exec('PRAGMA foreign_keys=ON; BEGIN IMMEDIATE');repair.exec(`UPDATE ${child} SET fingerprint='p'`);repair.exec('COMMIT');}
    finally {repair.close();}
    const upgraded=openDatabase(fixture.path);
    try {
      assert.deepEqual(upgraded.raw.prepare('PRAGMA foreign_key_check').all(),[]);
      for(const table of children)assert.equal(upgraded.raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n,1);
      assert.equal(upgraded.raw.prepare('SELECT COUNT(*) AS n FROM _mouselab_migrations').get().n,5);
      for(const table of children)assert.equal(upgraded.raw.prepare(`PRAGMA foreign_key_list(${table})`).get().table,'devices');
    } finally {upgraded.close();}
  } finally {t.mock.restoreAll();fixture.dispose();}
});

for(const cleanup of ['ROLLBACK','close'])test(`B04-012 guardrails: ${cleanup} cleanup errors preserve the original migration failure`,t=>{
  const fixture=legacy(-1);
  const before=inspect(fixture.path);
  const realExec=DatabaseSync.prototype.exec,realClose=DatabaseSync.prototype.close;
  let failedHandle,closed=false;
  t.mock.method(DatabaseSync.prototype,'exec',function(sql){
    const result=realExec.call(this,sql);
    if(cleanup==='ROLLBACK'&&sql==='ROLLBACK')throw new Error('injected rollback cleanup error');
    return result;
  });
  t.mock.method(DatabaseSync.prototype,'close',function(){
    failedHandle=this;realClose.call(this);closed=true;
    if(cleanup==='close')throw new Error('injected close cleanup error');
  });
  try {
    assert.throws(()=>openDatabase(fixture.path),error=>{
      assert.match(error.message,/0004.*CHECK/);
      assert.match(error.cause?.message??'',/devices_vendor_id_range/);
      return true;
    });
    assert.equal(closed,true);
    assert.throws(()=>failedHandle.prepare('SELECT 1'),/not open|closed/i);
    t.mock.restoreAll();assert.equal(inspect(fixture.path),before);
    const repair=new DatabaseSync(fixture.path);
    try {repair.exec('BEGIN IMMEDIATE; UPDATE devices SET vendor_id=0; COMMIT');}finally{repair.close();}
    const upgraded=openDatabase(fixture.path);
    try {assert.equal(upgraded.raw.prepare('SELECT vendor_id FROM devices').get().vendor_id,0);}finally{upgraded.close();}
  } finally {t.mock.restoreAll();fixture.dispose();}
});
