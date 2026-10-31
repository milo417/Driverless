import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
const script=new URL('./backup.mjs',import.meta.url);
async function fixture(run){
 const dir=await mkdtemp(join(tmpdir(),'driverless-backup-test-')),source=join(dir,'live.sqlite'),target=join(dir,'backup.sqlite');
 const db=new DatabaseSync(source);db.exec("CREATE TABLE evidence(value TEXT); INSERT INTO evidence VALUES('source record');");db.close();
 try{await run({dir,source,target});}finally{await rm(dir,{recursive:true,force:true});}
}
const execute=({source,target,hook})=>spawnSync(process.execPath,[...(hook?['--import',hook]:[]),fileURLToPath(script),target],{env:{...process.env,DB_PATH:source,RACE_TARGET:target},encoding:'utf8',timeout:10000});
const contents=file=>{const db=new DatabaseSync(file,{readOnly:true});try{return db.prepare('SELECT value FROM evidence').all().map(row=>row.value);}finally{db.close();}};
test('SQLite backup publishes complete content without changing the source',()=>fixture(async x=>{
 const before=await readFile(x.source),r=execute(x);assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/backup completed/i);
 assert.deepEqual(contents(x.target),['source record']);assert.deepEqual(await readFile(x.source),before);
 assert.deepEqual((await readdir(x.dir)).sort(),['backup.sqlite','live.sqlite']);
}));
test('SQLite backup refuses an existing target and the live source path',()=>fixture(async x=>{
 await writeFile(x.target,'preserve existing bytes');const before=await readFile(x.target);
 assert.notEqual(execute(x).status,0);assert.deepEqual(await readFile(x.target),before);
 assert.notEqual(execute({...x,target:x.source}).status,0);assert.deepEqual(contents(x.source),['source record']);
}));
test('SQLite backup cannot replace a file created after its initial absence check',()=>fixture(async x=>{
 const hook=join(x.dir,'race.mjs');await writeFile(hook,`import fs from 'node:fs';import {syncBuiltinESMExports} from 'node:module';import {DatabaseSync} from 'node:sqlite';
const original=fs.promises.access;let injected=false;fs.promises.access=async function(path,...args){try{return await original(path,...args);}catch(error){if(error.code==='ENOENT'&&path===process.env.RACE_TARGET&&!injected){injected=true;const db=new DatabaseSync(path);db.exec("CREATE TABLE valuable_existing(value TEXT);INSERT INTO valuable_existing VALUES('concurrent valuable file');");db.close();await fs.promises.copyFile(path,path+'.expected');}throw error;}};syncBuiltinESMExports();`);
 const result=execute({...x,hook});assert.notEqual(result.status,0);assert.doesNotMatch(result.stdout,/backup completed/i);
 assert.deepEqual(await readFile(x.target),await readFile(x.target+'.expected'));assert.deepEqual((await readdir(x.dir)).sort(),['backup.sqlite','backup.sqlite.expected','live.sqlite','race.mjs']);
}));
test('SQLite backup does not publish a destination for an unreadable database',()=>fixture(async x=>{
 await writeFile(x.source,'not a SQLite database');
 const before=await readFile(x.source),result=execute(x);assert.notEqual(result.status,0);assert.doesNotMatch(result.stdout,/backup completed/i);
 assert.deepEqual((await readdir(x.dir)).sort(),['live.sqlite']);assert.deepEqual(await readFile(x.source),before);
}));
