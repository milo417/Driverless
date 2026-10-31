import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {AulaMemoryDevice,aulaCollection,aulaFrame} from './helpers/aula-memory-device.mjs';

const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});
after(()=>vite.close());
const codec=await vite.ssrLoadModule('/lib/protocols/aula-codec.ts');
const {createAulaSession,matchAulaAdapter}=await vite.ssrLoadModule('/lib/protocols/aula-session.ts');
const {createMouseSession,matchRuntimeAdapter}=await vite.ssrLoadModule('/lib/protocols/registry.ts');
const {performHardwareCommand}=await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const oracle=JSON.parse(await readFile(new URL('./fixtures/aula-native-settings.json',import.meta.url),'utf8'));
const yes={confirm:true},hex=bytes=>Buffer.from(bytes).toString('hex');
const session=(device,options={})=>createAulaSession(device,{confirmRead:true,timeoutMs:35,...options});
const methods={Set_MS_MotionSync:'motion-sync',Set_MS_Angle:'angle-snapping',Set_MS_Ripple:'ripple',Set_MS_LOD:'lod',Set_MS_DebounceTime:'debounce',Set_MS_LightOffTime:'sleep'};
for(const v of oracle.writes)test(`AULA native ${v.method} ${v.value}`,()=>assert.equal(hex(codec.encodeAulaSetting(methods[v.method],v.value)),v.hex));
for(const v of oracle.identities)test(`AULA original identity ${v.cid}:${v.mid}:${v.type}`,()=>{
  assert.equal(hex(codec.encodeAulaIdentityRead()),v.frames[0].hex);
  const data=Uint8Array.of(0,0,0,0,v.cid,v.mid,v.type,0);
  if(!v.result)assert.throws(()=>codec.decodeAulaIdentity(data));
  else{const decoded=codec.decodeAulaIdentity(data);assert.ok(v.result.customName.startsWith(decoded.model));assert.equal(decoded.connection,[0,5].includes(v.type)?'receiver':'wired');}
});
test('AULA matches four native dispatch endpoints and excludes Axis, ATK and malformed collections',()=>{
  for(const pid of codec.AULA_PIDS){const d=new AulaMemoryDevice();d.productId=pid;assert.equal(matchRuntimeAdapter(d).adapterId,'aula-native-eeprom');}
  for(const mutate of [d=>d.productId=62741,d=>d.productId=62743,d=>d.productId=62722,d=>d.vendorId=0x1234,d=>d.collections[0].usage=1,d=>d.collections[0].usagePage=0xff04,d=>d.collections.push(aulaCollection()),d=>d.collections[0].inputReports[0].items[0].reportCount=17,d=>d.collections[0].outputReports[0].items[0].reportSize=NaN]){const d=new AulaMemoryDevice();mutate(d);assert.equal(matchAulaAdapter(d),null);}
  const d=new AulaMemoryDevice();d.collections=[{usagePage:1,usage:2,inputReports:[],outputReports:[],children:d.collections}];assert.equal(matchAulaAdapter(d),null);
});
for(const identity of oracle.identities.filter(v=>v.result))test(`AULA native model handshake ${identity.mid}:${identity.type} with six controls`,async()=>{
  const d=new AulaMemoryDevice();d.mid=identity.mid;d.type=identity.type;d.productId=[0,5].includes(d.type)?62933:62737;
  const s=session(d);try{const state=await s.connect();assert.equal(state.model,codec.decodeAulaIdentity(Uint8Array.of(0,0,0,0,132,d.mid,d.type)).model);
    assert.equal(state.hardwareVerified,false);assert.equal(state.writeMode,'experimental-device');assert.equal(state.motionSync.current,true);assert.equal(state.angleSnapping.current,false);
    assert.equal(state.liftOffDistance.current,1);assert.equal(state.debounce.current,8);assert.equal(state.telemetry.sleepTimeoutSeconds,30);assert.equal(state.settingGroups.length,2);
    assert.equal(state.dpi,undefined);assert.equal(state.pollingRate.current,125);assert.equal(d.writes().length,0);assert.equal(d.sends.filter(b=>b[0]===8).length,52);
  }finally{await s.disconnect();}
});
for(const [name,invoke,address,value] of [
  ['motion',s=>s.setMotionSync(false,yes),171,0],['angle',s=>s.setAngleSnapping(true,yes),175,1],['ripple',s=>s.setSettingGroup('aula-ripple',{enabled:1},yes),177,1],
  ['lod',s=>s.setLiftOffDistance(2,yes),10,2],['debounce',s=>s.setDebounce(0,yes),169,0],['sleep',s=>performHardwareCommand(s,{kind:'settingGroup',groupId:'aula-sleep',values:{seconds:900}}),173,90],
])test(`AULA ${name} single SET and independent full readback preserves neighboring data`,async()=>{
  const d=new AulaMemoryDevice(),s=session(d);try{await s.connect();const before=d.flash.slice();d.sends=[];await invoke(s);
    const expected=before.slice();expected[address]=value;expected[address+1]=(85-value)&255;assert.deepEqual(d.flash,expected);assert.equal(d.writes().length,1);
    const i=d.sends.findIndex(b=>b[0]===7);assert.equal(d.sends.slice(0,i).filter(b=>b[0]===8).length,52);assert.equal(d.sends.slice(i+1).filter(b=>b[0]===8).length,52);
  }finally{await s.disconnect();}
});
test('AULA consent and invalid values emit no traffic',async()=>{
  const d=new AulaMemoryDevice(),blocked=createAulaSession(d);await assert.rejects(blocked.connect(),/Confirm/);assert.equal(d.sends.length,0);
  const s=session(d);await s.connect();const before=d.sends.length;
  for(const call of [()=>s.setMotionSync(false),()=>s.setMotionSync(1,yes),()=>s.setDebounce(16,yes),()=>s.setDebounce(NaN,yes),()=>s.setLiftOffDistance(3,yes),()=>s.setSettingGroup('aula-sleep',{seconds:20},yes),()=>s.setSettingGroup('aula-ripple',{enabled:1,other:2},yes),()=>s.setDpi(800,yes),()=>s.setPollingRate(333,yes)])await assert.rejects(call);
  assert.equal(d.sends.length,before);await s.disconnect();
});
for(const fault of ['page','checksum','unknown-value','timeout'])test(`AULA ${fault} remains local and explicit refresh restores it`,async()=>{
  const d=new AulaMemoryDevice(),s=session(d);if(fault==='page')d.failedPages.add(170);if(fault==='unknown-value')d.scalar(171,2);
  if(fault==='checksum')d.transform=(frame,q)=>{if(q[0]===8&&q[3]===170)frame[15]^=1;return frame;};
  if(fault==='timeout')d.transform=(frame,q)=>q[0]===8&&q[3]===170?null:frame;
  try{const state=await s.connect();assert.equal(state.motionSync,undefined);assert.equal(state.liftOffDistance.current,1);assert.ok(state.featureIssues.some(x=>x.feature==='sensor'));
    assert.equal((await s.setLiftOffDistance(2,yes)).liftOffDistance.current,2);assert.equal(d.writes().length,1);assert.equal(d.opened,true);
    d.failedPages.clear();d.transform=undefined;d.scalar(171,1);assert.equal((await s.read()).motionSync.current,true);
  }finally{await s.disconnect();}
});
test('AULA unavailable profile permits reads but no writes and never invents profile zero',async()=>{
  const d=new AulaMemoryDevice();d.failedProfile=true;const s=session(d);try{const state=await s.connect();assert.equal(state.writeMode,'read-only');assert.equal(state.telemetry.activeProfile,undefined);assert.ok(state.motionSync);await assert.rejects(s.setMotionSync(false,yes));assert.equal(d.writes().length,0);
    d.failedProfile=false;assert.equal((await s.read()).writeMode,'experimental-device');await s.setMotionSync(false,yes);assert.equal(d.writes().length,1);
  }finally{await s.disconnect();}
});
for(const fault of ['ignored','neighbor','profile-after','readback-lost'])test(`AULA ${fault} does not publish success or repeat SET`,async()=>{
  const d=new AulaMemoryDevice(),s=session(d);try{await s.connect();let publishes=0;s.addEventListener('statechange',()=>publishes++);
    if(fault==='ignored')d.ignoreWrite=true;if(fault==='neighbor')d.afterWrite=()=>d.flash[100]^=1;if(fault==='profile-after')d.afterWrite=()=>d.profile=1;if(fault==='readback-lost')d.afterWrite=()=>d.failedPages.add(170);
    await assert.rejects(s.setMotionSync(false,yes),/readback|configuration|profile/);assert.equal(publishes,0);assert.equal(d.writes().length,1);assert.equal(d.opened,true);await assert.rejects(s.setLiftOffDistance(2,yes),/Refresh/);
  }finally{await s.disconnect();}
});
test('AULA queued edits bind invocation state; profile movement sends no SET',async()=>{
  const d=new AulaMemoryDevice(),s=session(d);try{await s.connect();const first=s.setMotionSync(false,yes),second=s.setLiftOffDistance(2,yes);await first;await assert.rejects(second,/changed/);assert.equal(d.writes().length,1);
    await s.read();d.profile=2;await assert.rejects(s.setLiftOffDistance(2,yes),/preflight/);assert.equal(d.writes().length,1);
  }finally{await s.disconnect();}
});
for(const fault of ['send-error','send-hang'])test(`AULA optional read never hides ${fault}`,async()=>{
  const d=new AulaMemoryDevice(),s=session(d);d.onSend=q=>{if(q[0]===8){if(fault==='send-error')throw Error('synthetic send failed');return new Promise(()=>{});}};
  await assert.rejects(s.connect(),/send failed|timed out/);await s.disconnect();assert.equal(d.writes().length,0);
});
test('AULA disconnected receivers and unknown identities never expose capabilities',async()=>{
  for(const mutate of [d=>d.mid=255,d=>{d.type=0;d.online=false;}]){const d=new AulaMemoryDevice();mutate(d);const s=session(d);await assert.rejects(s.connect());assert.equal(d.writes().length,0);await s.disconnect();}
});
test('AULA ownership, cancellation and late open use the shared closer',async()=>{
  const d=new AulaMemoryDevice(),s=session(d);await s.connect();const competing=session(d);await assert.rejects(competing.connect(),/already open/);assert.equal(d.opened,true);await s.disconnect();
  const late=new AulaMemoryDevice();let done;late.open=()=>new Promise(resolve=>{done=()=>{late.opened=true;resolve();};});const t=session(late);await assert.rejects(t.connect(),/timed out/);done();await t.disconnect();assert.equal(late.opened,false);assert.equal(late.closes,1);
});
test('AULA same-value edits do not write; returned state cannot mutate the internal snapshot',async()=>{
  const d=new AulaMemoryDevice(),s=createMouseSession(d,{confirmRead:true});try{const state=await s.connect();state.motionSync.current=false;state.telemetry.activeProfile=4;
    assert.equal((await s.setMotionSync(true,yes)).motionSync.current,true);assert.equal(d.writes().length,0);await s.setMotionSync(false,yes);assert.equal(d.writes().length,1);
  }finally{await s.disconnect();}
});


// A completed close is observable during the operation; later asynchronous close is outside this check.
function observedHandleFixture() {
  const device = new AulaMemoryDevice(); let io = 0, closeAt, closes = 0;
  device.close = async () => { closes++; device.opened = false; };
  for (const method of ['sendReport', 'sendFeatureReport', 'receiveFeatureReport']) if (typeof device[method] === 'function') {
    const original = device[method].bind(device);
    device[method] = (...args) => { const ordinal = ++io; return Promise.resolve(original(...args)).then(reply => { if (ordinal === closeAt) void device.close(); return reply; }); };
  }
  const current = session(device, {timeoutMs:1000});
  return {device, current, io:()=>io, closes:()=>closes, closeOn:ordinal=>{closeAt=ordinal;}};
}
for (const operation of ['connect', 'read']) for (const fault of ['none', 'final-reply', 'state-observer']) test('AULA observed handle '+operation+' '+fault, async () => {
  let normalTraffic;
  if (fault === 'final-reply') {
    const probe = observedHandleFixture();
    try { if (operation === 'read') await probe.current.connect(); const before = probe.io(); await probe.current[operation](); normalTraffic = probe.io() - before; }
    finally { await probe.current.disconnect(); }
  }
  const h = observedHandleFixture(); let published = 0, disconnected = 0;
  try {
    if (operation === 'read') await h.current.connect();
    h.current.addEventListener('disconnect',()=>disconnected++);
    h.current.addEventListener('statechange',()=>{published++; if (fault === 'state-observer') void h.device.close();});
    if (fault === 'final-reply') h.closeOn(h.io() + normalTraffic);
    if (fault === 'none') { await h.current[operation](); assert.equal(published,1); assert.equal(disconnected,0); assert.equal(h.device.opened,true); }
    else {
      await assert.rejects(h.current[operation](), /closed before publication/);
      assert.equal(published, fault === 'state-observer' ? 1 : 0); assert.equal(disconnected,1); assert.equal(h.device.opened,false);
      const stopped = h.io(); await assert.rejects(h.current.read(), /closed before publication/); assert.equal(h.io(),stopped);
    }
  } finally { await h.current.disconnect(); assert.equal(h.device.opened,false); assert.equal(h.closes(),1); }
});

for (const changed of [true, false]) test('AULA observed handle subscriber '+(changed ? 'write' : 'no-op'), async () => {
  const h = observedHandleFixture(), current = h.current; let published = 0, disconnected = 0;
  try {
    const state = await current.connect();
    current.addEventListener('disconnect',()=>disconnected++);
    current.addEventListener('statechange',()=>{published++; void h.device.close();},{once:true});
    const [result] = await Promise.allSettled([current.setMotionSync(changed ? !state.motionSync.current : state.motionSync.current, {confirm:true})]);
    if (!changed && published === 0) { assert.equal(result.status,'fulfilled'); assert.equal(disconnected,0); assert.equal(h.device.opened,true); return; }
    assert.equal(result.status,'rejected'); assert.match(result.reason.message,/closed before publication/);
    assert.equal(published,1); assert.equal(disconnected,1); assert.equal(h.device.opened,false);
    const stopped = h.io(); await assert.rejects(current.read(),/closed before publication/); assert.equal(h.io(),stopped);
  } finally { await current.disconnect(); assert.equal(h.device.opened,false); assert.equal(h.closes(),1); }
});
