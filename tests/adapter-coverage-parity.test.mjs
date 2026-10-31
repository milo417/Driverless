import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {descriptor as roccatDescriptor} from './helpers/roccat-native-device.mjs';
const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false}});
after(()=>vite.close());
const {ADAPTER_CANDIDATES,adapterFunctions,catalogSupport}=await vite.ssrLoadModule('/lib/protocols/adapter-metadata.ts');
const {MOUSE_DRIVERS,matchRuntimeAdapter}=await vite.ssrLoadModule('/lib/protocols/registry.ts');
const rows=id=>ADAPTER_CANDIDATES.filter(row=>row.adapterId===id);
const report=(reportId,reportCount)=>({reportId,items:[{reportSize:8,reportCount}]});
function device(row){
  const collection={usagePage:0xff00,usage:1,featureReports:[],inputReports:[],outputReports:[],children:[]};
  if(row.adapterId==='roccat-kone-emp-config')Object.assign(collection,roccatDescriptor());
  if(row.adapterId==='glorious-v2pro-info')Object.assign(collection,{usagePage:0xffff,usage:0,featureReports:[report(0,64)]});
  if(row.adapterId==='moddomouse-config')Object.assign(collection,{usagePage:0xff,usage:1,featureReports:[report(2,11),report(3,23),report(10,128),report(13,15)]});
  if(['sony-inzone-info','bequiet-info'].includes(row.adapterId))Object.assign(collection,{usagePage:0xff00,usage:1,inputReports:[report(0,64)],outputReports:[report(0,64)]});
  if(row.adapterId==='steelseries-rival600')Object.assign(collection,{usagePage:0xffc0,usage:1,inputReports:[report(0,32)],outputReports:[report(0,32)],featureReports:[report(0,578)]});
  if(['steelseries-prime-wireless','steelseries-aerox9-wireless','steelseries-aerox3-wireless-gen2','steelseries-aerox5-wireless','steelseries-aerox3-wireless','steelseries-prime-mini-wireless','steelseries-aerox3-wireless-dle','steelseries-aerox9-wireless-we','steelseries-aerox5-wireless-destiny2','steelseries-aerox5-wireless-diablo4','steelseries-rival5-destiny2'].includes(row.adapterId))Object.assign(collection,{usagePage:0xffc0,usage:1,inputReports:[report(0,64)],outputReports:[report(0,64)],featureReports:[report(0,512)]});
  if(row.adapterId==='wallhack-info')Object.assign(collection,{usagePage:0xff1c,usage:0x92,inputReports:[report(4,63)],outputReports:[report(4,63)]});
  if(row.adapterId==='incott-gseries-config')Object.assign(collection,{usagePage:0xff05,featureReports:[report(9,8)]});
  if(row.adapterId==='pwnage-stormbreaker-v2')collection.featureReports=[report(0,64)];
  if(row.adapterId==='aula-native-eeprom')Object.assign(collection,{usagePage:0xff02,usage:2,inputReports:[report(8,16)],outputReports:[report(8,16)]});
  if(row.adapterId==='gwolves-htm-readback')return {vendorId:row.vendorId,productId:row.productId,collections:[
    {...collection,featureReports:[report(5,5)]},{...collection,featureReports:[report(6,519)]},
  ]};
  if(['steelseries-aerox3','steelseries-prime-mini','steelseries-rival3-gen2','steelseries-aerox5'].includes(row.adapterId))Object.assign(collection,{usagePage:0xffc0,inputReports:[report(0,64)],outputReports:[report(0,64)],featureReports:[report(0,514)]});
  if (['steelseries-rival5','steelseries-prime-wired'].includes(row.adapterId)) Object.assign(collection,{usagePage:0xffc0,usage:1,inputReports:[report(0,64)],outputReports:[report(0,64)],featureReports:[report(0,row.adapterId==='steelseries-rival5'?512:642)]});
  if (['steelseries-prime-plus','steelseries-rival310','steelseries-sensei310','steelseries-sensei-ten'].includes(row.adapterId)) Object.assign(collection,{usagePage:0xffc0,usage:1,inputReports:[report(0,64)],outputReports:[report(0,64)],featureReports:[report(0,row.adapterId==='steelseries-prime-plus'?642:262)]});
  return {vendorId:row.vendorId,productId:row.productId,collections:[collection]};
}
test('every registered driver has a candidate navigation entry',()=>{
  assert.deepEqual(MOUSE_DRIVERS.filter(driver=>!ADAPTER_CANDIDATES.some(row=>driver.adapterIds.includes(row.adapterId))).map(driver=>driver.id),[]);
});
test('the five restored driver families retain their exact endpoint populations',()=>{
  const expected={
    'incott-gseries-config':[[0x093a,0x622c,'wired'],[0x093a,0x522c,'receiver']],
    'pwnage-stormbreaker-v2':Array.from({length:8},(_,i)=>[0x3662,0x2001+i,i%2?'receiver':'wired']),
    'aula-native-eeprom':[62737,62933,64310,64309].map(pid=>[0x3554,pid,'unknown']),
    'gwolves-htm-readback':[[0x258a,0x0027,'wired'],[0x33e4,0x6101,'wired'],[0x33e4,0x6102,'wired']],
    'steelseries-aerox3':[[0x1038,0x1836,'wired']],
  };
  for(const [id,population] of Object.entries(expected))assert.deepEqual(rows(id).map(row=>[row.vendorId,row.productId,row.connection]).sort(),population.sort(),id);
});
test('candidate discovery remains descriptor-only with no support promotion',()=>{
  for(const id of ['incott-gseries-config','pwnage-stormbreaker-v2','aula-native-eeprom','gwolves-htm-readback','steelseries-aerox3','steelseries-prime-mini','steelseries-rival3-gen2','steelseries-rival5','steelseries-prime-wired','glorious-v2pro-info','wallhack-info','moddomouse-config','sony-inzone-info','bequiet-info','roccat-kone-emp-config','steelseries-prime-plus','steelseries-rival310','steelseries-sensei310']){
    assert.ok(rows(id).length,id);
    for(const row of rows(id)){
      const d=device(row),match=matchRuntimeAdapter(d);
      assert.equal(match?.adapterId,id);assert.equal(match.connection,row.connection);assert.equal(match.hardwareVerified,false);assert.equal(row.hardwareVerified,false);
      assert.equal(matchRuntimeAdapter({...d,collections:[]}),null);
      assert.equal(catalogSupport({identityKind:'protocol-reply',identifiers:[d]}).matches.length,0);
      assert.equal(catalogSupport({identityKind:'usb-product',identifiers:[d]}).matches[0],row);
    }
  }
});
test('HTM catalog entries remain read-only and Aerox 3 retains its firmware scope',()=>{
  assert.equal(rows('gwolves-htm-readback').length,3);
  for(const row of rows('gwolves-htm-readback')){
    assert.equal(row.writeMode,'read-only');assert.deepEqual([...row.features],['read-dpi','read-polling']);
    assert.match(adapterFunctions(row,true),/read-only/i);assert.match(adapterFunctions(row,true),/sensor/);
  }
  assert.equal(rows('steelseries-aerox3').length,1);
  for(const row of rows('steelseries-aerox3')){
    assert.deepEqual([...row.features],['read-dpi','read-polling','read-firmware','write-dpi','write-polling']);
    assert.match(adapterFunctions(row,true),/1\.0\.22 \+1922679c/);assert.match(adapterFunctions(row,true),/independent.*readback/);
    assert.match(adapterFunctions(row,true),/RGB.*unverified/);
  }
});
test('every catalog adapter has bilingual function copy',()=>{
  for(const row of ADAPTER_CANDIDATES){
    assert.notEqual(adapterFunctions(row,true),'No controls available',row.adapterId);
    assert.notEqual(adapterFunctions(row,false),'无可用控制功能',row.adapterId);
  }
});
test('AULA metadata limits DPI to reviewed endpoint lanes and never invents firmware or battery controls',()=>{
  assert.equal(rows('aula-native-eeprom').length,4);
  for(const row of rows('aula-native-eeprom')){
    assert.deepEqual([...row.features],row.productId===0xfb35?['read-polling','write-polling']:['read-dpi','read-polling','write-dpi','write-polling']);
    assert.match(adapterFunctions(row,true),/FB35, V3 SE, asymmetric X\/Y and extended encodings do not expose DPI editing/);
    assert.match(adapterFunctions(row,true),/CID\/MID/);
    assert.match(adapterFunctions(row,true),/profile/);
  }
});
test('Incott transport entries preserve negotiated identity and receiver rate limits',()=>{
  assert.equal(rows('incott-gseries-config').length,2);
  for(const row of rows('incott-gseries-config')){
    assert.match(adapterFunctions(row,true),/actual model/);
    assert.match(adapterFunctions(row,true),/independent.*readback/);
    assert.equal(row.features.includes('read-battery'),false);
    assert.equal(row.features.includes('read-firmware'),false);
    assert.equal(matchRuntimeAdapter(device(row)).writeMode,'read-only');
  }
});
test('Pwnage names and transport pairs remain four models with eight endpoints',()=>{
  assert.equal(rows('pwnage-stormbreaker-v2').length,8);
  assert.deepEqual([...new Set(rows('pwnage-stormbreaker-v2').map(row=>row.model))].sort(),['Pwnage StormBreaker V2','Pwnage StormBreaker Max CF','Pwnage Trinity','Pwnage StormBreaker V3'].sort());
  for(const row of rows('pwnage-stormbreaker-v2'))assert.match(adapterFunctions(row,true),/independent.*readback/);
});

test('Prime Mini candidate retains the exact source-backed firmware scope without hardware promotion',()=>{
  const [row]=rows('steelseries-prime-mini');
  assert.equal(rows('steelseries-prime-mini').length,1);
  assert.deepEqual([row.vendorId,row.productId,row.connection],[0x1038,0x184d,'wired']);
  assert.deepEqual([...row.features],['read-dpi','read-polling','read-firmware','write-dpi','write-polling']);
  assert.match(adapterFunctions(row,true),/1\.0\.11 \+b30061bc/);
  assert.match(adapterFunctions(row,true),/hardware unverified/i);
  assert.match(adapterFunctions(row,false),/尚未实机验证/);
});

test('Finalmouse catalog separates ULX write controls from SLX PerfectPolling readback',()=>{
  for(const row of rows('finalmouse-xpanel-config')){
    assert.equal(row.features.includes('read-polling'),true);
    assert.equal(row.features.includes('write-polling'),row.productId===0x0100);
    if(row.productId!==0x0100){assert.match(adapterFunctions(row,true),/polling is telemetry only/);assert.match(adapterFunctions(row,false),/回报率仅显示读数/);}
    else assert.match(adapterFunctions(row,true),/ULX: read and edit DPI and polling/);
  }
});
for(const [id,pid,feature,version] of [['steelseries-rival5',0x183c,512,'1.0.16 +344d4866'],['steelseries-rival3-gen2',0x1870,514,'1.1.6 +e57ff6a1'],['steelseries-prime-wired',0x182e,642,'1.0.15+4244c08']])test(`${id} catalog and runtime preserve its distinct native feature-report size`,()=>{
  const [row]=rows(id);assert.equal(rows(id).length,1);assert.equal(row.productId,pid);assert.equal(row.hardwareVerified,false);
  assert.ok(adapterFunctions(row,true).includes(version));assert.match(adapterFunctions(row,true),/hardware unverified/i);
  const good=device(row);assert.equal(good.collections[0].featureReports[0].items[0].reportCount,feature);assert.equal(matchRuntimeAdapter(good)?.adapterId,id);
  for(const wrong of [512,514,642].filter(size=>size!==feature)){
    const bad=structuredClone(good);bad.collections[0].featureReports[0].items[0].reportCount=wrong;assert.equal(matchRuntimeAdapter(bad),null);
  }
});

test('Glorious V2Pro catalog advertises only source-scoped information reads',()=>{
  const candidates=rows('glorious-v2pro-info');assert.equal(candidates.length,11);
  assert.deepEqual(candidates.map(row=>row.productId),[0x2011,0x2012,0x2013,0x2015,0x2017,0x2018,0x2019,0x201a,0x201b,0x201c,0x201d]);
  for(const row of candidates){
    assert.equal(row.vendorId,0x258a);assert.equal(row.writeMode,'read-only');assert.equal(row.connection,'wired');
    assert.deepEqual([...row.features],['read-firmware','read-battery']);
    assert.match(adapterFunctions(row,true),/No DPI, polling or configuration writes/);
    assert.match(adapterFunctions(row,true),/echo remains unproven/);
    assert.equal(matchRuntimeAdapter(device(row))?.adapterId,'glorious-v2pro-info');
  }
});

test('WALLHACK catalog retains the exact information-only firmware boundary',()=>{
  const [row]=rows('wallhack-info');assert.equal(rows('wallhack-info').length,1);
  assert.deepEqual([row.vendorId,row.productId,row.connection,row.writeMode],[0x3879,0x1110,'unknown','read-only']);
  assert.deepEqual([...row.features],['read-firmware']);assert.match(adapterFunctions(row,true),/57\/40\/53/);
  assert.match(adapterFunctions(row,true),/no current DPI, polling, battery or configuration writes/);
});

test('moddoMOUSE candidates require every complete report and preserve unknown connection roles',()=>{
  const candidates=rows('moddomouse-config');assert.equal(candidates.length,2);
  for(const row of candidates){
    assert.equal(row.vendorId,0x2fe3);assert.ok([1,2].includes(row.productId));assert.equal(row.connection,'unknown');
    assert.deepEqual([...row.features],['read-dpi','read-polling','read-firmware','write-dpi','write-polling']);
    assert.match(adapterFunctions(row,true),/conservative1.x/);assert.match(adapterFunctions(row,true),/expansion maps remain preservation-only/i);assert.match(adapterFunctions(row,true),/93 ordinary keyboard keys/);assert.match(adapterFunctions(row,true),/unknown rows remain preserved/);assert.match(adapterFunctions(row,true),/firmware from1.2.0/);
    const d=device(row);assert.equal(matchRuntimeAdapter(d)?.adapterId,'moddomouse-config');
    for(const id of [2,3,10,13]) {const changed=structuredClone(d);changed.collections[0].featureReports=changed.collections[0].featureReports.filter(report=>report.reportId!==id);assert.equal(matchRuntimeAdapter(changed),null);}
  }
});

test('Sony information admission is wired identity and raw firmware only',()=>{
  const [row]=rows('sony-inzone-info');assert.equal(rows('sony-inzone-info').length,1);assert.equal(row.vendorId,0x054c);assert.equal(row.productId,0x0fae);
  assert.equal(row.connection,'wired');assert.equal(row.writeMode,'read-only');assert.deepEqual([...row.features],['read-firmware','read-dpi','read-polling']);
  assert.match(adapterFunctions(row,true),/No receiver, battery percentage or settings writes/);
  const d=device(row);assert.equal(matchRuntimeAdapter(d)?.adapterId,'sony-inzone-info');assert.equal(matchRuntimeAdapter({...d,productId:0x0faf}),null);
});

test('ROCCAT catalog scopes original firmware and preserves its standard-page feature root',()=>{
  const [row]=rows('roccat-kone-emp-config');
  assert.equal(rows('roccat-kone-emp-config').length,1);
  assert.deepEqual([...row.features],['read-dpi','read-polling','read-firmware','write-dpi','write-polling']);
  assert.match(adapterFunctions(row,true),/firmware 1\.17 only/);
  assert.match(adapterFunctions(row,false),/仅原厂固件 1\.17/);
  const d=device(row);
  assert.equal(d.collections[0].usagePage,0x000b);
  assert.equal(matchRuntimeAdapter(d)?.adapterId,row.adapterId);
  const old=structuredClone(d);old.collections[0].usagePage=0xff00;old.collections[0].usage=1;
  assert.equal(matchRuntimeAdapter(old),null);
});

for (const [id,pid,size,version] of [['steelseries-prime-plus',0x182c,642,'1.0.16+c4f2004'],['steelseries-rival310',0x1720,262,'1.36'],['steelseries-sensei310',0x1722,262,'1.36'],['steelseries-sensei-ten',0x1832,262,'0.11'],['steelseries-aerox5',0x1850,514,'1.0.1 +local']]) test(`${id} keeps its original descriptor and firmware scope in the catalog`,()=>{
  const [row]=rows(id);assert.equal(rows(id).length,1);assert.equal(row.productId,pid);assert.equal(row.hardwareVerified,false);
  assert.ok(adapterFunctions(row,true).includes(version));assert.match(adapterFunctions(row,true),/Hardware unverified/);
  const good=device(row);assert.equal(matchRuntimeAdapter(good)?.adapterId,id);
  assert.equal(good.collections[0].featureReports[0].items[0].reportCount,size);
  for(const badSize of [262,512,514,642].filter(n=>n!==size)){const bad=structuredClone(good);bad.collections[0].featureReports[0].items[0].reportCount=badSize;assert.equal(matchRuntimeAdapter(bad),null);}
  if(['steelseries-rival310','steelseries-sensei310','steelseries-sensei-ten','steelseries-aerox5'].includes(id)){assert.equal(row.writeMode,'read-only');assert.deepEqual([...row.features],['read-dpi','read-polling','read-firmware']);assert.match(adapterFunctions(row,true),/no settings writes/);assert.match(adapterFunctions(row,true),/Nominal values are not physical measurements/);}
});


test('be quiet catalog admits direct identity and cached battery without configuration controls',()=>{
  const candidates=rows('bequiet-info');assert.deepEqual(candidates.map(row=>[row.vendorId,row.productId]),[[0x373f,3],[0x373f,5]]);
  for(const row of candidates){assert.equal(row.connection,'wired');assert.equal(row.writeMode,'read-only');assert.deepEqual([...row.features],['read-firmware','read-battery']);assert.match(adapterFunctions(row,true),/cached battery/);assert.match(adapterFunctions(row,true),/no inferred charging status/);assert.match(adapterFunctions(row,true),/exact1\.34\.0/);assert.match(adapterFunctions(row,true),/No mode changes, settings reads or writes/);assert.match(adapterFunctions(row,false),/尚未实机验证/);const good=device(row);assert.equal(matchRuntimeAdapter(good)?.adapterId,'bequiet-info');for(const pid of [4,6,7,8])assert.equal(matchRuntimeAdapter({...good,productId:pid}),null);}
});

// Source-qualified information only: the ordinary DPI getters mutate profile RAM.
test('Rival 600 catalog exposes only its qualified information reads',()=>{
  const [row]=rows('steelseries-rival600');assert.equal(rows('steelseries-rival600').length,1);
  assert.equal(row.vendorId,0x1038);assert.equal(row.productId,0x1724);assert.equal(row.writeMode,'read-only');assert.equal(row.hardwareVerified,false);
  assert.deepEqual([...row.features],['read-polling','read-firmware']);
  assert.match(adapterFunctions(row,true),/2\.52/);assert.match(adapterFunctions(row,true),/DPI queries can modify configuration and are excluded/);
  const good=device(row);assert.equal(matchRuntimeAdapter(good)?.adapterId,'steelseries-rival600');
  for(const bytes of [262,512,514,642]){const bad=structuredClone(good);bad.collections[0].featureReports[0].items[0].reportCount=bytes;assert.equal(matchRuntimeAdapter(bad),null);}
  for(const kind of ['inputReports','outputReports']){const bad=structuredClone(good);bad.collections[0][kind][0].items[0].reportCount=64;assert.equal(matchRuntimeAdapter(bad),null);}
});

// Wireless model name does not admit the receiver or any settings writes.
test('Prime Wireless catalog admits only the own USB mouse read-only interface',()=>{
  const [row]=rows('steelseries-prime-wireless');assert.equal(rows('steelseries-prime-wireless').length,1);
  assert.equal(row.vendorId,0x1038);assert.equal(row.productId,0x1842);assert.equal(row.connection,'wired');assert.equal(row.writeMode,'read-only');assert.equal(row.hardwareVerified,false);
  assert.deepEqual([...row.features],['read-dpi','read-polling','read-firmware','read-battery']);assert.match(adapterFunctions(row,true),/Receiver excluded/);
  const good=device(row);assert.equal(matchRuntimeAdapter(good)?.adapterId,'steelseries-prime-wireless');
  for(const productId of [0x1840,0x1841,0x1843]){const bad=structuredClone(good);bad.productId=productId;assert.equal(matchRuntimeAdapter(bad)?.adapterId==='steelseries-prime-wireless',false);}
  for(const bytes of [262,514,578,642]){const bad=structuredClone(good);bad.collections[0].featureReports[0].items[0].reportCount=bytes;assert.equal(matchRuntimeAdapter(bad),null);}
});

test('Aerox 9 Wireless catalog admits only its ordinary USB mouse read-only interface',()=>{
  const [row]=rows('steelseries-aerox9-wireless');assert.equal(rows('steelseries-aerox9-wireless').length,1);
  assert.equal(row.vendorId,0x1038);assert.equal(row.productId,0x185a);assert.equal(row.connection,'wired');assert.equal(row.writeMode,'read-only');assert.equal(row.hardwareVerified,false);
  assert.deepEqual([...row.features],['read-dpi','read-polling','read-firmware','read-battery']);assert.match(adapterFunctions(row,true),/Receiver and WE variant excluded/);
  const good=device(row);assert.equal(matchRuntimeAdapter(good)?.adapterId,'steelseries-aerox9-wireless');
  for(const productId of [0x1858,0x1859,0x185b,0x1876,0x1877,0x1842]){const bad=structuredClone(good);bad.productId=productId;assert.notEqual(matchRuntimeAdapter(bad)?.adapterId,'steelseries-aerox9-wireless');}
  for(const bytes of [262,514,578,642]){const bad=structuredClone(good);bad.collections[0].featureReports[0].items[0].reportCount=bytes;assert.equal(matchRuntimeAdapter(bad),null);}
  for(const kind of ['inputReports','outputReports'])for(const bytes of [63,65]){const bad=structuredClone(good);bad.collections[0][kind][0].items[0].reportCount=bytes;assert.equal(matchRuntimeAdapter(bad),null);}
});

test('Aerox 3 Wireless Gen 2 catalog admits only its ordinary USB mouse read-only interface',()=>{
  const [row]=rows('steelseries-aerox3-wireless-gen2');assert.equal(rows('steelseries-aerox3-wireless-gen2').length,1);
  assert.equal(row.vendorId,0x1038);assert.equal(row.productId,0x1892);assert.equal(row.connection,'wired');assert.equal(row.writeMode,'read-only');assert.equal(row.hardwareVerified,false);
  assert.deepEqual([...row.features],['read-dpi','read-polling','read-firmware','read-battery']);assert.match(adapterFunctions(row,true),/Receiver, Bluetooth and other generations excluded/);
  const good=device(row);assert.equal(matchRuntimeAdapter(good)?.adapterId,'steelseries-aerox3-wireless-gen2');
  for(const productId of [0x1890,0x1891,0x1893,0x1830,0x185a,0x1842]){const bad=structuredClone(good);bad.productId=productId;assert.notEqual(matchRuntimeAdapter(bad)?.adapterId,'steelseries-aerox3-wireless-gen2');}
  for(const bytes of [262,514,578,642]){const bad=structuredClone(good);bad.collections[0].featureReports[0].items[0].reportCount=bytes;assert.equal(matchRuntimeAdapter(bad),null);}
  for(const kind of ['inputReports','outputReports'])for(const bytes of [63,65]){const bad=structuredClone(good);bad.collections[0][kind][0].items[0].reportCount=bytes;assert.equal(matchRuntimeAdapter(bad),null);}
});

test('Aerox 5 Wireless catalog admits only its ordinary USB mouse read-only interface',()=>{
  const [row]=rows('steelseries-aerox5-wireless');assert.equal(rows('steelseries-aerox5-wireless').length,1);
  assert.equal(row.vendorId,0x1038);assert.equal(row.productId,0x1854);assert.equal(row.connection,'wired');assert.equal(row.writeMode,'read-only');assert.equal(row.hardwareVerified,false);
  assert.deepEqual([...row.features],['read-dpi','read-polling','read-firmware','read-battery']);assert.match(adapterFunctions(row,true),/Receiver excluded/);
  const good=device(row);assert.equal(matchRuntimeAdapter(good)?.adapterId,'steelseries-aerox5-wireless');
  for(const productId of [0x1852,0x1853,0x1855,0x1850,0x185a,0x1892]){const bad=structuredClone(good);bad.productId=productId;assert.notEqual(matchRuntimeAdapter(bad)?.adapterId,'steelseries-aerox5-wireless');}
  for(const bytes of [262,514,578,642]){const bad=structuredClone(good);bad.collections[0].featureReports[0].items[0].reportCount=bytes;assert.equal(matchRuntimeAdapter(bad),null);}
  for(const kind of ['inputReports','outputReports'])for(const bytes of [63,65]){const bad=structuredClone(good);bad.collections[0][kind][0].items[0].reportCount=bytes;assert.equal(matchRuntimeAdapter(bad),null);}
});

test('Aerox 3 Wireless catalog admits only its ordinary USB mouse read-only interface',()=>{
  const [row]=rows('steelseries-aerox3-wireless');assert.equal(rows('steelseries-aerox3-wireless').length,1);
  assert.equal(row.vendorId,0x1038);assert.equal(row.productId,0x183a);assert.equal(row.connection,'wired');assert.equal(row.writeMode,'read-only');assert.equal(row.hardwareVerified,false);
  assert.deepEqual([...row.features],['read-dpi','read-polling','read-firmware','read-battery']);assert.match(adapterFunctions(row,true),/Receiver, Gen 2 and DLE excluded/);
  const good=device(row);assert.equal(matchRuntimeAdapter(good)?.adapterId,'steelseries-aerox3-wireless');
  for(const productId of [0x1838,0x1839,0x183b,0x1830,0x1854,0x1892,0x183c,0x183e]){const bad=structuredClone(good);bad.productId=productId;assert.notEqual(matchRuntimeAdapter(bad)?.adapterId,'steelseries-aerox3-wireless');}
  for(const bytes of [262,514,578,642]){const bad=structuredClone(good);bad.collections[0].featureReports[0].items[0].reportCount=bytes;assert.equal(matchRuntimeAdapter(bad),null);}
  for(const kind of ['inputReports','outputReports'])for(const bytes of [63,65]){const bad=structuredClone(good);bad.collections[0][kind][0].items[0].reportCount=bytes;assert.equal(matchRuntimeAdapter(bad),null);}
});

test('Prime Mini Wireless catalog admits only its ordinary USB mouse read-only interface',()=>{
  const [row]=rows('steelseries-prime-mini-wireless');assert.equal(rows('steelseries-prime-mini-wireless').length,1);
  assert.equal(row.vendorId,0x1038);assert.equal(row.productId,0x184a);assert.equal(row.connection,'wired');assert.equal(row.writeMode,'read-only');assert.equal(row.hardwareVerified,false);
  assert.deepEqual([...row.features],['read-dpi','read-polling','read-firmware','read-battery']);assert.match(adapterFunctions(row,true),/Receiver and wired Prime Mini excluded/);
  const good=device(row);assert.equal(matchRuntimeAdapter(good)?.adapterId,'steelseries-prime-mini-wireless');
  for(const productId of [0x1848,0x1849,0x184b,0x1842,0x1844,0x183a,0x1892]){const bad=structuredClone(good);bad.productId=productId;assert.notEqual(matchRuntimeAdapter(bad)?.adapterId,'steelseries-prime-mini-wireless');}
  for(const bytes of [262,514,578,642]){const bad=structuredClone(good);bad.collections[0].featureReports[0].items[0].reportCount=bytes;assert.equal(matchRuntimeAdapter(bad),null);}
  for(const kind of ['inputReports','outputReports'])for(const bytes of [63,65]){const bad=structuredClone(good);bad.collections[0][kind][0].items[0].reportCount=bytes;assert.equal(matchRuntimeAdapter(bad),null);}
});

test('Aerox 3 Wireless DLE catalog admits only its ordinary USB mouse read-only interface',()=>{
  const [row]=rows('steelseries-aerox3-wireless-dle');assert.equal(rows('steelseries-aerox3-wireless-dle').length,1);
  assert.equal(row.vendorId,0x1038);assert.equal(row.productId,0x187a);assert.equal(row.connection,'wired');assert.equal(row.writeMode,'read-only');assert.equal(row.hardwareVerified,false);
  assert.deepEqual([...row.features],['read-dpi','read-polling','read-firmware','read-battery']);assert.match(adapterFunctions(row,true),/Receiver and ordinary Aerox 3 excluded/);
  const good=device(row);assert.equal(matchRuntimeAdapter(good)?.adapterId,'steelseries-aerox3-wireless-dle');
  for(const productId of [0x1878,0x1879,0x187b,0x183a,0x1892,0x184a,0x1876]){const bad=structuredClone(good);bad.productId=productId;assert.notEqual(matchRuntimeAdapter(bad)?.adapterId,'steelseries-aerox3-wireless-dle');}
  for(const bytes of [262,514,578,642]){const bad=structuredClone(good);bad.collections[0].featureReports[0].items[0].reportCount=bytes;assert.equal(matchRuntimeAdapter(bad),null);}
  for(const kind of ['inputReports','outputReports'])for(const bytes of [63,65]){const bad=structuredClone(good);bad.collections[0][kind][0].items[0].reportCount=bytes;assert.equal(matchRuntimeAdapter(bad),null);}
});

test('Aerox 9 Wireless WE catalog admits only its ordinary USB mouse read-only interface',()=>{
  const [row]=rows('steelseries-aerox9-wireless-we');assert.equal(rows('steelseries-aerox9-wireless-we').length,1);
  assert.equal(row.vendorId,0x1038);assert.equal(row.productId,0x1876);assert.equal(row.connection,'wired');assert.equal(row.writeMode,'read-only');assert.equal(row.hardwareVerified,false);
  assert.deepEqual([...row.features],['read-dpi','read-polling','read-firmware','read-battery']);assert.match(adapterFunctions(row,true),/Receiver and ordinary Aerox 9 excluded/);
  const good=device(row);assert.equal(matchRuntimeAdapter(good)?.adapterId,'steelseries-aerox9-wireless-we');
  for(const productId of [0x1874,0x1875,0x1877,0x185a,0x187a,0x184a]){const bad=structuredClone(good);bad.productId=productId;assert.notEqual(matchRuntimeAdapter(bad)?.adapterId,'steelseries-aerox9-wireless-we');}
  for(const bytes of [262,514,578,642]){const bad=structuredClone(good);bad.collections[0].featureReports[0].items[0].reportCount=bytes;assert.equal(matchRuntimeAdapter(bad),null);}
  for(const kind of ['inputReports','outputReports'])for(const bytes of [63,65]){const bad=structuredClone(good);bad.collections[0][kind][0].items[0].reportCount=bytes;assert.equal(matchRuntimeAdapter(bad),null);}
});

test('Aerox 5 Wireless Destiny 2 catalog admits only its ordinary USB mouse read-only interface',()=>{
  const [row]=rows('steelseries-aerox5-wireless-destiny2');assert.equal(rows('steelseries-aerox5-wireless-destiny2').length,1);
  assert.equal(row.vendorId,0x1038);assert.equal(row.productId,0x185e);assert.equal(row.connection,'wired');assert.equal(row.writeMode,'read-only');assert.equal(row.hardwareVerified,false);
  assert.deepEqual([...row.features],['read-dpi','read-polling','read-firmware','read-battery']);assert.match(adapterFunctions(row,true),/Receiver, ordinary Aerox 5 and other editions excluded/);
  const good=device(row);assert.equal(matchRuntimeAdapter(good)?.adapterId,'steelseries-aerox5-wireless-destiny2');
  for(const productId of [0x185c,0x185d,0x185f,0x1854,0x1862,0x1876]){const bad=structuredClone(good);bad.productId=productId;assert.notEqual(matchRuntimeAdapter(bad)?.adapterId,'steelseries-aerox5-wireless-destiny2');}
  for(const bytes of [262,514,578,642]){const bad=structuredClone(good);bad.collections[0].featureReports[0].items[0].reportCount=bytes;assert.equal(matchRuntimeAdapter(bad),null);}
  for(const kind of ['inputReports','outputReports'])for(const bytes of [63,65]){const bad=structuredClone(good);bad.collections[0][kind][0].items[0].reportCount=bytes;assert.equal(matchRuntimeAdapter(bad),null);}
});

test('Aerox 5 Wireless Diablo IV catalog admits only its ordinary USB mouse read-only interface',()=>{
  const [row]=rows('steelseries-aerox5-wireless-diablo4');assert.equal(rows('steelseries-aerox5-wireless-diablo4').length,1);
  assert.equal(row.vendorId,0x1038);assert.equal(row.productId,0x1862);assert.equal(row.connection,'wired');assert.equal(row.writeMode,'read-only');assert.equal(row.hardwareVerified,false);
  assert.deepEqual([...row.features],['read-dpi','read-polling','read-firmware','read-battery']);assert.match(adapterFunctions(row,true),/Receiver, ordinary Aerox 5 and other editions excluded/);
  const good=device(row);assert.equal(matchRuntimeAdapter(good)?.adapterId,'steelseries-aerox5-wireless-diablo4');
  for(const productId of [0x1860,0x1861,0x1863,0x1854,0x185e,0x1876]){const bad=structuredClone(good);bad.productId=productId;assert.notEqual(matchRuntimeAdapter(bad)?.adapterId,'steelseries-aerox5-wireless-diablo4');}
  for(const bytes of [262,514,578,642]){const bad=structuredClone(good);bad.collections[0].featureReports[0].items[0].reportCount=bytes;assert.equal(matchRuntimeAdapter(bad),null);}
  for(const kind of ['inputReports','outputReports'])for(const bytes of [63,65]){const bad=structuredClone(good);bad.collections[0][kind][0].items[0].reportCount=bytes;assert.equal(matchRuntimeAdapter(bad),null);}
});


test('Rival 5 Destiny 2 catalog admits only its exact read-only normal interface',()=>{
  const [row]=rows('steelseries-rival5-destiny2');assert.equal(rows('steelseries-rival5-destiny2').length,1);
  assert.equal(row.vendorId,0x1038);assert.equal(row.productId,0x183e);assert.equal(row.connection,'wired');assert.equal(row.writeMode,'read-only');assert.equal(row.hardwareVerified,false);
  assert.deepEqual([...row.features],['read-dpi','read-polling','read-firmware']);assert.match(adapterFunctions(row,true),/Ordinary Rival 5 and boot interface excluded/);
  const good=device(row);assert.equal(matchRuntimeAdapter(good)?.adapterId,'steelseries-rival5-destiny2');
  for(const productId of [0x183c,0x183f,0x182e,0x182a,0x1856,0x185e]){const bad=structuredClone(good);bad.productId=productId;assert.notEqual(matchRuntimeAdapter(bad)?.adapterId,'steelseries-rival5-destiny2');}
  for(const bytes of [262,514,578,642]){const bad=structuredClone(good);bad.collections[0].featureReports[0].items[0].reportCount=bytes;assert.equal(matchRuntimeAdapter(bad),null);}
  for(const kind of ['inputReports','outputReports'])for(const bytes of [63,65]){const bad=structuredClone(good);bad.collections[0][kind][0].items[0].reportCount=bytes;assert.equal(matchRuntimeAdapter(bad),null);}
});
