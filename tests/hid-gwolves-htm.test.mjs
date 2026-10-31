import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false}});
after(()=>vite.close());
const codec=await vite.ssrLoadModule('/lib/protocols/gwolves-htm-codec.ts');
const {HTM_ENDPOINTS,matchHtmAdapter,createHtmSession}=await vite.ssrLoadModule('/lib/protocols/gwolves-htm-session.ts');
const registry=await vite.ssrLoadModule('/lib/protocols/registry.ts');
const {canDispatchHardwareWrite}=await vite.ssrLoadModule('/lib/protocols/control-actions.ts');
const report=(reportId,reportCount)=>({reportId,items:[{reportSize:8,reportCount}]});
const collection=(id,length)=>({usagePage:0xff00,usage:1,featureReports:[report(id,length)],inputReports:[],outputReports:[],children:[]});
const channels=()=>[collection(5,5),collection(6,519)];
// Manually transcribed native offsets. No physical capture or vendor execution.
function profile(sensor=6){
  const bytes=Uint8Array.from({length:519},(_,i)=>(i*13+7)&255),body=bytes.subarray(7,507);
  body[0]=100;body[1]=sensor;body[2]=0x84;body[3]=0x23;
  for(let i=0;i<3;i++){body[5+i]=[0,7,119][i];body[15+i]=0;body[25+i]=[1,15,59][i];body[35+i]=0;}
  return bytes;
}
function view(bytes,id,prefix=false){
  const raw=prefix?Uint8Array.from([id,...bytes]):Uint8Array.from(bytes),backing=new Uint8Array(raw.length+11);
  backing.set(raw,5);return new DataView(backing.buffer,5,raw.length);
}
class Device extends EventTarget{
  vendorId=0x33e4;productId=0x6101;productName='Synthetic legacy HTM';collections=channels();opened=false;opens=0;closes=0;sends=[];reads=[];active=2;selected=2;payload=profile();prefix=false;
  async open(){this.opens++;this.opened=true;}
  async close(){this.closes++;this.opened=false;}
  async sendFeatureReport(id,data){
    assert.equal(this.opened,true);assert.equal(id,5);assert.equal(data.length,5);assert.deepEqual([...data.slice(1)],[0,0,0,0]);
    const bytes=[...data];assert.ok([2,17,33,49].includes(bytes[0]));this.sends.push(bytes);
    if(bytes[0]!==2)this.selected=(bytes[0]-1)/16;
    await this.onSend?.(bytes);
  }
  async receiveFeatureReport(id){
    assert.equal(this.opened,true);this.reads.push(id);if(this.onRead)return this.onRead(id);
    return this.reply(id);
  }
  reply(id){
    if(id===5)return view([0x99,this.active,0x55,0xaa,0xee],5,this.prefix);
    assert.equal(id,6);assert.equal(this.selected,this.active);return view(this.payload,6,this.prefix);
  }
}
const session=(device,extra={})=>createHtmSession(device,{confirmRead:true,timeoutMs:60,...extra});
test('HTM current and stored profile reads have literal native command bytes',()=>{
  assert.deepEqual([...codec.encodeHtmActiveProfileRead()],[2,0,0,0,0]);
  for(const [selected,command] of [[1,17],[2,33],[3,49]])assert.deepEqual([...codec.encodeHtmProfileRead(selected)],[command,0,0,0,0]);
  for(const value of [0,4,NaN,1.5,'2',null])assert.throws(()=>codec.encodeHtmProfileRead(value));
});
test('HTM report normalization uses exact lengths, IDs and DataView bounds',()=>{
  for(const prefix of [false,true]){
    assert.equal(codec.decodeHtmActiveProfile(view([99,3,4,5,6],5,prefix)),3);
    const decoded=codec.decodeHtmProfile(view(profile(),6,prefix));assert.equal(decoded.bytes.length,500);assert.equal(decoded.bytes[0],100);
  }
  for(const length of [0,4,7,518,520,521]){
    const bytes=new Uint8Array(length);
    assert.throws(()=>codec.decodeHtmProfile(view(bytes,6)));
  }
  assert.throws(()=>codec.decodeHtmProfile(view([4,...profile()],6)));
  for(const value of [0,4,255])assert.throws(()=>codec.decodeHtmActiveProfile(view([0,value,0,0,0],5)));
  assert.throws(()=>codec.decodeHtmActiveProfile(view([6,0,2,0,0,0],5)));
});
test('3360 zero code, separated high bytes and independent axes match the reviewed table',()=>{
  const data=profile(),before=data.slice(),decoded=codec.decodeHtmProfile(view(data,6));
  assert.deepEqual(decoded.dpi,{activeStage:2,stages:[{x:100,y:200},{x:800,y:1600},{x:12000,y:6000}]});
  assert.equal(decoded.pollingRate,1000);assert.equal(decoded.issues.length,0);
  decoded.bytes[0]=0;assert.deepEqual(data,before);
  data[7+15]=1;const bad=codec.decodeHtmProfile(view(data,6));assert.equal(bad.dpi,undefined);assert.equal(bad.pollingRate,1000);
});
test('disabled Y remains unknown while bad axes, rates and 3389 tables stay isolated',()=>{
  const data=profile();data[7+2]=0x64;data[7+25]=255;data[7+35]=255;
  assert.deepEqual(codec.decodeHtmProfile(view(data,6)).dpi.stages,[{x:100},{x:800},{x:12000}]);
  for(const sensor of [15,0,63]){
    const result=codec.decodeHtmProfile(view(profile(sensor),6));assert.equal(result.dpi,undefined);assert.equal(result.pollingRate,1000);assert.equal(result.issues[0].feature,'dpi');
  }
  for(const selected of [0,0x10,0x43,0x28]){const invalid=profile();invalid[10]=selected;const decoded=codec.decodeHtmProfile(view(invalid,6));assert.equal(decoded.dpi,undefined);assert.equal(decoded.pollingRate,1000);}
  const rate=profile();rate[9]=0x80;const decoded=codec.decodeHtmProfile(view(rate,6));assert.equal(decoded.pollingRate,undefined);assert.ok(decoded.dpi);
});
test('HTM consistency compares the documented 158-byte record without inventing header semantics',()=>{
  const original=codec.decodeHtmProfile(view(profile(),6));
  for(const index of [0,1,2,44,122,157]){const changed=structuredClone(original);changed.bytes[index]^=1;assert.equal(codec.sameHtmProfile(original,changed),false);}
  for(const index of [158,499]){const changed=structuredClone(original);changed.bytes[index]^=1;assert.equal(codec.sameHtmProfile(original,changed),true);}
  const changed=profile();changed[0]^=255;changed[518]^=255;assert.equal(codec.sameHtmProfile(original,codec.decodeHtmProfile(view(changed,6))),true);
});
test('three source-listed USB endpoints require the exact two mouse Feature channels',()=>{
  for(const row of HTM_ENDPOINTS){const d=Object.assign(new Device(),row);assert.equal(matchHtmAdapter(d).writeMode,'read-only');assert.equal(registry.resolveMouseDriver(d).driver.id,'gwolves-htm');}
  const combined=new Device();combined.collections=[{...channels()[0],featureReports:[report(5,5),report(6,519)]}];assert.equal(matchHtmAdapter(combined),null);
  for(const mutate of [d=>d.productId=0x6103,d=>d.productId='24833',d=>d.vendorId=0x3794,d=>d.collections.pop(),d=>d.collections[1].usagePage=0xff01,d=>d.collections[1].featureReports[0].reportId=4,d=>d.collections[1].featureReports[0].items[0].reportCount=1031,d=>d.collections.push(channels()[0]),d=>d.collections=[{...channels()[0],featureReports:[],children:channels()}]]){
    const d=new Device();mutate(d);assert.equal(matchHtmAdapter(d),null);assert.throws(()=>session(d));
  }
});
test('current profile and configured values reach the common read-only session without any settings SET',async()=>{
  for(const prefix of [false,true]){
    const d=new Device();d.prefix=prefix;const s=session(d);let states=0;s.addEventListener('statechange',()=>states++);
    try{
      const state=await s.connect();assert.equal(state.writeMode,'read-only');assert.equal(state.hardwareVerified,false);
      assert.deepEqual(state.telemetry,{activeProfile:2,pollingRateHz:1000,activeStage:2,dpiX:800,dpiY:1600,dpiStages:[{x:100,y:200},{x:800,y:1600},{x:12000,y:6000}]});
      assert.deepEqual(d.sends.map(row=>row[0]),[2,33,2,2,33,2]);assert.deepEqual(d.reads,[5,6,5,5,6,5]);assert.equal(states,1);
      const sent=d.sends.length;await assert.rejects(s.setDpi(800,{confirm:true}),/read-only/);await assert.rejects(s.setPollingRate(125,{confirm:true}),/read-only/);assert.equal(d.sends.length,sent);
      assert.equal(canDispatchHardwareWrite(state,s,'dpi',1600),false);assert.equal(canDispatchHardwareWrite(state,s,'pollingRate',125),false);
      state.telemetry.dpiX=1;assert.equal((await s.read()).telemetry.dpiX,800);assert.equal(states,2);
    }finally{await s.disconnect();}
  }
});
test('undefined Y and distribution-dependent DPI are not replaced by assumed values',async()=>{
  for(const sensor of [6,15]){
    const d=new Device();d.payload=profile(sensor);d.payload[9]=4;const s=session(d);
    try{const state=await s.connect();assert.equal(state.telemetry.dpiY,undefined);assert.equal(state.telemetry.dpiStages,undefined);assert.equal(state.telemetry.dpiX,sensor===6?800:undefined);assert.equal(state.telemetry.pollingRateHz,1000);}finally{await s.disconnect();}
  }
});
test('active-profile and defined-record changes reject mixed snapshots before publication',async()=>{
  for(const fault of ['active','record']){
    const d=new Device();let reads=0;d.onRead=id=>{const result=d.reply(id);if(id===6&&++reads===1){if(fault==='active')d.active=3;else d.payload[7+157]^=1;}return result;};
    const s=session(d);let states=0;s.addEventListener('statechange',()=>states++);
    await assert.rejects(s.connect(),/changed/);assert.equal(states,0);await s.disconnect();assert.equal(d.opened,false);
  }
});
test('one chooser selection binds split interfaces and either unplug closes both owned interfaces',async()=>{
  const command=new Device(),data=new Device();command.collections=[channels()[0]];data.collections=[channels()[1]];
  command.onSend=bytes=>{if(bytes[0]!==2)data.selected=(bytes[0]-1)/16;};
  data.sendFeatureReport=()=>assert.fail('The data interface cannot receive any settings SET');
  const group=registry.prepareMouseChooserSelection([command,data])[0];assert.notEqual(group,command);assert.notEqual(group,data);
  assert.equal(registry.prepareMouseChooserSelection([data,command])[0],group);
  const hidApi=new EventTarget(),s=session(group,{hidApi});
  await s.connect();assert.deepEqual(data.reads,[6,6]);assert.deepEqual(command.reads,[5,5,5,5]);
  const event=new Event('disconnect');Object.assign(event,{device:command});hidApi.dispatchEvent(event);await assert.rejects(s.read(),/disconnected/);await s.disconnect();
  assert.equal(command.opened,false);assert.equal(data.opened,false);
});
test('consent, transport failures, cancellation and competing ownership never launch settings writes',async()=>{
  const noConsent=new Device();await assert.rejects(createHtmSession(noConsent).connect(),/confirmation/);assert.equal(noConsent.opens,0);
  for(const fault of ['send','receive','cancel','descriptor']){
    const d=new Device(),s=session(d,{timeoutMs:25});
    if(fault==='send')d.onSend=()=>new Promise(()=>{});
    if(fault==='receive')d.onRead=()=>new Promise(()=>{});
    if(fault==='cancel')d.onSend=()=>s.cancel();
    if(fault==='descriptor')d.onSend=()=>{d.collections=[];};
    await assert.rejects(s.connect(),/timed out|cancelled|descriptor/);assert.equal(d.sends.length,1);await s.disconnect();
  }
  const d=new Device(),first=session(d);await first.connect();const second=session(d);await assert.rejects(second.connect(),/already open/);await second.disconnect();assert.equal(d.opened,true);await first.disconnect();
});
test('close failure remains retryable without closing a replacement session',async()=>{
  const d=new Device(),first=session(d);await first.connect();const finish=d.close.bind(d);d.close=async()=>{throw new Error('OS close refused');};
  await assert.rejects(first.disconnect(),/refused/);assert.equal(d.opened,true);d.close=finish;await first.disconnect();
  const next=session(d);await next.connect();await first.disconnect();assert.equal(d.opened,true);await next.disconnect();
});

// A synchronous publication subscriber can invalidate this session before the pending operation returns.
for(const operation of ["connect", "read"])test('gwolves-htm-session synchronous statechange cancellation rejects '+operation,async()=>{
  const d=new Device(),s=session(d);let state,published=0,disconnected=0,stoppedAt=0;
  const io=()=> (d.sends?.length??d.sent?.length??0)+(d.reads?.length??d.receiveCount??0);
  const writes=()=>0;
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
  const current = session(device, {timeoutMs:1000});
  return {device, current, io:()=>io, closes:()=>closes, closeOn:ordinal=>{closeAt=ordinal;}};
}
for (const operation of ['connect', 'read']) for (const fault of ['none', 'final-reply', 'state-observer']) test('HTM observed handle '+operation+' '+fault, async () => {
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
