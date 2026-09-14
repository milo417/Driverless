import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';

const root=fileURLToPath(new URL('..',import.meta.url));
const vite=await createServer({root,configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false}});
after(()=>vite.close());
const {ADAPTER_CANDIDATES,adapterFunctions}=await vite.ssrLoadModule('/lib/protocols/adapter-metadata.ts');
const {RAZER_BROWSER_CANDIDATES}=await vite.ssrLoadModule('/lib/protocols/razer-candidates.ts');

const evidence={
  dpi:/DPI/i,
  polling:/回报率/,
  lod:/(?:LOD|抬升|抬起)/i,
  debounce:/(?:消抖|去抖)/,
  'motion-sync':/Motion Sync/i,
  'angle-snapping':/直线(?:与波纹)?修正/,
  sleep:/休眠/,
  buttons:/(?:按键|[五六七5-7]\s*键|左右键|中键|前进\/后退键)/,
  macros:/宏/,
  lighting:/(?:灯光|灯效|颜色)/,
  battery:/电量/,
  firmware:/固件/,
  'angle-tuning':/角度/,
  ripple:/波纹/,
};

test('setting metadata uses supported vocabulary and has explicit Chinese evidence',()=>{
  assert.ok(ADAPTER_CANDIDATES.length>0);
  for(const adapter of ADAPTER_CANDIDATES){
    const label=`${adapter.adapterId} ${adapter.vendorId.toString(16)}:${adapter.productId.toString(16)}`;
    for(const bucket of ['features','conditionalFeatures','readOnlyFeatures']){
      assert.ok(Array.isArray(adapter[bucket]),`${label} missing ${bucket}`);
      assert.equal(new Set(adapter[bucket]).size,adapter[bucket].length,`${label} duplicates ${bucket}`);
      for(const feature of adapter[bucket])assert.ok(evidence[feature],`${label} uses unknown feature ${feature}`);
    }
    assert.equal(adapter.features.filter(feature=>adapter.conditionalFeatures.includes(feature)).length,0,`${label} overlaps evidence buckets`);
    const declared=new Set([...adapter.features,...adapter.conditionalFeatures]);
    assert.ok(declared.size>0,`${label} has no declared setting capability`);
    for(const feature of adapter.readOnlyFeatures)assert.ok(declared.has(feature),`${label} marks undeclared ${feature} read-only`);
    if(adapter.writeMode==='read-only')assert.deepEqual(new Set(adapter.readOnlyFeatures),declared,`${label} exposes writable settings in read-only mode`);
    const zh=adapterFunctions(adapter,false);
    for(const feature of declared)assert.match(zh,evidence[feature],`${label} declares ${feature} without Chinese wording evidence`);
  }
});

test('reply-, model-, firmware- and settings-dependent drivers do not claim guaranteed controls',()=>{
  const whollyConditional=new Set([
    'incott-gseries-config','pwnage-stormbreaker-v2','aula-native-eeprom','steelseries-aerox3',
    'valkyrie-m5-config','scyrox-config','mchose-mhub-config','pulsar-cmouse-config',
    'logitech-hidpp20-receiver','logitech-hidpp20-discovered','logitech-hidpp20-wired','atk-eeprom-config','steelseries-rival3',
    'compx-page-config','ninjutso-sora-v2',
  ]);
  for(const adapter of ADAPTER_CANDIDATES.filter(candidate=>whollyConditional.has(candidate.adapterId))) {
    assert.deepEqual(adapter.features,[],`${adapter.adapterId} must wait for device evidence`);
    assert.ok(adapter.conditionalFeatures.length>0,`${adapter.adapterId} lost its conditional capabilities`);
  }
  for(const adapter of ADAPTER_CANDIDATES.filter(candidate=>candidate.connection==='receiver'&&['keychron-m6-config','keychron-nape-pro'].includes(candidate.adapterId))) {
    assert.deepEqual(adapter.features,[],`${adapter.adapterId} receiver must identify the attached device`);
    assert.ok(adapter.conditionalFeatures.length>0,`${adapter.adapterId} receiver lost its conditional capabilities`);
  }
});

test('existing battery and firmware telemetry survives the vocabulary migration as read-only',()=>{
  const batteryAdapters=new Set(['koone-wired-config','koone-receiver-config','compx-page-readonly','compx-page-config','razer-viper-v4-config','pulsar-vmouse-config','ninjutso-sora-v2','keychron-m6-config','darmoshark-config','mchose-mhub-config','ksnake-x11-config']);
  const firmwareAdapters=new Set(['koone-wired-config','koone-receiver-config','compx-page-readonly','compx-page-config','pulsar-vmouse-config','ninjutso-sora-v2','steelseries-rival3','keychron-nape-pro','steelseries-aerox3','endgame-profile-config','valkyrie-m5-config','darmoshark-config','asus-wired-config','corsair-nxp-config','mchose-mhub-config','zaunkoenig-m2k-m3k-config','ksnake-x11-config']);
  const razerBattery=new Set(RAZER_BROWSER_CANDIDATES.filter(candidate=>candidate.battery).map(candidate=>candidate.productId));
  for(const adapter of ADAPTER_CANDIDATES){
    const declared=new Set([...adapter.features,...adapter.conditionalFeatures]);
    const needsBattery=batteryAdapters.has(adapter.adapterId)||(adapter.adapterId==='razer-mouse-config'&&razerBattery.has(adapter.productId));
    for(const feature of [...(needsBattery?['battery']:[]),...(firmwareAdapters.has(adapter.adapterId)?['firmware']:[])]){
      assert.ok(declared.has(feature),`${adapter.adapterId} ${adapter.productId.toString(16)} lost ${feature} telemetry`);
      assert.ok(adapter.readOnlyFeatures.includes(feature),`${adapter.adapterId} ${feature} telemetry must remain read-only`);
    }
  }
});
