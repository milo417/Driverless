import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
import React from 'react';
import {descriptor as roccatDescriptor} from './helpers/roccat-native-device.mjs';
import {LOCAL_ADAPTERS} from '../scripts/driver-coverage.mjs';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({root, configFile:false, appType:'custom', resolve:{alias:{'@':root}}, optimizeDeps:{noDiscovery:true, include:[]}, server:{middlewareMode:true, hmr:false}});
after(() => vite.close());
const {ADAPTER_CANDIDATES, catalogSupport, adapterFunctions, COMPX_DEVICES} = await vite.ssrLoadModule('/lib/protocols/adapter-metadata.ts');
const {MOUSE_DRIVERS, resolveMouseDriver, createMouseSession, matchRuntimeAdapter} = await vite.ssrLoadModule('/lib/protocols/registry.ts');
const {matchRuntimeAdapter:matchPublicAdapter} = await vite.ssrLoadModule('/lib/hid.ts');
const {buildCatalogView,catalogCounts,catalogBrands,filterCatalog,loadCompleteCatalog,EMPTY_CATALOG_FILTERS} = await vite.ssrLoadModule('/lib/catalog-view.ts');
const {CompatibilityCatalog} = await vite.ssrLoadModule('/components/compatibility-catalog.tsx');
const report = (reportId, reportCount) => ({reportId, items:[{reportSize:8, reportCount}]});
function descriptor(adapter) {
  const collection = {usagePage:0xffff, usage:0, inputReports:[], outputReports:[], featureReports:[], children:[]};
  if (adapter.adapterId.startsWith('logitech-hidpp20-')) Object.assign(collection, {usagePage:0xff00, usage:2, inputReports:[report(17,19)], outputReports:[report(17,19)]});
  if (adapter.adapterId === 'corsair-nxp-config') Object.assign(collection,{usagePage:0xffc2,usage:4,featureReports:[report(0,64)]});
  if (adapter.adapterId === 'glorious-v2pro-info') collection.featureReports=[report(0,64)];
  if (adapter.adapterId === 'dell-ms3220-info') Object.assign(collection,{usagePage:0xff01,usage:1,featureReports:[report(8,31)]});
  if (adapter.adapterId === 'moddomouse-config') Object.assign(collection,{usagePage:0xff,usage:1,featureReports:[report(2,11),report(3,23),report(10,128),report(13,15)]});
  if (['sony-inzone-info','bequiet-info'].includes(adapter.adapterId)) Object.assign(collection,{usagePage:0xff00,usage:1,inputReports:[report(0,64)],outputReports:[report(0,64)]});
  if(adapter.adapterId==='steelseries-rival600')Object.assign(collection,{usagePage:0xffc0,usage:1,inputReports:[report(0,32)],outputReports:[report(0,32)],featureReports:[report(0,578)]});
  if(['steelseries-prime-wireless','steelseries-aerox9-wireless','steelseries-aerox3-wireless-gen2','steelseries-aerox5-wireless','steelseries-aerox3-wireless','steelseries-prime-mini-wireless','steelseries-aerox3-wireless-dle','steelseries-aerox9-wireless-we','steelseries-aerox5-wireless-destiny2','steelseries-aerox5-wireless-diablo4','steelseries-rival5-destiny2'].includes(adapter.adapterId))Object.assign(collection,{usagePage:0xffc0,usage:1,inputReports:[report(0,64)],outputReports:[report(0,64)],featureReports:[report(0,512)]});
  if (adapter.adapterId === 'wallhack-info') Object.assign(collection,{usagePage:0xff1c,usage:0x92,inputReports:[report(4,63)],outputReports:[report(4,63)]});
  if (adapter.adapterId === 'rapoo-vt-config') Object.assign(collection,{usagePage:0xff00,usage:0x0e,outputReports:[report(6,64)],featureReports:[report(8,64)]});
  if (adapter.adapterId === 'asus-wired-config') Object.assign(collection,{usagePage:0xff01,usage:1,inputReports:[report(0,64)],outputReports:[report(0,64)]});
  if (adapter.adapterId === 'roccat-kone-emp-config') Object.assign(collection,roccatDescriptor());
  if (adapter.adapterId === 'valkyrie-m5-config') Object.assign(collection,{usagePage:0xffff,usage:2,featureReports:[report(0,64)]});
  if (adapter.adapterId === 'scyrox-config') Object.assign(collection,{usagePage:0xff02,usage:2,inputReports:[report(8,16)],outputReports:[report(8,16)]});
  if (adapter.adapterId === 'darmoshark-config') Object.assign(collection,{usagePage:0xff0a,usage:1,inputReports:[report(0,64)],outputReports:[report(0,64)]});
  if (adapter.adapterId === 'incott-gseries-config') Object.assign(collection,{usagePage:0xff05,usage:1,featureReports:[report(9,8)]});
  if (adapter.adapterId === 'pwnage-stormbreaker-v2') collection.featureReports=[report(0,64)];
  if (adapter.adapterId === 'aula-native-eeprom') Object.assign(collection,{usagePage:0xff02,usage:2,inputReports:[report(8,16)],outputReports:[report(8,16)]});
  if (adapter.adapterId === 'mchose-mhub-config') Object.assign(collection,{usagePage:0xff01,usage:1,featureReports:[report(0x11,20),report(0x12,64)]});
  if (adapter.adapterId === 'pulsar-cmouse-config') Object.assign(collection,{usagePage:0xff02,usage:2,inputReports:[report(8,16)],outputReports:[report(8,16)]});
  if (['compx-page-config','koone-wired-config','koone-receiver-config'].includes(adapter.adapterId)) collection.featureReports = [report(0,64)];
  if (adapter.adapterId === 'finalmouse-xpanel-config') Object.assign(collection, {usagePage:0xff00, inputReports:[report(adapter.productId === 0x100 ? 5 : 2,63)], outputReports:[report(adapter.productId === 0x100 ? 4 : 1,63)]});
  if (['razer-viper-v4-config','razer-mouse-config'].includes(adapter.adapterId)) Object.assign(collection, {usagePage:0xc, usage:1, featureReports:[{reportId:0,items:[{reportSize:8,reportCount:90,usages:[0xff000002]}]}]});
  if (adapter.adapterId === 'pulsar-vmouse-config') Object.assign(collection, {usagePage:0xff05, usage:1, featureReports:[report(14,63)]});
  if (['atk-eeprom-config','vgn-eeprom-config'].includes(adapter.adapterId)) Object.assign(collection,{usagePage:0xff02,usage:2,inputReports:[report(8,16)],outputReports:[report(8,16)]});
  if (adapter.adapterId==='ninjutso-sora-v2') collection.featureReports=[report(5,31),report(4,73)];
  if (adapter.adapterId==='endgame-op1-config') Object.assign(collection,{usagePage:0xff01,usage:2,featureReports:[report(0xa0,1040),report(0xa1,63)]});
  if (adapter.adapterId==='endgame-profile-config') Object.assign(collection,{usagePage:0xffa1,usage:0xa5,featureReports:[report(0,64)]});
  if (adapter.adapterId==='keychron-m6-config') Object.assign(collection,{usagePage:0xffc1,usage:1,inputReports:[report(0xb4,63),report(0xb6,20)],outputReports:[report(0xb3,63),report(0xb5,20)]});
  if (adapter.adapterId==='gwolves-htx-config') Object.assign(collection,{usagePage:0xff02,usage:2,inputReports:[report(8,16)],outputReports:[report(8,16)]});
  if (adapter.adapterId==='steelseries-rival3') Object.assign(collection,{usagePage:0xffc0,usage:1,inputReports:[report(0,32)],outputReports:[report(0,32)],featureReports:[report(0,514)]});
  if (['steelseries-aerox3','steelseries-prime-mini','steelseries-rival3-gen2','steelseries-aerox5'].includes(adapter.adapterId)) Object.assign(collection,{usagePage:0xffc0,usage:1,inputReports:[report(0,64)],outputReports:[report(0,64)],featureReports:[report(0,514)]});
  if (['steelseries-rival5','steelseries-prime-wired'].includes(adapter.adapterId)) Object.assign(collection,{usagePage:0xffc0,usage:1,inputReports:[report(0,64)],outputReports:[report(0,64)],featureReports:[report(0,adapter.adapterId==='steelseries-rival5'?512:642)]});
  if (['steelseries-prime-plus','steelseries-rival310','steelseries-sensei310','steelseries-sensei-ten'].includes(adapter.adapterId)) Object.assign(collection,{usagePage:0xffc0,usage:1,inputReports:[report(0,64)],outputReports:[report(0,64)],featureReports:[report(0,adapter.adapterId==='steelseries-prime-plus'?642:262)]});
  if (adapter.adapterId==='gwolves-htm-readback') return {vendorId:adapter.vendorId,productId:adapter.productId,collections:[
    {...collection,usagePage:0xff00,usage:1,featureReports:[report(5,5)]},
    {...collection,usagePage:0xff00,usage:1,featureReports:[report(6,519)]},
  ]};
  if (adapter.adapterId==='keychron-nape-pro') Object.assign(collection,{usagePage:0xff60,usage:0x61,inputReports:[report(0,32)],outputReports:[report(0,32)]});
  if (adapter.adapterId==='zaunkoenig-m2k-m3k-config') Object.assign(collection,{usagePage:0xff00,usage:1,featureReports:[report(2,48),report(3,4)]});
  if (adapter.adapterId==='ksnake-x11-config') Object.assign(collection,{usagePage:0xff01,usage:0x10,inputReports:[report(0,64)],outputReports:[report(0,64)]});
  if (adapter.adapterId==='glorious-eternal-config') return {vendorId:adapter.vendorId,productId:adapter.productId,collections:[
    {...collection,usagePage:0xff01,usage:1,featureReports:[report(4,519)]},
    {...collection,usagePage:0xff00,usage:1,featureReports:[report(5,5)]},
  ]};
  return {vendorId:adapter.vendorId, productId:adapter.productId, collections:[collection]};
}
const record = (vendorId, productId, extra = {}) => ({id:'fixture',brand:'Fixture',model:'Fixture mouse',protocol:'source',identifiers:[{vendorId,productId}],identityKind:'usb-product',sourceUrl:'https://example.com/source',upstreamStatus:'verified',upstreamVerified:true,mouseLabStatus:'not-validated',...extra});
test('all catalog adapter candidates match the runtime without expanding descriptor acceptance', () => {
  assert.ok(ADAPTER_CANDIDATES.length>19);
  const identity = a => `${a.adapterId}:${a.vendorId}:${a.productId}`;
  assert.deepEqual(ADAPTER_CANDIDATES.map(identity).sort(),LOCAL_ADAPTERS.map(identity).sort());
  assert.equal(new Set(ADAPTER_CANDIDATES.map(a => `${a.vendorId}:${a.productId}`)).size,ADAPTER_CANDIDATES.length);
  for (const adapter of ADAPTER_CANDIDATES) {
    const device = descriptor(adapter);
    const match = matchRuntimeAdapter(device);
    assert.ok(match, `${adapter.adapterId} ${adapter.productId}`);
    assert.equal(match.adapterId,adapter.adapterId); assert.equal(match.connection,adapter.connection);
    // A descriptor-only handshake candidate stays read-only until actual GETs
    // establish its mouse identity and capabilities. Metadata describes the
    // reviewed driver's potential, not the initial connection state.
    if(match.writeMode!==adapter.writeMode){assert.equal(match.discovery,'protocol-handshake');assert.equal(match.writeMode,'read-only');}
    assert.equal(match.hardwareVerified,false);
    assert.equal(matchRuntimeAdapter({...device,collections:[]}),null);
  }
});
test('every model uses its registered driver factory without sending I/O during selection', async () => {
  assert.equal(new Set(MOUSE_DRIVERS.map(driver => driver.id)).size, MOUSE_DRIVERS.length);
  const registered = MOUSE_DRIVERS.flatMap(driver => driver.adapterIds);
  assert.equal(new Set(registered).size, registered.length);
  for (const adapter of ADAPTER_CANDIDATES) {
    assert.equal(registered.filter(id => id === adapter.adapterId).length, 1);
    const device = Object.assign(new EventTarget(), descriptor(adapter), {
      productName:'A label must not select the driver', opened:false,
      open:async () => { throw new Error('Driver selection opened hardware'); },
      close:async () => { throw new Error('Driver selection closed hardware'); },
      sendReport:async () => { throw new Error('Driver selection sent a report'); },
      sendFeatureReport:async () => { throw new Error('Driver selection sent a feature report'); },
      receiveFeatureReport:async () => { throw new Error('Driver selection read a report'); },
    });
    const resolved = resolveMouseDriver(device);
    assert.ok(resolved?.driver.adapterIds.includes(adapter.adapterId));
    assert.equal(resolved.match.adapterId, adapter.adapterId);
    const session = createMouseSession(device, {confirmRead:true, timeoutMs:100});
    for (const action of ['connect','read','setDpi','setPollingRate','cancel','disconnect']) assert.equal(typeof session[action], 'function');
    await session.disconnect();
  }
});
test('unknown IDs never fall back to another driver even with a known product label', () => {
  const device = {...descriptor(ADAPTER_CANDIDATES[0]), vendorId:0xabcd, productId:0xffff, productName:'Logitech G203'};
  assert.equal(resolveMouseDriver(device), null);
  assert.throws(() => createMouseSession(device), /未匹配/);
  assert.equal(resolveMouseDriver({...device,vendorId:'1133'}), null);
});
test('KO-ONE catalog preserves exact admission while describing newly connected controls', () => {
  for(const [productId,connection] of [[0x006a,'wired'],[0x006b,'receiver']]) {
    const adapter=ADAPTER_CANDIDATES.find(item=>item.vendorId===0x373e&&item.productId===productId);
    assert.equal(adapter.adapterId,`koone-${connection}-config`);
    assert.equal(adapter.writeMode,'experimental-device');
    assert.equal(adapter.hardwareVerified,false);
    assert.equal(COMPX_DEVICES[`373e:${productId.toString(16)}`][2],2);
    const device=descriptor(adapter), match=matchPublicAdapter(device);
    assert.equal(match.adapterId,adapter.adapterId);assert.equal(match.target,2);
    assert.equal(match.hardwareVerified,false);
    for(const usage of [1,2]) assert.equal(matchPublicAdapter({...device,collections:[{...device.collections[0],usage}]}),null);
    assert.equal(matchPublicAdapter({...device,collections:[{...device.collections[0],usagePage:0xff00}]}),null);
    assert.equal(matchPublicAdapter({...device,productId:String(productId)}),null);
    const view=buildCatalogView([record(0x373e,productId)],false);
    assert.equal(view[0].status,'experimental-controls');
    assert.equal(filterCatalog(view,{...EMPTY_CATALOG_FILTERS,status:'supported'}).length,0);
    for(const feature of ['read-dpi','read-polling','read-battery','read-firmware','write-dpi','write-polling']) {
      assert.equal(filterCatalog(view,{...EMPTY_CATALOG_FILTERS,feature,connection}).length,1);
    }
    const description=adapterFunctions(adapter,true);
    // Gated on the model marker, not a firmware version: see the KOONE_MODEL_ID
    // comment in koone-session.ts. The copy must not re-introduce a version pin.
    assert.match(description,/the 006A model marker and profile 1/);
    assert.doesNotMatch(description,/firmware 1\.7\.1\.14/);
    assert.match(description,/active stage/);
    assert.match(description,/performance, power, colors, five-button actions, keyboard shortcuts and three device-macro slots/);
    assert.match(description,/all-profile references/);
    assert.match(description,/deletion/);
    if(connection==='receiver') {
      assert.match(description,/from actual replies/);
      assert.match(description,/Unread capabilities remain unknown/);
    } else assert.match(description,/not per-control hardware validation/);
  }
});
test('Razer and Pulsar USB matching retains numeric-only product IDs', () => {
  for (const adapter of ADAPTER_CANDIDATES.filter(a=>['razer-viper-v4-config','pulsar-vmouse-config'].includes(a.adapterId))) {
    const device=descriptor(adapter);
    for(const productId of [String(adapter.productId),[adapter.productId],{toString:()=>String(adapter.productId)}]) assert.equal(matchRuntimeAdapter({...device,productId}),null);
  }
});
test('Sora V2 fixed-rate connections stay out of change-polling results', () => {
  for (const productId of [0xae11,0xae12,0xae13,0xae14,0xae15,0xae16,0xae1c,0xae8c,0xae8a]) {
    const view=buildCatalogView([record(0x1915,productId)],false);
    assert.equal(filterCatalog(view,{...EMPTY_CATALOG_FILTERS,feature:'read-polling'}).length,1);
    assert.equal(filterCatalog(view,{...EMPTY_CATALOG_FILTERS,feature:'write-dpi'}).length,1);
    assert.equal(filterCatalog(view,{...EMPTY_CATALOG_FILTERS,feature:'write-polling'}).length,[0xae8c,0xae8a].includes(productId)?1:0);
  }
});
test('new OpenMouse-derived controls retain shared-receiver and interface limits', () => {
  const m6=ADAPTER_CANDIDATES.find(row=>row.vendorId===0x3434 && row.productId===0xd029);
  assert.ok(m6);
  assert.match(adapterFunctions(m6,true),/shared Link-KM/);
  assert.match(adapterFunctions(m6,false),/其他配对型号尚未确认/);
  const nape={...descriptor(m6),collections:[{usagePage:0xff60,usage:0x61,inputReports:[report(0,32)],outputReports:[report(0,32)],featureReports:[],children:[]}]};
  assert.equal(matchPublicAdapter(nape),null);
  assert.equal(ADAPTER_CANDIDATES.some(row=>row.vendorId===0x33e4 && row.productId===0x3854),false);
  const receiver=buildCatalogView([record(0x33e4,0x3854,{brand:'G-Wolves',model:'HTX Ultra receiver',upstreamVerified:true})],false);
  assert.equal(receiver[0].status,'not-adapted');
  assert.equal(filterCatalog(receiver,{...EMPTY_CATALOG_FILTERS,feature:'write-dpi'}).length,0);
});

test('new G-Wolves Feature0 endpoints route separately from the report-8 variant', () => {
  for (const productId of [0x5608,0x5617]) {
    const adapter=ADAPTER_CANDIDATES.find(row=>row.vendorId===0x33e4&&row.productId===productId);
    assert.ok(adapter);
    assert.equal(adapter.adapterId,'compx-page-config');
    assert.equal(matchPublicAdapter(descriptor(adapter))?.adapterId,'compx-page-config');
    assert.match(adapterFunctions(adapter,true),/seven independent X\/Y DPI stages/);
    assert.match(adapterFunctions(adapter,true),/four-part debounce, SPDT, competitive mode/);
    assert.match(adapterFunctions(adapter,true),/DPI colors\/effects and named button actions/);
    assert.equal(catalogSupport(record(0x33e4,productId)).matches.length,1);
  }
  const old=ADAPTER_CANDIDATES.find(row=>row.vendorId===0x33e4&&row.productId===0x5618);
  assert.equal(old.adapterId,'gwolves-htx-config');
  assert.equal(matchPublicAdapter({...descriptor(old),productId:0x5617}),null);
});
test('same name or non-USB identifiers never imply adapter support', () => {
  assert.equal(catalogSupport(record(0x046d,0xc089,{model:'Logitech G102'})).matches.length,0);
  for (const identityKind of ['keyboard','demo','demo-usb-product','protocol-reply','protocol-reply-id','unknown']) assert.equal(catalogSupport(record(0x361d,0x0100,{identityKind})).matches.length,0);
  assert.equal(catalogSupport(record(0x361d,0x0100,{identityKind:'receiver-or-accessory'})).matches.length,1);
});
test('Rival 3 and Nape catalog controls expose only established telemetry and exact interfaces', () => {
  for (const adapter of ADAPTER_CANDIDATES.filter(row=>['steelseries-rival3','keychron-nape-pro'].includes(row.adapterId))) {
    const device=descriptor(adapter);
    assert.equal(matchPublicAdapter(device)?.adapterId,adapter.adapterId);
    const view=buildCatalogView([record(adapter.vendorId,adapter.productId)],false);
    assert.equal(view[0].status,'experimental-controls');
    assert.equal(filterCatalog(view,{...EMPTY_CATALOG_FILTERS,feature:'read-firmware'}).length,1);
    assert.equal(filterCatalog(view,{...EMPTY_CATALOG_FILTERS,feature:'read-battery'}).length,0);
    assert.equal(filterCatalog(view,{...EMPTY_CATALOG_FILTERS,status:'supported'}).length,0);
    const description=adapterFunctions(adapter,true);
    if(adapter.adapterId==='steelseries-rival3') assert.match(description,/firmware 0\.81 only/);
    else assert.match(description,/trackball.*exactly one active Nape Pro/);
  }
  const receiver=ADAPTER_CANDIDATES.find(row=>row.adapterId==='keychron-nape-pro'&&row.connection==='receiver');
  assert.equal(receiver.productId,0xd026);
  assert.equal(matchPublicAdapter({...descriptor(receiver),productId:0xd029}),null);
  const wired=ADAPTER_CANDIDATES.find(row=>row.adapterId==='keychron-nape-pro'&&row.connection==='wired');
  const wrongChannel=descriptor(wired);wrongChannel.collections[0].usagePage=0xffc1;wrongChannel.collections[0].usage=1;
  assert.equal(matchPublicAdapter(wrongChannel),null);
});
test('multiple USB IDs preserve partial coverage and deduplicate identities', () => {
  const item = record(0x37b0,9);item.identifiers.push({vendorId:0x37b0,productId:0xffff},{vendorId:0x37b0,productId:9});
  const result = catalogSupport(item);assert.equal(result.partial,true);assert.equal(result.matches.length,1);assert.equal(result.matches[0].productId,9);
});
test('catalog rows show scoped feature coverage and keep USB identifiers in the connection selector', () => {
  const devices = [record(0x361d,0x0100,{id:'ulx',model:'ULX',identityKind:'receiver-or-accessory',identifiers:[{vendorId:0x361d,productId:0x0100},{vendorId:0x361d,productId:0x0101}]}),record(0x046d,0xc084,{id:'g102',model:'G102'}),record(0x1532,0xffff,{id:'unknown',model:'Unadapted'})];
  const html = renderToStaticMarkup(React.createElement(CompatibilityCatalog,{onConnect:()=>{},initialData:{devices,stats:{devices:3,sources:1,upstreamVerified:3,mouseLabValidated:0},pagination:{offset:0,limit:40,total:3,hasMore:false},hardwareControlAvailable:false}}));
  const rows = [...html.matchAll(/<tr class="compatibility-record"[^>]*>([\s\S]*?)<\/tr>/g)].map(match=>match[1]);
  const ulx=rows.find(row=>row.includes('<span>ULX</span>'));const g102=rows.find(row=>row.includes('<span>G102</span>'));const unknown=rows.find(row=>row.includes('<span>Unadapted</span>'));
  assert.match(ulx,/实验性调节/);assert.equal((ulx.match(/data-coverage="partial"/g)||[]).length,4);
  assert.doesNotMatch(ulx,/data-coverage="available"/);assert.match(ulx,/仅部分连接/);
  assert.match(g102,/实验性调节/);assert.equal((g102.match(/data-coverage="available"/g)||[]).length,4);
  assert.equal((unknown.match(/data-coverage="unavailable"/g)||[]).length,6);assert.match(unknown,/aria-label="尝试识别 Unadapted"/);
  assert.match(g102,/调节 DPI · 识别后可尝试/);assert.match(g102,/读取 DPI · 识别后可尝试/);
  assert.match(ulx,/<option value=""[^>]*>[^<]*2 个编号<\/option>/);
  assert.match(ulx,/<option[^>]+>接收器 · 361D:0100<\/option>/);
  assert.doesNotMatch(g102,/<select/);assert.match(g102,/class="compatibility-connection-label"/);
  assert.equal((g102.match(/<td[ >]/g)||[]).length,4);
  assert.match(g102,/aria-label="尝试连接 G102"/);assert.doesNotMatch(g102,/class="compatibility-(?:connect|status)"/);
  assert.doesNotMatch(ulx,/class="compatibility-usb"|读取和修改 DPI、回报率/);
  assert.doesNotMatch(html,/<strong>0<\/strong><span>已验证支持<\/span>|已验证可用/);
  assert.match(html,/<details class="compatibility-brand-group"/);
  assert.equal((html.match(/<details class="compatibility-brand-group" open/g)||[]).length,1);
  assert.match(html,/完整目录适配概览/);assert.match(html,/已有真机验证记录/);
});

const sourceRecords=(await Promise.all(['openmouse-catalog','vendor-catalog'].map(async name=>{const snapshot=JSON.parse(await readFile(new URL(`../data/upstream/${name}.json`,import.meta.url),'utf8'));return snapshot.records.map(item=>({...item,sourceId:snapshot.id}));}))).flat();
test('complete source catalog preserves rows and adds exactly missing runtime USB candidates',()=>{
  const view=buildCatalogView(sourceRecords);
  const supplemental=view.filter(item=>item.record.sourceId==='driverless-adapters');
  assert.equal(view.length,sourceRecords.length+supplemental.length);
  const sourceUsb=new Set(sourceRecords.filter(row=>['usb-product','receiver','receiver-or-accessory','vendor-declared-transport'].includes(row.identityKind)).flatMap(row=>row.identifiers.map(id=>`${id.vendorId}:${id.productId}`)));
  const expected=ADAPTER_CANDIDATES.filter(candidate=>!sourceUsb.has(`${candidate.vendorId}:${candidate.productId}`));
  assert.deepEqual(supplemental.flatMap(row=>row.record.identifiers.map(id=>`${id.vendorId}:${id.productId}`)).sort(),expected.map(id=>`${id.vendorId}:${id.productId}`).sort());
  assert.equal(catalogCounts(view).supported,0);
  assert.equal(new Set(view.flatMap(item=>item.support.matches.map(adapter=>`${adapter.vendorId}:${adapter.productId}`))).size,ADAPTER_CANDIDATES.length);
  assert.ok(catalogBrands(view).length>=30);
  assert.equal(catalogBrands(view).filter(brand=>brand.key==='lamzu').length,1);
});
test('non-USB records do not suppress missing adapters and duplicate source identities remain separate',()=>{
  const records=[record(0x046d,0xc084,{id:'one',sourceId:'source-a'}),record(0x046d,0xc084,{id:'one',sourceId:'source-b'}),record(0x3710,0x9604,{id:'protocol',identityKind:'protocol-reply'})];
  const view=buildCatalogView(records);
  assert.equal(view.filter(item=>item.record.id==='one').length,2);
  assert.equal(view.filter(item=>item.record.sourceId==='driverless-adapters' && item.record.identifiers[0].productId===0x9604).length,1);
});
test('filters cover late-page brands and USB formats with all conditions applied before pagination',()=>{
  const view=buildCatalogView(sourceRecords);
  for(const query of ['046D:C084','0x046D:0xC084','046D / C084']) {
    const result=filterCatalog(view,{...EMPTY_CATALOG_FILTERS,query,brand:'logitech',feature:'write-dpi',connection:'wired'});
    assert.equal(result.length,1);assert.equal(result[0].record.identifiers[0].productId,0xc084);
  }
  const lamzu=filterCatalog(view,{...EMPTY_CATALOG_FILTERS,brand:'LaMzU'});
  assert.ok(lamzu.length>40);assert.ok(lamzu.every(item=>item.brandKey==='lamzu'));
  assert.ok(filterCatalog(view,{...EMPTY_CATALOG_FILTERS,query:'Zaunkoenig'}).length>0);
  assert.ok(filterCatalog(view,{...EMPTY_CATALOG_FILTERS,query:'0x3710:0x9604'}).length>0);
});
test('source verification, declared specifications and missing connection claims never invent runtime support',()=>{
  const records=[record(1,1,{id:'verified',upstreamVerified:true,capabilities:{maxDpi:30000,pollingRate:8000}}),record(1,2,{id:'unverified',upstreamVerified:false}),record(1,3,{id:'unmarked',upstreamVerified:null})];
  const view=buildCatalogView(records);
  assert.equal(filterCatalog(view,{...EMPTY_CATALOG_FILTERS,status:'supported'}).length,0);
  assert.deepEqual(filterCatalog(view,{...EMPTY_CATALOG_FILTERS,source:'unverified'}).map(item=>item.record.id),['unverified']);
  assert.deepEqual(filterCatalog(view,{...EMPTY_CATALOG_FILTERS,source:'unmarked'}).map(item=>item.record.id),['unmarked']);
  assert.equal(filterCatalog(view,{...EMPTY_CATALOG_FILTERS,source:'verified',feature:'write-dpi'}).length,0);
  assert.equal(filterCatalog(view,{...EMPTY_CATALOG_FILTERS,source:'verified',connection:'wired'}).length,0);
  assert.equal(filterCatalog(view,{...EMPTY_CATALOG_FILTERS,source:'verified',connection:'unknown'}).length,1);
});
test('USB, connection and function filters cannot combine capabilities from two different candidates',()=>{
  const mixed=record(0x046d,0xc084,{identifiers:[{vendorId:0x046d,productId:0xc084},{vendorId:0x1532,productId:0x00e6},{vendorId:1,productId:2}]});
  const view=buildCatalogView([mixed],false);
  assert.equal(filterCatalog(view,{...EMPTY_CATALOG_FILTERS,query:'1532:00E6',feature:'write-dpi'}).length,1);
  assert.equal(filterCatalog(view,{...EMPTY_CATALOG_FILTERS,query:'046D:C084',connection:'receiver',feature:'write-dpi'}).length,0);
  const read=filterCatalog(view,{...EMPTY_CATALOG_FILTERS,query:'1532:00E6',connection:'receiver',feature:'read-battery'});
  assert.equal(read.length,1);assert.equal(read[0].status,'experimental-controls');assert.equal(read[0].support.matches.length,1);
  assert.equal(filterCatalog(view,{...EMPTY_CATALOG_FILTERS,query:'0001:0002',status:'not-adapted'}).length,1);
});
const paged=(offset,records=sourceRecords,extra={})=>({devices:records.slice(offset,offset+200),sources:[{id:'fixture',commit:'stable'}],stats:{devices:records.length,sources:1,upstreamVerified:0,mouseLabValidated:0},pagination:{offset,limit:200,total:records.length,hasMore:offset+200<records.length},hardwareControlAvailable:false,...extra});
test('loader obtains every unfiltered source page before returning a complete snapshot',async()=>{
  const requests=[];
  const full=await loadCompleteCatalog(async params=>{requests.push(params.toString());assert.deepEqual([...params.keys()].sort(),['limit','offset']);return paged(Number(params.get('offset')));});
  assert.deepEqual(requests,['limit=200&offset=0','limit=200&offset=200','limit=200&offset=400']);
  assert.equal(full.devices.length,594);assert.equal(full.pagination.hasMore,false);
});
test('loader rejects failed, duplicate, incomplete or cross-revision pages',async()=>{
  await assert.rejects(loadCompleteCatalog(async params=>{const offset=Number(params.get('offset'));if(offset===400)throw new Error('fixture failure');return paged(offset);}),/fixture failure/);
  await assert.rejects(loadCompleteCatalog(async params=>{const offset=Number(params.get('offset'));const result=paged(offset);if(offset===200)result.devices[0]=sourceRecords[0];return result;}),/Incomplete catalog snapshot/);
  await assert.rejects(loadCompleteCatalog(async params=>{const offset=Number(params.get('offset'));return paged(offset,sourceRecords,offset===200?{sources:[{id:'fixture',commit:'changed'}]}:{});}),/Catalog changed/);
  await assert.rejects(loadCompleteCatalog(async params=>{const offset=Number(params.get('offset'));const result=paged(offset);if(offset===400)result.devices=[];return result;}),/Incomplete catalog snapshot/);
});

test('unspecified wireless is never inferred to mean Bluetooth',()=>{
  const view=buildCatalogView([record(1,1,{id:'wireless',declaredConnection:'wireless'}),record(1,2,{id:'high-rate',declaredConnection:'wireless-high-rate'}),record(1,3,{id:'bluetooth',declaredConnection:'bluetooth'}),record(1,4,{id:'unknown',model:'Bluetooth mouse'})],false);
  assert.deepEqual(filterCatalog(view,{...EMPTY_CATALOG_FILTERS,connection:'bluetooth'}).map(item=>item.record.id),['bluetooth']);
  assert.deepEqual(filterCatalog(view,{...EMPTY_CATALOG_FILTERS,connection:'wireless'}).map(item=>item.record.id).sort(),['high-rate','wireless']);
  assert.deepEqual(filterCatalog(view,{...EMPTY_CATALOG_FILTERS,connection:'unknown'}).map(item=>item.record.id),['unknown']);
});
