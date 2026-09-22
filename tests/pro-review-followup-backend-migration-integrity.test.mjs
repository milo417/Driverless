import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDatabase} from '../server/sqlite.mjs';

const names=['0000_chubby_loki.sql','0001_support_evidence.sql','0002_compatibility.sql','0003_protocol_captures.sql'];
const read=name=>readFileSync(new URL('../drizzle/'+name,import.meta.url),'utf8');
const insert="INSERT INTO devices(fingerprint,vendor_id,product_id,display_name,descriptor_json,first_seen,last_seen) VALUES ('missing',0,65535,'Fixture','{}','first','last')";
function legacy(db) {
  db.exec('CREATE TABLE _mouselab_migrations(name TEXT PRIMARY KEY,applied_at TEXT NOT NULL)');
  for(const name of names){db.exec(read(name));db.prepare('INSERT INTO _mouselab_migrations VALUES (?,?)').run(name,'fixture');}
  // Only the fixture setup introduces an orphan under the historical schema.
  db.exec('PRAGMA foreign_keys=OFF');
  db.exec("INSERT INTO reports VALUES ('r','missing','Product','Model','wired','1','Note','device-report-v1','first')");
  db.exec('PRAGMA foreign_keys=ON');
}
const dump=db=>JSON.stringify({schema:db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all(),reports:db.prepare('SELECT * FROM reports').all(),devices:db.prepare('SELECT * FROM devices').all(),ledger:db.prepare('SELECT * FROM _mouselab_migrations ORDER BY name').all()});

test('B04-012: explicit integrity guard refuses an orphan and rollback restores pragma and schema',()=>{
  const db=new DatabaseSync(':memory:');
  try {
    legacy(db);assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,1);
    const before=dump(db);
    db.exec('BEGIN IMMEDIATE');
    assert.throws(()=>db.exec(read('0004_device_id_ranges.sql')),/migration_0004_foreign_keys/);
    db.exec('ROLLBACK');
    assert.equal(dump(db),before);
    assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys,1);
    assert.equal(db.prepare('PRAGMA defer_foreign_keys').get().defer_foreign_keys,0);
  } finally {db.close();}
});

test('B04-012: startup rejects orphaned legacy rows and a repaired fixture can reopen without stale locks',()=>{
  const directory=mkdtempSync(join(tmpdir(),'driverless-orphan-'));
  const path=join(directory,'db.sqlite');let db=new DatabaseSync(path),opened;
  try {
    legacy(db);const before=dump(db);db.close();db=null;
    assert.throws(()=>openDatabase(path),/0004.*migration_0004_foreign_keys/);
    db=new DatabaseSync(path);assert.equal(dump(db),before);
    db.exec('PRAGMA foreign_keys=ON');db.exec(insert);db.close();db=null;
    opened=openDatabase(path);
    assert.deepEqual(opened.raw.prepare('PRAGMA foreign_key_check').all(),[]);
    assert.equal(opened.raw.prepare('SELECT COUNT(*) AS n FROM reports').get().n,1);
    assert.equal(opened.raw.prepare('SELECT COUNT(*) AS n FROM _mouselab_migrations').get().n,5);
    opened.close();opened=null;
  } finally {opened?.close();db?.close();rmSync(directory,{recursive:true,force:true});}
});
