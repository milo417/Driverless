import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import {readFile} from 'node:fs/promises';
import { createServer } from 'vite';

const vite = await createServer({root:fileURLToPath(new URL('..', import.meta.url)), configFile:false, appType:'custom', optimizeDeps:{noDiscovery:true, include:[]}, server:{middlewareMode:true,hmr:false,ws:false}});
after(() => vite.close());
const codec = await vite.ssrLoadModule('/lib/protocols/compx-codec.ts');
const classicButtons = await vite.ssrLoadModule('/lib/protocols/compx-classic-buttons.ts');
const {matchCompxAdapter, createCompxSession} = await vite.ssrLoadModule('/lib/protocols/compx-session.ts');
const {COMPX_CONFIG_CANDIDATES:ALL_COMPX_CANDIDATES} = await vite.ssrLoadModule('/lib/protocols/compx-candidates.ts');
// This fixture describes the original LAMZU/WLMOUSE dialects. G-Wolves' seven
// slots and four-byte debounce response have a separate independent fixture.
const COMPX_CONFIG_CANDIDATES=ALL_COMPX_CANDIDATES.filter(candidate=>candidate.dialect!=='gwolves');
const channel = () => ({usagePage:0xffff, usage:0, inputReports:[], outputReports:[], featureReports:[{reportId:0, items:[{reportSize:8, reportCount:64}]}], children:[]});
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const makeFrame = (query, payload, status = 0xa1) => {
  const reply = new Uint8Array(64);
  reply.set([status, 0, query[2], payload.length, query[4], query[5]]);
  reply.set(payload, 6);
  return new DataView(reply.buffer);
};
const opaqueAck = (status = 0xa1, size = 64) => {
  const reply = new Uint8Array(size);
  if (size) reply[0] = status;
  if (size > 1) reply.fill(0xcc, 1);
  return new DataView(reply.buffer);
};

class Receiver extends EventTarget {
  vendorId = 0x373e; productId = 0x001d; productName = 'Synthetic LAMZU Maya X';
  opened = false; closes = 0; opens = 0; collections = [channel()]; sends = []; reads = 0; profile = 1;
  settings={buttonAssignments:Array.from({length:5},(_,i)=>({id:i+1,type:1,data:[i+1]})),hyperMode:0,trackingMode:0,lodCode:1,lodMode:0,sensorModel:2,debounce:4,motionSync:false,angleSnapping:false,rippleControl:0,dpiXy:0,angleTuning:0,sleepSeconds:300,dpiColors:Array.from({length:6},(_,i)=>({r:i*31,g:i*19,b:255-i*37}))};
  async open() { this.opens++; this.opened = true; }
  async close() { this.closes++; this.opened = false; }
  async sendFeatureReport(reportId, bytes) {
    assert.equal(reportId, 0); assert.equal(bytes.length, 64); assert.equal(this.opened, true);
    this.sends.push([...bytes]);
    if (this.onSend) return this.onSend(bytes);
  }
  async receiveFeatureReport(reportId) {
    assert.equal(reportId, 0); this.reads++;
    const q = this.sends.at(-1);
    if (this.onRead) return this.onRead(q);
    return this.response(q);
  }
  advancedResponse(q) {
    const v=this.settings;
    if(q[4]===3&&q[5]===128){assert.deepEqual(q.slice(6,11),[this.profile,q[7],0,255,10]);const row=v.buttonAssignments.find(row=>row.id===q[7]);assert.ok(row);return makeFrame(q,[this.profile,row.id,0,row.type,row.data.length,...row.data,...Array(10-row.data.length).fill(0)]);}
    const wl=this.vendorId===0x36a7;
    const replies={
      '1:143':[v.sensorModel],
      '1:136':[this.profile,v.lodCode,...(wl?[v.lodMode]:[])],
      '0:136':[this.profile,v.debounce],
      '1:137':[this.profile,Number(v.motionSync)],
      '1:132':[this.profile,Number(v.angleSnapping)],
      '1:138':[this.profile,v.rippleControl],
      '1:141':[this.profile,v.dpiXy],
      '1:139':[this.profile,v.hyperMode],
      '1:147':[this.profile,v.trackingMode],
      '1:148':[this.profile,v.angleTuning&255],
      '0:135':[this.profile,v.sleepSeconds>>8,v.sleepSeconds&255],
      '2:129':[this.profile,...v.dpiColors.flatMap(color=>[color.r,color.g,color.b])],
    };
    const payload=replies[`${q[4]}:${q[5]}`];
    return payload ? makeFrame(q,payload) : undefined;
  }
  response(q) {
    const advanced=this.advancedResponse(q);if(advanced)return advanced;
    const p = this.profile;
    const key = `${q[4]}:${q[5]}`;
    const responses = {
      '0:129':[0, 0, 0, 18, 0, 9],
      '0:131':[0, 100], '0:133':[p],
      '1:129':[p, 2, 1, 144, 1, 144, 7, 208, 6, 64],
      '1:130':[p, 2], '1:128':[p, 64],
    };
    assert.ok(responses[key], `Unexpected command ${key}`);
    return makeFrame(q, responses[key]);
  }
}
const r11=JSON.parse(await readFile(new URL('./fixtures/ko-one-r11-readback.json',import.meta.url),'utf8'));
class RecordedKoone extends Receiver {
  productId=0x006b;productName='Saved KO-ONE R11 capture replay';
  response(query) {
    const frame=r11.frames.find(item=>item.request[4]===query[4] && item.request[5]===query[5]);
    assert.ok(frame,'Only captured read commands may be requested');
    const request=[...frame.request],response=[...frame.response];
    // Replaying receiver bytes with the wired USB identity is synthetic;
    // current wired hardware independently confirms the same target 2.
    assert.deepEqual(query,request);
    return new DataView(Uint8Array.from(response).buffer);
  }
}
const sessionFor = (device, options = {}) => createCompxSession(device, {confirmRead:true, timeoutMs:80, ...options});

test('read request facts encode report payload without a report ID or settings write', () => {
  const q = codec.encodeCompxRead({target:2, operation:'dpi-stages', profile:1});
  assert.deepEqual([...q.slice(0, 8)], [0, 0, 2, 10, 1, 129, 1, 6]);
  assert.equal(q.length, 64); assert.ok(q.slice(8).every(byte => byte === 0));
  const firmware = codec.encodeCompxRead({target:0, operation:'firmware'});
  assert.deepEqual([...firmware.slice(0, 6)], [0, 0, 0, 16, 0, 129]);
  for (const query of [{target:1, operation:'firmware'}, {target:2, operation:'pair'}, {target:2, operation:'dpi-stages', profile:0}, {target:2, operation:'dpi-stage', profile:256}, {target:0, operation:'firmware', profile:1}]) assert.throws(() => codec.encodeCompxRead(query));
});

test('INCA documented DPI payload is big endian with no scale multiplication', () => {
  const payload = Uint8Array.from([1, 5, 1, 144, 1, 144, 7, 208, 7, 208, 6, 64, 6, 64, 12, 128, 12, 128, 25, 0, 25, 0]);
  assert.deepEqual(codec.decodeCompxDpiStages(payload, 1), [400, 2000, 1600, 3200, 6400].map(x => ({x, y:x})));
  assert.equal(codec.decodeCompxActiveStage(Uint8Array.from([1, 2]), 1, 5), 2);
});

test('strict parsers reject length overflow, bad profiles and unrecognised settings', () => {
  for (const p of [[1, 0], [2, 1, 3, 32, 3, 32], [1, 1, 0, 0, 3, 32], [1, 2, 3, 32, 3, 32]]) assert.throws(() => codec.decodeCompxDpiStages(Uint8Array.from(p), 1));
  for (const p of [[1, 0], [1, 3], [2, 1], [1]]) assert.throws(() => codec.decodeCompxActiveStage(Uint8Array.from(p), 1, 2));
  assert.throws(() => codec.decodeCompxBattery(Uint8Array.from([0, 101])));
  assert.throws(() => codec.decodeCompxBattery(Uint8Array.from([2, 50])));
  assert.throws(() => codec.decodeCompxPolling(Uint8Array.from([1, 3]), 1));
  assert.throws(() => codec.decodeCompxProfile(Uint8Array.from([0])));
  assert.throws(() => codec.decodeCompxFirmware(new Uint8Array(16)));
});

test('response correlation checks target, page, command, status and exact 64-byte length', () => {
  const spec = {target:2, operation:'profile'};
  const query = codec.encodeCompxRead(spec);
  assert.equal(codec.decodeCompxReply(makeFrame(query, [1]), spec).payload[0], 1);
  for (const [offset, value] of [[1, 1], [2, 0], [4, 1], [5, 1], [3, 59], [0, 0xff], [0, 0xa2]]) {
    const reply = makeFrame(query, [1]); reply.setUint8(offset, value);
    assert.throws(() => codec.decodeCompxReply(reply, spec));
  }
  for (const n of [0, 63, 65]) assert.throws(() => codec.decodeCompxReply(new DataView(new ArrayBuffer(n)), spec));
});

test('DataView offset is respected and ready payload is independent', () => {
  const spec = {target:2, operation:'profile'}; const bytes = new Uint8Array(80);
  bytes.set(new Uint8Array(makeFrame(codec.encodeCompxRead(spec), [1]).buffer), 8);
  const decoded = codec.decodeCompxReply(new DataView(bytes.buffer, 8, 64), spec);
  bytes[14] = 9; assert.equal(decoded.payload[0], 1);
});

test('only exact model identities and a unique 64-byte vendor feature channel match', () => {
  for (const [vid, pid] of [[0x373e, 0x6a], [0x373e, 0x6b], [0x373e, 0x1c], [0x373e, 0x1d], [0x373e, 0x1e], [0x37b0, 9], [0x37b0, 16]]) {
    const r = new Receiver(); r.vendorId = vid; r.productId = pid; assert.ok(matchCompxAdapter(r));
  }
  for (const mutate of [r => r.vendorId = 0x3554, r => r.productId = 0x47, r => { r.vendorId = 0x37b0; r.productId = 2; }, r => r.collections[0].featureReports[0].items[0].reportCount = 65, r => r.collections[0].featureReports[0].reportId = 1, r => r.collections[0].usagePage = 1, r => r.collections.push(channel()), r => r.collections[0].featureReports = [], r => { r.vendorId = 0x37b0; r.productId = 16; r.collections[0].usage = 1; }]) {
    const r = new Receiver(); mutate(r); assert.equal(matchCompxAdapter(r), null); assert.throws(() => sessionFor(r));
  }
});

test('vendor child under protected top-level collection cannot qualify', () => {
  const r = new Receiver(); r.collections = [{...channel(), usagePage:1, usage:2, featureReports:[], children:[channel()]}];
  assert.equal(matchCompxAdapter(r), null);
});

test('protected intermediate collections block descendant feature channels', () => {
  const r = new Receiver();
  const middle = {...channel(), featureReports:[], children:[channel()]};
  r.collections = [{...channel(), featureReports:[], children:[middle]}];
  assert.ok(matchCompxAdapter(r));
  middle.usagePage = 1;
  assert.equal(matchCompxAdapter(r), null);
  assert.throws(() => sessionFor(r));
});

test('opening and refreshing require explicit experimental-read confirmation', async () => {
  const r = new Receiver(); const s = createCompxSession(r, {timeoutMs:80});
  await assert.rejects(s.connect(), /confirmation/); await assert.rejects(s.read(), /confirmation/);
  assert.equal(r.opens, 0); assert.equal(r.sends.length, 0); await s.disconnect();
});

test('reads expose real X/Y telemetry without fabricated edit limits or default DPI', async () => {
  const r = new Receiver(); const s = sessionFor(r); const state = await s.connect();
  assert.equal(state.telemetry.dpiX, 2000); assert.equal(state.telemetry.dpiY, 1600);
  assert.equal(state.telemetry.firmware, '0.0.0.18');
  assert.equal(state.telemetry.pollingRateHz, 4000); assert.equal(state.telemetry.batteryPercent, 100);
  assert.equal(state.writeMode, 'read-only'); assert.equal(state.hardwareVerified, false); assert.equal(state.identityVerified, false);
  assert.equal(state.connection, 'receiver'); assert.equal(state.dpi, undefined);
  assert.ok(r.sends.every(frame => frame[2] === 2 && frame[5] >= 128));
  state.telemetry.dpiStages[0].x = 99999;
  assert.equal((await s.read()).telemetry.dpiStages[0].x, 400);
  await s.disconnect(); assert.equal(r.opened, false);
});

test('wired KO-ONE uses target two and does not probe receiver identity', async () => {
  const r = new RecordedKoone(); r.productId = 0x6a; const s = sessionFor(r);
  assert.equal((await s.connect()).connection, 'wired'); assert.ok(r.sends.every(frame => frame[2] === 2)); await s.disconnect();
});

test('DPI and polling writes are rejected without sending any command', async () => {
  const r = new Receiver(); const s = sessionFor(r); await s.connect(); const sends = r.sends.length;
  await assert.rejects(s.setDpi(800, {confirm:true}), /read-only/);
  await assert.rejects(s.setPollingRate(1000, {confirm:true}), /read-only/);
  assert.equal(r.sends.length, sends); await s.disconnect();
});

test('pending status polls the same feature report without resending', async () => {
  const r = new Receiver(); let attempts = 0;
  r.onRead = q => (++attempts <= 2 ? makeFrame(q, [], 0xa0) : r.response(q));
  const s = sessionFor(r); await s.connect(); assert.equal(r.reads, r.sends.length + 2); await s.disconnect();
});

test('LAMZU A2 and A3 are unverified terminal replies and never cause polling or retransmission', async () => {
  for (const status of [0xa2, 0xa3]) {
    const r = new Receiver(); r.onRead = q => makeFrame(q, [], status); const s = sessionFor(r);
    await assert.rejects(s.connect(), new RegExp(`Unverified CompX response 0x${status.toString(16)}`));
    await assert.rejects(s.read());
    assert.equal(r.sends.length, 1); assert.equal(r.reads, 1);
    await s.disconnect(); assert.equal(r.opened, false);
  }
});

test('wrong response target, profile echo or stage index fails closed', async () => {
  for (const fault of ['target', 'profile', 'stage']) {
    const r = new Receiver(); r.onRead = q => {
      const reply = r.response(q);
      if (fault === 'target') reply.setUint8(2, 0);
      if (fault === 'profile' && q[4] === 1) reply.setUint8(6, 2);
      if (fault === 'stage' && q[4] === 1 && q[5] === 130) reply.setUint8(7, 0);
      return reply;
    };
    const s = sessionFor(r); await assert.rejects(s.connect()); await assert.rejects(s.read()); await s.disconnect();
  }
});

test('profile changes during a snapshot invalidate the snapshot', async () => {
  const r = new Receiver(); let profiles = 0;
  r.onRead = q => { if (q[4] === 0 && q[5] === 133 && ++profiles === 2) r.profile = 2; return r.response(q); };
  const s = sessionFor(r); await assert.rejects(s.connect(), /profile changed/); await s.disconnect();
});

test('an inactive DPI mutation after the first table GET invalidates the snapshot before writing', async () => {
  const r=new ConfigDevice(),s=sessionFor(r);await s.connect();let tables=0;
  r.onRead=q=>{const reply=r.response(q);if(q[4]===1&&q[5]===129&&++tables===1)r.stages[0].y=550;return reply;};
  await assert.rejects(s.setPollingRate(1000,{confirm:true}),/settings changed during the read/);
  assert.equal(r.writes.length,0);await s.disconnect();
});

test('hanging receive times out and later reads cannot continue', async () => {
  const r = new Receiver(); r.onRead = () => new Promise(() => {}); const s = sessionFor(r, {timeoutMs:30});
  await assert.rejects(s.connect(), /timed out/); await assert.rejects(s.read());
  await s.disconnect(); assert.equal(r.sends.length, 1); assert.equal(r.opened, false);
});

test('cancellation during a pending transfer rejects immediately and prevents future packets', async () => {
  const r = new Receiver(); let finish;
  r.onSend = () => new Promise(resolve => { finish = resolve; }); const s = sessionFor(r);
  const connecting = s.connect(); await tick(); s.cancel(); await assert.rejects(connecting, /cancelled/);
  finish(); await tick(); await s.disconnect(); assert.equal(r.sends.length, 1); assert.equal(r.reads, 0);
});

test('late successful open after cancellation is closed', async () => {
  const r = new Receiver(); let finish;
  r.open = () => new Promise(resolve => { finish = () => { r.opened = true; resolve(); }; });
  const s = sessionFor(r); const opening = s.connect(); await tick(); s.cancel();
  await assert.rejects(opening, /cancelled/); finish(); await tick(); assert.equal(r.opened, false); assert.equal(r.sends.length, 0);
});

test('cancelled pending open keeps ownership until cleanup and cannot close a later session', async () => {
  const r = new Receiver(); let finish;
  r.open = () => new Promise(resolve => { finish = () => { r.opened = true; resolve(); }; });
  const first = sessionFor(r); const pending = first.connect(); await tick(); first.cancel();
  await assert.rejects(pending, /cancelled/);
  const blocked = sessionFor(r); await assert.rejects(blocked.connect(), /another session/);
  await blocked.disconnect(); assert.equal(r.closes, 0);
  finish(); await tick(); assert.equal(r.closes, 1); assert.equal(r.opened, false);
  r.open = async () => { r.opened = true; };
  const next = sessionFor(r); await next.connect(); await first.disconnect(); await tick();
  assert.equal(r.opened, true); assert.equal(r.closes, 1); await next.disconnect();
});

test('a rejected close that leaves the device open retains ownership and explicit disconnect can retry', async () => {
  const r=new Receiver(),s=sessionFor(r);await s.connect();let reject=true;
  r.close=async()=>{r.closes++;if(reject){reject=false;throw new Error('synthetic close failure');}r.opened=false;};
  await assert.rejects(s.disconnect(),/synthetic close failure/);
  assert.equal(r.opened,true);assert.equal(r.closes,1);
  const blocked=sessionFor(r);await assert.rejects(blocked.connect(),/already open|another session/);await blocked.disconnect();
  assert.equal(r.opened,true);assert.equal(r.closes,1);
  await s.disconnect();assert.equal(r.opened,false);assert.equal(r.closes,2);
  const next=sessionFor(r);await next.connect();await next.disconnect();
});

test('a timed-out pending close is reused by explicit retry and cannot release ownership early', async () => {
  const r=new Receiver(),s=sessionFor(r,{timeoutMs:30});await s.connect();let finish;
  r.close=()=>{r.closes++;return new Promise(resolve=>{finish=()=>{r.opened=false;resolve();};});};
  await assert.rejects(s.disconnect(),/close timed out/);assert.equal(r.opened,true);assert.equal(r.closes,1);
  const blocked=sessionFor(r);await assert.rejects(blocked.connect(),/already open|another session/);await blocked.disconnect();
  const retry=s.disconnect();await tick();assert.equal(r.closes,1);finish();await retry;
  assert.equal(r.opened,false);assert.equal(r.closes,1);
  r.close=Receiver.prototype.close;const next=sessionFor(r);await next.connect();await next.disconnect();
});

test('a timed-out pending open retains ownership until late-open cleanup actually closes it', async () => {
  const r=new Receiver();let finishOpen;
  r.open=()=>new Promise(resolve=>{finishOpen=()=>{r.opened=true;resolve();};});
  const s=sessionFor(r,{timeoutMs:30});await assert.rejects(s.connect(),/communication timed out/);
  await assert.rejects(s.disconnect(),/close timed out/);assert.equal(r.opened,false);assert.equal(r.closes,0);
  const blocked=sessionFor(r);await assert.rejects(blocked.connect(),/another session/);await blocked.disconnect();
  finishOpen();await tick();assert.equal(r.opened,false);assert.equal(r.closes,1);
  await s.disconnect();r.open=Receiver.prototype.open;const next=sessionFor(r);await next.connect();await next.disconnect();
});

test('disconnect event carries the terminal protocol error', async () => {
  const r = new Receiver(); r.onRead = q => makeFrame(q, [], 0xa2); const s = sessionFor(r); let error;
  s.addEventListener('disconnect', event => { error = event.detail; });
  await assert.rejects(s.connect(), /Unverified CompX response 0xa2/); assert.match(error.message, /Unverified CompX response 0xa2/); await s.disconnect();
});

test('existing open session is not closed by a rejected second session', async () => {
  const r = new Receiver(); r.opened = true; const s = sessionFor(r);
  await assert.rejects(s.connect(), /already open/); await s.disconnect(); assert.equal(r.closes, 0); assert.equal(r.opened, true);
});

test('read requires this session to own the open handle and cannot use another session', async () => {
  const r = new Receiver(); const owner = sessionFor(r); await owner.connect();
  const before = r.sends.length; const foreign = sessionFor(r);
  await assert.rejects(foreign.read(), /Connect the CompX device first/);
  await foreign.disconnect();
  assert.equal(r.sends.length, before); assert.equal(r.closes, 0); assert.equal(r.opened, true);
  await owner.read(); assert.ok(r.sends.length > before); await owner.disconnect();
});

test('unplug closes the session while unrelated disconnect events are ignored', async () => {
  const hidApi = new EventTarget(); const r = new Receiver(); const s = sessionFor(r, {hidApi}); await s.connect();
  hidApi.dispatchEvent(Object.assign(new Event('disconnect'), {device:new Receiver()})); await s.read();
  hidApi.dispatchEvent(Object.assign(new Event('disconnect'), {device:r})); await assert.rejects(s.read(), /disconnected/); await s.disconnect();
});

test('queued reads serialize and identity changes cannot reuse a session', async () => {
  const r = new Receiver(); const s = sessionFor(r); await s.connect();
  const results = await Promise.all([s.read(), s.read()]); assert.equal(results.length, 2);
  r.productId = 0x1e; await assert.rejects(s.read(), /identity changed/); await s.disconnect();
});

test('KO-ONE R11 recorded receiver responses preserve firmware, raw profile and zero-based active DPI semantics',async()=>{
  const r=new RecordedKoone();const s=sessionFor(r);const state=await s.connect();
  assert.equal(state.telemetry.firmware,'1.7.1.14');assert.equal(state.telemetry.activeProfile,0);
  assert.equal(state.telemetry.activeStage,3);assert.equal(state.telemetry.dpiX,1600);assert.equal(state.telemetry.dpiY,1600);
  assert.deepEqual(state.telemetry.dpiStages.map(stage=>stage.x),[400,800,1600,3200,6400]);
  assert.equal(state.telemetry.pollingRateHz,2000);assert.equal(state.telemetry.batteryPercent,84);assert.equal(state.telemetry.charging,false);
  assert.equal(state.hardwareVerified,false);assert.equal(state.writeMode,'read-only');assert.equal(state.evidenceLevel,'source-capture-replayed');
  assert.deepEqual(r.sends,[0,5,44,43,38,4,5,44,43,38].map(index=>r11.frames.find(frame=>frame.captureIndex===index).request));
  const before=r.sends.length;await assert.rejects(s.setDpi(800,{confirm:true}),/read-only/);await assert.rejects(s.setPollingRate(1000,{confirm:true}),/read-only/);assert.equal(r.sends.length,before);
  await s.disconnect();
});
test('KO-ONE dialect accepts only valid zero-based stages and never changes LAMZU encoding or indexing',()=>{
  const dialect='koone-r11';
  assert.equal(codec.decodeCompxProfile(Uint8Array.from([0]),dialect),0);
  assert.throws(()=>codec.decodeCompxProfile(Uint8Array.from([0])));
  assert.equal(codec.decodeCompxActiveStage(Uint8Array.from([1,0]),1,5,dialect),1);
  assert.equal(codec.decodeCompxActiveStage(Uint8Array.from([1,4]),1,5,dialect),5);
  for(const bytes of [[1,5],[2,2],[1]])assert.throws(()=>codec.decodeCompxActiveStage(Uint8Array.from(bytes),1,5,dialect));
  assert.equal(codec.decodeCompxActiveStage(Uint8Array.from([1,2]),1,5),2);
  const query={target:2,operation:'dpi-stages',profile:1};
  assert.equal(codec.encodeCompxRead(query)[7],6);assert.equal(codec.encodeCompxRead({...query,dialect})[7],0);
  assert.equal(codec.decodeCompxFirmware(Uint8Array.from([1,7,1,14,0,106])),'1.7.1.14');
});
test('KO-ONE does not poll unserviced reads or accept wrong settings indices, out-of-scope profiles or profile changes',async()=>{
  for(const fault of ['unserviced','alternate','index','profile','changed']){
    const r=new RecordedKoone();let profiles=0;
    r.onRead=q=>{const response=r.response(q);if(fault==='unserviced')response.setUint8(0,0xa3);if(fault==='alternate')response.setUint8(0,0xa2);if(fault==='index'&&q[4]===1)response.setUint8(6,0);if(q[4]===0&&q[5]===133){profiles++;if(fault==='profile'||(fault==='changed'&&profiles===2))response.setUint8(6,1);}return response;};
    const s=sessionFor(r);await assert.rejects(s.connect(),fault==='unserviced'?/did not service/:fault==='alternate'?/verified data/:fault==='index'?/profile/:fault==='profile'?/R11 scope/:/profile changed/);
    assert.equal(r.reads,r.sends.length);await assert.rejects(s.read());await s.disconnect();
  }
});

test('recorded KO-ONE receiver identity additionally requires its known FFFF/0000 interface',()=>{
  for(const change of [r=>r.collections[0].usage=1,r=>r.collections[0].usagePage=0xff01]){const r=new RecordedKoone();change(r);assert.equal(matchCompxAdapter(r),null);}
  const lamzu=new Receiver();lamzu.collections[0].usagePage=0xff01;assert.ok(matchCompxAdapter(lamzu));
});


test('LAMZU firmware preserves all four version bytes and excludes the trailer', () => {
  // Independent synthetic payload matching the four-byte version field in the
  // official Aurora getter, not a claim of a newly captured LAMZU response.
  assert.equal(codec.decodeCompxFirmware(Uint8Array.from([2, 5, 3, 17, 0, 29]), 'lamzu'), '2.5.3.17');
  assert.throws(() => codec.decodeCompxFirmware(Uint8Array.from([1, 2, 3, 4]), 'unknown'), /dialect/);
  assert.equal(codec.decodeCompxFirmware(Uint8Array.from([0, 0, 0, 18]), 'lamzu'), '0.0.0.18');
  for (const dialect of ['lamzu', 'koone-r11']) {
    assert.throws(() => codec.decodeCompxFirmware(Uint8Array.from([0, 0, 0, 0, 0, 106]), dialect), /firmware version/);
  }
});

test('KO-ONE waits for a delayed feature response before reading each command', async () => {
  const r = new RecordedKoone();
  let lastSend = 0; let lastRead = 0; let previous;
  r.onSend = query => {
    if (previous?.[4] === 1 && [129,130].includes(previous[5])) {
      assert.ok(performance.now() - lastRead >= 15, 'DPI reads keep their source-backed post-read gap');
    }
    lastSend = performance.now(); previous = [...query];
  };
  r.onRead = query => {
    const minDelay = query[4] === 0 && [129,131].includes(query[5]) || query[4] === 1 && query[5] === 129 ? 100 : 20;
    // Return the stale pre-query buffer if read too early. The tolerance only
    // accommodates timer granularity; it does not simulate a hardware capture.
    if (performance.now() - lastSend < minDelay - 5) return new DataView(new ArrayBuffer(64));
    lastRead = performance.now(); return r.response(query);
  };
  const s = sessionFor(r, {timeoutMs:30});
  assert.equal((await s.connect()).telemetry.dpiX, 1600);
  assert.equal(r.reads, 10); assert.equal(r.sends.length, 10); await s.disconnect();
});

test('cancellation during the KO-ONE settle delay prevents GET_FEATURE and later packets', async () => {
  const r = new RecordedKoone(); const s = sessionFor(r);
  const connecting = s.connect(); await tick();
  assert.equal(r.sends.length, 1); assert.equal(r.reads, 0);
  s.cancel(); await assert.rejects(connecting, /cancelled/);
  await new Promise(resolve => setTimeout(resolve, 110));
  assert.equal(r.reads, 0); assert.equal(r.sends.length, 1); await s.disconnect();
});

test('KO-ONE pending reads poll without resending and mouse-off status fails closed', async () => {
  const r = new RecordedKoone(); let first = true;
  r.onRead = query => { if (first) { first = false; return makeFrame(query, [], 0xa0); } return r.response(query); };
  const s = sessionFor(r); await s.connect();
  assert.equal(r.reads, 11); assert.equal(r.sends.length, 10); await s.disconnect();
  const off = new RecordedKoone(); off.onRead = query => makeFrame(query, [], 0xa4);
  const closed = sessionFor(off); await assert.rejects(closed.connect(), /status/);
  assert.equal(off.reads, 1); assert.equal(off.sends.length, 1); await assert.rejects(closed.read()); await closed.disconnect();
});


test('a persistent pending reply ends after eight GETs without another SEND', async () => {
  const r = new Receiver(); r.onRead = query => makeFrame(query, [], 0xa0);
  const s = sessionFor(r); await assert.rejects(s.connect(), /did not return a ready response/);
  assert.equal(r.reads, 8); assert.equal(r.sends.length, 1); await assert.rejects(s.read()); await s.disconnect();
});

// New-protocol setters are independently simulated here: the fake applies the
// frame fields, returns a compact A1 ACK (not an invented request echo), then
// serves separate GET queries from mutable device storage.
class ConfigDevice extends Receiver {
  productId = 0x001e;
  firmware = [0,0,0,18,0,30];
  stages = [{x:400,y:500},{x:2000,y:1600},{x:6400,y:6450}];
  activeStage = 2;
  rateCode = 64;
  ignoreWrites = false;
  mouseIdentity;
  get writes() { return this.sends.filter(q => (q[4] === 1 && [0,1,2,4,8,9,10,11,13,19,20].includes(q[5])) || (q[4] === 0 && [7,8].includes(q[5])) || (q[4] === 2 && q[5] === 1) || (q[4]===3&&q[5]===0)); }
  async sendFeatureReport(reportId,bytes) {
    await super.sendFeatureReport(reportId,bytes);
    const settingWrite=(bytes[4] === 1 && [0,1,2,4,8,9,10,11,13,19,20].includes(bytes[5])) || (bytes[4] === 0 && [7,8].includes(bytes[5])) || (bytes[4] === 2 && bytes[5] === 1) || (bytes[4]===3&&bytes[5]===0);
    if (!settingWrite) return;
    if (!this.ignoreWrites) {
      assert.equal(bytes[6],this.profile);
      if(bytes[4]===3&&bytes[5]===0){assert.equal(bytes[8],0);assert.equal(bytes[3],5+bytes[10]);this.settings.buttonAssignments[bytes[7]-1]={id:bytes[7],type:bytes[9],data:[...bytes.slice(11,11+bytes[10])]};}
      else if (bytes[4] === 2 && bytes[5] === 1) {assert.equal(bytes[3],19);this.settings.dpiColors=Array.from({length:6},(_,i)=>({r:bytes[7+i*3],g:bytes[8+i*3],b:bytes[9+i*3]}));}
      else if (bytes[4] === 0 && bytes[5] === 7) this.settings.sleepSeconds=(bytes[7]<<8)|bytes[8];
      else if (bytes[4] === 0 && bytes[5] === 8) this.settings.debounce=bytes[7];
      else if (bytes[5] === 8) {this.settings.lodCode=bytes[7];if(this.vendorId===0x36a7)this.settings.lodMode=bytes[8];}
      else if (bytes[5] === 9) this.settings.motionSync=bytes[7]===1;
      else if (bytes[5] === 11) this.settings.hyperMode=bytes[7];
      else if (bytes[5] === 19) this.settings.trackingMode=bytes[7];
      else if (bytes[5] === 13) this.settings.dpiXy=bytes[7];
      else if (bytes[5] === 10) this.settings.rippleControl=bytes[7];
      else if (bytes[5] === 4) this.settings.angleSnapping=bytes[7]===1;
      else if (bytes[5] === 20) this.settings.angleTuning=bytes[7]<128?bytes[7]:bytes[7]-256;
      else if (bytes[5] === 0) this.rateCode = bytes[7];
      else if (bytes[5] === 2) this.activeStage = bytes[7];
      else this.stages = Array.from({length:bytes[7]},(_,i) => ({x:(bytes[8+4*i]<<8)|bytes[9+4*i],y:(bytes[10+4*i]<<8)|bytes[11+4*i]}));
    }
    await this.afterWrite?.(bytes);
  }
  response(q) {
    const advanced=this.advancedResponse(q);if(advanced)return advanced;
    if ((q[4] === 1 && [0,1,2,4,8,9,10,11,13,19,20].includes(q[5])) || (q[4] === 0 && [7,8].includes(q[5])) || (q[4] === 2 && q[5] === 1) || (q[4]===3&&q[5]===0)) return makeFrame(q,[]);
    const candidate = COMPX_CONFIG_CANDIDATES.find(c => c.vendorId === this.vendorId && c.productId === this.productId);
    const wired = COMPX_CONFIG_CANDIDATES.find(c => c.model === candidate?.model && c.connection === 'wired');
    const mouse = this.mouseIdentity ?? [wired?.vendorId ?? 0,wired?.productId ?? 0];
    const responses = {
      '0:139':[2,1,mouse[0]>>8,mouse[0]&255,mouse[1]>>8,mouse[1]&255],
      '0:129':this.firmware, '0:131':[0,99], '0:133':[this.profile],
      '1:129':[this.profile,this.stages.length,...this.stages.flatMap(stage => [stage.x>>8,stage.x&255,stage.y>>8,stage.y&255])],
      '1:130':[this.profile,this.activeStage], '1:128':[this.profile,this.rateCode],
    };
    assert.ok(responses[`${q[4]}:${q[5]}`], 'Only documented GET or two setters are used');
    return makeFrame(q,responses[`${q[4]}:${q[5]}`]);
  }
}

test('classic DPI colors use six preserved RGB triples, separate from GW056 seven-slot framing', () => {
  const colors=Array.from({length:6},(_,i)=>({r:i*31,g:i*19,b:255-i*37}));
  for(const dialect of ['lamzu','wlmouse']) {
    const query={target:2,dialect,operation:'dpi-colors',profile:3};
    assert.deepEqual([...codec.encodeCompxRead(query)],[0,0,2,19,2,129,3,...Array(57).fill(0)]);
    assert.deepEqual(codec.decodeCompxSetting(Uint8Array.from([3,...colors.flatMap(({r,g,b})=>[r,g,b])]),3,'dpi-colors',dialect),colors);
    const expected=[0,0,2,19,2,1,3,...colors.flatMap(({r,g,b})=>[r,g,b]),...Array(39).fill(0)];
    assert.deepEqual([...codec.encodeCompxWrite({target:2,dialect,profile:3,operation:'dpi-colors',colors})],expected);
    for(const invalid of [colors.slice(0,5),[...colors,{r:1,g:2,b:3}],colors.map((color,i)=>i===2?{r:256,g:0,b:0}:color)])assert.throws(()=>codec.encodeCompxWrite({target:2,dialect,profile:3,operation:'dpi-colors',colors:invalid}));
    assert.throws(()=>codec.decodeCompxSetting(Uint8Array.from([2,...colors.flatMap(({r,g,b})=>[r,g,b])]),3,'dpi-colors',dialect));
    assert.throws(()=>codec.decodeCompxSetting(new Uint8Array(22),3,'dpi-colors',dialect));
  }
});

test('classic ripple control uses a bounded semantic group with source-exact page commands', async () => {
  for(const dialect of ['lamzu','wlmouse']) {
    assert.deepEqual([...codec.encodeCompxRead({target:2,dialect,operation:'ripple-control',profile:2})],[0,0,2,2,1,138,2,...Array(57).fill(0)]);
    assert.deepEqual([...codec.encodeCompxWrite({target:2,dialect,operation:'ripple-control',profile:2,value:true})],[0,0,2,2,1,10,2,1,...Array(56).fill(0)]);
    assert.equal(codec.decodeCompxSetting(Uint8Array.from([2,7]),2,'ripple-control',dialect),7);
    assert.throws(()=>codec.encodeCompxWrite({target:2,dialect,operation:'ripple-control',profile:2,value:1}));
    const candidate=COMPX_CONFIG_CANDIDATES.find(c=>c.dialect===dialect&&c.connection==='receiver');
    const d=new ConfigDevice();d.vendorId=candidate.vendorId;d.productId=candidate.productId;d.rateCode=1;const s=sessionFor(d);try {
      const before=await s.connect();assert.equal(before.settingGroups.find(group=>group.id==='rippleControl').fields[0].current,0);
      const expected=structuredClone(before.telemetry.compxSettings);expected.rippleControl=1;
      const values={enabled:1};const change=s.setSettingGroup('rippleControl',values,{confirm:true});values.enabled=0;
      const after=await change;assert.deepEqual(after.telemetry.compxSettings,expected);assert.equal(after.settingGroups.find(group=>group.id==='rippleControl').fields[0].current,1);
      assert.equal(d.writes.length,1);assert.deepEqual(d.writes[0],[0,0,2,2,1,10,1,1,...Array(56).fill(0)]);
      await s.setSettingGroup('rippleControl',{enabled:1},{confirm:true});assert.equal(d.writes.length,1);
      const sends=d.sends.length;for(const values of [{},{enabled:2},{enabled:true},{enabled:1,raw:4},[1]])await assert.rejects(s.setSettingGroup('rippleControl',values,{confirm:true}));
      await assert.rejects(s.setSettingGroup('rippleControl',{enabled:0}));assert.equal(d.sends.length,sends);
    }finally{await s.disconnect();}
  }
  assert.throws(()=>codec.encodeCompxRead({target:2,dialect:'gwolves',operation:'ripple-control',profile:1}));
  assert.throws(()=>codec.encodeCompxWrite({target:2,dialect:'gwolves',operation:'ripple-control',profile:1,value:true}));
});

test('unknown ripple raw value hides only the group and is preserved by other writes', async () => {
  const d=new ConfigDevice();d.settings.rippleControl=7;const s=sessionFor(d);try {
    const state=await s.connect();assert.equal(state.settingGroups?.some(group=>group.id==='rippleControl')??false,false);assert.ok(state.dpiColors);
    const sends=d.sends.length;await assert.rejects(s.setSettingGroup('rippleControl',{enabled:1},{confirm:true}));assert.equal(d.sends.length,sends);
    const after=await s.setDpiColor(2,{r:1,g:2,b:3},{confirm:true});assert.equal(after.telemetry.compxSettings.rippleControl,7);assert.equal(d.settings.rippleControl,7);
  }finally{await s.disconnect();}
});

test('ripple changes reject stale or mismatched full snapshots and wrong receiver identity', async () => {
  for(const mode of ['stale','ignored','unrelated','mouse']) {
    const d=new ConfigDevice(),s=sessionFor(d);let published=0;s.addEventListener('statechange',()=>published++);try {
      await s.connect();if(mode==='stale')d.settings.rippleControl=1;if(mode==='ignored')d.ignoreWrites=true;
      d.afterWrite=()=>{if(mode==='unrelated')d.settings.dpiColors[5].g++;if(mode==='mouse')d.mouseIdentity=[0x373e,0x9999];};
      await assert.rejects(s.setSettingGroup('rippleControl',{enabled:1},{confirm:true}),/settings changed|readback mismatch|mouse identity/);
      assert.equal(d.writes.length,mode==='stale'?0:1);assert.equal(published,1);assert.equal(d.opened,false);
    }finally{await s.disconnect();}
  }
});

test('classic color writes edit dormant stage six and preserve all DPI/settings fields', async () => {
  for(const candidate of ['lamzu','wlmouse'].flatMap(dialect=>['wired','receiver'].map(connection=>COMPX_CONFIG_CANDIDATES.find(c=>c.dialect===dialect&&c.connection===connection)))) {
    const d=new ConfigDevice();d.vendorId=candidate.vendorId;d.productId=candidate.productId;d.rateCode=1;const s=sessionFor(d);
    try {
      const before=await s.connect();assert.equal(before.dpiColors.colors.length,6);
      const expected=structuredClone(before.telemetry.compxSettings),stages=structuredClone(d.stages);expected.dpiColors[5]={r:17,g:34,b:51};
      const after=await s.setDpiColor(6,{r:17,g:34,b:51},{confirm:true});
      assert.deepEqual(after.telemetry.compxSettings,expected);assert.deepEqual(d.stages,stages);assert.equal(d.activeStage,2);assert.equal(d.rateCode,1);
      assert.deepEqual(after.dpiColors.colors,expected.dpiColors);assert.equal(d.writes.length,1);assert.deepEqual(d.writes[0].slice(0,7),[0,0,2,19,2,1,d.profile]);
      const set=d.sends.findIndex(q=>q[4]===2&&q[5]===1);assert.ok(d.sends.slice(set+1).some(q=>q[4]===2&&q[5]===129));
      await s.setDpiColor(6,{r:17,g:34,b:51},{confirm:true});assert.equal(d.writes.length,1);
    }finally{await s.disconnect();}
  }
});

test('classic color writes validate before I/O and copy input before queuing', async () => {
  const d=new ConfigDevice(),s=sessionFor(d);try {
    await s.connect();const before=d.sends.length;
    await assert.rejects(s.setDpiColor(1,{r:1,g:2,b:3}));
    for(const [stage,color] of [[0,{r:1,g:2,b:3}],[7,{r:1,g:2,b:3}],[1,{r:1.5,g:2,b:3}],[1,{r:NaN,g:2,b:3}]])await assert.rejects(s.setDpiColor(stage,color,{confirm:true}));
    assert.equal(d.sends.length,before);
    const color={r:11,g:22,b:33};const change=s.setDpiColor(1,color,{confirm:true});color.r=99;
    assert.deepEqual((await change).dpiColors.colors[0],{r:11,g:22,b:33});
  }finally{await s.disconnect();}
});

test('classic colors participate in stale and independent readback checks for every setting', async () => {
  for(const mode of ['stale','ignored','other-color','other-setting','wrong-mouse','color-readback']) {
    const d=new ConfigDevice(),s=sessionFor(d);let published=0;s.addEventListener('statechange',()=>published++);
    try {
      await s.connect();
      if(mode==='stale')d.settings.dpiColors[5].g++;
      if(mode==='ignored')d.ignoreWrites=true;
      d.afterWrite=()=>{if(mode==='other-color')d.settings.dpiColors[5].g++;if(mode==='other-setting')d.settings.debounce++;if(mode==='wrong-mouse')d.mouseIdentity=[0x373e,0x9999];};
      if(mode==='color-readback')d.onRead=q=>{const reply=d.response(q);if(d.writes.length&&q[4]===2&&q[5]===129)reply.setUint8(3,18);return reply;};
      await assert.rejects(s.setDpiColor(1,{r:11,g:22,b:33},{confirm:true}),/settings changed|readback mismatch|mouse identity|setting length/);
      assert.equal(d.writes.length,mode==='stale'?0:1);assert.equal(published,1);assert.equal(d.opened,false);
    }finally{await s.disconnect();}
  }
  const d=new ConfigDevice(),s=sessionFor(d);try {
    await s.connect();d.settings.dpiColors[5].g++;
    await assert.rejects(s.setPollingRate(1000,{confirm:true}),/settings changed/);assert.equal(d.writes.length,0);
  }finally{await s.disconnect();}
});

test('49 exact configuration candidates retain model, transport and protocol limits', () => {
  assert.equal(COMPX_CONFIG_CANDIDATES.length,49);
  assert.equal(new Set(COMPX_CONFIG_CANDIDATES.map(c => `${c.vendorId}:${c.productId}`)).size,49);
  for (const c of COMPX_CONFIG_CANDIDATES) {
    const r = new ConfigDevice(); r.vendorId = c.vendorId; r.productId = c.productId;
    const match = matchCompxAdapter(r);
    assert.equal(match.adapterId,'compx-page-config'); assert.equal(match.writeMode,'experimental-device');
    assert.equal(match.dialect,c.dialect); assert.equal(match.target,2); assert.equal(match.model,c.model);
    assert.equal(match.hardwareVerified,false);
  }
  for (const [vid,pid] of [[0x36a7,0xa882],[0x373e,0x65],[0x36a7,0xa863],[0x36a7,0xa864],[0x36a7,0xa859],[0x36a7,0xb883],[0x36a7,0xa999],[0x3554,0xf50f],[0x37b0,0x0001],[0x37b0,0x0003],[0x37b0,0x00ff],[0x37b0,0x0036],[0x37b0,0x002c]]) {
    const r = new ConfigDevice(); r.vendorId = vid; r.productId = pid; assert.equal(matchCompxAdapter(r),null);
  }
  const known = new RecordedKoone(); assert.equal(matchCompxAdapter(known).adapterId,'compx-page-readonly');
});

test('WLMOUSE new USB matches still require one unprotected 64-byte vendor Feature0', () => {
  for (const mutate of [r=>r.collections[0].usagePage=1,r=>r.collections.push(channel()),r=>r.collections[0].featureReports[0].items[0].reportCount=63,r=>r.collections[0].featureReports[0].reportId=1,r=>r.collections=[{...channel(),usagePage:1,featureReports:[],children:[channel()]}],r=>r.collections=[null],r=>r.collections[0].featureReports=[null]]) {
    const r = new ConfigDevice(); r.vendorId=0x36a7;r.productId=0xa883;mutate(r);assert.equal(matchCompxAdapter(r),null);
  }
});

test('DPI table and rate writes use fixed source lengths, big endian fields and zero unused slots', () => {
  const request = {target:2,dialect:'lamzu',profile:3,operation:'dpi-stages',stages:[{x:400,y:500},{x:1600,y:1650}]};
  const actual = codec.encodeCompxWrite(request);
  assert.deepEqual([...actual],[0,0,2,26,1,1,3,2,1,144,1,244,6,64,6,114,...Array(48).fill(0)]);
  for (const [value,code] of [[125,8],[250,4],[500,2],[1000,1],[2000,32],[4000,64],[8000,128]]) {
    assert.deepEqual([...codec.encodeCompxWrite({target:2,dialect:'wlmouse',profile:2,operation:'polling-rate',value})],[0,0,2,2,1,0,2,code,...Array(56).fill(0)]);
  }
  for (const bad of [{...request,target:0},{...request,dialect:'koone-r11'},{...request,profile:0},{...request,profile:4},{...request,profile:'1'},{...request,operation:'reset'},{...request,stages:[]},{...request,stages:Array(7).fill({x:800,y:800})},{...request,stages:[{x:51,y:50}]},{...request,stages:[{x:30050,y:800}]}]) assert.throws(()=>codec.encodeCompxWrite(bad));
  assert.throws(()=>codec.encodeCompxWrite({target:2,dialect:'lamzu',profile:1,operation:'polling-rate',value:'1000'}));
});

test('write ACKs use only exact size and status because vendor setter replies are opaque', () => {
  const spec={target:2,dialect:'wlmouse',profile:1,operation:'polling-rate',value:1000};
  assert.equal(codec.decodeCompxWriteReply(opaqueAck(),spec).status,'ready');
  assert.equal(codec.decodeCompxWriteReply(opaqueAck(0xa0),spec).status,'pending');
  for (const status of [0,2,0xa2,0xa3,0xff]) assert.throws(()=>codec.decodeCompxWriteReply(opaqueAck(status),spec),/status/);
  for (const size of [0,63,65]) assert.throws(()=>codec.decodeCompxWriteReply(opaqueAck(0xa1,size),spec),/64 bytes/);
  const wrapped=new Uint8Array(70);wrapped.set(new Uint8Array(opaqueAck().buffer),3);
  assert.equal(codec.decodeCompxWriteReply(new DataView(wrapped.buffer,3,64),spec).status,'ready');
  assert.throws(()=>codec.decodeCompxWriteReply(opaqueAck(),{...spec,value:3}));
});

test('LAMZU and WLMOUSE scalar DPI and polling writes require independent full GET readback', async () => {
  for (const [vid,pid,profile,max] of [[0x373e,0x1e,1,30000],[0x37b0,0x10,3,30000],[0x36a7,0xa883,2,26000]]) {
    const r=new ConfigDevice();r.vendorId=vid;r.productId=pid;r.profile=profile;
    const s=sessionFor(r),initial=await s.connect(),original=structuredClone(r.stages);
    assert.equal(initial.adapterId,'compx-page-config');assert.equal(initial.writeMode,'experimental-device');
    assert.deepEqual(initial.dpi,{axes:'xy',current:2000,min:50,max,step:50,editableStages:[1,2,3]});assert.equal(initial.hardwareVerified,false);
    assert.equal(initial.dpi.default,undefined);
    const dpi=await s.setDpi(1250,{confirm:true});
    assert.equal(dpi.dpi.current,1250);assert.equal(dpi.telemetry.dpiY,1250);
    assert.deepEqual(r.stages,[original[0],{x:1250,y:1250},original[2]]);
    assert.equal(dpi.telemetry.activeStage,2);assert.equal(dpi.telemetry.activeProfile,profile);
    const rate=await s.setPollingRate(8000,{confirm:true});
    assert.equal(rate.pollingRate.current,8000);assert.deepEqual(rate.telemetry.dpiStages,dpi.telemetry.dpiStages);
    assert.equal(r.writes.length,2);assert.equal(r.writes[0][3],26);assert.equal(r.writes[1][3],2);
    for (const write of r.writes) {
      const at=r.sends.indexOf(write);
      assert.deepEqual(r.sends.slice(at+1,at+7).map(q=>[q[4],q[5]]),[[0,129],[0,133],[1,129],[1,130],[1,128],[0,131]]);
      assert.ok(r.sends.slice(at+7).some(q=>q[4]===0&&q[5]===133));
    }
    rate.telemetry.dpiStages[0].x=99999;assert.equal((await s.read()).telemetry.dpiStages[0].x,400);
    await s.disconnect();
  }
});

test('status-only A1 reaches full GET verification for classic ripple and DPI colors', async () => {
  for (const operation of ['ripple','colors']) {
    const r=new ConfigDevice(),s=sessionFor(r);await s.connect();
    r.onRead=q=>(q[4]===1&&q[5]===10)||(q[4]===2&&q[5]===1)?opaqueAck():r.response(q);
    const after=operation==='ripple'
      ? await s.setSettingGroup('rippleControl',{enabled:1},{confirm:true})
      : await s.setDpiColor(4,{r:12,g:34,b:56},{confirm:true});
    if(operation==='ripple')assert.equal(after.settingGroups.find(group=>group.id==='rippleControl').fields[0].current,1);
    else assert.deepEqual(after.dpiColors.colors[3],{r:12,g:34,b:56});
    assert.equal(r.writes.length,1);
    const at=r.sends.indexOf(r.writes[0]);
    assert.ok(r.sends.slice(at+1).some(q=>q[5]>=0x80),'full GET readback must follow the opaque ACK');
    await s.disconnect();
  }
});

test('status-only A1 cannot turn an ignored classic SET into success', async () => {
  for (const operation of ['ripple','colors']) {
    const r=new ConfigDevice(),s=sessionFor(r);await s.connect();r.ignoreWrites=true;
    r.onRead=q=>(q[4]===1&&q[5]===10)||(q[4]===2&&q[5]===1)?opaqueAck():r.response(q);
    const write=operation==='ripple'
      ? s.setSettingGroup('rippleControl',{enabled:1},{confirm:true})
      : s.setDpiColor(4,{r:12,g:34,b:56},{confirm:true});
    await assert.rejects(write,/readback mismatch/);assert.equal(r.writes.length,1);await s.disconnect();
  }
});

test('writes require consent and valid model/transport values before any refresh or write', async () => {
  const r=new ConfigDevice();r.productId=0x1c;r.rateCode=1;const s=sessionFor(r);
  await assert.rejects(s.setDpi(800,{confirm:true}),/read-only/);assert.equal(r.sends.length,0);
  await s.connect();const count=r.sends.length;
  for (const consent of [undefined,{confirm:false},{}]) await assert.rejects(s.setDpi(800,consent),/Confirm/);
  for (const value of [NaN,Infinity,0,49,51,30050,'800',800.5]) await assert.rejects(s.setDpi(value,{confirm:true}),/Invalid/);
  for (const value of [0,2000,8000,1000.5,'1000']) await assert.rejects(s.setPollingRate(value,{confirm:true}),/Invalid/);
  assert.equal(r.sends.length,count);
  assert.equal((await s.setPollingRate(500,{confirm:true})).pollingRate.current,500);
  await s.disconnect();
});

test('out-of-scope profiles, DPI values, stage counts and transport rates remain read-only', async () => {
  for (const setup of [r=>r.profile=4,r=>r.stages[0].x=51,r=>r.stages=Array(6).fill({x:800,y:800}),r=>{r.productId=0x1d;r.rateCode=64;}]) {
    const r=new ConfigDevice();setup(r);const s=sessionFor(r),state=await s.connect(),count=r.sends.length;
    assert.equal(state.writeMode,'read-only');assert.equal(state.dpi,undefined);assert.equal(state.pollingRate,undefined);
    await assert.rejects(s.setDpi(800,{confirm:true}),/read-only/);assert.equal(r.sends.length,count);await s.disconnect();
  }
  const r=new ConfigDevice();r.vendorId=0x36a7;r.productId=0xa861;r.rateCode=128;
  const s=sessionFor(r);assert.ok((await s.connect()).pollingRate.options.includes(8000));await s.disconnect();
});

test('fresh preflight rejects changed profiles, active stages, inactive DPI, rate and firmware trailer', async () => {
  for (const mutate of [r=>r.profile=2,r=>r.activeStage=1,r=>r.stages[0].y=550,r=>r.rateCode=32,r=>r.firmware[5]++]) {
    const r=new ConfigDevice(),s=sessionFor(r);await s.connect();mutate(r);
    await assert.rejects(s.setDpi(800,{confirm:true}),/settings changed/);assert.equal(r.writes.length,0);
    await assert.rejects(s.read());await s.disconnect();
  }
});

test('A1 acknowledgement cannot hide an ignored write or changes to other captured settings', async () => {
  for (const mutate of [r=>r.stages[1]={x:2000,y:1600},r=>r.stages[0].y=550,r=>r.activeStage=1,r=>r.profile=2,r=>r.rateCode=32,r=>r.firmware[5]++]) {
    const r=new ConfigDevice(),s=sessionFor(r);await s.connect();r.afterWrite=()=>mutate(r);
    await assert.rejects(s.setDpi(800,{confirm:true}),/readback mismatch/);assert.equal(r.writes.length,1);
    const count=r.sends.length;await assert.rejects(s.setPollingRate(1000,{confirm:true}));assert.equal(r.sends.length,count);await s.disconnect();
  }
});

test('error-status and wrong-size write ACKs stop immediately without retrying the write', async () => {
  for (const reply of [opaqueAck(0xa2),opaqueAck(0xa3),opaqueAck(0xff),opaqueAck(0xa1,63),opaqueAck(0xa1,65)]) {
    const r=new ConfigDevice(),s=sessionFor(r);await s.connect();
    r.onRead=q=>q[4]===1&&q[5]===1?reply:r.response(q);
    await assert.rejects(s.setDpi(800,{confirm:true}),/CompX write/);assert.equal(r.writes.length,1);assert.equal(r.sends.at(-1)[5],1);await s.disconnect();
  }
});

test('pending ACKs poll only GET and a persistent pending write cannot become success', async () => {
  const r=new ConfigDevice(),s=sessionFor(r);await s.connect();let pending=2;
  r.onRead=q=>q[4]===1&&q[5]===0?(pending-->0?opaqueAck(0xa0):opaqueAck()):r.response(q);
  assert.equal((await s.setPollingRate(1000,{confirm:true})).pollingRate.current,1000);
  assert.equal(r.writes.length,1);assert.equal(r.reads,r.sends.length+2);await s.disconnect();
  const bad=new ConfigDevice(),closed=sessionFor(bad);await closed.connect();
  bad.onRead=q=>q[4]===1&&q[5]===0?opaqueAck(0xa0):bad.response(q);
  await assert.rejects(closed.setPollingRate(1000,{confirm:true}),/did not return a ready/);
  assert.equal(bad.writes.length,1);assert.equal(bad.reads,bad.sends.length+7);await closed.disconnect();
});

test('cancellation after a write stops ACK and readback, and timeout never retries', async () => {
  const r=new ConfigDevice(),s=sessionFor(r);await s.connect();const reads=r.reads;
  let readsAtWrite; r.afterWrite=()=>{readsAtWrite=r.reads;s.cancel();};await assert.rejects(s.setDpi(800,{confirm:true}),/cancelled/);
  assert.equal(r.writes.length,1);assert.ok(readsAtWrite>reads);assert.equal(r.reads,readsAtWrite);await s.disconnect();
  const slow=new ConfigDevice(),timeout=sessionFor(slow,{timeoutMs:30});await timeout.connect();
  slow.onRead=q=>q[4]===1&&q[5]===1?new Promise(()=>{}):slow.response(q);
  await assert.rejects(timeout.setDpi(800,{confirm:true}),/timed out/);assert.equal(slow.writes.length,1);await timeout.disconnect();
});

test('queued writes cannot reuse consent for a configuration changed by the preceding write', async () => {
  const r=new ConfigDevice(),s=sessionFor(r);await s.connect();
  const dpi=s.setDpi(800,{confirm:true}),rate=s.setPollingRate(1000,{confirm:true});
  const results=await Promise.allSettled([dpi,rate]);
  assert.equal(results[0].status,'fulfilled');assert.equal(results[1].status,'rejected');
  assert.match(results[1].reason.message,/settings changed/);assert.equal(r.writes.length,1);await s.disconnect();
});


test('receiver mouse-identity query is an isolated read, not pairing or a KO-ONE extension', () => {
  const query={target:1,dialect:'wlmouse',operation:'mouse-identity'};
  assert.deepEqual([...codec.encodeCompxRead(query)],[0,0,1,6,0,139,2,...Array(57).fill(0)]);
  assert.deepEqual(codec.decodeCompxMouseIdentity(Uint8Array.from([2,1,0x36,0xa7,0xa8,0x84])),{vendorId:0x36a7,productId:0xa884});
  assert.throws(()=>codec.encodeCompxRead({...query,target:2}));
  assert.throws(()=>codec.encodeCompxRead({...query,dialect:'koone-r11'}));
  assert.throws(()=>codec.decodeCompxMouseIdentity(new Uint8Array(5)));
});

test('wrong RF mouse identity prevents writes and cannot be matched by PID alone', async () => {
  for (const identity of [[0,0],[0x36a7,0xa879],[0x373e,0xa884],[0x36a7,0xa883]]) {
    const r=new ConfigDevice();r.vendorId=0x36a7;r.productId=0xa883;r.mouseIdentity=identity;
    const s=sessionFor(r);await assert.rejects(s.connect(),/receiver mouse identity/);await assert.rejects(s.setDpi(800,{confirm:true}));
    assert.equal(r.writes.length,0);assert.deepEqual(r.sends.at(-1).slice(0,7),[0,0,1,6,0,139,2]);await s.disconnect();
  }
});

test('Maya X reported VID alias is rejected because it collides with Tachi Lite', async () => {
  const r=new ConfigDevice();r.mouseIdentity=[0x37b0,0x1c];const s=sessionFor(r);await assert.rejects(s.connect(),/receiver mouse identity/);
  await assert.rejects(s.setPollingRate(1000,{confirm:true}));
  assert.equal(r.writes.length,0);await s.disconnect();
});

test('receiver identity changing after ACK prevents success publication', async () => {
  const r=new ConfigDevice();r.vendorId=0x36a7;r.productId=0xa883;const s=sessionFor(r);let published=0;
  s.addEventListener('statechange',()=>published++);await s.connect();r.afterWrite=()=>{r.mouseIdentity=[0x36a7,0xa879];};
  await assert.rejects(s.setDpi(800,{confirm:true}),/receiver mouse identity/);assert.equal(published,1);assert.equal(r.writes.length,1);await s.disconnect();
});

test('runtime model limits and USB transports agree with the independently extracted official declarations', async () => {
  const evidence=JSON.parse(await readFile(new URL('../research/artifacts/compx-write-support.json',import.meta.url),'utf8'));
  assert.equal(evidence.hardwareVerified,false);assert.equal(evidence.sources.length,6);
  for (const candidate of COMPX_CONFIG_CANDIDATES) {
    const model=candidate.model==='LAMZU INCA 8K'?'INCA':candidate.model.replace(/^(LAMZU|WLMOUSE) /,'');
    const source=evidence.selectedModels.find(row=>row.fields.ModelEN===model&&row.brand===(candidate.dialect==='wlmouse'?'WLMOUSE':'LAMZU'));
    assert.ok(source,`Source declaration for ${candidate.model}`);
    const row=source.fields;
    const transport=candidate.connection==='wired'?'Wired':parseInt(row.PIDWireless,16)===candidate.productId?'Wireless':'Wireless4K8K';
    assert.equal(candidate.vendorId,parseInt(row[`VID${transport}`],16));
    assert.equal(candidate.productId,parseInt(row[`PID${transport}`],16));
    assert.equal(candidate.dpiMax,Number(row.DPIMax));assert.equal(candidate.maxStages,Number(row.DPIMaxStageNum));
    assert.deepEqual([...candidate.lodOptions],row.LOD.split(';').map(Number));
    assert.equal(row.AngleTuneEnable,'1');assert.equal(row.SleepTimeEnable,'1');
    assert.equal(row.IsNewProtocol,'1');
    const rates=row[transport==='Wired'?'PollingRateWired':transport==='Wireless'?'_1KDonglePollingRate':'_8KDonglePollingRate'].split(';').map(Number);
    assert.deepEqual([...candidate.pollingRates],rates);
  }
});

// Exercise every actual candidate through a real session, not just matching IDs.
// The device emulator stores writes independently and serves fresh GET replies.
test('every configured model and transport reads and applies DPI and polling through the shared session', async () => {
  await Promise.all(COMPX_CONFIG_CANDIDATES.map(async candidate => {
    const r=new ConfigDevice();r.vendorId=candidate.vendorId;r.productId=candidate.productId;
    r.rateCode=1;
    r.mouseIdentity=[candidate.expectedMouse.vendorId,candidate.expectedMouse.productId];
    const s=sessionFor(r);
    try {
      const initial=await s.connect();
      assert.equal(initial.model,candidate.model);assert.equal(initial.dpi.axes,'xy');
      assert.deepEqual(initial.pollingRate.options,[...candidate.pollingRates]);
      const dpi=await s.setDpi(candidate.dpiMax,{confirm:true});
      assert.equal(dpi.dpi.current,candidate.dpiMax);
      assert.deepEqual(dpi.telemetry.dpiStages,[{x:400,y:500},{x:candidate.dpiMax,y:candidate.dpiMax},{x:6400,y:6450}]);
      const rate=candidate.pollingRates.at(-1)===1000?500:candidate.pollingRates.at(-1);
      assert.equal((await s.setPollingRate(rate,{confirm:true})).pollingRate.current,rate);
      assert.equal(r.writes.length,2);
      assert.equal(r.sends.some(q=>q[4]===0&&q[5]===139),candidate.connection==='receiver');
    } finally {await s.disconnect();}
  }));
});

test('same PID on different vendors selects distinct model and companion identity', async () => {
  const maya=COMPX_CONFIG_CANDIDATES.find(c=>c.vendorId===0x373e&&c.productId===0x1e);
  const tachi=COMPX_CONFIG_CANDIDATES.find(c=>c.vendorId===0x37b0&&c.productId===0x1e);
  assert.equal(maya.model,'LAMZU Maya X');assert.equal(tachi.model,'LAMZU Tachi Lite');
  assert.deepEqual(maya.expectedMouse,{vendorId:0x373e,productId:0x1c});
  assert.deepEqual(tachi.expectedMouse,{vendorId:0x37b0,productId:0x1c});
  const cross=COMPX_CONFIG_CANDIDATES.find(c=>c.vendorId===0x373e&&c.productId===0x16);
  assert.deepEqual(cross.expectedMouse,{vendorId:0x37b0,productId:0x1f});
  for (const candidate of [maya,tachi,cross]) {
    const r=new ConfigDevice();r.vendorId=candidate.vendorId;r.productId=candidate.productId;
    r.mouseIdentity=[candidate.expectedMouse.vendorId===0x373e?0x37b0:0x373e,candidate.expectedMouse.productId];
    const s=sessionFor(r);
    await assert.rejects(s.connect(),/receiver mouse identity/);
    assert.equal(r.writes.length,0);await s.disconnect();
  }
});


test('active-stage setters use one-based profile/stage fields and preserve every unused byte', () => {
  for (const dialect of ['lamzu','wlmouse']) {
    const write={target:2,dialect,profile:3,operation:'active-stage',stage:6};
    const frame=codec.encodeCompxWrite(write);
    assert.deepEqual([...frame],[0,0,2,2,1,2,3,6,...Array(56).fill(0)]);
    assert.equal(codec.decodeCompxWriteReply(makeFrame(frame,[]),write).status,'ready');
    for (const stage of [0,7,1.5,NaN,undefined]) assert.throws(()=>codec.encodeCompxWrite({...write,stage}));
    const opaque=makeFrame(frame,[]);new Uint8Array(opaque.buffer).fill(0xcc,1);
    assert.equal(codec.decodeCompxWriteReply(opaque,write).status,'ready');
  }
});

test('all 49 endpoints share stored stage edits and active selection at their full model stage count', async () => {
  await Promise.all(COMPX_CONFIG_CANDIDATES.map(async (candidate,index) => {
    const r=new ConfigDevice();r.vendorId=candidate.vendorId;r.productId=candidate.productId;
    r.profile=index%3+1;r.rateCode=1;
    r.stages=Array.from({length:candidate.maxStages},(_,i)=>({x:400+i*200,y:450+i*200}));
    r.mouseIdentity=[candidate.expectedMouse.vendorId,candidate.expectedMouse.productId];
    const original=structuredClone(r.stages),s=sessionFor(r);
    try {
      const initial=await s.connect();
      const choices=Array.from({length:candidate.maxStages},(_,i)=>i+1);
      assert.deepEqual(initial.dpi.editableStages,choices);
      assert.deepEqual(initial.activeDpiStage,{current:2,options:choices});
      const edited=await s.setDpiStage(candidate.maxStages,candidate.dpiMax,{confirm:true});
      const expected=[...original.slice(0,-1),{x:candidate.dpiMax,y:candidate.dpiMax}];
      assert.deepEqual(edited.telemetry.dpiStages,expected);
      assert.equal(edited.dpi.current,original[1].x);
      assert.equal(edited.activeDpiStage.current,2);
      assert.equal(edited.telemetry.activeProfile,r.profile);
      assert.deepEqual(r.writes[0].slice(0,8),[0,0,2,26,1,1,r.profile,candidate.maxStages]);
      assert.ok(r.writes[0].slice(8+candidate.maxStages*4).every(byte=>byte===0));
      const selected=await s.setActiveDpiStage(candidate.maxStages,{confirm:true});
      assert.deepEqual(selected.telemetry.dpiStages,expected);
      assert.equal(selected.dpi.current,candidate.dpiMax);
      assert.equal(selected.activeDpiStage.current,candidate.maxStages);
      assert.deepEqual(r.writes[1],[0,0,2,2,1,2,r.profile,candidate.maxStages,...Array(56).fill(0)]);
      // Selecting a stored asymmetric stage must preserve its separate axes.
      const first=await s.setActiveDpiStage(1,{confirm:true});
      assert.equal(first.dpi.current,original[0].x);
      assert.equal(first.telemetry.dpiY,original[0].y);
      assert.deepEqual(first.telemetry.dpiStages,expected);
      assert.equal(r.writes.length,3);
    } finally {await s.disconnect();}
  }));
});

test('stage capabilities reject absent consent and stages outside the returned table before sending', async () => {
  const r=new ConfigDevice(),s=sessionFor(r);await s.connect();const count=r.sends.length;
  for (const stage of [0,4,6,7,-1,1.5,NaN,undefined]) {
    await assert.rejects(s.setDpiStage(stage,800,{confirm:true}),/stage/);
    await assert.rejects(s.setActiveDpiStage(stage,{confirm:true}),/setting/);
  }
  await assert.rejects(s.setDpiStage(1,800),/Confirm/);
  await assert.rejects(s.setActiveDpiStage(1),/Confirm/);
  await assert.rejects(s.setDpiStage(1,30050,{confirm:true}),/setting/);
  assert.equal(r.sends.length,count);assert.equal(r.writes.length,0);await s.disconnect();
});

test('stage edits and selection require independent readback and preserve all other settings', async () => {
  const cases=[
    {action:s=>s.setDpiStage(1,800,{confirm:true}),fault:r=>r.ignoreWrites=true},
    {action:s=>s.setActiveDpiStage(1,{confirm:true}),fault:r=>r.ignoreWrites=true},
    {action:s=>s.setDpiStage(1,800,{confirm:true}),fault:r=>r.afterWrite=()=>r.activeStage=1},
    {action:s=>s.setActiveDpiStage(1,{confirm:true}),fault:r=>r.afterWrite=()=>r.stages[0].y=600},
    {action:s=>s.setActiveDpiStage(1,{confirm:true}),fault:r=>r.afterWrite=()=>r.rateCode=1},
    {action:s=>s.setDpiStage(1,800,{confirm:true}),fault:r=>r.afterWrite=()=>r.mouseIdentity=[0x37b0,0x1c]},
  ];
  await Promise.all(cases.map(async ({action,fault})=>{
    const r=new ConfigDevice(),s=sessionFor(r);let published=0;
    s.addEventListener('statechange',()=>published++);await s.connect();fault(r);
    await assert.rejects(action(s),/readback mismatch|receiver mouse identity/);
    assert.equal(r.writes.length,1);assert.equal(published,1);await s.disconnect();
  }));
});

test('stage changes cannot reuse queued consent after another stage edit changes the displayed table', async () => {
  const r=new ConfigDevice(),s=sessionFor(r);await s.connect();
  const edit=s.setDpiStage(1,800,{confirm:true});
  const select=s.setActiveDpiStage(1,{confirm:true});
  const settled=await Promise.allSettled([edit,select]);
  assert.equal(settled[0].status,'fulfilled');assert.equal(settled[1].status,'rejected');
  assert.match(settled[1].reason.message,/settings changed/);
  assert.equal(r.writes.length,1);assert.equal(r.activeStage,2);await s.disconnect();
});

test('advanced query and setter frames match the two official page dialects', () => {
  for (const dialect of ['lamzu','wlmouse']) {
    const queries=[['lod',1,136,dialect==='lamzu'?2:3],['debounce',0,136,2],['motion-sync',1,137,2],['angle-snapping',1,132,2],['angle-tuning',1,148,2],['sleep-timeout',0,135,3]];
    for (const [operation,page,command,length] of queries) {
      assert.deepEqual([...codec.encodeCompxRead({target:2,dialect,profile:3,operation})],[0,0,2,length,page,command,3,...Array(57).fill(0)]);
      assert.throws(()=>codec.encodeCompxRead({target:2,dialect:'koone-r11',profile:3,operation}));
      assert.throws(()=>codec.decodeCompxSetting(Uint8Array.from([2,1,0]),3,operation,dialect),/length or profile/);
    }
    const common={target:2,dialect,profile:3};
    const specs=[
      [{...common,operation:'lod',value:0.7,...(dialect==='wlmouse'?{mode:0}:{})},[0,0,2,dialect==='lamzu'?2:3,1,8,3,135,...(dialect==='wlmouse'?[0]:[])]],
      [{...common,operation:'debounce',value:15},[0,0,2,2,0,8,3,15]],
      [{...common,operation:'motion-sync',value:true},[0,0,2,2,1,9,3,1]],
      [{...common,operation:'angle-snapping',value:false},[0,0,2,2,1,4,3,0]],
      [{...common,operation:'angle-tuning',value:-30},[0,0,2,2,1,20,3,226]],
      [{...common,operation:'sleep-timeout',value:1800},[0,0,2,3,0,7,3,7,8]],
    ];
    for(const [spec,prefix] of specs) {
      const frame=codec.encodeCompxWrite(spec);
      assert.deepEqual([...frame],[...prefix,...Array(64-prefix.length).fill(0)]);
      assert.equal(codec.decodeCompxWriteReply(makeFrame(frame,[]),spec).status,'ready');
      const opaque=makeFrame(frame,[]);new Uint8Array(opaque.buffer).fill(0xcc,1);
      assert.equal(codec.decodeCompxWriteReply(opaque,spec).status,'ready');
    }
    for(const value of [-31,31,0.5,NaN]) assert.throws(()=>codec.encodeCompxWrite({...common,operation:'angle-tuning',value}));
    for(const value of [-1,16,0.5,NaN]) assert.throws(()=>codec.encodeCompxWrite({...common,operation:'debounce',value}));
    for(const value of [0,1,'true',undefined]) assert.throws(()=>codec.encodeCompxWrite({...common,operation:'motion-sync',value}));
    assert.throws(()=>codec.decodeCompxSetting(Uint8Array.from([3,2]),3,'motion-sync',dialect),/boolean/);
    assert.equal(codec.decodeCompxSetting(Uint8Array.from([3,226]),3,'angle-tuning',dialect),-30);
  }
  assert.deepEqual([...codec.encodeCompxRead({target:2,dialect:'lamzu',operation:'sensor-model'})],[0,0,2,1,1,143,...Array(58).fill(0)]);
  assert.throws(()=>codec.encodeCompxWrite({target:2,dialect:'wlmouse',profile:1,operation:'lod',value:1,mode:3}),/mode/);
});

test('all 49 endpoints apply six shared advanced controls with full independent preservation checks', async () => {
  await Promise.all(COMPX_CONFIG_CANDIDATES.map(async(candidate,index)=>{
    const r=new ConfigDevice();r.vendorId=candidate.vendorId;r.productId=candidate.productId;r.rateCode=1;r.profile=index%3+1;
    const s=sessionFor(r),before=await s.connect();
    try {
      assert.deepEqual(before.liftOffDistance.options,[...candidate.lodOptions]);
      assert.deepEqual(before.debounce,{current:4,min:0,max:15,step:1});
      assert.deepEqual(before.angleTuning,{current:0,min:-30,max:30,step:1});
      assert.equal(before.motionSync.current,false);assert.equal(before.angleSnapping.current,false);
      const methods=[['setLiftOffDistance',2,'lodCode',2],['setDebounce',15,'debounce',15],['setMotionSync',true,'motionSync',true],['setAngleSnapping',true,'angleSnapping',true],['setAngleTuning',-30,'angleTuning',-30],['setSleepTimeout',candidate.dialect==='lamzu'?0.5:30,'sleepSeconds',candidate.dialect==='lamzu'?30:1800]];
      const expected=structuredClone(before.telemetry.compxSettings);
      for(const [method,value,field,stored] of methods) {
        expected[field]=stored;
        const after=await s[method](value,{confirm:true});
        assert.deepEqual(after.telemetry.compxSettings,expected,`${candidate.model} ${method}: preserve every other advanced setting`);
        assert.deepEqual(after.telemetry.dpiStages,before.telemetry.dpiStages);
        assert.equal(after.telemetry.activeStage,before.telemetry.activeStage);
        assert.equal(after.telemetry.activeProfile,before.telemetry.activeProfile);
        assert.equal(after.pollingRate.current,before.pollingRate.current);
      }
      assert.deepEqual(r.writes.map(q=>[q[4],q[5]]),[[1,8],[0,8],[1,9],[1,4],[1,20],[0,7]]);
      assert.equal(r.writes.length,6);
    } finally {await s.disconnect();}
  }));
});

test('model and reported sensor restrict LOD and DPI; unknown WLMOUSE LOD mode is preserved', async()=>{
  const l=new ConfigDevice();l.settings.sensorModel=1;const ls=sessionFor(l),lstate=await ls.connect();
  assert.deepEqual(lstate.liftOffDistance.options,[1,2]);assert.equal(lstate.dpi.max,26000);
  const count=l.sends.length;await assert.rejects(ls.setLiftOffDistance(0.7,{confirm:true}));await assert.rejects(ls.setDpi(30000,{confirm:true}));assert.equal(l.sends.length,count);await ls.disconnect();
  const w=new ConfigDevice();w.vendorId=0x36a7;w.productId=0xa883;w.settings.lodMode=11;
  const ws=sessionFor(w),state=await ws.connect();assert.equal(state.liftOffDistance,undefined);
  await assert.rejects(ws.setLiftOffDistance(2,{confirm:true}));
  const after=await ws.setDebounce(8,{confirm:true});assert.equal(after.telemetry.compxSettings.lodMode,11);assert.equal(w.writes.length,1);await ws.disconnect();
});

test('sleep minutes map to exact seconds; WLMOUSE disable is explicit and LAMZU options remain discrete', async()=>{
  await Promise.all([0,0xff00,0xffff].map(async sentinel=>{
    const w=new ConfigDevice();w.vendorId=0x36a7;w.productId=0xa883;w.settings.sleepSeconds=sentinel;
    const s=sessionFor(w),initial=await s.connect();assert.equal(initial.sleepTimeout.current,0);assert.equal(initial.telemetry.sleepTimeoutSeconds,null);
    const noop=await s.setSleepTimeout(0,{confirm:true});assert.equal(noop.telemetry.compxSettings.sleepSeconds,sentinel);assert.equal(w.writes.length,0);
    assert.equal((await s.setSleepTimeout(1,{confirm:true})).telemetry.sleepTimeoutSeconds,60);
    const off=await s.setSleepTimeout(0,{confirm:true});assert.equal(off.sleepTimeout.current,0);assert.equal(off.telemetry.compxSettings.sleepSeconds,65535);
    assert.deepEqual(w.writes.at(-1).slice(0,9),[0,0,2,3,0,7,1,255,255]);await s.disconnect();
  }));
  const l=new ConfigDevice(),s=sessionFor(l),initial=await s.connect();
  assert.deepEqual(initial.sleepTimeout.values,[1/6,0.5,1,5,10,30]);
  const count=l.sends.length;for(const value of [0,2,15,31,NaN])await assert.rejects(s.setSleepTimeout(value,{confirm:true}));assert.equal(l.sends.length,count);
  const result=await s.setSleepTimeout(1/6,{confirm:true});assert.equal(result.telemetry.sleepTimeoutSeconds,10);await s.disconnect();
  const disabled=new ConfigDevice();disabled.settings.sleepSeconds=65535;const ds=sessionFor(disabled);assert.equal((await ds.connect()).sleepTimeout,undefined);await assert.rejects(ds.setSleepTimeout(1,{confirm:true}));await ds.disconnect();
});

test('advanced reads reject malformed booleans, profiles and dialect lengths without enabling writes',async()=>{
  await Promise.all([
    q=>q[4]===1&&q[5]===137?makeFrame(q,[1,2]):null,
    q=>q[4]===0&&q[5]===136?makeFrame(q,[2,4]):null,
    q=>q[4]===1&&q[5]===136?makeFrame(q,[1,1,0]):null,
  ].map(async fault=>{
    const r=new ConfigDevice();r.onRead=q=>fault(q)??r.response(q);const s=sessionFor(r);
    await assert.rejects(s.connect(),/boolean|length or profile/);assert.equal(r.writes.length,0);await s.disconnect();
  }));
});

test('advanced changes reject stale invocation, unrelated mutation, wrong receiver, and ignored writes',async()=>{
  const cases=[
    r=>r.ignoreWrites=true,
    r=>r.afterWrite=()=>r.settings.angleTuning=1,
    r=>r.afterWrite=()=>r.settings.sleepSeconds=60,
    r=>r.afterWrite=()=>r.stages[0].y=550,
    r=>r.afterWrite=()=>r.mouseIdentity=[0x37b0,0x1c],
  ];
  await Promise.all(cases.map(async setup=>{
    const r=new ConfigDevice(),s=sessionFor(r);let published=0;s.addEventListener('statechange',()=>published++);await s.connect();setup(r);
    await assert.rejects(s.setMotionSync(true,{confirm:true}),/readback mismatch|receiver mouse identity/);assert.equal(published,1);assert.equal(r.writes.length,1);await s.disconnect();
  }));
  const r=new ConfigDevice(),s=sessionFor(r);await s.connect();
  const pending=await Promise.allSettled([s.setMotionSync(true,{confirm:true}),s.setDebounce(10,{confirm:true})]);
  assert.equal(pending[0].status,'fulfilled');assert.equal(pending[1].status,'rejected');assert.match(pending[1].reason.message,/settings changed/);assert.equal(r.writes.length,1);await s.disconnect();
});


test('classic DPI axes vectors and catalog flags are exact and exclude GW/KO-ONE',async()=>{
  for(const dialect of ['lamzu','wlmouse']){
    assert.deepEqual([...codec.encodeCompxRead({target:2,dialect,profile:3,operation:'dpi-xy'})],[0,0,2,2,1,141,3,...Array(57).fill(0)]);
    assert.deepEqual([...codec.encodeCompxWrite({target:2,dialect,profile:3,operation:'dpi-xy',value:true})],[0,0,2,2,1,13,3,1,...Array(56).fill(0)]);
    assert.equal(codec.decodeCompxSetting(Uint8Array.of(3,7),3,'dpi-xy',dialect),7);
    for(const payload of [[2,1],[3],[3,1,0]])assert.throws(()=>codec.decodeCompxSetting(Uint8Array.from(payload),3,'dpi-xy',dialect));
    for(const value of [0,1,2,null,'1'])assert.throws(()=>codec.encodeCompxWrite({target:2,dialect,profile:3,operation:'dpi-xy',value}));
  }
  for(const dialect of ['gwolves','koone-r11'])assert.throws(()=>codec.encodeCompxRead({target:2,dialect,profile:1,operation:'dpi-xy'}));
  assert.throws(()=>codec.encodeCompxWrite({target:2,dialect:'gwolves',profile:1,operation:'dpi-xy',value:true}));
  assert.equal(COMPX_CONFIG_CANDIDATES.length,49);assert.ok(COMPX_CONFIG_CANDIDATES.every(candidate=>candidate.dpiXyEnable===true));assert.ok(ALL_COMPX_CANDIDATES.filter(candidate=>candidate.dialect==='gwolves').every(candidate=>candidate.dpiXyEnable===undefined));
  const manifest=JSON.parse(await readFile(new URL('../research/protocol-extraction/compx/dpi-axes-source-facts.json',import.meta.url),'utf8'));assert.equal(manifest.models.length,21);
  for(const candidate of COMPX_CONFIG_CANDIDATES)assert.ok(manifest.models.some(row=>parseInt(row.VIDWired,16)===candidate.expectedMouse.vendorId&&parseInt(row.PIDWired,16)===candidate.expectedMouse.productId&&row.DPIXYEnable==='1'));
});
test('all 49 classic endpoints enable independent tables and disable only after explicit XY synchronization',async()=>{
  await Promise.all(COMPX_CONFIG_CANDIDATES.map(async candidate=>{
    const d=new ConfigDevice();d.vendorId=candidate.vendorId;d.productId=candidate.productId;d.rateCode=1;const s=sessionFor(d);
    const axes=state=>state.settingGroups.find(group=>group.id==='dpiAxes');
    try{
      const initial=await s.connect();assert.equal(initial.dpiTable,undefined);assert.deepEqual(axes(initial).fields[0].options,[0,1]);
      const original=structuredClone(d.stages),other=structuredClone(d.settings);const enabled=await s.setSettingGroup('dpiAxes',{independent:1},{confirm:true});assert.deepEqual(d.stages,original);assert.equal(enabled.dpiTable.axes,'independent');assert.equal(enabled.dpiTable.maxStages,candidate.maxStages);assert.deepEqual(axes(enabled).fields[0].options,[1]);assert.match(axes(enabled).description.en,/same value/);
      const before=d.sends.length;await assert.rejects(s.setSettingGroup('dpiAxes',{independent:0},{confirm:true}));assert.equal(d.sends.length,before);assert.equal(d.opened,true);
      const values=Array.from({length:candidate.maxStages},(_,i)=>({x:(i+1)*400,y:(i+1)*400+50}));const next=await s.setDpiTable(values,{confirm:true});assert.deepEqual(next.telemetry.dpiStages,values);assert.equal(next.activeDpiStage.current,2);assert.equal(d.writes.at(-1)[3],26);assert.deepEqual(d.settings,{...other,dpiXy:1});
      const count=d.writes.length;await s.setSettingGroup('dpiAxes',{independent:1},{confirm:true});assert.equal(d.writes.length,count);
      const linked=values.map(({x})=>({x,y:x}));const synced=await s.setDpiTable(linked,{confirm:true});assert.deepEqual(axes(synced).fields[0].options,[0,1]);assert.equal(axes(synced).description,undefined);
      const disabled=await s.setSettingGroup('dpiAxes',{independent:0},{confirm:true});assert.equal(disabled.dpiTable,undefined);assert.deepEqual(d.stages,linked);assert.equal(d.writes.length,4);assert.deepEqual(d.writes.map(q=>q[5]),[13,1,1,13]);assert.equal(disabled.activeDpiStage.current,2);assert.deepEqual(d.settings,other);
      const sends=d.sends.length;await assert.rejects(s.setDpiTable(linked,{confirm:true}));assert.equal(d.sends.length,sends);
    }finally{await s.disconnect();}
  }));
});
test('classic axes and table validate complete immutable input before any I/O',async()=>{
  const d=new ConfigDevice();d.settings.dpiXy=1;const s=sessionFor(d);try{
    await s.connect();const count=d.sends.length;
    for(const values of [{independent:2},{independent:true},{independent:NaN},{independent:1,extra:1},{},null])await assert.rejects(s.setSettingGroup('dpiAxes',values,{confirm:true}));
    for(const stages of [[],[{x:400,y:400}],Array(6).fill({x:400,y:400}),[{x:400,y:400},{x:401,y:400}],[{x:400,y:400},{x:400,y:30050}],new Array(3)])await assert.rejects(s.setDpiTable(stages,{confirm:true}));
    await assert.rejects(s.setSettingGroup('dpiAxes',{independent:1}));await assert.rejects(s.setDpiTable(d.stages));assert.equal(d.sends.length,count);
    const values=[{x:800,y:900},{x:1600,y:1700}];const saved=structuredClone(values);const result=s.setDpiTable(values,{confirm:true});values[0].x=99;values.push({x:50,y:50});assert.deepEqual((await result).telemetry.dpiStages,saved);
  }finally{await s.disconnect();}
});
test('unknown classic axes hides only axes/table and preserves its raw byte during existing writes',async()=>{
  await Promise.all(['lamzu','wlmouse'].map(async dialect=>{const candidate=COMPX_CONFIG_CANDIDATES.find(c=>c.dialect===dialect&&c.connection==='receiver'&&c.pollingRates.includes(4000));const d=new ConfigDevice();d.vendorId=candidate.vendorId;d.productId=candidate.productId;d.settings.dpiXy=7;const s=sessionFor(d);try{const state=await s.connect();assert.equal(state.dpiTable,undefined);assert.equal(state.settingGroups.find(g=>g.id==='dpiAxes'),undefined);assert.ok(state.dpi);const sends=d.sends.length;await assert.rejects(s.setSettingGroup('dpiAxes',{independent:1},{confirm:true}));assert.equal(d.sends.length,sends);await s.setDpi(1800,{confirm:true});assert.equal(d.settings.dpiXy,7);}finally{await s.disconnect();}}));
});
for(const kind of ['axes','table'])test(`classic ${kind} rejects stale, ignored, unrelated and queued changes without false success`,async()=>{
  await Promise.all(['stale','ignored','unrelated','receiver','queued'].map(async fault=>{
    const d=new ConfigDevice();d.settings.dpiXy=1;d.stages=d.stages.map(({x})=>({x,y:x}));const s=sessionFor(d);try{
      await s.connect();let published=0;s.addEventListener('statechange',()=>published++);if(fault==='stale')d.settings.dpiXy=0;if(fault==='ignored')d.ignoreWrites=true;if(fault==='unrelated')d.afterWrite=()=>d.settings.rippleControl=1;if(fault==='receiver')d.afterWrite=()=>d.mouseIdentity=[0x373e,0x0020];
      const run=()=>kind==='axes'?s.setSettingGroup('dpiAxes',{independent:0},{confirm:true}):s.setDpiTable([{x:800,y:900},{x:1600,y:1700}],{confirm:true});
      if(fault==='queued'){const result=await Promise.allSettled([run(),s.setPollingRate(1000,{confirm:true})]);assert.deepEqual(result.map(x=>x.status),['fulfilled','rejected']);assert.equal(published,1);assert.equal(d.writes.length,1);}
      else{await assert.rejects(run());assert.equal(published,0);assert.equal(d.writes.length,fault==='stale'?0:1);}
    }finally{await s.disconnect();}
  }));
});
test('classic axes flag is read twice and rejects a change within one snapshot',async()=>{
  const d=new ConfigDevice();let count=0;d.onRead=q=>{if(q[4]===1&&q[5]===141&&++count===2)d.settings.dpiXy=1;return d.response(q);};const s=sessionFor(d);try{await assert.rejects(s.connect(),/axes changed during/);assert.equal(d.writes.length,0);}finally{await s.disconnect();}
});


test('classic performance mode encodes independent official Hyper and Tracking selectors',()=>{
  for(const dialect of ['lamzu','wlmouse'])for(const [operation,get,set] of [['hyper-mode',139,11],['tracking-mode',147,19]]) {
    assert.deepEqual([...codec.encodeCompxRead({target:2,dialect,profile:3,operation}).slice(0,8)],[0,0,2,2,1,get,3,0]);
    for(const value of [false,true])assert.deepEqual([...codec.encodeCompxWrite({target:2,dialect,profile:3,operation,value}).slice(0,8)],[0,0,2,2,1,set,3,Number(value)]);
    assert.equal(codec.decodeCompxSetting(Uint8Array.from([3,77]),3,operation,dialect),77);
    for(const bytes of [[3],[2,1],[3,1,0]])assert.throws(()=>codec.decodeCompxSetting(Uint8Array.from(bytes),3,operation,dialect));
    assert.throws(()=>codec.encodeCompxWrite({target:2,dialect,profile:3,operation,value:1}));
    assert.throws(()=>codec.encodeCompxRead({target:2,dialect:'gwolves',profile:1,operation}));
  }
});
test('classic performance mode applies every pair in official order with independently verified intermediate states',async()=>{
  await Promise.all(['lamzu','wlmouse'].map(async dialect=>{
    for(const from of [0,1,2])for(const to of [0,1,2]){
      const candidate=COMPX_CONFIG_CANDIDATES.find(c=>c.dialect===dialect&&c.connection==='receiver'&&c.pollingRates.includes(4000));
      const d=new ConfigDevice();Object.assign(d,{vendorId:candidate.vendorId,productId:candidate.productId});d.settings.hyperMode=Number(from>0);d.settings.trackingMode=Number(from===2);
      const s=sessionFor(d);try{
        const before=await s.connect(),expected=structuredClone(before.telemetry.compxSettings);expected.hyperMode=Number(to>0);expected.trackingMode=Number(to===2);
        assert.equal(before.settingGroups.find(g=>g.id==='performanceMode').fields[0].current,from);
        let events=0;s.addEventListener('statechange',()=>events++);
        const values={mode:to},promise=s.setSettingGroup('performanceMode',values,{confirm:true});values.mode=99;
        const after=await promise;assert.deepEqual(after.telemetry.compxSettings,expected);assert.equal(events,1);
        const expectedCommands=[];if(Number(from>0)!==Number(to>0))expectedCommands.push(11);if(Number(from===2)!==Number(to===2))expectedCommands.push(19);
        assert.deepEqual(d.writes.map(q=>q[5]),expectedCommands);
        for(let i=0;i<d.writes.length-1;i++){
          const a=d.sends.indexOf(d.writes[i]),b=d.sends.indexOf(d.writes[i+1]);assert.ok(d.sends.slice(a+1,b).some(q=>q[4]===1&&q[5]===139));assert.ok(d.sends.slice(a+1,b).some(q=>q[4]===1&&q[5]===147));
        }
      }finally{await s.disconnect();}
    }
  }));
});


test('classic button facts match each main-menu enum and parameter layout without GW-only actions',()=>{
  const ids=['mouse.left','mouse.right','mouse.middle','mouse.back','mouse.forward','mouse.disabled','mouse.scroll-up','mouse.scroll-down','dpi.cycle','dpi.up','dpi.down','media.player','media.play-pause','media.next','media.previous','media.volume-up','media.volume-down','media.mute','media.stop','media.calculator','media.computer','media.home','media.mail','media.brightness-up','media.brightness-down'];
  const wire=[[1,1],[1,2],[1,3],[1,4],[1,5],[0],[1,16],[1,17],[7,6],[7,1],[7,2],[5,1,131],[5,0,205],[5,0,181],[5,0,182],[5,0,233],[5,0,234],[5,0,226],[5,0,183],[5,1,146],[5,1,148],[5,2,35],[5,1,138],[5,0,111],[5,0,112]];
  assert.deepEqual(classicButtons.COMPX_CLASSIC_BUTTON_ACTIONS.map(a=>a.id),ids);
  for(const dialect of ['lamzu','wlmouse']){
    assert.deepEqual([...codec.encodeCompxRead({target:2,dialect,profile:2,button:4,operation:'button-mapping'}).slice(0,11)],[0,0,2,15,3,128,2,4,0,255,10]);
    ids.forEach((actionId,i)=>assert.deepEqual([...codec.encodeCompxWrite({target:2,dialect,profile:2,button:4,operation:'button-action',actionId}).slice(0,10+wire[i].length)],[0,0,2,4+wire[i].length,3,0,2,4,0,wire[i][0],wire[i].length-1,...wire[i].slice(1)]));
    for(const actionId of ['profile.cycle','polling.cycle','polling.up','lod.cycle','media.explorer','media.refresh','mouse.double-click','dpi.lock'])assert.throws(()=>codec.encodeCompxWrite({target:2,dialect,profile:2,button:4,operation:'button-action',actionId}));
    for(const dpi of [50,800,26000,30000])assert.deepEqual([...codec.encodeCompxWrite({target:2,dialect,profile:3,button:5,operation:'button-parameters',actionId:'dpi.lock',values:{dpi},dpiMax:30000}).slice(0,16)],[0,0,2,10,3,0,3,5,0,7,5,5,dpi>>8,dpi&255,dpi>>8,dpi&255]);
  }
  assert.deepEqual([...codec.encodeCompxWrite({target:2,dialect:'lamzu',profile:1,button:2,operation:'button-parameters',actionId:'mouse.repeat-click',values:{count:255,interval:65535},dpiMax:30000}).slice(0,16)],[0,0,2,10,3,0,1,2,0,2,5,1,1,255,255,255]);
  assert.throws(()=>codec.encodeCompxWrite({target:2,dialect:'wlmouse',profile:1,button:2,operation:'button-parameters',actionId:'mouse.repeat-click',values:{count:2,interval:100},dpiMax:30000}));
  for(const dialect of ['lamzu','wlmouse']){
    const knownUsages=[0,...Array.from({length:96},(_,i)=>i+4).filter(u=>u!==50&&u!==57&&(dialect==='wlmouse'||u!==51))];
    const actual=classicButtons.compxClassicKeyboardUsages(dialect);
    assert.deepEqual(actual.map(k=>k.usage).sort((a,b)=>a-b),knownUsages);
    assert.equal(actual.length,dialect==='lamzu'?94:95);
    assert.equal(new Set(actual.map(k=>k.usage)).size,actual.length);
    if(dialect==='wlmouse')assert.equal(actual.find(k=>k.usage===51).label.en,';');
    for(const usage of knownUsages)for(let modifiers=0;modifiers<16;modifiers++) {
      const args={target:2,dialect,profile:1,button:3,operation:'keyboard-binding',binding:{usage,modifiers}};
      if(usage===0&&modifiers===0)assert.throws(()=>codec.encodeCompxWrite(args));
      else assert.deepEqual([...codec.encodeCompxWrite(args).slice(0,13)],[0,0,2,7,3,0,1,3,0,4,2,modifiers,usage]);
    }
    for(const binding of [{usage:4,modifiers:16},{usage:100,modifiers:0},{usage:231,modifiers:0},{usage:4,modifiers:0,extra:1},...[50,57,224,225,226,227,228,229,230,231,...(dialect==='lamzu'?[51]:[])].map(usage=>({usage,modifiers:1}))]){
      assert.equal(classicButtons.validCompxClassicKeyboard(binding,dialect),false);
      assert.throws(()=>codec.encodeCompxWrite({target:2,dialect,profile:1,button:3,operation:'keyboard-binding',binding}));
    }
  }
});
test('classic main-button actions all reach independent mutable storage and preserve every unrelated field',async()=>{
  await Promise.all(['lamzu','wlmouse'].flatMap(dialect=>classicButtons.COMPX_CLASSIC_BUTTON_ACTIONS.map(async action=>{
    const candidate=COMPX_CONFIG_CANDIDATES.find(c=>c.dialect===dialect&&c.connection==='receiver'&&c.pollingRates.includes(4000));
    const d=new ConfigDevice();Object.assign(d,{vendorId:candidate.vendorId,productId:candidate.productId});d.profile=3;
    const s=sessionFor(d);try{
      const before=await s.connect(),expected=structuredClone(before.telemetry.compxSettings);expected.buttonAssignments[3]={id:4,type:action.type,data:[...action.data]};
      const after=await s.setButtonAction(4,action.id,{confirm:true});assert.deepEqual(after.telemetry.compxSettings,expected);assert.equal(after.buttonActions.buttons.find(r=>r.id===4).current,action.id);
      assert.equal(d.writes.length,action.id==='mouse.back'?0:1);assert.deepEqual(after.telemetry.dpiStages,before.telemetry.dpiStages);assert.equal(after.telemetry.pollingRateHz,before.telemetry.pollingRateHz);
    }finally{await s.disconnect();}
  })));
});
test('every classic endpoint exposes its own parameter capabilities and applies DPI lock plus keyboard modifiers',async()=>{
  await Promise.all(COMPX_CONFIG_CANDIDATES.map(async candidate=>{
    const d=new ConfigDevice();Object.assign(d,{vendorId:candidate.vendorId,productId:candidate.productId});d.rateCode=candidate.pollingRates.includes(4000)?64:1;
    const s=sessionFor(d);try{
      const before=await s.connect();assert.equal(before.buttonActions.parameters.length,candidate.dialect==='lamzu'?2:1);
      assert.equal(before.buttonActions.keyboard.usages.length,candidate.dialect==='lamzu'?94:95);
      assert.equal(before.buttonActions.parameters.find(p=>p.actionId==='dpi.lock').fields[0].max,candidate.dpiMax);
      const after=await s.setButtonParameters(4,'dpi.lock',{dpi:candidate.dpiMax},{confirm:true});assert.deepEqual(after.buttonActions.buttons.find(r=>r.id===4).parameters,{dpi:candidate.dpiMax});
      const combo={usage:0,modifiers:15},promise=s.setKeyboardBinding(5,combo,{confirm:true});combo.modifiers=0;
      const keyboard=await promise;assert.deepEqual(keyboard.buttonActions.buttons.find(r=>r.id===5).keyboard,{usage:0,modifiers:15});assert.deepEqual(keyboard.telemetry.compxSettings.buttonAssignments[3],after.telemetry.compxSettings.buttonAssignments[3]);
      assert.equal(d.writes.length,2);
    }finally{await s.disconnect();}
  }));
});
test('classic parameters reject malformed values before IO, preserve last-left, and capture input before queueing',async()=>{
  const d=new ConfigDevice(),s=sessionFor(d);try{
    await s.connect();const n=d.sends.length;
    for(const [button,action,values] of [[1,'dpi.lock',{dpi:800}],[4,'dpi.lock',{dpi:0}],[4,'dpi.lock',{dpi:51}],[4,'dpi.lock',{dpi:30050}],[4,'dpi.lock',{dpi:800,extra:1}],[4,'mouse.repeat-click',{count:0,interval:10}],[4,'mouse.repeat-click',{count:256,interval:10}],[4,'mouse.repeat-click',{count:2,interval:9}],[4,'mouse.repeat-click',{count:2,interval:65536}],[4,'mouse.repeat-click',{count:2,interval:10.5}],[4,'unknown',{}]])await assert.rejects(s.setButtonParameters(button,action,values,{confirm:true}));
    await assert.rejects(s.setButtonParameters(4,'dpi.lock',{dpi:800}));
    for(const usage of [51,57,224,225,226,228,229,230])await assert.rejects(s.setKeyboardBinding(4,{usage,modifiers:1},{confirm:true}));
    assert.equal(d.sends.length,n);
    const values={count:7,interval:257},p=s.setButtonParameters(4,'mouse.repeat-click',values,{confirm:true});values.count=99;
    const state=await p;assert.deepEqual(state.telemetry.compxSettings.buttonAssignments[3],{id:4,type:2,data:[1,1,7,1,1]});
    assert.deepEqual(state.buttonActions.buttons.find(r=>r.id===4).parameters,{count:7,interval:257});
    await s.setButtonParameters(4,'mouse.repeat-click',{count:7,interval:257},{confirm:true});assert.equal(d.writes.length,1);
  }finally{await s.disconnect();}
});


test('classic performance gates respect firmware/catalog and preserve unknown mode and opaque button records',async()=>{
  await Promise.all(['old-firmware','catalog-override','unknown-hyper','unknown-tracking','invalid-pair','opaque-button','asymmetric-lock','unknown-modifier','unreachable-caps','unreachable-modifier','lamzu-semicolon'].map(async fault=>{
    const d=new ConfigDevice();
    if(fault==='old-firmware')d.firmware=[0,0,0,15,0,30];
    if(fault==='catalog-override'){const c=COMPX_CONFIG_CANDIDATES.find(c=>c.model==='LAMZU Atlantis Mini'&&c.connection==='wired');d.vendorId=c.vendorId;d.productId=c.productId;d.rateCode=1;d.firmware=[0,0,0,9,0,30];}
    if(fault==='unknown-hyper')d.settings.hyperMode=127;
    if(fault==='unknown-tracking')d.settings.trackingMode=3;
    if(fault==='invalid-pair')d.settings.trackingMode=1;
    if(fault==='opaque-button')d.settings.buttonAssignments[3]={id:4,type:254,data:[9,8,7,6,5,4,3,2,1,0]};
    if(fault==='asymmetric-lock')d.settings.buttonAssignments[3]={id:4,type:7,data:[5,3,32,6,64]};
    if(fault==='unknown-modifier')d.settings.buttonAssignments[3]={id:4,type:4,data:[128,4]};
    if(fault==='unreachable-caps')d.settings.buttonAssignments[3]={id:4,type:4,data:[1,57]};
    if(fault==='unreachable-modifier')d.settings.buttonAssignments[3]={id:4,type:4,data:[1,224]};
    if(fault==='lamzu-semicolon')d.settings.buttonAssignments[3]={id:4,type:4,data:[1,51]};
    const s=sessionFor(d);try{
      const before=await s.connect(),mode=before.settingGroups.find(g=>g.id==='performanceMode');
      if(fault==='old-firmware'){assert.deepEqual(mode.fields[0].options,[0,1]);assert.equal(before.telemetry.compxSettings.trackingMode,undefined);assert.equal(d.sends.some(q=>q[4]===1&&q[5]===147),false);}
      else if(fault==='catalog-override')assert.deepEqual(mode.fields[0].options,[0,1,2]);
      else if(['unknown-hyper','unknown-tracking','invalid-pair'].includes(fault))assert.equal(mode,undefined);
      else {assert.equal(before.buttonActions.buttons.some(r=>r.id===4),false);const sends=d.sends.length;await assert.rejects(s.setButtonAction(4,'mouse.right',{confirm:true}));assert.equal(d.sends.length,sends);}
      const after=await s.setDpi(1800,{confirm:true});assert.deepEqual(after.telemetry.compxSettings,before.telemetry.compxSettings);
    }finally{await s.disconnect();}
  }));
});
test('classic combined mode stops on each failed stage and publishes no unverified success or rollback',async()=>{
  await Promise.all(['ignore-first','ignore-second','bad-first-ack','bad-second-ack','side-effect-first','side-effect-second','cancel-first','firmware-first'].map(async fault=>{
    const d=new ConfigDevice();d.settings.hyperMode=1;d.settings.trackingMode=1;
    const s=sessionFor(d);try{
      await s.connect();let events=0;s.addEventListener('statechange',()=>events++);
      d.afterWrite=q=>{
        if(q[5]===11&&fault==='ignore-first')d.settings.hyperMode=1;
        if(q[5]===19&&fault==='ignore-second')d.settings.trackingMode=1;
        if((q[5]===11&&fault==='side-effect-first')||(q[5]===19&&fault==='side-effect-second'))d.settings.buttonAssignments[4].data=[3];
        if(q[5]===11&&fault==='firmware-first')d.firmware[5]=99;
        if(q[5]===11&&fault==='cancel-first')s.cancel();
      };
      d.onRead=q=>{if((q[5]===11&&fault==='bad-first-ack')||(q[5]===19&&fault==='bad-second-ack'))return opaqueAck(0xa2);return d.response(q);};
      await assert.rejects(s.setSettingGroup('performanceMode',{mode:0},{confirm:true}));
      assert.equal(d.writes.length,fault.includes('second')?2:1);assert.equal(events,0);assert.equal(d.opened,false);
      const writes=d.writes.length;await assert.rejects(s.setSettingGroup('performanceMode',{mode:0},{confirm:true}));assert.equal(d.writes.length,writes);
    }finally{await s.disconnect();}
  }));
});
test('classic new fields reject stale preflight or torn read without any SET',async()=>{
  await Promise.all(['hyperMode','trackingMode','button','firmware','firmware-tail'].flatMap(field=>['preflight','torn'].map(async phase=>{
    const d=new ConfigDevice(),s=sessionFor(d);let armed=false,reads=0;
    const mutate=()=>{if(field==='button')d.settings.buttonAssignments[4]={id:5,type:4,data:[15,4]};else if(field.startsWith('firmware'))d.firmware[5]=77;else d.settings[field]=1;};
    try{
      if(phase==='preflight'){await s.connect();mutate();await assert.rejects(s.setButtonParameters(4,'dpi.lock',{dpi:800},{confirm:true}));}
      else {
        d.onRead=q=>{const response=d.response(q);const match=field==='button'?q[4]===3&&q[5]===128&&q[7]===5:field==='firmware'?q[4]===0&&q[5]===129:q[4]===1&&q[5]===(field==='hyperMode'?139:147);if(match&&++reads===(field==='firmware-tail'?2:1)){mutate();armed=true;}return response;};
        await assert.rejects(s.connect());assert.equal(armed,true);
      }
      assert.equal(d.writes.length,0);assert.equal(d.opened,false);
    }finally{await s.disconnect();}
  })));
});
test('classic button writes fail closed for ignored SET, malformed body and unrelated state drift',async()=>{
  await Promise.all(['ignore','length','selector','unknown-status','target','mode-drift','other-button','dpi-drift'].map(async fault=>{
    const d=new ConfigDevice(),s=sessionFor(d);try{
      await s.connect();let events=0;s.addEventListener('statechange',()=>events++);let armed=false;
      if(fault==='ignore')d.ignoreWrites=true;
      d.afterWrite=()=>{armed=true;if(fault==='mode-drift')d.settings.hyperMode=1;if(fault==='other-button')d.settings.buttonAssignments[4].data=[4];if(fault==='dpi-drift')d.stages[0].y+=50;};
      d.onRead=q=>{const r=d.response(q);if(armed&&q[4]===3&&q[5]===128){if(fault==='length')r.setUint8(3,14);if(fault==='selector')r.setUint8(8,1);if(fault==='unknown-status')r.setUint8(0,0xa3);if(fault==='target')r.setUint8(2,0);}return r;};
      await assert.rejects(s.setButtonParameters(4,'dpi.lock',{dpi:800},{confirm:true}));assert.equal(d.writes.length,1);assert.equal(events,0);assert.equal(d.opened,false);
    }finally{await s.disconnect();}
  }));
});


test('classic zero-left repair cannot mutate parameters behind an unchanged action ID',async()=>{
  await Promise.all(['dpi.lock','keyboard.combo','mouse.repeat-click'].map(async actionId=>{
    const d=new ConfigDevice();d.settings.buttonAssignments[0]={id:1,type:1,data:[2]};
    d.settings.buttonAssignments[3]=actionId==='dpi.lock'?{id:4,type:7,data:[5,3,32,3,32]}:actionId==='keyboard.combo'?{id:4,type:4,data:[1,4]}:{id:4,type:2,data:[1,1,2,0,100]};
    const s=sessionFor(d);try{
      const before=await s.connect();assert.deepEqual(before.buttonActions.buttons.find(r=>r.id===4).options,[actionId,'mouse.left']);
      if(actionId==='keyboard.combo')await s.setKeyboardBinding(4,{usage:4,modifiers:1},{confirm:true});
      else await s.setButtonParameters(4,actionId,actionId==='dpi.lock'?{dpi:800}:{count:2,interval:100},{confirm:true});
      assert.equal(d.writes.length,0);
      const sends=d.sends.length;
      const p=actionId==='keyboard.combo'?s.setKeyboardBinding(4,{usage:5,modifiers:1},{confirm:true}):s.setButtonParameters(4,actionId,actionId==='dpi.lock'?{dpi:1600}:{count:3,interval:100},{confirm:true});
      await assert.rejects(p,/left-click/);assert.equal(d.writes.length,0);assert.equal(d.sends.length,sends);
    }finally{await s.disconnect();}
  }));
});

for (const operation of ['connect', 'read', 'write', 'no-op']) test('publication cancellation rejects '+operation+' after a state subscriber closes the session', async () => {
  const device = new ConfigDevice(); let io = 0;
  for (const method of ['sendReport', 'sendFeatureReport', 'receiveFeatureReport']) if (typeof device[method] === 'function') {
    const original = device[method].bind(device); device[method] = (...args) => { io++; return original(...args); };
  }
  const current = sessionFor(device, {confirmRead: true, timeoutMs: 1000});
  try {
    const state = operation === 'connect' ? undefined : await current.connect();
    let published = 0, disconnected = 0;
    current.addEventListener('disconnect', () => disconnected++);
    current.addEventListener('statechange', () => { published++; current.cancel(); }, {once: true});
    const pending = operation === 'connect' ? current.connect() : operation === 'read' ? current.read()
      : current.setPollingRate(operation === 'no-op' ? state.pollingRate.current : state.pollingRate.current === 500 ? 1000 : 500, {confirm: true});
    await assert.rejects(pending, /cancel|取消/i);
    const stoppedAt = io; await assert.rejects(current.read(), /cancel|取消/i);
    assert.equal(io, stoppedAt); assert.equal(published, 1); assert.equal(disconnected, 1);
  } finally { await current.disconnect(); assert.equal(device.opened, false); }
});

for (const kind of ['color', 'button', 'axes', 'table']) for (const unchanged of [false, true]) test(`publication cancellation rejects CompX structured ${kind} ${unchanged ? 'no-op' : 'write'}`, async () => {
  const device = new ConfigDevice(); if (kind === 'table') device.settings.dpiXy = 1;
  const current = sessionFor(device, {timeoutMs:1000});
  try {
    await current.connect(); let published = 0, disconnected = 0;
    current.addEventListener('statechange', () => { published++; current.cancel(); }, {once:true});
    current.addEventListener('disconnect', () => disconnected++);
    const pending = kind === 'color' ? current.setDpiColor(1, unchanged ? {...device.settings.dpiColors[0]} : {r:1,g:2,b:3}, {confirm:true})
      : kind === 'button' ? current.setButtonAction(2, unchanged ? 'mouse.right' : 'mouse.forward', {confirm:true})
      : kind === 'axes' ? current.setSettingGroup('dpiAxes', {independent:unchanged ? 0 : 1}, {confirm:true})
      : current.setDpiTable(unchanged ? structuredClone(device.stages) : [{x:800,y:900},{x:1600,y:1700}], {confirm:true});
    await assert.rejects(pending, /cancel/i);
    assert.equal(published, 1); assert.equal(disconnected, 1);
    assert.equal(device.writes.length, unchanged ? 0 : 1);
    const stoppedAt = device.sends.length; await assert.rejects(current.read(), /cancel/i); assert.equal(device.sends.length, stoppedAt);
  } finally { await current.disconnect(); assert.equal(device.opened, false); }
});

for(const mode of ['capture','invalid','throws'])test(`DPI table capture-once compx: ${mode} uses one request tuple and rejects access errors asynchronously`,async()=>{
  const d=new ConfigDevice();d.settings.dpiXy=1;d.settings.sensorModel=1;const s=sessionFor(d);
  try{
    const before=await s.connect(),rows=structuredClone(before.telemetry.dpiStages),expected=structuredClone(rows);expected[0]={x:800,y:850};
    const start=d.sends.length,writes=d.writes.length;let xReads=0,yReads=0;
    rows[0]={get x(){xReads++;if(mode==='throws')throw new Error('DPI accessor failed');return mode==='invalid'?30000:xReads===1?800:30000;},get y(){yReads++;return yReads===1?850:30000;}};
    let pending;assert.doesNotThrow(()=>{pending=s.setDpiTable(rows,{confirm:true});});assert.ok(pending instanceof Promise);
    rows[1]={x:9999,y:9999};rows.push({x:50,y:50});
    if(mode==='capture'){
      const after=await pending;assert.deepEqual(after.telemetry.dpiStages,expected);assert.equal(xReads,1);assert.equal(yReads,1);
      assert.equal(after.telemetry.activeStage,before.telemetry.activeStage);assert.equal(d.writes.length,writes+1);
    }else{
      await assert.rejects(pending,mode==='throws'?/DPI accessor failed/:/Invalid/);assert.equal(xReads,1);assert.equal(d.sends.length,start);assert.equal(d.writes.length,writes);assert.equal(d.opened,true);
    }
  }finally{await s.disconnect();}
});


// A completed close is observable during the operation; later asynchronous close is outside this check.
function observedHandleFixture() {
  const device = new ConfigDevice(); let io = 0, closeAt, closes = 0;
  device.close = async () => { closes++; device.opened = false; };
  for (const method of ['sendReport', 'sendFeatureReport', 'receiveFeatureReport']) if (typeof device[method] === 'function') {
    const original = device[method].bind(device);
    device[method] = (...args) => { const ordinal = ++io; return Promise.resolve(original(...args)).then(reply => { if (ordinal === closeAt) void device.close(); return reply; }); };
  }
  const current = sessionFor(device, {timeoutMs:1000});
  return {device, current, io:()=>io, closes:()=>closes, closeOn:ordinal=>{closeAt=ordinal;}};
}
for (const operation of ['connect', 'read']) for (const fault of ['none', 'final-reply', 'state-observer']) test('CompX observed handle '+operation+' '+fault, async () => {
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

for (const changed of [true, false]) test('CompX observed handle subscriber '+(changed ? 'write' : 'no-op'), async () => {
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


for (const kind of ['color', 'button', 'axes', 'table']) for (const unchanged of [false, true]) test(`observed handle rejects CompX structured ${kind} ${unchanged ? 'no-op' : 'write'}`, async () => {
  const device = new ConfigDevice(); if (kind === 'table') device.settings.dpiXy = 1;
  const current = sessionFor(device, {timeoutMs:1000});
  try {
    await current.connect(); let published = 0, disconnected = 0;
    device.close=async()=>{device.closes++;device.opened=false;};
    current.addEventListener('statechange', () => { published++; void device.close(); }, {once:true});
    current.addEventListener('disconnect', () => disconnected++);
    const pending = kind === 'color' ? current.setDpiColor(1, unchanged ? {...device.settings.dpiColors[0]} : {r:1,g:2,b:3}, {confirm:true})
      : kind === 'button' ? current.setButtonAction(2, unchanged ? 'mouse.right' : 'mouse.forward', {confirm:true})
      : kind === 'axes' ? current.setSettingGroup('dpiAxes', {independent:unchanged ? 0 : 1}, {confirm:true})
      : current.setDpiTable(unchanged ? structuredClone(device.stages) : [{x:800,y:900},{x:1600,y:1700}], {confirm:true});
    await assert.rejects(pending, /closed before publication/i);
    assert.equal(published, 1); assert.equal(disconnected, 1);
    assert.equal(device.writes.length, unchanged ? 0 : 1);
    const stoppedAt = device.sends.length; await assert.rejects(current.read(), /closed before publication/i); assert.equal(device.sends.length, stoppedAt);
  } finally { await current.disconnect(); assert.equal(device.opened, false); }
});
