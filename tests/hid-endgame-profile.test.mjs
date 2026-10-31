import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {EndgameProfileMemoryDevice as Device,endgameProfileChannel} from './helpers/endgame-profile-memory-device.mjs';

const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false}});
after(() => vite.close());
const {createEndgameProfileSession,matchEndgameProfileAdapter}=await vite.ssrLoadModule('/lib/protocols/endgame-profile-session.ts');
const codec=await vite.ssrLoadModule('/lib/protocols/endgame-profile-codec.ts');
const {ENDGAME_PROFILE_CANDIDATES}=await vite.ssrLoadModule('/lib/protocols/endgame-profile-candidates.ts');
const {canApplyHardwareCommand,canDispatchHardwareCommand}=await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const {canDispatchHardwareWrite}=await vite.ssrLoadModule('/lib/protocols/control-actions.ts');
const create=(device,options={}) => createEndgameProfileSession(device,{confirmRead:true,timeoutMs:40,...options});
const tick=() => new Promise(resolve => setTimeout(resolve,0));
const word=(bytes,offset) => new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint16(offset,true);
const fingerprint=pages => JSON.stringify(Object.fromEntries(Object.entries(pages).map(([page,bytes]) => [page,[...bytes]])));

test('profile family matches only the three source-derived IDs and unique FFA1:A5 report 0',() => {
  for (const candidate of ENDGAME_PROFILE_CANDIDATES) {const d=new Device();d.productId=candidate.productId;assert.equal(matchEndgameProfileAdapter(d).model,candidate.model);}
  for (const mutate of [d=>d.vendorId=1,d=>d.productId=0x1910,d=>d.productId=0x1964,d=>d.productId=0x1980,
    d=>d.collections[0].usage=1,d=>d.collections[0].usagePage=0xff01,d=>d.collections[0].featureReports[0].items[0].reportCount=65,
    d=>d.collections[0].featureReports[0].reportId=1,d=>d.collections.push(endgameProfileChannel()),d=>d.collections[0].featureReports.push(d.collections[0].featureReports[0])]) {
    const d=new Device();mutate(d);assert.equal(matchEndgameProfileAdapter(d),null);assert.equal(d.sends.length,0);
  }
});
test('explicit read consent precedes opening and initialization',async() => {
  const d=new Device(),s=createEndgameProfileSession(d);await assert.rejects(s.connect(),/confirmation/);
  assert.equal(d.opens,0);assert.equal(d.sends.length,0);await s.disconnect();
});
for (const candidate of ENDGAME_PROFILE_CANDIDATES) test(`${candidate.model} reads active profile and contextual controls without SET52`,async() => {
  const d=new Device();d.productId=candidate.productId;const s=create(d);
  try {
    const state=await s.connect();assert.equal(state.hardwareVerified,false);assert.equal(state.telemetry.firmware,'1.6.40');
    assert.equal(state.telemetry.activeProfile,3);assert.equal(state.activeDpiStage.current,2);assert.equal(state.dpi.current,800);assert.equal(state.dpi.axes,'x');
    assert.deepEqual(state.telemetry.dpiStages[1],{x:800,y:900});assert.equal(state.pollingRate.current,1000);
    assert.equal(state.dpi.max,candidate.dpiMax);assert.equal(state.dpi.values.includes(10050),false);assert.equal(state.dpi.values.includes(10100),true);
    assert.equal(state.settingGroups.some(group=>group.id==='endgame-rgb'),candidate.rgb);assert.equal(state.macros,undefined);
    assert.equal(d.writes,0);assert.ok(d.sends.every(packet=>[19,17,51].includes(packet[1])));
    assert.equal(state.buttonActions.buttons.length,5);assert.equal(state.buttonActions.keyboard.usages.length,79);
  } finally {await s.disconnect();}
});
test('native-prefix and offset DataViews remain exact; short or extra frames reject',async() => {
  const d=new Device();d.prefix=true;d.replyOffset=5;const s=create(d);
  try {assert.equal((await s.connect()).dpi.current,800);} finally {await s.disconnect();}
  for (const size of [0,63,66]) assert.throws(()=>codec.decodeEndgameProfileFeature(new DataView(new ArrayBuffer(size))));
  const wrong=new Uint8Array(65);wrong[0]=1;assert.throws(()=>codec.decodeEndgameProfileFeature(new DataView(wrong.buffer)));
});
test('every profile edit uses native save order and independent full readback before publication',async() => {
  const d=new Device(),s=create(d);const states=[];s.addEventListener('statechange',event=>states.push(event.detail));
  try {
    await s.connect();const before=structuredClone(d.activePages),inactive=fingerprint(d.profiles[0]);const start=d.sends.length;
    const after=await s.setDpi(1600,{confirm:true});
    assert.equal(after.dpi.current,1600);assert.equal(after.telemetry.dpiY,900);assert.equal(states.length,2);
    assert.deepEqual(d.writePackets.map(packet=>packet[3]),[1,2,3,4,6,0]);
    assert.ok(d.writePackets.every(packet=>packet[4]===2&&packet[5]===2&&packet[6]===3));
    const expected=structuredClone(before);new DataView(expected[0].buffer).setUint16(6,1601,true);
    assert.equal(fingerprint(d.activePages),fingerprint(expected));assert.equal(fingerprint(d.profiles[0]),inactive);
    const transaction=d.sends.slice(start),lastSet=transaction.findLastIndex(packet=>packet[1]===52);
    assert.ok(transaction.slice(lastSet+1).filter(packet=>packet[1]===51).length>=12);
    assert.equal(word(d.activePages[2],12),'課'.charCodeAt(0));
  } finally {await s.disconnect();}
});
test('linked DPI changes preserve hidden stored Y while projecting linked axes',async() => {
  const d=new Device(),s=create(d);try {
    await s.connect();const state=await s.setDpiStage(1,1250,{confirm:true});
    assert.equal(word(d.activePages[3],4),400);assert.deepEqual(state.telemetry.dpiStages[0],{x:1250,y:1250});
    assert.equal(state.dpiStageControls.stageAxes[1],'xy');assert.equal(state.dpiStageControls.stageAxes[2],'x');
  } finally {await s.disconnect();}
});
test('full X/Y group retains enabled slots and selects independent encoding for unequal axes',async() => {
  const d=new Device(),s=create(d);try {
    const state=await s.connect(),command={kind:'settingGroup',groupId:'endgame-stage-3-axes',values:{x:1800,y:2000}};
    assert.equal(canDispatchHardwareCommand(state,s,command),true);
    const pending=s.setSettingGroup(command.groupId,command.values,{confirm:true});command.values.x=2200;
    const after=await pending;assert.deepEqual(after.telemetry.dpiStages[2],{x:1800,y:2000});
    assert.equal(word(d.activePages[0],8),1800);assert.equal(word(d.activePages[3],8),2001);assert.equal(after.activeDpiStage.options.includes(3),false);
  } finally {await s.disconnect();}
});
test('stage modes preserve hidden Y, protect active slot and permit source-supported stage switching',async() => {
  const d=new Device(),s=create(d);try {
    await s.connect();await s.setSettingGroup('endgame-stage-2-mode',{enabled:1,independent:0},{confirm:true});
    assert.equal(word(d.activePages[3],6),900);
    const linked=await s.read();assert.equal(linked.dpi.axes,'xy');assert.equal(linked.telemetry.dpiY,800);
    const split=await s.setSettingGroup('endgame-stage-2-mode',{enabled:1,independent:1},{confirm:true});assert.equal(split.telemetry.dpiY,900);
    const count=d.writes;await assert.rejects(s.setSettingGroup('endgame-stage-2-mode',{enabled:0,independent:1},{confirm:true}));assert.equal(d.writes,count);
    await s.setActiveDpiStage(4,{confirm:true});await s.setSettingGroup('endgame-stage-2-mode',{enabled:0,independent:1},{confirm:true});
    assert.equal(word(d.activePages[0],6),800);assert.equal((await s.read()).activeDpiStage.current,4);
  } finally {await s.disconnect();}
});
test('sensor flags, colors and LOD preserve every unrelated page byte',async() => {
  const d=new Device(),s=create(d);try {
    await s.connect();const expected=structuredClone(d.activePages);
    await s.setSettingGroup('endgame-motion-smooth',{enabled:1},{confirm:true});
    await s.setSettingGroup('endgame-ripple',{enabled:1},{confirm:true});
    await s.setSettingGroup('endgame-slam',{enabled:1},{confirm:true});
    await s.setAngleSnapping(true,{confirm:true});await s.setLiftOffDistance(2,{confirm:true});
    await s.setDpiColor(3,{r:213,g:34,b:55},{confirm:true});
    new DataView(expected[0].buffer).setUint32(12,0x40003000|32|64|32768|8,true);
    expected[0][23]=2;expected[0][29]=213;expected[0][33]=34;expected[0][37]=55;
    assert.equal(fingerprint(d.activePages),fingerprint(expected));assert.equal(d.writes,36);
  } finally {await s.disconnect();}
});
test('RGB group changes enable bit plus effect bytes without touching DPI stage colors',async() => {
  const d=new Device(),s=create(d);try {
    await s.connect();const expected=structuredClone(d.activePages);
    const values={enabled:0,mode:4,r:27,g:45,b:81,brightness:63,speed:72};
    const after=await s.setSettingGroup('endgame-rgb',values,{confirm:true});
    expected[6].set([4,27,45,81,63,28],4);new DataView(expected[0].buffer).setUint32(12,0x40002000,true);
    assert.equal(fingerprint(d.activePages),fingerprint(expected));
    assert.equal(after.settingGroups.find(group=>group.id==='endgame-rgb').fields.find(field=>field.key==='enabled').current,0);
  } finally {await s.disconnect();}
});
test('keyboard uses page-qualified little-endian words and all eight modifiers, then clears only its binding',async() => {
  const d=new Device(),s=create(d);try {
    const state=await s.connect();assert.equal(canApplyHardwareCommand(state,{kind:'keyboardBinding',button:4,binding:{usage:4,modifiers:165}}),true);
    const after=await s.setKeyboardBinding(4,{usage:4,modifiers:165},{confirm:true});
    assert.equal(word(d.activePages[1],10),0x0704);assert.equal(d.activePages[1][21],165);assert.equal(d.activePages[0][42],7);
    assert.deepEqual(after.buttonActions.buttons.find(button=>button.id===4).keyboard,{usage:4,modifiers:165});
    await s.setButtonAction(4,'dpi-up',{confirm:true});assert.equal(word(d.activePages[1],10),0);assert.equal(d.activePages[1][21],0);assert.equal(d.activePages[0][42],10);
    await assert.rejects(s.setKeyboardBinding(1,{usage:4,modifiers:0},{confirm:true}));
    await assert.rejects(s.setKeyboardBinding(4,{usage:0x704,modifiers:0},{confirm:true}));
  } finally {await s.disconnect();}
});
test('unknown raw DPI and binding values stay readable and do not suppress unrelated controls',async() => {
  const d=new Device();new DataView(d.activePages[0].buffer).setUint16(6,802,true);d.activePages[0][41]=7;
  new DataView(d.activePages[1].buffer).setUint16(8,0x1234,true);const s=create(d);
  try {
    const state=await s.connect();assert.equal(state.dpi,undefined);assert.equal(state.dpiStageControls.stages.length,3);assert.equal(state.pollingRate.current,1000);
    assert.match(state.buttonActions.buttons[0].current,/raw/);assert.equal(state.featureIssues[0].feature,'dpi');
    await s.setDpiColor(2,{r:1,g:2,b:3},{confirm:true});await s.setPollingRate(500,{confirm:true});
    await s.setButtonAction(3,'middle-click',{confirm:true});assert.equal(word(d.activePages[0],6),802);assert.equal(d.opened,true);
  } finally {await s.disconnect();}
});
test('unknown RGB and polling values hide only their controls and remain byte-preserved',async() => {
  const d=new Device();d.activePages[6][4]=33;d.activePages[0][18]=99;const s=create(d);
  try {
    const state=await s.connect();assert.equal(state.pollingRate,undefined);assert.equal(state.settingGroups.some(group=>group.id==='endgame-rgb'),false);
    await s.setDpiStage(1,800,{confirm:true});assert.equal(d.activePages[6][4],33);assert.equal(d.activePages[0][18],99);
  } finally {await s.disconnect();}
});
test('an unavailable optional firmware response leaves independently read profile controls usable',async() => {
  const d=new Device();d.onSend=packet=>{if(packet[1]===17){d.replies.push(d.response(99));return false;}};const s=create(d);
  try {const state=await s.connect();assert.equal(state.telemetry.firmware,undefined);assert.match(state.featureIssues[0].message,/Firmware/);assert.equal((await s.setPollingRate(500,{confirm:true})).pollingRate.current,500);} finally {await s.disconnect();}
});
test('invalid targets, missing consent and equal values never write',async() => {
  const d=new Device(),s=create(d);try {
    const state=await s.connect();state.dpi.max=65535;state.buttonActions.keyboard.usages.push({usage:99,label:{zh:'fake',en:'fake'}});
    for (const action of [()=>s.setDpi(1600),()=>s.setDpi(10050,{confirm:true}),()=>s.setDpiStage(0,800,{confirm:true}),()=>s.setActiveDpiStage(3,{confirm:true}),()=>s.setPollingRate(8000,{confirm:true}),()=>s.setButtonAction(3,'custom-app',{confirm:true}),()=>s.setSettingGroup('endgame-stage-1-axes',{x:800},{confirm:true}),()=>s.setKeyboardBinding(3,{usage:99,modifiers:0},{confirm:true})]) await assert.rejects(action());
    await s.setDpi(800,{confirm:true});await s.setPollingRate(1000,{confirm:true});await s.setLiftOffDistance(1,{confirm:true});
    assert.equal(d.writes,0);assert.equal(d.opened,true);
  } finally {await s.disconnect();}
});
test('volatile wireless GET tails do not conflict with the five-byte preserved wireless write page',async() => {
  const d=new Device(),s=create(d);try {await s.connect();assert.ok(d.volatileTick>=2);await s.setDpiStage(1,800,{confirm:true});assert.ok(d.volatileTick>=6);assert.equal(d.writePackets.find(packet=>packet[3]===4)[8],0);} finally {await s.disconnect();}
});
for (const fault of ['ack','readback','profile','unrelated-byte']) test(`write ${fault} fault stops the transaction with no success publication`,async() => {
  const d=new Device(),s=create(d);let publications=0;s.addEventListener('statechange',()=>publications++);
  try {
    await s.connect();
    if(fault==='ack')d.afterWrite=()=>{d.replies[d.replies.length-1]=d.response(99);};
    if(fault==='readback')d.ignoreWrites=true;
    if(fault==='profile')d.afterWrite=packet=>{if(packet[3]===0)d.activeProfile=1;};
    if(fault==='unrelated-byte')d.afterWrite=packet=>{if(packet[3]===0)d.activePages[0][49]^=1;};
    await assert.rejects(s.setDpi(1600,{confirm:true}),/partially/);assert.equal(publications,1);assert.equal(d.writes,fault==='ack'?1:6);
    await assert.rejects(s.read());assert.equal(d.opened,false);
  } finally {await s.disconnect();}
});
test('stale displayed snapshots and queued commands cannot overwrite another configuration',async() => {
  const d=new Device(),s=create(d);try {
    await s.connect();d.activePages[0][49]^=1;
    await assert.rejects(s.setDpi(1600,{confirm:true}),/displayed/);assert.equal(d.writes,0);
  } finally {await s.disconnect();}
  const next=create(d);try {
    await next.connect();const results=await Promise.allSettled([next.setDpi(1600,{confirm:true}),next.setPollingRate(500,{confirm:true})]);
    assert.equal(results[0].status,'fulfilled');assert.equal(results[1].status,'rejected');assert.match(results[1].reason.message,/requested/);assert.equal(d.writes,6);
  } finally {await next.disconnect();}
});
test('full reads are serialized and cannot publish a mixture of profiles',async() => {
  const d=new Device(),s=create(d);try {
    await s.connect();let active=0,max=0;
    d.onReceive=async()=>{active++;max=Math.max(max,active);await tick();active--;};
    await Promise.all([s.read(),s.read()]);assert.equal(max,1);
    d.onSend=packet=>{if(packet[1]===51&&packet[3]===3)d.activeProfile=1;};
    await assert.rejects(s.read(),/target|profile/i);assert.equal(d.writes,0);
  } finally {await s.disconnect();}
});
test('unmatched pages and malformed framing never authorize writes',async() => {
  for(const fault of ['page','length']) {
    const d=new Device();d.onSend=packet=>{if(packet[1]===51){const bytes=d.response(21,[6,4,4,5]);d.replies.push(bytes);return false;}};
    if(fault==='length')d.onReceive=()=>new DataView(new ArrayBuffer(63));
    const s=create(d);try {await assert.rejects(s.connect());assert.equal(d.writes,0);} finally {await s.disconnect();}
  }
});
test('cancellation after one SET stops remaining pages, readback and queued work',async() => {
  const d=new Device(),s=create(d);try {
    await s.connect();d.afterWrite=()=>s.cancel();
    const results=await Promise.allSettled([s.setDpi(1600,{confirm:true}),s.read()]);assert.ok(results.every(result=>result.status==='rejected'));
    assert.equal(d.writes,1);assert.equal(d.sends.at(-1)[1],52);assert.equal(d.opened,false);
  } finally {await s.disconnect();}
});
test('timeouts and physical disconnect terminate pending and queued operations',async() => {
  for(const fault of ['timeout','unplug']) {
    const d=new Device(),hid=new EventTarget(),s=create(d,{hidApi:hid});try {
      await s.connect();d.onReceive=()=>{if(fault==='unplug'){const event=new Event('disconnect');Object.assign(event,{device:d});hid.dispatchEvent(event);}return new Promise(()=>{});};
      const results=await Promise.allSettled([s.read(),s.setDpi(1600,{confirm:true})]);assert.ok(results.every(result=>result.status==='rejected'));assert.equal(d.writes,0);assert.equal(d.opened,false);
    } finally {await s.disconnect();}
  }
});
test('rejected or cancelled opens retain correct ownership and never close a later session',async() => {
  const d=new Device();let complete;d.open=()=>new Promise(resolve=>{complete=()=>{d.opened=true;resolve();};});
  const first=create(d),opening=first.connect();await tick();first.cancel();await assert.rejects(opening);
  const second=create(d);await assert.rejects(second.connect(),/another session/);await second.disconnect();
  await assert.rejects(first.disconnect(),/close timed out/);complete();await first.disconnect();assert.equal(d.sends.length,0);
  d.open=async()=>{d.opened=true;};const third=create(d);try {await third.connect();await first.disconnect();assert.equal(d.opened,true);} finally {await third.disconnect();}
});
test('close failure reserves the handle until an explicit retry succeeds',async() => {
  const d=new Device(),s=create(d);await s.connect();const normal=d.close.bind(d);d.close=async()=>{throw new Error('OS close failed');};
  await assert.rejects(s.disconnect(),/OS close failed/);assert.equal(d.opened,true);
  const other=create(d);await assert.rejects(other.connect(),/another session/);await other.disconnect();assert.equal(d.opened,true);
  d.close=normal;await s.disconnect();assert.equal(d.opened,false);
});

// A synchronous publication subscriber can invalidate this session before the pending operation returns.
for(const operation of ["connect", "read", "write", "noop"])test('endgame-profile-session synchronous statechange cancellation rejects '+operation,async()=>{
  const d=new Device(),s=create(d);let state,published=0,disconnected=0,stoppedAt=0;
  const io=()=> (d.sends?.length??d.sent?.length??0)+(d.reads?.length??d.receiveCount??0);
  const writes=()=>d.writes;
  try{
    if(operation!=='connect')state=await s.connect();
    const beforeWrites=writes();s.addEventListener('disconnect',()=>disconnected++);
    s.addEventListener('statechange',()=>{published++;s.cancel();stoppedAt=io();},{once:true});
    const pending=operation==='connect'?s.connect():operation==='read'?s.read():s.setDpi(operation === 'noop' ? state.dpi.current : state.dpi.current === 800 ? 1600 : 800, {confirm:true});
    const queued=s.read();void queued.catch(()=>undefined);
    await assert.rejects(pending,/cancel|closed/i);await assert.rejects(queued,/cancel|closed/i);
    assert.equal(published,1);assert.equal(disconnected,1);assert.equal(io(),stoppedAt);
    if(operation==='noop')assert.equal(writes(),beforeWrites);
    if(operation==='write')assert.ok(writes()>beforeWrites);
    await assert.rejects(s.read(),/cancel|closed/i);assert.equal(io(),stoppedAt);
  }finally{await s.disconnect();assert.equal(d.opened,false);assert.equal(d.closes,1);}
});


// A completed close is observable during the operation; later asynchronous close is outside this check.
function observedHandleFixture() {
  const device = new Device(); let io = 0, closeAt, closes = 0;
  device.close = async () => { closes++; device.opened = false; };
  for (const method of ['sendReport', 'sendFeatureReport', 'receiveFeatureReport']) if (typeof device[method] === 'function') {
    const original = device[method].bind(device);
    device[method] = (...args) => { const ordinal = ++io; return Promise.resolve(original(...args)).then(reply => { if (ordinal === closeAt) void device.close(); return reply; }); };
  }
  const current = create(device, {timeoutMs:1000});
  return {device, current, io:()=>io, closes:()=>closes, closeOn:ordinal=>{closeAt=ordinal;}};
}
for (const operation of ['connect', 'read']) for (const fault of ['none', 'final-reply', 'state-observer']) test('Endgame profile observed handle '+operation+' '+fault, async () => {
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

for (const changed of [true, false]) test('Endgame profile observed handle subscriber '+(changed ? 'write' : 'no-op'), async () => {
  const h = observedHandleFixture(), current = h.current; let published = 0, disconnected = 0;
  try {
    const state = await current.connect();
    current.addEventListener('disconnect',()=>disconnected++);
    current.addEventListener('statechange',()=>{published++; void h.device.close();},{once:true});
    const [result] = await Promise.allSettled([current.setDpi(changed ? state.dpi.current === 1200 ? 1600 : 1200 : state.dpi.current, {confirm:true})]);
    if (!changed && published === 0) { assert.equal(result.status,'fulfilled'); assert.equal(disconnected,0); assert.equal(h.device.opened,true); return; }
    assert.equal(result.status,'rejected'); assert.match(result.reason.message,/closed before publication/);
    assert.equal(published,1); assert.equal(disconnected,1); assert.equal(h.device.opened,false);
    const stopped = h.io(); await assert.rejects(current.read(),/closed before publication/); assert.equal(h.io(),stopped);
  } finally { await current.disconnect(); assert.equal(h.device.opened,false); assert.equal(h.closes(),1); }
});
