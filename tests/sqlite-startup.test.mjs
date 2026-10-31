import assert from 'node:assert/strict';
import test from 'node:test';
import {cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';

const root=resolve(import.meta.dirname,'..');
function fixture() {
  const dir=mkdtempSync(join(tmpdir(),'driverless-sqlite-startup-'));
  mkdirSync(join(dir,'server'));
  cpSync(join(root,'server/sqlite.mjs'),join(dir,'server/sqlite.mjs'));
  cpSync(join(root,'server/migrations'),join(dir,'server/migrations'),{recursive:true,dereference:true});
  cpSync(join(root,'drizzle'),join(dir,'drizzle'),{recursive:true,dereference:true});
  return {dir, database:join(dir,'test.sqlite'), source:pathToFileURL(join(dir,'server/sqlite.mjs')).href};
}
function seed(f, names) {
  const db=new DatabaseSync(f.database);
  try {
    db.exec('CREATE TABLE _mouselab_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
    for(const name of names) {
      db.exec(readFileSync(join(f.dir,'drizzle',name),'utf8'));
      db.prepare('INSERT INTO _mouselab_migrations VALUES (?,?)').run(name,'preserved timestamp');
    }
    if(names.length)db.exec("INSERT INTO rate_limits VALUES ('preserved-user-row',7,12345)");
  } finally { db.close(); }
}
function start(f, hook) {
  const startup=`import {openDatabase} from ${JSON.stringify(f.source)};const db=openDatabase(${JSON.stringify(f.database)});console.log('ready');db.close();`;
  const args=['--input-type=module','-e',startup];
  if(hook) {
    const preload=join(f.dir,'race-hook.mjs');
    // Delay only the first lock acquisition. A real second process migrates
    // after the first process has observed a missing marker, before its lock.
    writeFileSync(preload,`import {DatabaseSync} from 'node:sqlite';import {spawnSync} from 'node:child_process';const exec=DatabaseSync.prototype.exec;let fired=false;DatabaseSync.prototype.exec=function(sql){if(sql==='BEGIN IMMEDIATE'&&!fired){fired=true;const peer=spawnSync(process.execPath,${JSON.stringify(args)},{encoding:'utf8',timeout:10000});if(peer.status!==0)throw Error(peer.error?.message||peer.stderr);process.stdout.write('peer-ready\\n');}return exec.call(this,sql);};`);
    args.unshift('--import',preload);
  }
  return spawnSync(process.execPath,args,{encoding:'utf8',timeout:15000});
}
function succeeds(result) { assert.equal(result.status,0,result.error?.message||result.stderr); }

for(const mode of ['fresh','partially migrated','legacy catalog fallback']) {
  test(`SQLite concurrent startup succeeds for ${mode} databases`,{timeout:20000},()=>{
    const f=fixture();
    try {
      const names=readdirSync(join(f.dir,'drizzle')).filter(name=>name.endsWith('.sql')).sort();
      const seeded=mode==='fresh'?[]:mode==='partially migrated'?[names[0]]:names.filter(name=>name!=='0002_compatibility.sql');
      seed(f,seeded);
      if(mode==='legacy catalog fallback')rmSync(join(f.dir,'drizzle/0002_compatibility.sql'));
      const result=start(f,true);succeeds(result);assert.match(result.stdout,/peer-ready/);
      const db=new DatabaseSync(f.database);
      try {
        const markers=db.prepare('SELECT * FROM _mouselab_migrations ORDER BY name').all();
        assert.deepEqual(markers.map(row=>row.name),names);
        for(const name of seeded)assert.equal(markers.find(row=>row.name===name).applied_at,'preserved timestamp');
        if(seeded.length)assert.equal(db.prepare("SELECT count FROM rate_limits WHERE key='preserved-user-row'").get().count,7);
        succeeds(start(f,false));
        assert.deepEqual(db.prepare('SELECT * FROM _mouselab_migrations ORDER BY name').all(),markers);
        assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
      } finally { db.close(); }
    } finally { rmSync(f.dir,{recursive:true,force:true}); }
  });
}

test('SQLite failed migration rolls back its schema and data without changing prior migrations',{timeout:20000},()=>{
  const f=fixture();
  try {
    succeeds(start(f,false));
    const db=new DatabaseSync(f.database);
    try {
      const markers=db.prepare('SELECT * FROM _mouselab_migrations ORDER BY name').all();
      db.exec("INSERT INTO rate_limits VALUES ('preserved-user-row',7,12345)");
      writeFileSync(join(f.dir,'drizzle/0099_broken.sql'),"CREATE TABLE must_rollback (id INTEGER); INSERT INTO rate_limits VALUES ('must-rollback',1,1); SELECT * FROM missing_migration_table;");
      const result=start(f,false);assert.notEqual(result.status,0);assert.match(result.stderr,/missing_migration_table/);
      assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name='must_rollback'").get(),undefined);
      assert.equal(db.prepare("SELECT key FROM rate_limits WHERE key='must-rollback'").get(),undefined);
      assert.equal(db.prepare("SELECT count FROM rate_limits WHERE key='preserved-user-row'").get().count,7);
      assert.deepEqual(db.prepare('SELECT * FROM _mouselab_migrations ORDER BY name').all(),markers);
      rmSync(join(f.dir,'drizzle/0099_broken.sql'));succeeds(start(f,false));
    } finally { db.close(); }
  } finally { rmSync(f.dir,{recursive:true,force:true}); }
});

test('SQLite failed initialization closes its handle and preserves the SQL error even if close throws',()=>{
  const f=fixture();
  try {
    const seed=new DatabaseSync(f.database);
    try { seed.exec('CREATE TABLE _mouselab_migrations (name TEXT PRIMARY KEY)'); }
    finally { seed.close(); }
    const script=`import {DatabaseSync} from 'node:sqlite';import {openDatabase} from ${JSON.stringify(f.source)};
      const original=DatabaseSync.prototype.close;let closes=0,closed=false;
      DatabaseSync.prototype.close=function(){closes++;original.call(this);closed=!this.isOpen;throw new Error('synthetic close failure');};
      let message;try{openDatabase(${JSON.stringify(f.database)});}catch(error){message=error.message;}
      console.log(JSON.stringify({message,closes,closed}));`;
    const result=spawnSync(process.execPath,['--input-type=module','-e',script],{encoding:'utf8',timeout:10000});
    succeeds(result);
    const observed=JSON.parse(result.stdout.trim());
    assert.match(observed.message,/applied_at/);
    assert.doesNotMatch(observed.message,/synthetic close failure/);
    assert.equal(observed.closes,1);
    assert.equal(observed.closed,true);
  } finally { rmSync(f.dir,{recursive:true,force:true}); }
});

test('SQLite successful initialization transfers the open handle to the caller',()=>{
  const f=fixture();
  try {
    const script=`import {DatabaseSync} from 'node:sqlite';import {openDatabase} from ${JSON.stringify(f.source)};
      const original=DatabaseSync.prototype.close;let closes=0;
      DatabaseSync.prototype.close=function(){closes++;return original.call(this);};
      const db=openDatabase(${JSON.stringify(f.database)});
      const before={closes,isOpen:db.raw.isOpen};db.close();
      console.log(JSON.stringify({before,after:{closes,isOpen:db.raw.isOpen}}));`;
    const result=spawnSync(process.execPath,['--input-type=module','-e',script],{encoding:'utf8',timeout:10000});
    succeeds(result);
    assert.deepEqual(JSON.parse(result.stdout.trim()),{before:{closes:0,isOpen:true},after:{closes:1,isOpen:false}});
  } finally { rmSync(f.dir,{recursive:true,force:true}); }
});
