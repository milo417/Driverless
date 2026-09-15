import {mkdir,cp,writeFile,readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
const stamp=new Date().toISOString().replace(/[-:.]/g,'').replace('Z','Z');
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
const smoke=spawnSync(process.execPath,['--input-type=module','-e',"await import('./server/api.mjs'); await import('./server/postgres.mjs');"],{cwd:root,stdio:'inherit'});
if(smoke.status)process.exit(smoke.status);
const file=`${root}.tgz`;
const r=spawnSync('tar',[...(process.platform === 'darwin' ? ['--no-xattrs','--no-mac-metadata'] : []),'-czf',file,'-C',root,'.'],{stdio:'inherit'});
if(r.status)process.exit(r.status);
await writeFile('outputs/latest-api-release.json',JSON.stringify({file,release:`api-${stamp}`},null,2));
console.log(file);
