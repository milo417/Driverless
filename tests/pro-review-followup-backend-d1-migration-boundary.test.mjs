import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Miniflare} from 'miniflare';

const legacyNames=['0000_chubby_loki.sql','0001_support_evidence.sql','0002_compatibility.sql','0003_protocol_captures.sql'];
const migrationName='0004_device_id_ranges.sql';
const statements=name=>readFileSync(new URL('../drizzle/'+name,import.meta.url),'utf8').replace(/^--.*$/gm,'').split(';').map(s=>s.trim()).filter(Boolean);
const insertDevice="INSERT INTO devices(fingerprint,vendor_id,product_id,display_name,descriptor_json,first_seen,last_seen) VALUES (?,?,?,'Fixture','{}','first','last')";

async function fixture() {
  const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("local test only")}}',compatibilityDate:'2026-05-22',host:'127.0.0.1',port:0,d1Databases:{DB:crypto.randomUUID()},d1Persist:false,cf:false});
  try {
    const db=await mf.getD1Database('DB');
    await db.prepare('CREATE TABLE _mouselab_migrations(name TEXT PRIMARY KEY,applied_at TEXT NOT NULL)').run();
    for(const name of legacyNames)await apply(db,name);
    return {db,close:()=>mf.dispose()};
  } catch(error) {await mf.dispose();throw error;}
}
async function apply(db,name=migrationName) {
  if(await db.prepare('SELECT name FROM _mouselab_migrations WHERE name=?').bind(name).first())return;
  await db.batch([...statements(name).map(sql=>db.prepare(sql)),db.prepare('INSERT INTO _mouselab_migrations VALUES (?,?)').bind(name,'fixture')]);
}
async function dump(db) {
  const data={};
  for(const table of ['devices','reports','review_events','feature_evidence','_mouselab_migrations'])data[table]=(await db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all()).results;
  data.schema=(await db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all()).results;
  return data;
}
async function childRows(db) {
  await db.batch([
    db.prepare("INSERT INTO reports VALUES ('r','a','Product','Model','wired','1','Note','device-report-v1','first')"),
    db.prepare("INSERT INTO review_events VALUES ('v','a','new','analyzing','Evidence','first')"),
    db.prepare("INSERT INTO feature_evidence VALUES ('e','a','fixture','1','dpi','pass','offline-fixture','wired','1',NULL,'Note','first','first','hash')"),
  ]);
}

test('B04-012 D1 local batch: populated migration preserves children and rejects direct invalid IDs',{timeout:45000},async()=>{
  const {db,close}=await fixture();
  try {
    await db.prepare(insertDevice).bind('a',0,65535).run();await childRows(db);
    const before=await dump(db);
    await apply(db);
    const after=await dump(db);
    for(const table of ['devices','reports','review_events','feature_evidence'])assert.deepEqual(after[table],before[table]);
    assert.equal(after._mouselab_migrations.length,5);
    for(const table of ['reports','review_events','feature_evidence'])assert.equal((await db.prepare(`PRAGMA foreign_key_list(${table})`).first()).table,'devices');
    assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results,[]);
    assert.equal((await db.prepare('PRAGMA foreign_keys').first()).foreign_keys,1);
    assert.equal((await db.prepare('PRAGMA defer_foreign_keys').first()).defer_foreign_keys,0);
    assert.ok(after.schema.some(row=>row.name==='idx_devices_last_seen'));
    assert.ok(!after.schema.some(row=>row.name.startsWith('__new_')||row.name==='__device_id_fk_guard'));
    for(const [vid,pid] of [[-1,0],[65536,0],[0,-1],[0,65536]]){
      await assert.rejects(db.prepare(insertDevice).bind('bad',vid,pid).run(),/CHECK/);
      await assert.rejects(db.prepare("UPDATE devices SET vendor_id=?,product_id=? WHERE fingerprint='a'").bind(vid,pid).run(),/CHECK/);
    }
    await assert.rejects(db.prepare("DELETE FROM devices WHERE fingerprint='a'").run(),/FOREIGN KEY/);
    await apply(db);assert.deepEqual(await dump(db),after);
  } finally {await close();}
});

test('B04-012 D1 local batch: invalid legacy IDs roll back DDL, rows and migration ledger',{timeout:45000},async()=>{
  const {db,close}=await fixture();
  try {
    await db.prepare(insertDevice).bind('a',65536,2).run();await childRows(db);
    const before=await dump(db);
    for(let retry=0;retry<2;retry++){
      await assert.rejects(apply(db),/CHECK/);assert.deepEqual(await dump(db),before);
    }
    await db.prepare("UPDATE devices SET vendor_id=65535 WHERE fingerprint='a'").run();
    await apply(db);assert.equal((await dump(db))._mouselab_migrations.length,5);
  } finally {await close();}
});

test('B04-012 D1 local batch: empty database gains live range checks',{timeout:45000},async()=>{
  const {db,close}=await fixture();
  try {
    await apply(db);
    for(const [vid,pid] of [[0,0],[65535,65535]])await db.prepare(insertDevice).bind(`${vid}:${pid}`,vid,pid).run();
    await assert.rejects(db.prepare(insertDevice).bind('bad',-1,0).run(),/CHECK/);
    const ddl=await db.prepare("SELECT sql FROM sqlite_master WHERE name='devices'").first();
    assert.match(ddl.sql,/devices_vendor_id_range/);assert.match(ddl.sql,/devices_product_id_range/);
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM devices').first()).n,2);
  } finally {await close();}
});
