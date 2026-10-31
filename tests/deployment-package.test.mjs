import assert from 'node:assert/strict';
import test from 'node:test';
import {cp,mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {fork,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';

const root=resolve(import.meta.dirname,'..');
async function dependencies(destination) {
  const lock=JSON.parse(await readFile(join(root,'deployment/api/package-lock.json'),'utf8'));
  // Reuse installed, ordinary runtime dependencies; no registry or network access.
  for(const name of Object.keys(lock.packages).filter(Boolean)) {
    const target=join(destination,name);await mkdir(dirname(target),{recursive:true});
    await cp(join(root,name),target,{recursive:true});
  }
}
function command(file,args,cwd) {
  const result=spawnSync(file,args,{cwd,encoding:'utf8',timeout:20000});
  assert.equal(result.status,0,result.error?.message||result.stderr||result.stdout);
}
async function smoke(directory) {
  const origin='http://localhost:9876';
  const child=fork(join(directory,'server/vps.mjs'),[],{cwd:directory,env:{...process.env,DATABASE_URL:'',DB_PATH:':memory:',HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:origin,ADMIN_TOKEN:'packaging-test-only-admin-token-00000000000000',ORIGIN_SHARED_SECRET:'',API_ONLY:'1',SEED_PUBLIC_CATALOG:''},stdio:['ignore','pipe','pipe','ipc']});
  const exited=once(child,'exit');let diagnostics='';child.stderr.on('data',data=>diagnostics+=data);
  let timer;
  try {
    const [ready]=await Promise.race([once(child,'message'),exited.then(()=>{throw Error(diagnostics||'Packaged server exited before ready')}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Packaged server startup timeout')),5000)})]);
    const base=`http://127.0.0.1:${ready.port}`;
    const health=await fetch(base+'/api/v1/health');assert.equal(health.status,200);assert.equal((await health.json()).storage,'vps-sqlite');
    assert.equal((await fetch(base+'/')).status,404,'API-only release does not serve the UI');
    assert.equal((await fetch(base+'/api/v1/protocol-captures',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'})).status,400,'capture schema loads and rejects invalid input');
  } finally {clearTimeout(timer);if(child.exitCode===null)child.kill('SIGTERM');await exited;}
}

test('API release archive starts without access to the source checkout',{timeout:30000},async()=>{
  const temp=await mkdtemp(join(tmpdir(),'driverless-api-package-'));
  try {
    for(const directory of ['server','shared','drizzle','data/upstream']) await cp(join(root,directory),join(temp,directory),{recursive:true});
    await mkdir(join(temp,'lib'));await cp(join(root,'lib/protocol-capture.mjs'),join(temp,'lib/protocol-capture.mjs'));
    await mkdir(join(temp,'deployment/api'),{recursive:true});
    for(const file of ['package.json','package-lock.json']) await cp(join(root,'deployment/api',file),join(temp,'deployment/api',file));
    await dependencies(join(temp,'deployment/api'));
    command(process.execPath,[join(root,'scripts/build-api-release.mjs')],temp);
    const release=JSON.parse(await readFile(join(temp,'outputs/latest-api-release.json'),'utf8'));
    const extracted=join(temp,'extracted');await mkdir(extracted);
    command('tar',['-xzf',release.file,'-C',extracted],temp);
    await smoke(extracted);
  } finally {await rm(temp,{recursive:true,force:true});}
});

test('Docker runtime COPY closure includes every module needed to start the API',{timeout:30000},async()=>{
  const temp=await mkdtemp(join(tmpdir(),'driverless-docker-copy-'));
  try {
    const api=join(temp,'api-dependencies');await dependencies(api);
    const image=join(temp,'runtime');await mkdir(image);
    const recipe=(await readFile(join(root,'Dockerfile'),'utf8')).split(' AS runtime')[1];assert.ok(recipe);
    const copies=[...recipe.matchAll(/^COPY --from=(build|api-dependencies) (\S+) (\S+)$/gm)];assert.ok(copies.length>0);
    for(const [,stage,source,target] of copies) {
      const from=stage==='build'?join(root,source.replace(/^\/app\//,'')):join(api,source.replace(/^\/api\//,''));
      const to=join(image,target);await mkdir(dirname(to),{recursive:true});await cp(from,to,{recursive:true});
    }
    await smoke(image);
  } finally {await rm(temp,{recursive:true,force:true});}
});


test('API release packaging failures preserve the previous release pointer', {timeout:10000}, async()=>{
  const temp=await mkdtemp(join(tmpdir(),'driverless-api-package-failure-'));
  try {
    for(const directory of ['server','shared','drizzle','lib','data/upstream','deployment/api/node_modules','outputs','bin'])await mkdir(join(temp,directory),{recursive:true});
    for(const file of ['lib/protocol-capture.mjs','data/upstream/openmouse-catalog.json','data/upstream/vendor-catalog.json','deployment/api/package.json','deployment/api/package-lock.json'])await writeFile(join(temp,file),'{}');
    const pointer=join(temp,'outputs/latest-api-release.json'),previous='{"file":"previous.tgz","release":"previous"}\n';
    await writeFile(pointer,previous);
    for(const kind of ['missing','failure']) {
      if(kind==='failure')await writeFile(join(temp,'bin/tar'),'#!/bin/sh\nexit 17\n',{mode:0o700});
      const result=spawnSync(process.execPath,[join(root,'scripts/build-api-release.mjs')],{cwd:temp,env:{...process.env,PATH:join(temp,'bin')},encoding:'utf8',timeout:5000});
      assert.notEqual(result.status,0,`${kind} tar must fail the packaging command`);
      assert.equal(await readFile(pointer,'utf8'),previous,'failed packaging must not replace the previous receipt');
      assert.doesNotMatch(result.stdout,/\.tgz/,'failed packaging must not announce a completed archive');
    }
  } finally {await rm(temp,{recursive:true,force:true});}
});
