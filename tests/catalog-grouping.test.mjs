import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
import {createServer} from 'vite';

const root=fileURLToPath(new URL('..',import.meta.url));
const vite=await createServer({root,configFile:false,appType:'custom',resolve:{alias:{'@':root}},optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false}});
after(()=>vite.close());
const {buildCatalogView,filterCatalog,filterCatalogGroups,groupCatalogEntries,recordKey,EMPTY_CATALOG_FILTERS}=await vite.ssrLoadModule('/lib/catalog-view.ts');
const sources=await Promise.all(['openmouse-catalog','vendor-catalog'].map(async name=>{
  const snapshot=JSON.parse(await readFile(new URL(`../data/upstream/${name}.json`,import.meta.url),'utf8'));
  return snapshot.records.map(item=>({...item,sourceId:snapshot.id}));
}));
const entries=buildCatalogView(sources.flat());
const groups=groupCatalogEntries(entries);
const group=(brand,name)=>groups.find(item=>item.brand.toLowerCase()===brand.toLowerCase()&&item.name===name);
const ids=item=>item.options.flatMap(option=>option.identifier?[`${option.identifier.vendorId.toString(16).padStart(4,'0')}:${option.identifier.productId.toString(16).padStart(4,'0')}`]:[]).sort();

test('grouping preserves every source entry while folding exact display labels',()=>{
  assert.equal(entries.filter(item=>item.record.sourceId!=='driverless-adapters').length,sources.flat().length);
  assert.equal(new Set(entries.map(item=>recordKey(item.record))).size,entries.length);
  assert.equal(groups.flatMap(item=>item.entries).length,entries.length);
  assert.deepEqual(groups.flatMap(item=>item.entries).map(item=>recordKey(item.record)).sort(),entries.map(item=>recordKey(item.record)).sort());
  const light=group('ATK','8K Dongle Light Version');
  assert.ok(light);assert.equal(light.entries.length,2);assert.deepEqual(ids(light),['373b:1031','373b:1159']);
  const dongle=group('ATK','Mouse 8K Dongle');
  assert.ok(dongle);assert.equal(dongle.entries.length,2);assert.deepEqual(ids(dongle),['373b:101b','373b:11a7']);
});

test('confirmed product aliases fold without collapsing endpoint identity',()=>{
  const koone=group('CRDRAKO','KO-ONE');
  assert.ok(koone);assert.deepEqual(ids(koone),['373e:006a','373e:006b']);
  const pulsar=group('Pulsar','eS Xlite');
  assert.ok(pulsar);assert.deepEqual(ids(pulsar),['3710:5602','3710:9604']);
  const sora=group('Ninjutso','Sora V2');
  assert.ok(sora);assert.equal(sora.entries.length,18);assert.equal(sora.options.length,9);
  assert.equal(sora.options.filter(option=>option.connection==='wired').length,6);
  assert.equal(sora.options.filter(option=>option.connection==='receiver').length,3);
  const m6=group('Keychron','M6');
  assert.ok(m6);assert.deepEqual(ids(m6),['3434:d029','3434:d060']);
  assert.equal(m6.options.find(option=>option.identifier?.productId===0xd029).entries.length,2);
  const nape=group('Keychron','Nape Pro');
  assert.ok(nape);assert.deepEqual(ids(nape),['3434:0440','3434:d026']);
});

test('variants and shared receiver identities remain distinct groups',()=>{
  assert.ok(group('Lamzu','Maya X'));
  assert.ok(group('Lamzu','MAYA X(54H20)'));
  assert.ok(group('Lamzu','Maya X(LM20)'));
  const shared=groups.filter(item=>item.options.some(option=>option.identifier?.vendorId===0x33e4&&option.identifier.productId===0x3854));
  assert.ok(shared.length>5);assert.ok(new Set(shared.map(item=>item.key)).size===shared.length);
});

test('generic Link-KM accessory names require their exact USB identities',()=>{
  const record=(id,model,productId,identityKind='usb-product')=>({id,sourceId:id,brand:'Keychron',model,protocol:'fixture',identifiers:[{vendorId:0x3434,productId}],identityKind,sourceUrl:'https://example.com',upstreamStatus:'not-stated',upstreamVerified:null,mouseLabStatus:'catalog-only'});
  const fixtures=buildCatalogView([
    record('m6','M6',0xd060),
    record('m6-wrong','Keychron Link-KM Type C',0xd028),
    record('m6-non-usb','Keychron Link-KM Type C',0xd029,'protocol-reply'),
    record('nape','Nape Pro',0x0440),
    record('nape-wrong','Keychron Link-KM',0xd025),
    record('nape-non-usb','Keychron Link-KM',0xd026,'protocol-reply'),
  ],false);
  const result=groupCatalogEntries(fixtures);
  assert.equal(result.find(item=>item.name==='M6').entries.length,1);
  assert.equal(result.find(item=>item.name==='Nape Pro').entries.length,1);
  const typeC=result.find(item=>item.name==='Link-KM Type C');
  assert.ok(typeC);assert.equal(typeC.entries.length,2);
  const linkKm=result.find(item=>item.name==='Link-KM');
  assert.ok(linkKm);assert.equal(linkKm.entries.length,2);
});

test('a repeated brand prefix does not leave duplicate visible product names',()=>{
  const record=(id,model)=>({id,sourceId:id,brand:'Ninjutso',model,protocol:'fixture',identifiers:[],identityKind:'protocol-identity',sourceUrl:'https://example.com',upstreamStatus:'not-stated',upstreamVerified:null,mouseLabStatus:'catalog-only'});
  const result=groupCatalogEntries(buildCatalogView([record('prefixed','Ninjutso TEN / TEN AIR'),record('plain','TEN / TEN AIR')],false));
  assert.equal(result.length,1);assert.equal(result[0].name,'TEN / TEN AIR');assert.equal(result[0].entries.length,2);
  const atk=groupCatalogEntries(buildCatalogView([{...record('atk-flow','ATK / VXE Flow'),brand:'ATK'}],false))[0];
  assert.equal(atk.name,'ATK / VXE Flow');
});

test('options deduplicate source evidence and never expand filtered support',()=>{
  const record=(id,vendorId,productId,extra={})=>({id,sourceId:id,brand:'Fixture',model:'Fixture Mouse',protocol:'fixture',identifiers:[{vendorId,productId}],identityKind:'usb-product',sourceUrl:'https://example.com',upstreamStatus:'not-stated',upstreamVerified:null,mouseLabStatus:'catalog-only',...extra});
  const fixtures=buildCatalogView([record('wired-a',0x046d,0xc084),record('wired-b',0x046d,0xc084),record('receiver',0x1532,0x00e6)],false);
  const complete=groupCatalogEntries(fixtures)[0];
  assert.equal(complete.options.length,2);assert.equal(complete.options.find(option=>option.identifier.productId===0xc084).entries.length,2);
  const filtered=filterCatalog(fixtures,{...EMPTY_CATALOG_FILTERS,query:'1532:00E6',connection:'receiver',feature:'read-battery'});
  const narrowed=groupCatalogEntries(filtered)[0];
  assert.equal(narrowed.key,complete.key);assert.equal(narrowed.options.length,1);
  assert.equal(narrowed.options[0].identifier.productId,0x00e6);
  assert.ok(narrowed.options[0].matches.every(match=>match.vendorId===0x1532&&match.productId===0x00e6&&match.connection==='receiver'));
  const nonUsb=buildCatalogView([record('reply',0x1532,0x00e6,{identityKind:'protocol-reply'})],false);
  const option=groupCatalogEntries(nonUsb)[0].options[0];
  assert.equal(option.identifier,null);assert.equal(option.matches.length,0);assert.equal(option.status,'not-adapted');
});

test('group filtering keeps product endpoints for text and narrows exact USB searches',()=>{
  const text=filterCatalogGroups(groups,{...EMPTY_CATALOG_FILTERS,query:'Nape Pro'});
  const nape=text.find(item=>item.brandKey==='keychron'&&item.name==='Nape Pro');
  assert.ok(nape);assert.deepEqual(ids(nape),['3434:0440','3434:d026']);
  const usb=filterCatalogGroups(groups,{...EMPTY_CATALOG_FILTERS,query:'3434:D026'});
  const exact=usb.find(item=>item.brandKey==='keychron'&&item.name==='Nape Pro');
  assert.ok(exact);assert.deepEqual(ids(exact),['3434:d026']);
});

test('group filtering keeps source evidence scoped and never combines endpoint capabilities',()=>{
  const record=(id,sourceId,vendorId,productId,extra={})=>({id,sourceId,brand:'Fixture',model:'Fixture Mouse',protocol:'fixture',identifiers:[{vendorId,productId}],identityKind:'usb-product',sourceUrl:'https://example.com',upstreamStatus:'not-stated',upstreamVerified:null,mouseLabStatus:'catalog-only',...extra});
  const sourceEntries=buildCatalogView([
    record('verified','source-a',0x046d,0xc084,{upstreamVerified:true}),
    record('local','driverless-adapters',0x046d,0xc084),
  ],false);
  const verified=filterCatalogGroups(groupCatalogEntries(sourceEntries),{...EMPTY_CATALOG_FILTERS,source:'verified'});
  assert.equal(verified.length,1);assert.ok(verified[0].entries.every(item=>item.record.sourceId==='source-a'));
  assert.ok(verified[0].options.every(option=>option.entries.every(item=>item.record.sourceId==='source-a')));

  const mixed=buildCatalogView([
    record('wired','source-a',0x046d,0xc084),
    record('receiver','source-a',0x1532,0x00e6),
  ],false);
  const impossible=filterCatalogGroups(groupCatalogEntries(mixed),{...EMPTY_CATALOG_FILTERS,connection:'wired',feature:'read-battery'});
  assert.equal(impossible.length,0);
  const receiver=filterCatalogGroups(groupCatalogEntries(mixed),{...EMPTY_CATALOG_FILTERS,connection:'receiver',feature:'read-battery'});
  assert.equal(receiver.length,1);assert.equal(receiver[0].options.length,1);
  assert.equal(receiver[0].options[0].identifier.productId,0x00e6);
});
