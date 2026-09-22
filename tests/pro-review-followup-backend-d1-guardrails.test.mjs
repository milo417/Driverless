import test, {before,after} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,copyFileSync,cpSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Miniflare} from 'miniflare';

const names=['0000_chubby_loki.sql','0001_support_evidence.sql','0002_compatibility.sql','0003_protocol_captures.sql'];
const migration='0004_device_id_ranges.sql';
const children=['reports','review_events','feature_evidence'];
const root=mkdtempSync(join(tmpdir(),'driverless-d1-cli-guard-'));
const migrations=join(root,'migrations'),config=join(root,'wrangler.json'),baseState=join(root,'base');
const id=crypto.randomUUID();let databaseFile,sequence=0;
const wrangler=fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js',import.meta.url));
const insert="INSERT INTO devices(fingerprint,vendor_id,product_id,display_name,descriptor_json,first_seen,last_seen) VALUES (?,?,?,'Fixture','{}','first','last')";
const env={PATH:process.env.PATH||'/usr/local/bin:/usr/bin:/bin',HOME:root,TMPDIR:tmpdir(),CI:'1',WRANGLER_SEND_METRICS:'false',NO_COLOR:'1'};

function cli(label,state) {
  const argv=[wrangler,'d1','migrations','apply','DB','--local','--config',config,'--persist-to',state];
  const result=spawnSync('/usr/local/bin/node',argv,{cwd:root,env,input:'y\n',encoding:'utf8',timeout:45000,maxBuffer:2*1024*1024});
  console.log(JSON.stringify({label,argv:['/usr/local/bin/node',...argv],cwd:root,timeoutSeconds:45,exitCode:result.status,signal:result.signal,error:result.error?.message,stdout:result.stdout,stderr:result.stderr}));
  assert.equal(result.error,undefined);assert.equal(result.signal,null);
  return result;
}
const withFile=(state,fn)=>{const db=new DatabaseSync(join(state,databaseFile));try{return fn(db);}finally{db.close();}};
function dump(state) {
  return withFile(state,db=>({
    data:Object.fromEntries(['devices',...children,'d1_migrations'].map(table=>[table,db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all().map(r=>({...r}))])),
    schema:db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all().map(r=>({...r})),
    fks:Object.fromEntries(children.map(table=>[table,db.prepare(`PRAGMA foreign_key_list(${table})`).all().map(r=>({...r}))])),
  }));
}
function fixture(vendor,orphan) {
  const state=join(root,`case-${sequence++}`);cpSync(baseState,state,{recursive:true});
  if(vendor!==undefined)withFile(state,db=>{
    db.exec('PRAGMA foreign_keys=ON');db.prepare(insert).run('p',vendor,2);
    db.exec("INSERT INTO reports VALUES ('r','p','Product','Model','wired','1','Note','device-report-v1','first'); INSERT INTO review_events VALUES ('v','p','new','analyzing','Evidence','first'); INSERT INTO feature_evidence VALUES ('e','p','fixture','1','dpi','pass','offline-fixture','wired','1',NULL,'Note','first','first','hash')");
    // Build corruption offline, with no Miniflare process using this fixture.
    if(orphan){db.exec('PRAGMA foreign_keys=OFF');db.exec(`UPDATE ${orphan} SET fingerprint='lost'`);db.exec('PRAGMA foreign_keys=ON');}
  });
  return state;
}
async function localApi(state,fn) {
  const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("local fixture")}}',compatibilityDate:'2026-05-22',host:'127.0.0.1',port:0,cf:false,d1Databases:{DB:id},d1Persist:join(state,'v3','d1')});
  try {const db=await mf.getD1Database('DB');assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM d1_migrations').first()).n,5);await fn(db);}finally{await mf.dispose();}
}
before(()=>{
  mkdirSync(migrations);
  for(const name of names)copyFileSync(new URL('../drizzle/'+name,import.meta.url),join(migrations,name));
  writeFileSync(config,JSON.stringify({name:'driverless-d1-guard',compatibility_date:'2026-05-22',d1_databases:[{binding:'DB',database_name:'guardrails-test',database_id:id,migrations_dir:migrations}]}));
  assert.equal(cli('legacy-four-migrations',baseState).status,0);
  const files=readdirSync(baseState,{recursive:true}).filter(name=>name.endsWith('.sqlite')).filter(name=>{
    const db=new DatabaseSync(join(baseState,name),{readOnly:true});
    try{return !!db.prepare("SELECT name FROM sqlite_master WHERE name='d1_migrations'").get();}
    finally{db.close();}
  });
  assert.equal(files.length,1);databaseFile=files[0];
  copyFileSync(new URL('../drizzle/'+migration,import.meta.url),join(migrations,migration));
  assert.equal(readFileSync(join(migrations,migration),'utf8'),readFileSync(new URL('../drizzle/'+migration,import.meta.url),'utf8'));
},{timeout:60000});
after(()=>rmSync(root,{recursive:true,force:true}));

test('B04-012 Wrangler local migrations: valid children, indexes, FK targets and ledger survive',{timeout:90000},async()=>{
  const state=fixture(65535),before=dump(state);
  assert.equal(cli('valid-upgrade',state).status,0);
  const after=dump(state);
  for(const table of ['devices',...children])assert.deepEqual(after.data[table],before.data[table]);
  assert.deepEqual(after.fks,before.fks);
  assert.deepEqual(after.schema.filter(row=>row.type==='index'),before.schema.filter(row=>row.type==='index'));
  assert.equal(after.data.d1_migrations.length,5);
  assert.deepEqual(after.data.d1_migrations.slice(0,4),before.data.d1_migrations);
  assert.ok(!after.schema.some(row=>row.name.startsWith('__new_')||row.name.startsWith('__device_id_')));
  assert.equal(cli('valid-repeated-startup',state).status,0);assert.deepEqual(dump(state),after);
  await localApi(state,async db=>{
    assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results,[]);
    assert.equal((await db.prepare('PRAGMA foreign_keys').first()).foreign_keys,1);
    assert.equal((await db.prepare('PRAGMA defer_foreign_keys').first()).defer_foreign_keys,0);
    for(const table of children)assert.equal((await db.prepare(`PRAGMA foreign_key_list(${table})`).first()).table,'devices');
    for(const [vid,pid] of [[0,0],[65535,65535],[0,65535],[65535,0]])await db.prepare(insert).bind(`${vid}:${pid}`,vid,pid).run();
    for(const [vid,pid] of [[-1,0],[65536,0],[0,-1],[0,65536]]){
      await assert.rejects(db.prepare(insert).bind('bad',vid,pid).run(),/CHECK/);
      await assert.rejects(db.prepare("UPDATE devices SET vendor_id=?,product_id=? WHERE fingerprint='p'").bind(vid,pid).run(),/CHECK/);
    }
    await assert.rejects(db.prepare("DELETE FROM devices WHERE fingerprint='p'").run(),/FOREIGN KEY/);
  });
});

test('B04-012 Wrangler local migrations: empty database receives physical checks',{timeout:60000},()=>{
  const state=fixture();assert.equal(cli('empty-upgrade',state).status,0);
  const stateAfter=dump(state);assert.equal(stateAfter.data.d1_migrations.length,5);
  const ddl=stateAfter.schema.find(row=>row.name==='devices').sql;
  assert.match(ddl,/devices_vendor_id_range/);assert.match(ddl,/devices_product_id_range/);
});

test('B04-012 Wrangler local migrations: invalid legacy value fails with atomic rollback',{timeout:90000},()=>{
  const state=fixture(-1),before=dump(state),failed=cli('invalid-upgrade',state);
  assert.equal(failed.status,1);assert.match(failed.stdout+failed.stderr,/devices_vendor_id_range/);
  assert.deepEqual(dump(state),before);
  withFile(state,db=>db.exec('BEGIN IMMEDIATE; UPDATE devices SET vendor_id=0; COMMIT'));
  assert.equal(cli('repaired-invalid-upgrade',state).status,0);
  const upgraded=dump(state);assert.equal(upgraded.data.devices[0].vendor_id,0);assert.equal(upgraded.data.d1_migrations.length,5);
});

for(const child of children)test(`B04-012 Wrangler local migrations: ${child} orphan cannot be hidden by deferred reset`,{timeout:60000},()=>{
  const state=fixture(1,child),before=dump(state);
  assert.equal(withFile(state,db=>db.prepare('PRAGMA foreign_key_check').all().length),1);
  const failed=cli(`orphan-${child}`,state);
  assert.equal(failed.status,1);assert.match(failed.stdout+failed.stderr,/migration_0004_foreign_keys/);
  assert.deepEqual(dump(state),before);
});

test('B04-012 Wrangler local migrations: custom parent index is retained on rejection',{timeout:60000},()=>{
  const state=fixture(1);withFile(state,db=>db.exec('CREATE INDEX custom_device_index ON devices(product_id)'));
  const before=dump(state),failed=cli('custom-schema-rejected',state);
  assert.equal(failed.status,1);assert.match(failed.stdout+failed.stderr,/migration_0004_custom_schema/);
  assert.deepEqual(dump(state),before);
});
