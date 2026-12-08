import { spawn, fork } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { createServer } from 'node:net';
import assert from 'node:assert/strict';
import test from 'node:test';

test('VPS production static routes, API authentication, reporting and live backup',{timeout:15000},async()=>{
  const probe=createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');const port=probe.address().port;await new Promise(r=>probe.close(r));
  const temp=await mkdtemp(join(tmpdir(),'mouselab-vps-check-'));
  const token='integration-test-only-admin-token-00000000000000';
  const origin=`http://localhost:${port}`;
  const child=spawn(process.execPath,['server/vps.mjs'],{cwd:resolve(import.meta.dirname,'..'),env:{...process.env,DATABASE_URL:'',ORIGIN_SHARED_SECRET:'',API_ONLY:'',PORT:String(port),DB_PATH:join(temp,'test.sqlite'),PUBLIC_ORIGIN:origin,ADMIN_TOKEN:token},stdio:['ignore','pipe','pipe']});
  const exited=once(child,'exit');let diagnostic='';child.stderr.on('data',d=>diagnostic+=d.toString());
  try{
    await Promise.race([once(child.stdout,'data'),exited.then(()=>{throw Error(diagnostic)}),new Promise((_,reject)=>{const t=setTimeout(()=>reject(Error('startup timeout')),5000);t.unref();})]);
    const health=await fetch(`${origin}/api/v1/health`);assert.equal(health.status,200);assert.equal((await health.json()).storage,'vps-sqlite');
    const page=await fetch(origin);assert.equal(page.status,200);const html=await page.text();assert.ok(html.includes('Driverless'));assert.ok(page.headers.get('content-security-policy').includes("frame-ancestors 'none'"));
    for(const match of html.matchAll(/(?:src|href)="(\/assets\/[^\"]+)"/g)){assert.equal((await fetch(origin+match[1])).status,200);}
    assert.equal((await fetch(origin+'/admin')).status,200);
    for(const path of ['/docs/privacy','/docs/privacy/','/docs/%70rivacy','/d%6fcs/privacy','/keyboard?demo=1','/index.html']) {
      const response=await fetch(origin+path);assert.equal(response.status,200,path);assert.match(await response.text(),/id="root"/,path);
    }
    for(const path of ['/docs/not-a-real-page','/docs/privacy/extra','/docs%2fprivacy','/unknown-page']) {
      const response=await fetch(origin+path);assert.equal(response.status,404,path);assert.match(await response.text(),/id="root"/,path);
      const head=await fetch(origin+path,{method:'HEAD'});assert.equal(head.status,404,path);assert.equal(await head.text(),'');
    }
    for(const path of ['/assets/missing.js','/images/missing.png']) {
      const response=await fetch(origin+path);assert.equal(response.status,404,path);assert.doesNotMatch(await response.text(),/id="root"/,path);
    }
    assert.equal((await fetch(origin+'/docs/%FF')).status,400);
    assert.equal((await fetch(origin+'/.env')).status,404);
    assert.equal((await fetch(origin+'/api/v1/admin/devices')).status,401);
    assert.equal((await fetch(origin+'/api/v1/admin/devices',{headers:{Authorization:`Bearer ${token}`}})).status,200);
    const fixture={schemaVersion:1,consentVersion:'device-report-v1',consent:true,submissionId:crypto.randomUUID(),device:{vendorId:1000,productId:1001,productName:'HTTP test',collections:[{path:'0',usagePage:65280,usage:1,input:[],output:[],feature:[]}]},context:{model:'',connection:'unknown',firmware:'',notes:''}};
    assert.equal((await fetch(origin+'/api/v1/reports',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin},body:JSON.stringify(fixture)})).status,201);
    const capture={format:'driverless-hid-capture',version:1,captureId:crypto.randomUUID(),startedAt:new Date().toISOString(),sourceOrigin:'https://vendor.test',device:{vendorId:1000,productId:1001,collections:[{path:'0',usagePage:65535,usage:0,input:[],output:[],feature:[{id:0,items:[{size:8,count:2048}]}]}]},stopReason:'manual',frames:Array.from({length:20},(_,sequence)=>({sequence,elapsedMs:sequence,operation:'sendFeatureReport',reportId:0,label:'HTTP body limit fixture',status:'ok',hex:'aa'.repeat(2048)}))};
    const captureBody=JSON.stringify({consent:true,consentVersion:'protocol-capture-v1',capture});assert.ok(captureBody.length>65536);
    assert.equal((await fetch(origin+'/api/v1/protocol-captures/?source=local',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin},body:captureBody})).status,201);
    assert.equal((await fetch(origin+'/api/v1/reports',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin},body:captureBody})).status,413);
    assert.equal((await fetch(origin+'/api/v1/protocol-captures',{method:'PUT',headers:{'Content-Type':'application/json',Origin:origin},body:captureBody})).status,413);
    assert.equal((await fetch(origin+'/api/v1/protocol-captures',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin},body:' '.repeat(786433)})).status,413);
    const backupPath=join(temp,'backup.sqlite');const backup=spawn(process.execPath,['server/backup.mjs',backupPath],{cwd:resolve(import.meta.dirname,'..'),env:{...process.env,DB_PATH:join(temp,'test.sqlite')},stdio:'pipe'});const [code]=await once(backup,'exit');assert.equal(code,0);
    const restored=new DatabaseSync(backupPath,{readOnly:true});assert.equal(restored.prepare('SELECT COUNT(*) AS n FROM reports').get().n,1);restored.close();
  }finally{if(child.exitCode===null)child.kill('SIGTERM');await exited;await rm(temp,{recursive:true,force:true});}
});

test('API-only origin authenticates the edge, preserves admin auth and trusts only its client IP',{timeout:15000},async()=>{
  const temp=await mkdtemp(join(tmpdir(),'mouselab-origin-check-'));
  const token='integration-test-only-admin-token-00000000000000';
  const originToken='integration-test-only-origin-token-000000000000';
  const origin='https://mouselab.test';
  const child=fork(resolve(import.meta.dirname,'vps.mjs'),[],{env:{...process.env,DATABASE_URL:'',PORT:'0',HOST:'127.0.0.1',DB_PATH:join(temp,'test.sqlite'),PUBLIC_ORIGIN:origin,ADMIN_TOKEN:token,API_ONLY:'1',ORIGIN_SHARED_SECRET:originToken},stdio:['ignore','pipe','pipe','ipc']});
  const exited=once(child,'exit');let diagnostic='';child.stderr.on('data',data=>diagnostic+=data.toString());
  try {
    const [ready]=await Promise.race([once(child,'message'),exited.then(()=>{throw Error(diagnostic)}),new Promise((_,reject)=>{const timer=setTimeout(()=>reject(Error('startup timeout')),5000);timer.unref();})]);
    const base=`http://127.0.0.1:${ready.port}`;
    const trusted={'x-mouselab-origin-token':originToken,'x-mouselab-client-ip':'203.0.113.2'};
    assert.equal((await fetch(base+'/api/v1/health')).status,401);
    assert.equal((await fetch(base+'/api/v1/health',{headers:{'x-mouselab-origin-token':'wrong'}})).status,401);
    assert.equal((await fetch(base+'/api/v1/health',{headers:trusted})).status,200);
    assert.equal((await fetch(base+'/api/v1/admin/devices',{headers:trusted})).status,401);
    assert.equal((await fetch(base+'/api/v1/admin/devices',{headers:{...trusted,Authorization:`Bearer ${token}`}})).status,200);
    assert.equal((await fetch(base)).status,404);
    const fixture=()=>({schemaVersion:1,consentVersion:'device-report-v1',consent:true,submissionId:crypto.randomUUID(),device:{vendorId:1000,productId:1001,productName:'HTTP test',collections:[{path:'0',usagePage:65280,usage:1,input:[],output:[],feature:[]}]},context:{model:'',connection:'unknown',firmware:'',notes:''}});
    const post=headers=>fetch(base+'/api/v1/reports',{method:'POST',headers:{'Content-Type':'application/json',...trusted,...headers},body:JSON.stringify(fixture())});
    assert.equal((await post({})).status,403);
    for(let index=0;index<20;index++) assert.equal((await post({Origin:origin,'cf-connecting-ip':`198.51.100.${index}`,'x-forwarded-for':`198.51.100.${index}`})).status,201);
    assert.equal((await post({Origin:origin,'cf-connecting-ip':'198.51.100.254','x-forwarded-for':'198.51.100.254'})).status,429);
    assert.equal((await post({Origin:origin,'x-mouselab-client-ip':'203.0.113.3'})).status,201);
  } finally {
    if(child.exitCode===null)child.kill('SIGTERM');
    await exited;await rm(temp,{recursive:true,force:true});
  }
});
