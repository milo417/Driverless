import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});
const {matchIncottAdapter,createIncottSession}=await vite.ssrLoadModule('/lib/protocols/incott-session.ts');
const {matchRuntimeAdapter,createMouseSession}=await vite.ssrLoadModule('/lib/hid.ts');
const oracle=JSON.parse(await readFile(new URL('./fixtures/incott-official-setters.json',import.meta.url),'utf8'));
const realTimeout=globalThis.setTimeout;
// Only vendor pacing is accelerated; transport deadlines stay real.
globalThis.setTimeout=(fn,ms,...args)=>realTimeout(fn,[10,30,80,200].includes(ms)?1:ms,...args);
after(async()=>{globalThis.setTimeout=realTimeout;await vite.close();});
const yes={confirm:true},hex=b=>Buffer.from(b).toString('hex');
const channel=()=>({usagePage:0xff05,usage:1,children:[],inputReports:[],outputReports:[],featureReports:[{reportId:9,items:[{reportSize:8,reportCount:8}]}]});
class Device extends EventTarget {
  vendorId=0x093a;productId=0x622c;productName='Synthetic Incott';collections=[channel()];opened=false;closes=0;sends=[];prefix=false;
  identity=Uint8Array.of(0x8f,1,2,2,0xf0,0xf0,0,0);profile=0;rate=0;count=6;active=0;online=true;stageOpaque=[0xa1,0xa2,0xa3,0xa4,0xa5];
  data=Array.from({length:6},(_,i)=>({x:Uint8Array.of(0x82,0x55,7*(i+1),0,17+i,31+i,47+i,0xaa),y:Uint8Array.of(0x82,0x55,7*(i+1)+1,0,17+i,31+i,47+i,0xaa)}));
  async open(){this.opened=true;await this.onOpen?.();}
  async close(){this.closes++;this.opened=false;}
  writes(){return this.sends.filter(b=>b[0]<0x80);}
  async sendFeatureReport(id,bytes){
    assert.equal(id,9);assert.equal(bytes.length,8);const b=Uint8Array.from(bytes);this.sends.push(b);this.pending=b;
    if(await this.onSend?.(b)===false)return;
    if(b[0]>=0x80)return;
    if(this.ignoreWrite)return;
    if(b[0]===2){
      assert.ok(b[1]<6);assert.ok([0,1,2].includes(b[7]));
      for(const axis of b[7]===0?['x','y']:b[7]===1?['x']:['y']){this.data[b[1]][axis].set(b.slice(2,7),2);}
    }else if(b[0]===1){assert.ok(b[1]<7);assert.ok(b.slice(2).every(value=>value===0));this.rate=b[1];}
    else if(b[0]===3){assert.equal(b[1],this.count);assert.ok(b[2]<this.count);assert.ok(b.slice(3).every(value=>value===0));this.active=b[2];}
    else assert.fail(`Unverified write ${hex(b)}`);
    this.afterWrite?.(b);
  }
  async receiveFeatureReport(id){
    assert.equal(id,9);const b=this.pending;const overridden=await this.onReceive?.(b);if(overridden)return overridden;
    let bytes;
    if(b[0]===0x8f)bytes=this.identity.slice();
    else if(b[0]===0x8e){assert.equal(b[1],1);bytes=Uint8Array.of(0x8e,1,0,0,0,0,Number(this.online),0);}
    else if(b[0]===0x86){assert.equal(b[1],9);bytes=Uint8Array.of(0x86,9,this.profile,0,0,0,0,0);}
    else if(b[0]===0x81)bytes=Uint8Array.of(0x81,this.rate,0,0,0,0,0,0);
    else if(b[0]===0x83)bytes=Uint8Array.of(0x83,this.count,this.active,...this.stageOpaque);
    else if(b[0]===0x82){assert.ok([1,2].includes(b[2]));assert.ok(b[1]<6);bytes=this.data[b[1]][b[2]===1?'x':'y'].slice();}
    else assert.fail(`Unverified GET ${hex(b)}`);
    bytes=this.transform?.(bytes,b)??bytes;
    const backing=new Uint8Array(bytes.length+Number(this.prefix)+6);backing.fill(0x73);if(this.prefix)backing[3]=9;backing.set(bytes,3+Number(this.prefix));
    return new DataView(backing.buffer,3,bytes.length+Number(this.prefix));
  }
}
const session=(d,options={})=>createIncottSession(d,{confirmRead:true,timeoutMs:25,...options});
async function connected(device=new Device()){const s=session(device);return {device,s,state:await s.connect()};}

test('Incott requires two exact shared PIDs, unique FF05:1 and eight-byte feature 9',()=>{
  for(const pid of [0x622c,0x522c]){const d=new Device();d.productId=pid;assert.equal(matchIncottAdapter(d).discovery,'protocol-handshake');assert.equal(matchRuntimeAdapter(d).adapterId,'incott-gseries-config');}
  for(const mutate of [d=>d.vendorId=0x1234,d=>d.productId=0x622d,d=>d.collections[0].usage=4,d=>d.collections[0].usagePage=0xff04,d=>d.collections[0].featureReports[0].reportId=8,d=>d.collections[0].featureReports[0].items[0].reportCount=9,d=>d.collections.push(channel()),d=>d.collections[0].featureReports.push(d.collections[0].featureReports[0]),d=>d.collections[0].featureReports[0].items[0].reportSize=NaN]){const d=new Device();mutate(d);assert.equal(matchIncottAdapter(d),null);}
});
test('read consent, ownership and validation send nothing on rejection',async()=>{
  const d=new Device(),blocked=createIncottSession(d);await assert.rejects(blocked.connect(),/confirmation/);assert.equal(d.sends.length,0);assert.equal(d.opened,false);
  const {s}=await connected(d);const competing=session(d);await assert.rejects(competing.connect(),/already open/);assert.equal(d.opened,true);
  const count=d.sends.length;
  for(const call of [()=>s.setDpi(1000),()=>s.setDpiStage(0,800,yes),()=>s.setDpiStage(7,800,yes),()=>s.setDpiStage(1,801,yes),()=>s.setDpi(NaN,yes),()=>s.setDpi(32050,yes),()=>s.setPollingRate(333,yes),()=>s.setActiveDpiStage(0,yes),()=>s.setDpiTable([],yes),()=>s.setDpiTable(Array(6).fill({x:800,y:800,extra:0}),yes)])await assert.rejects(call);
  assert.equal(d.sends.length,count);await s.disconnect();assert.equal(d.closes,1);
});
for(const pid of [0x622c,0x522c])for(const tag of [0xf0,0xf1])test(`native six-stage X then Y reads, prefix and model identity ${pid}/${tag}`,async()=>{
  const d=new Device();d.productId=pid;d.prefix=true;d.identity[pid===0x522c?5:4]=tag;
  const {s,state}=await connected(d);try{
    assert.equal(state.model,'Incott G23');assert.equal(state.hardwareVerified,false);assert.equal(state.writeMode,'experimental-device');assert.equal(state.settingsTarget,'incott:0');
    assert.equal(state.dpiTable.axes,'independent');assert.equal(state.dpiTable.minStages,6);assert.equal(state.dpiTable.maxStages,6);assert.equal(state.dpiTable.max,tag===0xf0?32000:45000);
    assert.equal(state.telemetry.dpiStages.length,6);assert.equal(state.telemetry.dpiX,400);assert.equal(state.telemetry.dpiY,450);
    const queries=d.sends.filter(b=>b[0]===0x82);assert.equal(queries.length,24);
    const sweep=[...Array.from({length:6},(_,i)=>[i,1]),...Array.from({length:6},(_,i)=>[i,2])];
    assert.deepEqual(queries.map(b=>[b[1],b[2]]),[...sweep,...sweep]);assert.equal(d.writes().length,0);
    assert.equal(d.sends.filter(b=>b[0]===0x8e).length,pid===0x522c?4:0);
  }finally{await s.disconnect();}
});
for(const [model,name] of [[1,'Ghero'],[2,'G23'],[3,'G24'],[6,'G29'],[8,'G23V2'],[14,'G23V2'],[9,'FM23']])test(`GET8F resolves shared endpoint model ${model}`,async()=>{
  const d=new Device();d.identity[2]=model;const {s,state}=await connected(d);assert.equal(state.model,`Incott ${name}`);await s.disconnect();
});
test('unknown sensor hides DPI only; unknown model retains a read-only endpoint',async()=>{
  const d=new Device();d.identity[4]=0xf2;const {s,state}=await connected(d);try{
    assert.equal(state.dpi,undefined);assert.equal(state.pollingRate.current,1000);assert.equal(d.sends.some(b=>b[0]===0x82),false);
    assert.equal((await s.setPollingRate(500,yes)).pollingRate.current,500);await assert.rejects(()=>s.setDpi(800,yes),/unavailable/);
  }finally{await s.disconnect();}
  const unknown=new Device();unknown.identity[2]=42;const x=await connected(unknown);assert.equal(x.state.writeMode,'read-only');const count=unknown.sends.length;
  await assert.rejects(()=>x.s.setPollingRate(500,yes),/supported Incott identity/);assert.equal(unknown.sends.length,count);await x.s.disconnect();
});
for(const [index,vector] of oracle.vectors.filter(row=>row.method!=='setResolution').entries())test(`Incott active/rate SET matches original vendor oracle ${index+1}`,async()=>{
  const d=new Device();if(vector.method==='setDif')d.count=vector.args[1];
  const {s}=await connected(d);try{
    const current=vector.method==='setRte'?1000:0,target=vector.args[0];
    if(vector.method==='setRte')await s.setPollingRate(target,yes);else await s.setActiveDpiStage(target+1,yes);
    const writes=d.writes();assert.equal(writes.length,current===target?0:1);if(writes.length)assert.equal(hex(writes[0]),vector.hex[0]);
  }finally{await s.disconnect();}
});
for(const [index,vector] of oracle.vectors.filter(row=>row.method==='setResolution').entries())test(`Incott DPI routing matches original vendor oracle ${index+1}`,async()=>{
  const d=new Device();d.identity[4]=0xf1;for(const stage of d.data)for(const axis of ['x','y'])stage[axis].fill(0,4,7);
  const {s,state}=await connected(d);try{
    const values=structuredClone(state.telemetry.dpiStages),[stage,x,y]=vector.args;values[stage]={x:(x+1)*50,y:(y+1)*50};
    await s.setDpiTable(values,yes);assert.deepEqual(d.writes().map(hex),vector.hex);
  }finally{await s.disconnect();}
});
test('native X-only then Y-only writes preserve RGB, opaque bytes and the other five stages',async()=>{
  const {device:d,s,state}=await connected();try{
    const before=structuredClone(d.data),values=structuredClone(state.telemetry.dpiStages);values[3].x=1200;
    await s.setDpiTable(values,yes);assert.deepEqual([...d.writes()[0]],[2,3,23,0,20,34,50,1]);
    assert.deepEqual(d.data[3].y,before[3].y);assert.equal(d.data[3].x[1],0x55);assert.equal(d.data[3].x[7],0xaa);
    for(let i=0;i<6;i++)if(i!==3)assert.deepEqual(d.data[i],before[i]);
    values[3].y=1600;await s.setDpiTable(values,yes);assert.deepEqual([...d.writes()[1]],[2,3,31,0,20,34,50,2]);
    assert.equal(d.sends.some(b=>b[0]===6||b[0]===7),false);
    const writes=d.writes().length;await s.setDpiTable(values,yes);assert.equal(d.writes().length,writes);
  }finally{await s.disconnect();}
});
for(const [feature,command] of [['dpi',0x82],['polling-rate',0x81],['profile',0x86]])for(const fault of ['short','wrong-command','not-supported'])test(`Incott optional ${feature} ${fault} is isolated and refreshable`,async()=>{
  const d=new Device(),s=session(d);let disconnects=0;s.addEventListener('disconnect',()=>disconnects++);
  d.onReceive=b=>{if(b[0]===command&&fault==='not-supported')throw new DOMException('Optional GET unsupported','NotSupportedError');};
  d.transform=(reply,b)=>b[0]!==command?reply:fault==='short'?reply.slice(0,3):fault==='wrong-command'?Uint8Array.of(0xff,...reply.slice(1)):reply;
  try{
    const state=await s.connect();assert.ok(state.featureIssues.some(issue=>issue.feature===feature));assert.equal(disconnects,0);assert.equal(d.opened,true);
    if(feature==='dpi')assert.equal((await s.setPollingRate(500,yes)).pollingRate.current,500);
    if(feature==='polling-rate')assert.equal((await s.setDpi(800,yes)).dpi.current,800);
    if(feature==='profile'){assert.equal(state.writeMode,'read-only');await assert.rejects(()=>s.setPollingRate(500,yes));assert.equal(d.writes().length,0);}
    assert.equal(d.sends.filter(b=>b[0]===command).length,1);
    d.onReceive=undefined;d.transform=undefined;const recovered=await s.read();assert.equal(recovered.featureIssues.length,0);assert.equal(recovered.writeMode,'experimental-device');assert.equal(disconnects,0);
  }finally{await s.disconnect();}
});
test('bad sensor values, split RGB disagreement and changing snapshots cannot authorize DPI',async()=>{
  for(const fault of ['range','color','drift']){
    const d=new Device();let sweeps=0;
    d.transform=(reply,b)=>{if(b[0]===0x82){if(fault==='range'){reply[2]=255;reply[3]=255;}if(fault==='color'&&b[2]===2)reply[4]++;if(fault==='drift'&&b[1]===0&&b[2]===1&&++sweeps===2)reply[2]++;}return reply;};
    const {s,state}=await connected(d);assert.equal(state.dpi,undefined);await assert.rejects(()=>s.setDpi(800,yes),/unavailable/);assert.equal((await s.setPollingRate(500,yes)).pollingRate.current,500);await s.disconnect();
  }
});
test('displayed stage/profile and queued target changes reject before any SET',async()=>{
  for(const field of ['profile','active']){
    const {device:d,s}=await connected();d[field]=1;await assert.rejects(()=>s.setDpi(800,yes),/changed since display/);assert.equal(d.writes().length,0);await s.disconnect();
  }
  const {device:d,s}=await connected();const pending=s.setDpi(800,yes),stale=s.setDpi(1200,yes);
  await pending;await assert.rejects(()=>stale,/since this edit/);assert.equal(d.writes().length,1);await s.disconnect();
});
for(const fault of ['ignored','neighbor','profile','missing-target','second-write'])test(`Incott ${fault} after SET is uncertain and never retried`,async()=>{
  const {device:d,s,state}=await connected();let publications=0;s.addEventListener('statechange',()=>publications++);
  if(fault==='ignored')d.ignoreWrite=true;
  if(fault==='neighbor')d.afterWrite=()=>d.data[5].x[2]++;
  if(fault==='profile')d.afterWrite=()=>d.profile=1;
  if(fault==='missing-target')d.afterWrite=()=>d.transform=(reply,b)=>b[0]===0x82?reply.slice(0,2):reply;
  if(fault==='second-write')d.afterWrite=()=>{if(d.writes().length===1)d.ignoreWrite=true;};
  const values=structuredClone(state.telemetry.dpiStages);values[0]={x:1000,y:1500};values[1]={x:2000,y:2500};
  await assert.rejects(()=>fault==='second-write'?s.setDpiTable(values,yes):s.setDpi(800,yes),/was sent.*independent readback|profile changed/);
  assert.equal(d.writes().length,fault==='second-write'?2:1);assert.equal(publications,0);assert.equal(d.opened,true);
  await assert.rejects(()=>s.setDpi(1200,yes),/Refresh/);d.afterWrite=undefined;d.transform=undefined;d.ignoreWrite=false;
  await s.read();await s.disconnect();
});
test('receiver online loss and identity changes are checked around every sweep',async()=>{
  const d=new Device();d.productId=0x522c;let reads=0;d.transform=(reply,b)=>{if(b[0]===0x8e&&++reads===2)reply[6]=0;return reply;};
  const s=session(d);await assert.rejects(()=>s.connect(),/lost its online mouse/);assert.equal(d.writes().length,0);await s.disconnect();
  const changed=new Device();let identities=0;changed.transform=(reply,b)=>{if(b[0]===0x8f&&++identities===2)reply[2]=3;return reply;};
  const x=session(changed);await assert.rejects(()=>x.connect(),/identity or active profile changed/);assert.equal(changed.writes().length,0);await x.disconnect();
});
for(const fault of ['send-reject','receive-hang','unplug','descriptor'])test(`Incott ${fault} ends transport without queued writes`,async()=>{
  const d=new Device(),hid=new EventTarget(),s=session(d,{hidApi:hid});await s.connect();const sends=d.sends.length;
  if(fault==='send-reject')d.onSend=()=>{throw new Error('send failed');};
  if(fault==='receive-hang')d.onReceive=()=>new Promise(()=>{});
  if(fault==='descriptor')d.collections[0].usage=2;
  if(fault==='unplug')d.onSend=()=>{const event=new Event('disconnect');Object.assign(event,{device:d});hid.dispatchEvent(event);};
  const results=await Promise.allSettled([s.read(),s.setDpi(800,yes)]);assert.deepEqual(results.map(row=>row.status),['rejected','rejected']);assert.equal(d.writes().length,0);
  const stopped=d.sends.length;await assert.rejects(()=>s.read());assert.equal(d.sends.length,stopped);assert.ok(stopped<=sends+1);await s.disconnect();assert.equal(d.closes,1);
});
test('receiver rate limits and real registered session route remain explicit',async()=>{
  const d=new Device();d.productId=0x522c;d.identity[3]=1;const s=createMouseSession(d,{confirmRead:true,timeoutMs:25});
  const state=await s.connect();assert.equal(state.adapterId,'incott-gseries-config');assert.deepEqual(state.pollingRate.options,[1000,500,250,125]);
  const before=d.sends.length;await assert.rejects(()=>s.setPollingRate(8000,yes));assert.equal(d.sends.length,before);await s.disconnect();
});

// Synchronous publication callbacks may close the session before the method returns.
for (const [publicationModel, publicationOptions] of [['Incott', {}]]) for (const operation of ['connect', 'read', 'write', 'no-op']) test(`${publicationModel} publication cancellation wave5 ${operation}`, async () => {
  const device = new Device(); Object.assign(device, publicationOptions);
  const metrics = {io:0, closes:0, disconnects:0, published:0, cancelledAt:0};
  const mutations = () => device.writes().length;
  const edit = (s, state, changed) => s.setPollingRate(changed ? 500 : state.pollingRate.current, {confirm:true});
  for (const method of ['sendReport', 'sendFeatureReport', 'receiveFeatureReport']) if (typeof device[method] === 'function') {
    const original = device[method].bind(device); device[method] = (...args) => { metrics.io++; return original(...args); };
  }
  const close = device.close.bind(device); device.close = (...args) => { metrics.closes++; return close(...args); };
  const s = session(device);
  s.addEventListener('disconnect', () => metrics.disconnects++);
  let state;
  try {
    if (operation !== 'connect') state = await s.connect();
    const writesBefore = mutations();
    s.addEventListener('statechange', event => { state ??= event.detail; metrics.published++; metrics.cancelledAt = metrics.io; s.cancel(); });
    const pending = operation === 'connect' ? s.connect() : operation === 'read' ? s.read() : edit(s, state, operation === 'write');
    await assert.rejects(pending, /cancel/i);
    assert.equal(metrics.published, 1); assert.equal(metrics.disconnects, 1);
    assert.equal(metrics.io, metrics.cancelledAt, 'No protocol I/O after publication cancellation');
    if (operation === 'write') assert.ok(mutations() > writesBefore, 'Changed intent exercises native SET');
    else assert.equal(mutations(), writesBefore, 'Connect/read/no-op do not issue setting writes');
    const stoppedAt = metrics.io;
    await assert.rejects(s.read(), /cancel/i); await assert.rejects(s.connect(), /cancel/i);
    if (state) await assert.rejects(edit(s, state, true));
    s.cancel(); await s.disconnect(); await s.disconnect();
    assert.equal(metrics.io, stoppedAt); assert.equal(metrics.published, 1);
    assert.equal(metrics.disconnects, 1); assert.equal(metrics.closes, 1); assert.equal(device.opened, false);
  } finally { await s.disconnect(); }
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
for (const operation of ['connect', 'read']) for (const fault of ['none', 'final-reply', 'state-observer']) test('Incott observed handle '+operation+' '+fault, async () => {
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

for (const changed of [true, false]) test('Incott observed handle subscriber '+(changed ? 'write' : 'no-op'), async () => {
  const h = observedHandleFixture(), current = h.current; let published = 0, disconnected = 0;
  try {
    const state = await current.connect();
    current.addEventListener('disconnect',()=>disconnected++);
    current.addEventListener('statechange',()=>{published++; void h.device.close();},{once:true});
    const [result] = await Promise.allSettled([current.setPollingRate(changed ? state.pollingRate.options.find(value => value !== state.pollingRate.current) : state.pollingRate.current, {confirm:true})]);
    if (!changed && published === 0) { assert.equal(result.status,'fulfilled'); assert.equal(disconnected,0); assert.equal(h.device.opened,true); return; }
    assert.equal(result.status,'rejected'); assert.match(result.reason.message,/closed before publication/);
    assert.equal(published,1); assert.equal(disconnected,1); assert.equal(h.device.opened,false);
    const stopped = h.io(); await assert.rejects(current.read(),/closed before publication/); assert.equal(h.io(),stopped);
  } finally { await current.disconnect(); assert.equal(h.device.opened,false); assert.equal(h.closes(),1); }
});
