import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false}});
after(()=>vite.close());
const {ADAPTER_CANDIDATES,adapterFunctions,catalogSupport}=await vite.ssrLoadModule('/lib/protocols/adapter-metadata.ts');
const {MOUSE_DRIVERS,matchRuntimeAdapter}=await vite.ssrLoadModule('/lib/protocols/registry.ts');
const rows=id=>ADAPTER_CANDIDATES.filter(row=>row.adapterId===id);
const report=(reportId,reportCount)=>({reportId,items:[{reportSize:8,reportCount}]});
function device(row){
  const collection={usagePage:0xff00,usage:1,featureReports:[],inputReports:[],outputReports:[],children:[]};
  if(row.adapterId==='incott-gseries-config')Object.assign(collection,{usagePage:0xff05,featureReports:[report(9,8)]});
  if(row.adapterId==='pwnage-stormbreaker-v2')collection.featureReports=[report(0,64)];
  if(row.adapterId==='aula-native-eeprom')Object.assign(collection,{usagePage:0xff02,usage:2,inputReports:[report(8,16)],outputReports:[report(8,16)]});
  return {vendorId:row.vendorId,productId:row.productId,collections:[collection]};
}
test('every registered driver has a candidate navigation entry',()=>{
  for(const driver of MOUSE_DRIVERS)assert.ok(ADAPTER_CANDIDATES.some(row=>driver.adapterIds.includes(row.adapterId)),`Missing candidate metadata for ${driver.id}`);
});
test('Incott, Pwnage and AULA retain their exact endpoint populations',()=>{
  const expected={
    'incott-gseries-config':[[0x093a,0x622c,'wired'],[0x093a,0x522c,'receiver']],
    'pwnage-stormbreaker-v2':Array.from({length:8},(_,i)=>[0x3662,0x2001+i,i%2?'receiver':'wired']),
    'aula-native-eeprom':[62737,62933,64310,64309].map(pid=>[0x3554,pid,'unknown']),
  };
  for(const [id,population] of Object.entries(expected))assert.deepEqual(rows(id).map(row=>[row.vendorId,row.productId,row.connection]).sort(),population.sort(),id);
});
test('candidate discovery remains descriptor-only with no support promotion',()=>{
  for(const id of ['incott-gseries-config','pwnage-stormbreaker-v2','aula-native-eeprom']){
    assert.ok(rows(id).length,id);
    for(const row of rows(id)){
      const d=device(row),match=matchRuntimeAdapter(d);
      assert.equal(match?.adapterId,id);assert.equal(match.connection,row.connection);assert.equal(match.hardwareVerified,false);
      assert.equal(matchRuntimeAdapter({...d,collections:[]}),null);
      assert.equal(catalogSupport({identityKind:'protocol-reply',identifiers:[d]}).matches.length,0);
      assert.equal(catalogSupport({identityKind:'usb-product',identifiers:[d]}).matches[0],row);
    }
  }
});
test('AULA metadata never advertises unimplemented DPI, firmware or battery controls',()=>{
  assert.equal(rows('aula-native-eeprom').length,4);
  for(const row of rows('aula-native-eeprom')){
    assert.deepEqual([...row.features],[]);
    assert.deepEqual([...row.conditionalFeatures],['polling','lod','debounce','motion-sync','angle-snapping','ripple','sleep']);
    for(const feature of ['dpi','firmware','battery'])assert.equal([...row.features,...row.conditionalFeatures,...(row.readOnlyFeatures??[])].includes(feature),false);
    assert.match(adapterFunctions(row,true),/DPI.*not implemented/);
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
