import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {readFile,writeFile,mkdir,mkdtemp,symlink,readlink,access,rm} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const release='api-20261021T000000Z';
const source=await readFile(process.env.DEPLOY_TEST_BASELINE || new URL('../scripts/deploy-vps.mjs',import.meta.url),'utf8');
const body=source.replace("import {readFile} from 'node:fs/promises';",'').replace("import {spawnSync} from 'node:child_process';",'');
// The real deployment entry executes only in a VM with both imported IO
// functions replaced. No SSH, scp, service operation or credentials are used.
async function entry(results) {
  const calls=[],errors=[],exit=Symbol('exit');let code;
  try {await vm.runInNewContext(`(async()=>{${body}\n})()`,{
    readFile:async()=>JSON.stringify({file:'/synthetic/release.tgz',release}),
    spawnSync:(cmd,args,options)=>{assert.ok(['scp','ssh'].includes(cmd));calls.push({cmd,args,options});return results[calls.length-1]??{status:0};},
    process:{env:{MOUSELAB_SSH_HOST:'synthetic-never-contacted'},exit(value){code=value;throw exit;}},
    console:{error:value=>errors.push(value),log(){}},
  });}catch(error){if(error!==exit)throw error;}
  return{code,calls,errors};
}
for(const [label,result] of [['spawn error',{status:null,error:{code:'ENOENT'}}],['signal',{status:null,signal:'SIGTERM'}],['error with status0',{status:0,error:{code:'EIO'}}],['nonzero',{status:7}]]) {
  test(`deployment rejects ${label} from scp before attempting SSH`,async()=>{
    const r=await entry([result]);assert.equal(r.code,result.status===7?7:1);assert.deepEqual(r.calls.map(c=>c.cmd),['scp']);if(result.status!==7)assert.ok(r.errors.length>0);
  });
  test(`deployment rejects ${label} from SSH instead of reporting success`,async()=>{
    const r=await entry([{status:0},result]);assert.equal(r.code,result.status===7?7:1);assert.deepEqual(r.calls.map(c=>c.cmd),['scp','ssh']);if(result.status!==7)assert.ok(r.errors.length>0);
  });
}
test('successful command results emit the remote script without an error exit',async()=>{
  const r=await entry([{status:0},{status:0}]);assert.equal(r.code,undefined);assert.deepEqual(r.errors,[]);assert.ok(r.calls[1].options.input.includes('set -eu'));
});
const remote=(await entry([{status:0},{status:0}])).calls[1].options.input;
async function shell(mode,{previous=true}={}) {
  const root=await mkdtemp(join(tmpdir(),'driverless-deploy-recovery-'));
  try {
    const opt=join(root,'opt'),etc=join(root,'etc'),old=join(opt,'releases','old'),next=join(opt,'releases',release),log=join(root,'calls.log');
    await mkdir(old,{recursive:true});await mkdir(next);await mkdir(etc);await writeFile(join(etc,'api.env'),'# synthetic fixture: no credentials\n');await writeFile(join(next,'retained-release-file'),'keep');
    if(previous)await symlink(old,join(opt,'current'));
    // Actual emitted shell with paths rewritten into this fresh temporary tree.
    // Every service/network/privileged executable is a shell stub. Only local
    // shell/filesystem operations such as ln/readlink run for real.
    const stubs=`restart_calls=0; link_calls=0
      tar(){ :; };chown(){ :; };chmod(){ :; };runuser(){ :; }
      ln(){ link_calls=$((link_calls+1)); if [ '${mode}' = rollback-link-fails ] && [ "$link_calls" -gt 1 ]; then return 50; fi; command ln "$@"; }
      systemctl(){
        printf '%s\\n' "$*" >> '${log}'
        if [ "$1" = enable ] && [ '${mode}' = enable-fails ]; then return 48; fi
        if [ "$1" = restart ]; then
          restart_calls=$((restart_calls+1))
          if [ '${mode}' = rollback-restart-fails ] || { [ '${mode}' = restart-fails ] || [ '${mode}' = rollback-link-fails ]; } && [ "$restart_calls" -eq 1 ]; then return 47; fi
          if [ '${mode}' = rollback-restart-fails ] && [ "$restart_calls" -gt 1 ]; then return 49; fi
        fi
        if [ "$1" = stop ] && [ '${mode}' = initial-stop-fails ]; then return 51; fi
      }
      node(){ printf '%s\\n' health-check >> '${log}'; if [ '${mode}' = health-fails ] || [ '${mode}' = initial-stop-fails ]; then return 1; fi; }
    `;
    const script=remote.replaceAll('/opt/mouselab',opt).replaceAll('/etc/mouselab',etc);
    const r=spawnSync('/bin/bash',['-c',stubs+script],{encoding:'utf8',timeout:5000});assert.ifError(r.error);
    let selected;try{selected=(await readlink(join(opt,'current')))===old?'old':'new';}catch(error){if(error.code!=='ENOENT')throw error;selected='none';}
    await access(join(next,'retained-release-file'));
    return{status:r.status,selected,stderr:r.stderr,stdout:r.stdout,calls:(await readFile(log,'utf8')).trim().split('\n')};
  }finally{await rm(root,{recursive:true,force:true});}
}
for(const mode of ['enable-fails','restart-fails','health-fails'])test(`${mode} restores the previous release and keeps failure status`,async()=>{
  const r=await shell(mode);assert.equal(r.status,1);assert.equal(r.selected,'old');if(mode!=='health-fails')assert.match(r.stderr,/activation failed/);assert.equal(r.calls.at(-1),'restart mouselab-api');assert.equal(r.stdout.includes(release),false);
});
test('failed previous-service restart is visible and never reported as successful recovery',async()=>{
  const r=await shell('rollback-restart-fails');assert.equal(r.status,1);assert.equal(r.selected,'old');assert.match(r.stderr,/activation failed/);assert.match(r.stderr,/restarting it failed/);
});
test('failed previous-link restoration is visible and does not restart the wrong release',async()=>{
  const r=await shell('rollback-link-fails');assert.equal(r.status,1);assert.equal(r.selected,'new');assert.match(r.stderr,/Could not restore the previous release link/);assert.equal(r.calls.filter(c=>c==='restart mouselab-api').length,1);
});
for(const mode of ['restart-fails','initial-stop-fails'])test(`first deployment ${mode} stops/removes only the failed selection and retains release files`,async()=>{
  const r=await shell(mode,{previous:false});assert.equal(r.status,1);assert.equal(r.selected,'none');assert.match(r.stderr,/No previous release is available/);assert.ok(r.calls.includes('stop mouselab-api'));if(mode==='initial-stop-fails')assert.match(r.stderr,/Could not stop/);
});
test('successful activation keeps the new release and does not invoke recovery',async()=>{
  const r=await shell('success');assert.equal(r.status,0);assert.equal(r.selected,'new');assert.equal(r.stderr,'');assert.equal(r.stdout.trim(),release);assert.deepEqual(r.calls,['enable --now mouselab-api','restart mouselab-api','health-check']);
});
