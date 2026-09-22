import {mkdir,cp,writeFile,readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

// A null status means signal/spawn failure, never successful packaging.
export function checkedProcess(command,args,{cwd,timeout=60000,stdio='inherit'}={}) {
  const result=spawnSync(command,args,{cwd,stdio,timeout,killSignal:'SIGKILL'});
  if(result.error || result.signal || result.status!==0) {
    throw new Error(`${command} failed: ${result.error?.message || result.signal || `exit ${result.status}`}`);
  }
}

async function main() {
const stamp=new Date().toISOString().replace(/[-:.]/g,'');
const root=resolve('outputs',`api-${stamp}`);
await mkdir(root,{recursive:true});
for(const dir of ['server','shared','drizzle']) await cp(dir,`${root}/${dir}`,{
  recursive:true,
  filter:source=>!source.endsWith('.test.mjs')&&!source.endsWith('.md'),
});
await mkdir(`${root}/lib`,{recursive:true});
await cp('lib/protocol-capture.mjs',`${root}/lib/protocol-capture.mjs`);
await mkdir(`${root}/data/upstream`,{recursive:true});
for(const name of ['openmouse-catalog.json','vendor-catalog.json']) await cp(`data/upstream/${name}`,`${root}/data/upstream/${name}`);
for(const name of ['package.json','package-lock.json','node_modules']) await cp(`deployment/api/${name}`,`${root}/${name}`,{recursive:true});
// Resolve the actual API import graph inside the standalone package before
// publishing an archive; repository-only dependencies must not mask omissions.
checkedProcess(process.execPath,['--input-type=module','-e',"await import('./server/api.mjs'); await import('./server/postgres.mjs');"],{cwd:root});
const file=`${root}.tgz`;
checkedProcess('tar',[...(process.platform === 'darwin' ? ['--no-xattrs','--no-mac-metadata'] : []),'-czf',file,'-C',root,'.']);
await writeFile('outputs/latest-api-release.json',JSON.stringify({file,release:`api-${stamp}`},null,2));
console.log(file);
}

if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error=>{console.error(error.message);process.exitCode=1;});
}
