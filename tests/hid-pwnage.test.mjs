import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {PwnageMemoryDevice as Device} from './helpers/pwnage-memory-device.mjs';

const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});
const codec=await vite.ssrLoadModule('/lib/protocols/pwnage-codec.ts');
const {createPwnageSession,matchPwnageAdapter}=await vite.ssrLoadModule('/lib/protocols/pwnage-session.ts');
const {createMouseSession,matchRuntimeAdapter}=await vite.ssrLoadModule('/lib/protocols/registry.ts');
const {performHardwareCommand}=await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const oracle=JSON.parse(await readFile(new URL('./fixtures/pwnage-native-settings.json',import.meta.url),'utf8'));
const nativeTimeout=globalThis.setTimeout;
globalThis.setTimeout=(fn,ms,...args)=>nativeTimeout(fn,ms===10?1:ms,...args);
after(async()=>{globalThis.setTimeout=nativeTimeout;await vite.close();});
const yes={confirm:true},hex=bytes=>Buffer.from(bytes).toString('hex');
const session=(d,options={})=>createPwnageSession(d,{confirmRead:true,...options});
for(const [index,row] of oracle.vectors.entries())test(`Pwnage native command ${index+1} matches original WASM`,()=>{
  const kind=row.name.includes('profile')?'profile':row.name.includes('motion')?'motion-sync':'sleep';
  const actual=row.name.startsWith('set_')?codec.encodePwnageWrite(kind,...row.args):codec.encodePwnageRead(kind,...row.args);
  assert.equal(hex(actual),row.wireHex);assert.equal(row.wasmHex,row.wireHex);
});
for(const [index,row] of oracle.responses.entries())test(`Pwnage native response ${index+1} agrees with original parser`,()=>{
  const bytes=Uint8Array.from(Buffer.from(row.hex,'hex')),request=codec.encodePwnageRead(row.name,row.profile);
  const backing=new Uint8Array(80);backing.set(bytes,9);
  assert.equal(codec.decodePwnageValue(row.name,codec.decodePwnageReply(new DataView(backing.buffer,9,64),request)),row.parsed);
});
test('Pwnage matcher distinguishes V2 endpoints from other product families',()=>{
  for(const pid of [0x2001,0x2002,0x2003,0x2004,0x2005,0x2006,0x2007,0x2008]){const d=new Device();d.productId=pid;assert.equal(matchRuntimeAdapter(d).adapterId,'pwnage-stormbreaker-v2');}
  for(const pid of [0x2009,0x2010,0xb001,0xb002,0xb007,0xb008]){const d=new Device();d.productId=pid;assert.equal(matchPwnageAdapter(d),null);}
  for(const mutate of [d=>d.vendorId=0x1234,d=>d.collections[0].usagePage=1,d=>d.collections[0].featureReports[0].items[0].reportCount=63,d=>d.collections.push(d.collections[0])]){const d=new Device();mutate(d);assert.equal(matchPwnageAdapter(d),null);}
});
for(const pid of [0x2001,0x2002])for(const profile of [0,1,4])test(`Pwnage ${pid} profile ${profile} writes seconds and Motion Sync independently`,async()=>{
  const d=new Device();d.productId=pid;d.profile=profile;const s=createMouseSession(d,{confirmRead:true});
  try{
    const state=await s.connect();assert.equal(state.telemetry.activeProfile,profile+1);assert.equal(state.motionSync.current,true);assert.equal(state.hardwareVerified,false);
    assert.equal(state.dpi.current,400);assert.equal(state.pollingRate.current,1000);assert.equal(state.liftOffDistance.current,1);const before=structuredClone(d.profiles);
    const sleep=await performHardwareCommand(s,{kind:'settingGroup',groupId:'pwnage-sleep',values:{seconds:300}});
    assert.equal(sleep.telemetry.sleepTimeoutSeconds,300);assert.equal(d.writes().length,1);assert.equal(d.writes()[0][6],profile+1);
    const motion=await s.setMotionSync(false,yes);assert.equal(motion.motionSync.current,false);assert.equal(motion.telemetry.sleepTimeoutSeconds,300);
    assert.equal(d.writes().length,2);for(let i=0;i<5;i++)if(i!==profile)assert.deepEqual(d.profiles[i],before[i]);
    assert.equal(d.profiles[profile].sleep,300);assert.ok(d.sends.filter(b=>b[5]===0x87).length>=6);
  }finally{await s.disconnect();}
});
for(const [command,absent] of [[0x87,'sleep'],[0x89,'motion']])test(`Pwnage optional ${command} failure does not block the other setting`,async()=>{
  const d=new Device();d.unsupported.add(command);const s=session(d);
  try{const state=await s.connect();assert.equal(d.opened,true);assert.equal(state.featureIssues.length,1);
    if(absent==='sleep'){assert.equal(state.settingGroups?.some(g=>g.id==='pwnage-sleep'),false);assert.equal((await s.setMotionSync(false,yes)).motionSync.current,false);}
    else{assert.equal(state.motionSync,undefined);assert.equal((await s.setSettingGroup('pwnage-sleep',{seconds:90},yes)).telemetry.sleepTimeoutSeconds,90);}
    d.unsupported.clear();const restored=await s.read();assert.equal(restored.featureIssues,undefined);assert.ok(restored.motionSync);assert.ok(restored.settingGroups);
  }finally{await s.disconnect();}
});
test('Pwnage malformed descriptors return no candidate without throwing',()=>{
  for(const mutate of [d=>d.collections=[null],d=>d.collections[0].featureReports={},d=>d.collections[0].featureReports=[null],d=>d.collections[0].usagePage=NaN,d=>d.collections[0].usagePage=65536,d=>d.collections[0].featureReports[0].items=[null],d=>d.collections[0].featureReports[0].items={}]){
    const d=new Device();mutate(d);assert.equal(matchPwnageAdapter(d),null);assert.equal(d.sends.length,0);
  }
});
test('Pwnage validates the draft and confirmation without I/O',async()=>{
  const d=new Device(),s=session(d);await s.connect();const count=d.sends.length;
  for(const call of [()=>s.setMotionSync(false),()=>s.setMotionSync(1,yes),()=>s.setSettingGroup('pwnage-sleep',{seconds:0},yes),()=>s.setSettingGroup('pwnage-sleep',{seconds:1.5},yes),()=>s.setSettingGroup('pwnage-sleep',{seconds:65026},yes),()=>s.setSettingGroup('pwnage-sleep',{seconds:30,extra:1},yes),()=>s.setSettingGroup('other',{seconds:30},yes)])await assert.rejects(call);
  assert.equal(d.sends.length,count);await s.disconnect();
});
test('Pwnage same-value operations read again and do not write',async()=>{
  const d=new Device(),s=session(d);await s.connect();const count=d.sends.length;await s.setMotionSync(true,yes);await s.setSettingGroup('pwnage-sleep',{seconds:30},yes);
  assert.equal(d.writes().length,0);assert.ok(d.sends.length>count);await s.disconnect();
});
test('Pwnage profile movement before the write sends no SET',async()=>{
  const d=new Device(),s=session(d);await s.connect();d.profile=1;await assert.rejects(s.setMotionSync(false,yes),/changed/);assert.equal(d.writes().length,0);await s.disconnect();
});
test('Pwnage ignored SET is uncertain and never retried',async()=>{
  const d=new Device(),s=session(d);await s.connect();d.ignoreWrites=true;await assert.rejects(s.setSettingGroup('pwnage-sleep',{seconds:300},yes),/independent readback/);
  assert.equal(d.writes().length,1);await assert.rejects(s.setMotionSync(false,yes),/Read/);assert.equal(d.writes().length,1);await s.read();await s.disconnect();
});
test('Pwnage queued edits retain their invocation snapshot',async()=>{
  const d=new Device(),s=session(d);await s.connect();const first=s.setMotionSync(false,yes),second=s.setSettingGroup('pwnage-sleep',{seconds:300},yes);
  const result=await Promise.allSettled([first,second]);assert.equal(result[0].status,'fulfilled');assert.equal(result[1].status,'rejected');assert.equal(d.writes().length,1);await s.disconnect();
});
test('Pwnage post-write profile change and neighboring setting damage are detected',async()=>{
  for(const effect of [d=>d.profile=1,d=>d.profiles[0].sleep=500]){const d=new Device(),s=session(d);await s.connect();d.onWrite=()=>effect(d);
    await assert.rejects(s.setMotionSync(false,yes),/readback|profile changed/);assert.equal(d.writes().length,1);await s.disconnect();}
});
test('Pwnage bad optional lengths and values affect only their feature',async()=>{
  for(const fault of ['length','value','profile']){const d=new Device();
    if(fault==='length')d.onRead=q=>q[5]===0x89?new DataView(new ArrayBuffer(63)):undefined;
    else d.transform=(b,q)=>{if(q[5]===0x89)b[fault==='value'?7:6]=fault==='value'?2:4;};
    const s=session(d),state=await s.connect();assert.equal(state.motionSync,undefined);assert.equal(state.telemetry.sleepTimeoutSeconds,30);await s.disconnect();}
});
test('Pwnage transport failures close the session; rejected writes do not repeat',async()=>{
  const d=new Device(),s=session(d);await s.connect();d.onSend=()=>{throw new Error('Synthetic link loss');};await assert.rejects(s.setMotionSync(false,yes),/link loss/);
  assert.equal(d.writes().length,0);await s.disconnect();assert.equal(d.opened,false);
});
test('Pwnage ownership, cancellation and late opening reuse the common closer',async()=>{
  const d=new Device(),s=session(d);await s.connect();const other=session(d);await assert.rejects(other.connect(),/already open/);assert.equal(d.opened,true);
  d.onRead=()=>new Promise(()=>{});const read=s.read();s.cancel();await assert.rejects(read,/cancelled/);await s.disconnect();assert.equal(d.closes,1);
  const late=new Device();let release;late.onOpen=()=>new Promise(resolve=>release=resolve);const x=session(late,{timeoutMs:20});await assert.rejects(x.connect(),/timed out/);release();await x.disconnect();assert.equal(late.opened,false);
});
test('Pwnage unconfirmed reads and returned-state mutations never authorize hidden writes',async()=>{
  const d=new Device(),blocked=createPwnageSession(d);await assert.rejects(blocked.connect(),/confirmation/);assert.equal(d.sends.length,0);
  const s=session(d),state=await s.connect();state.motionSync.current=false;state.telemetry.activeProfile=5;await s.setMotionSync(false,yes);assert.equal(d.writes()[0][6],1);await s.disconnect();
});


// A completed close is observable during the operation; later asynchronous close is outside this check.
function observedHandleFixture() {
  const device = new Device(); let io = 0, closeAt, closes = 0;
  device.close = async () => { closes++; device.opened = false; };
  for (const method of ['sendReport', 'sendFeatureReport', 'receiveFeatureReport']) if (typeof device[method] === 'function') {
    const original = device[method].bind(device);
    device[method] = (...args) => { const ordinal = ++io; return Promise.resolve(original(...args)).then(reply => { if (ordinal === closeAt) void device.close(); return reply; }); };
  }
  const current = session(device, {timeoutMs:1000});
  return {device, current, io:()=>io, closes:()=>closes, closeOn:ordinal=>{closeAt=ordinal;}};
}
for (const operation of ['connect', 'read']) for (const fault of ['none', 'final-reply', 'state-observer']) test('Pwnage observed handle '+operation+' '+fault, async () => {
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

for (const changed of [true, false]) test('Pwnage observed handle subscriber '+(changed ? 'write' : 'no-op'), async () => {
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
