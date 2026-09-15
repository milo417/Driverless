import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {basename,resolve} from 'node:path';
import {createServer} from 'vite';

const inputFlag=process.argv.indexOf('--input');
if(inputFlag<0||!process.argv[inputFlag+1]) throw new Error('Usage: node scripts/generate-device-images-eloshapes.mjs --input products.json');
const root=resolve(import.meta.dirname,'..');
const input=resolve(process.argv[inputFlag+1]);
const output=resolve(root,'lib/device-images-eloshapes.json');
const assetDirectory=resolve(root,'public/mice/eloshapes');
const imageOrigin='https://qyjffrmfirkwcwempawu.supabase.co/storage/v1/object/public/images/products/';
const normalize=value=>value.normalize('NFKC').toLocaleLowerCase('en-US').replace(/\+/g,' plus ').replace(/[^a-z0-9]+/g,' ').trim().replace(/\s+/g,' ');

const rows=JSON.parse(await readFile(input,'utf8'));
if(!Array.isArray(rows)) throw new Error('Expected the EloShapes public products array.');
const byName=new Map();
for(const row of rows){
  if(row.general__category!=='mouse') continue;
  const brands=row.general__brand_names, model=`${row.general__model??''}${row.general__variant??''}`.trim();
  const selected=(row.general__images??[]).find(image=>image?.default===true)??row.general__images?.[0];
  const file=selected?.urls?.[0],handle=row.general__handle;
  if(!Array.isArray(brands)||!brands.length||!model||typeof handle!=='string'||typeof file!=='string'||basename(file)!==file) continue;
  const name=`${brands.join(typeof row.general__brands_separator==='string'?row.general__brands_separator:'')} ${model}`.trim();
  const key=normalize(name),matches=byName.get(key)??[];
  matches.push({name,handle,file});byName.set(key,matches);
}

const vite=await createServer({root,configFile:false,appType:'custom',resolve:{alias:{'@':root}},optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false}});
let groups;
try{
  const {buildCatalogView,groupCatalogEntries}=await vite.ssrLoadModule('/lib/catalog-view.ts');
  const records=[];
  for(const file of ['data/upstream/openmouse-catalog.json','data/upstream/vendor-catalog.json']) records.push(...JSON.parse(await readFile(resolve(root,file),'utf8')).records);
  groups=groupCatalogEntries(buildCatalogView(records,true)).filter(group=>group.options.some(option=>option.status!=='not-adapted'));
}finally{await vite.close();}

const selected=new Map();let directMatches=0,suffixMatches=0;
for(const group of groups){
  const catalogName=`${group.brand} ${group.name}`.trim().replace(/^(\S+) \1\s+/i,'$1 ');
  let query=catalogName,matches=byName.get(normalize(query)),mode='exact';
  if(!matches){
    query=catalogName.replace(/\s*\((?:wired|receiver)\)\s*$/i,'').replace(/\s+(?:wired|receiver)\s*$/i,'').trim();
    if(query!==catalogName){matches=byName.get(normalize(query));mode='suffix';}
  }
  if(!matches) continue;
  if(matches.length!==1) throw new Error(`Ambiguous EloShapes name: ${query}`);
  const match=matches[0],existing=selected.get(match.handle),extension=match.file.match(/\.[A-Za-z0-9]+$/)?.[0]??'.png';
  const entry=existing??{name:match.name,handle:match.handle,sourceUrl:`https://www.eloshapes.com/mouse/compare?p=${encodeURIComponent(match.handle)}`,imageFile:`/mice/eloshapes/${match.handle}${extension}`,sourceFile:match.file,matchKeys:[]};
  if(!entry.matchKeys.includes(catalogName)) entry.matchKeys.push(catalogName);
  selected.set(match.handle,entry);mode==='exact'?directMatches++:suffixMatches++;
}

const downloads=[...selected.values()];
const provenance=downloads.map(({sourceFile,...entry})=>({...entry,matchKeys:entry.matchKeys.sort((a,b)=>a.localeCompare(b,'en'))})).sort((a,b)=>a.imageFile.localeCompare(b.imageFile,'en'));
await mkdir(assetDirectory,{recursive:true});
let cursor=0;
await Promise.all(Array.from({length:Math.min(8,downloads.length)},async()=>{
  for(;;){
    const index=cursor++;if(index>=downloads.length)return;
    const entry=downloads[index],filename=basename(entry.imageFile),response=await fetch(`${imageOrigin}${encodeURIComponent(entry.sourceFile)}`);
    if(!response.ok) throw new Error(`Image download failed (${response.status}): ${filename}`);
    const bytes=new Uint8Array(await response.arrayBuffer());
    if(!validImage(bytes)) throw new Error(`Downloaded file is not PNG, JPEG, or WebP: ${filename}`);
    await writeFile(resolve(assetDirectory,filename),bytes);
  }
}));
await writeFile(output,`${JSON.stringify(provenance,null,2)}\n`);
console.log(JSON.stringify({supportedGroups:groups.length,directMatches,suffixMatches,provenanceRecords:provenance.length,assets:provenance.length}));

function validImage(bytes){
  const png=bytes.length>8&&bytes[0]===0x89&&bytes[1]===0x50&&bytes[2]===0x4e&&bytes[3]===0x47&&bytes[4]===0x0d&&bytes[5]===0x0a&&bytes[6]===0x1a&&bytes[7]===0x0a;
  const jpeg=bytes.length>3&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes.at(-2)===0xff&&bytes.at(-1)===0xd9;
  const webp=bytes.length>12&&String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP';
  return png||jpeg||webp;
}
