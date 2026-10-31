import {mkdir,cp,writeFile,readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
const stamp=new Date().toISOString().replace(/[-:.]/g,'').replace('Z','Z');
const root=resolve('outputs',`api-${stamp}`);
await mkdir(root,{recursive:true});
for(const dir of ['server','shared','drizzle']) await cp(dir,`${root}/${dir}`,{recursive:true});
await mkdir(`${root}/lib`,{recursive:true});
await cp('lib/protocol-capture.mjs',`${root}/lib/protocol-capture.mjs`);
await mkdir(`${root}/data/upstream`,{recursive:true});
for(const name of ['openmouse-catalog.json','vendor-catalog.json']) await cp(`data/upstream/${name}`,`${root}/data/upstream/${name}`);
for(const name of ['package.json','package-lock.json','node_modules']) await cp(`deployment/api/${name}`,`${root}/${name}`,{recursive:true});
const file=`${root}.tgz`;
const r=spawnSync('tar',[...(process.platform === 'darwin' ? ['--no-xattrs','--no-mac-metadata'] : []),'-czf',file,'-C',root,'.'],{stdio:'inherit'});
if(r.error || r.status !== 0) {
  console.error('API release archive failed:', r.error?.message || r.signal || `exit ${r.status}`);
  process.exit(r.status || 1);
}
await writeFile('outputs/latest-api-release.json',JSON.stringify({file,release:`api-${stamp}`},null,2));
console.log(file);
