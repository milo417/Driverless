import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {GearhubCh585Session} from '../lib/protocols/gearhub-ch585-session.ts';
import {CH585_SCALARS,ch585ReadRequest,ch585SettingPatch,ch585DpiPatch,normalizeCh585Report,decodeCh585Ordinary} from '../lib/protocols/gearhub-ch585-codec.ts';
import {decodeGearhubCh585State} from '../lib/protocols/gearhub-ch585-read-codec.ts';
import {SyntheticCh585,channelAlias} from './helpers/gearhub-ch585-synthetic.mjs';

const vectors=JSON.parse(fs.readFileSync(new URL('./fixtures/gearhub-ch585-r02-vectors.json',import.meta.url),'utf8'));
const create=(options={})=>{const io=new SyntheticCh585();const session=new GearhubCh585Session(io,{expectedSyntheticFirmware:0x1234,...options});return {io,session};};
const allReads=2*(2+Object.keys(CH585_SCALARS).length+16+3);
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};

test('source headers are independent golden vectors',()=>{
  for(const v of vectors.reads)assert.deepEqual([...ch585ReadRequest(v.kind,v.profile).subarray(0,8)],v.header);
  const {io}=create();for(const v of vectors.writes)assert.deepEqual([...ch585SettingPatch(io.state,v.field,v.value).command.subarray(0,8)],v.header);
});
test('complete CH585 read captures twelve scalar GETs and eight DPI/key profiles twice',async()=>{
  const {io,session}=create();const s=await session.refresh();
  assert.equal(io.reads.length,66);assert.equal(allReads,66);assert.equal(io.writes.length,0);
  assert.equal(s.deviceId,3016);assert.equal(s.firmware,0x1234);assert.equal(s.profiles.length,8);
  assert.equal(s.profiles[0].slots.length,8);assert.equal(s.qmkExtensions,undefined);
  assert.equal(s.ordinary.fpsCode,0);assert.equal(s.ordinary.countDownCode,5);
  assert.deepEqual(s.raw,io.state);assert.equal(s.validation,'synthetic-only');
});

for(const [name,mutate] of [
  ['hardware source',io=>io.source='hardware'],['no correlation',io=>io.correlation='none'],
  ['qmk version',io=>io.sourceVersion='qmk-5.0.10'],['unknown version',io=>io.sourceVersion='desktop-3.1.13'],
  ['Pan1080 family',io=>io.family='pan1080'],['receiver',io=>io.connection='receiver'],['Bluetooth',io=>io.connection='bt'],
  ['old tuple',io=>io.descriptor.productId=0x4026],['wrong usage',io=>io.descriptor.usage=1],
  ['missing lease',io=>io.leaseKey=null],['implicit report shape',io=>io.reportFormat='auto'],
])test(`constructor rejects ${name}`,()=>{const io=new SyntheticCh585();mutate(io);assert.throws(()=>new GearhubCh585Session(io,{expectedSyntheticFirmware:0x1234}));assert.equal(io.reads.length,0);});
for(const firmware of [0,65535,-1,'4660',NaN])test(`explicit firmware pin rejects ${String(firmware)}`,()=>{assert.throws(()=>new GearhubCh585Session(new SyntheticCh585(),{expectedSyntheticFirmware:firmware}));});
for(const id of [1893,3009,2285,0,0xffffffff])test(`wrong/ambiguous identity ${id} cannot enter CH585 state`,async()=>{const {io,session}=create();new DataView(io.state.identity.buffer).setUint32(1,id,true);await assert.rejects(session.refresh());assert.equal(io.reads.length,1);assert.equal(session.status,'uncertain');});
test('wrong firmware rejects before ordinary reads',async()=>{const {io,session}=create();io.state.identity[5]++;await assert.rejects(session.refresh(),/firmware/);assert.equal(io.reads.length,1);});

for(const format of ['payload64','report65'])for(const asView of [false,true])test(`${format} normalization respects Buffer/DataView offsets ${asView}`,async()=>{
  const io=new SyntheticCh585();io.reportFormat=format;io.bufferOffset=19;io.useDataView=asView;
  const session=new GearhubCh585Session(io,{expectedSyntheticFirmware:0x1234});const s=await session.refresh();assert.deepEqual(s.raw,io.state);
});
test('normalization makes a deep byte copy and rejects implicit/truncated/extra/report-ID memory',()=>{
  const b=Buffer.alloc(96,0xcc);b.fill(7,13,77);const v=b.subarray(13,77);
  const p=normalizeCh585Report(v,0,'payload64');p[0]=1;assert.equal(b[13],7);
  for(const n of [0,1,63,65,66])assert.throws(()=>normalizeCh585Report(new Uint8Array(n),0,'payload64'));
  assert.throws(()=>normalizeCh585Report(v,1,'payload64'));
  assert.throws(()=>normalizeCh585Report(new Uint8Array(65).fill(3),0,'report65'));
  assert.throws(()=>normalizeCh585Report(v,0,'auto'));
  assert.throws(()=>normalizeCh585Report(new Uint8Array(new SharedArrayBuffer(64)),0,'payload64'));
});

for(const [name,change] of [
  ['missing token',r=>delete r.token],['old token',r=>r.token=Symbol()],['old sequence',r=>r.sequence--],
  ['wrong epoch',r=>r.epoch='old'],['wrong command metadata',r=>r.kind='identity'],
  ['wrong profile metadata',r=>r.profile=7],['qmk response',r=>r.sourceVersion='qmk-5.0.10'],
  ['Pan response',r=>r.family='pan1080'],['wrong report ID',r=>r.reportId=6],
])test(`headerless keys reject ${name}`,async()=>{
  const {io,session}=create();io.transformReply=(r)=>{if(r.kind==='keys')change(r);return r;};
  await assert.rejects(session.refresh());assert.equal(io.writes.length,0);assert.equal(session.status,'uncertain');
});
for(const [name,change] of [['short',r=>r.data=r.data.subarray(0,40)],['wrong family opcode',r=>r.data[0]=0xd4],['wrong profile echo',r=>r.data[1]=7],['request echo',(r,q)=>r.data=q]])test(`DPI response rejects ${name}`,async()=>{
  const {io,session}=create();io.transformReply=(r,q)=>{if(r.kind==='dpi')change(r,q);return r;};await assert.rejects(session.refresh());assert.equal(io.writes.length,0);
});
test('scalar and aggregate disagreement is never replaced with default state',async()=>{const {io,session}=create();io.state.scalars.debounce[1]++;await assert.rejects(session.refresh(),/debounce/);});
test('unknown desktop extension bytes and rate codes remain opaque',async()=>{
  const {io,session}=create();io.state.options[15]=0x77;io.state.scalars.rate[1]=0x77;
  const s=await session.refresh();assert.equal(s.ordinary.rateHz,undefined);assert.equal(s.qmkExtensions,undefined);assert.deepEqual(s.raw.options.subarray(28),io.state.options.subarray(28));
  const q=decodeGearhubCh585State(s.raw.identity,s.raw.options,s.raw.profiles[2].dpi,'qmk-5.0.10');assert.ok(q.qmkExtensions);
  assert.throws(()=>decodeGearhubCh585State(s.raw.identity,s.raw.options,s.raw.profiles[2].dpi,'qmk-unknown'));
});

const ordinary=[['debounce',7,4],['scrollUpTime',12,5],['sleepWireless',300,6],['sleepBt',400,7],
  ['rate',500,8],['liftOff',2,17],['angleSnap',true,18],['ripple',true,19],['motionSync',false,20],['fps',true,21],['countDown',9,11]];
for(const [field,value,command] of ordinary)test(`${field} narrow SET verifies independent complete GET and preserves unknown bytes`,async()=>{
  const {io,session}=create();const start=await session.refresh(),before=structuredClone(io.state);
  const s=await session.setSetting(start,field,value);assert.equal(io.writes.length,1);assert.equal(io.writes[0][0],command);
  assert.equal(io.reads.length,allReads*3);assert.deepEqual(s.raw,io.state);assert.deepEqual(s.raw.profiles,before.profiles);
  assert.deepEqual(s.raw.options.subarray(20),before.options.subarray(20));assert.equal(s.revision,1);
});
test('DPI modifies one slot and preserves inactive slots, metadata and other profiles',async()=>{
  const {io,session}=create();const start=await session.refresh(),before=structuredClone(io.state);
  const next=await session.setDpiSlot(start,4,3,{x:1600,y:1700,rgb:0x123456});
  assert.equal(io.writes[0][0],16);assert.equal(next.profiles[4].slots[3].x,1600);assert.equal(next.profiles[4].slots[3].y,1700);
  assert.equal(next.profiles[4].slots[3].rgb,0x123456);assert.deepEqual(next.raw.options,before.options);
  for(let p=0;p<8;p++)if(p!==4)assert.deepEqual(next.raw.profiles[p],before.profiles[p]);
  for(const slot of [0,1,2,4,5,6,7])assert.deepEqual(next.profiles[4].slots[slot],start.profiles[4].slots[slot]);
});
test('uninterpreted DPI count permits read but forbids guessed writes',async()=>{
  const {io,session}=create();io.state.profiles[3].dpi[3]=0;const s=await session.refresh();assert.equal(s.profiles[3].countByte,0);
  await assert.rejects(session.setDpiSlot(s,3,1,{x:1600}),/read-only/);assert.equal(io.writes.length,0);
});
test('active button write carries index only and independently verifies all profile matrices',async()=>{
  const {io,session}=create();const s=await session.refresh(),before=structuredClone(io.state);
  const next=await session.remapActiveMouseButton(s,2,'back');assert.equal(io.writes[0][0],0);assert.equal(io.writes[0][1],2);assert.equal(io.writes[0][2],0);
  assert.deepEqual([...next.raw.profiles[2].keys.subarray(8,12)],[1,0,243,0]);
  for(let i=0;i<8;i++)if(i!==2)assert.deepEqual(next.raw.profiles[i],before.profiles[i]);
});
test('last ordinary left mapping cannot be removed',async()=>{const {io,session}=create();const s=await session.refresh();await assert.rejects(session.remapActiveMouseButton(s,0,'back'),/left/);assert.equal(io.writes.length,0);});

for(const [field,value] of [['debounce',-1],['debounce',256],['sleepBt',65536],['rate',8000],['rate','500'],['motionSync',1],['fps',null],['profile',1],['reset',0]])test(`invalid ${field}/${String(value)} remains zero-write`,async()=>{
  const {io,session}=create();const s=await session.refresh();await assert.rejects(session.setSetting(s,field,value));assert.equal(io.writes.length,0);
});
test('fresh no-op performs complete reads and no SET',async()=>{const {io,session}=create();const s=await session.refresh();const n=await session.setSetting(s,'debounce',4);assert.equal(io.writes.length,0);assert.equal(io.reads.length,allReads*2);assert.notEqual(n,s);});
test('stale unknown byte blocks before SET',async()=>{const {io,session}=create();const s=await session.refresh();io.state.options[58]^=1;await assert.rejects(session.setSetting(s,'debounce',7),/Stale/);assert.equal(io.writes.length,0);});
test('profile change during capture rejects without writing',async()=>{const {io,session}=create();io.beforeRead=(q,p)=>{if(p.reads.length===20)p.switchProfile(4);};await assert.rejects(session.refresh(),/changed|disagree/);assert.equal(io.writes.length,0);});
test('second scan detects opaque matrix drift',async()=>{const {io,session}=create();io.beforeRead=(q,p)=>{if(p.reads.length===allReads/2+1)p.state.profiles[0].keys[55]^=1;};await assert.rejects(session.refresh(),/scans disagree/);});
test('ACK with requested bytes does not publish success',async()=>{const {io,session}=create();const s=await session.refresh();io.ackOnly=true;await assert.rejects(session.setSetting(s,'debounce',7),/GET disagrees/);assert.equal(io.writes.length,1);assert.equal(io.state.options[9],4);assert.equal(session.status,'uncertain');});
test('applied SET then rejection recovers using GET only',async()=>{
  const {io,session}=create();const s=await session.refresh();io.afterWrite=()=>{throw new Error('transport failed after apply');};
  await assert.rejects(session.setSetting(s,'debounce',7),/after apply/);assert.equal(session.status,'uncertain');
  const recovered=await session.refresh();assert.equal(recovered.ordinary.debounce,7);assert.equal(io.writes.length,1);
});
for(const [name,mutate] of [['firmware',p=>p.state.identity[5]++],['identity',p=>new DataView(p.state.identity.buffer).setUint32(1,1893,true)],['profile',p=>p.switchProfile(4)],['unknown extension',p=>p.state.options[40]^=1],['other keymap',p=>p.state.profiles[7].keys[53]^=1]])test(`post-SET ${name} change remains uncertain`,async()=>{
  const {io,session}=create();const s=await session.refresh();io.afterWrite=(q,p)=>mutate(p);await assert.rejects(session.setSetting(s,'debounce',7));assert.equal(session.status,'uncertain');assert.equal(io.writes.length,1);
});
test('profile change at unguarded device boundary is detected, not falsely claimed atomic',async()=>{const {io,session}=create();const s=await session.refresh();io.beforeWrite=(q,p)=>p.switchProfile(4);await assert.rejects(session.remapActiveMouseButton(s,2,'back'));assert.equal(session.status,'uncertain');assert.equal(io.writes.length,1);});

test('snapshot arrays cannot mutate private write baseline',async()=>{const {io,session}=create();const s=await session.refresh();s.raw.options.fill(0);s.profiles[0].keys.fill(0);const n=await session.setSetting(s,'debounce',7);assert.equal(n.profile,2);assert.equal(n.raw.profiles[0].keys[0],1);});
test('queued caller DPI patch is captured before caller mutation',async()=>{const {session}=create();const s=await session.refresh();const patch={x:1600};const pending=session.setDpiSlot(s,0,1,patch);patch.x=2000;const n=await pending;assert.equal(n.profiles[0].slots[1].x,1600);});
test('Buffer-backed raw codec input is never mutated',()=>{const {io}=create();const state=structuredClone(io.state);const backing=Buffer.alloc(100,0xaa);backing.set(state.profiles[0].dpi,17);state.profiles[0].dpi=backing.subarray(17,81);const before=Buffer.from(backing);ch585DpiPatch(state,0,1,{x:1600});assert.deepEqual(backing,before);assert.equal(decodeCh585Ordinary(state,0x1234).deviceId,3016);});
test('different instances reject each other snapshot even at equal revision',async()=>{const {io,session}=create();const b=new GearhubCh585Session(channelAlias(io),{expectedSyntheticFirmware:0x1234});const sa=await session.refresh(),sb=await b.refresh();assert.equal(sa.revision,sb.revision);await assert.rejects(b.setSetting(sa,'debounce',7),/local snapshot/);assert.equal(io.writes.length,0);});
test('distinct handles sharing a lease serialize complete transactions',async()=>{const {io,session}=create();const b=new GearhubCh585Session(channelAlias(io),{expectedSyntheticFirmware:0x1234});await Promise.all([session.refresh(),b.refresh()]);assert.equal(io.maxActive,1);assert.equal(io.reads.length,allReads*2);});
test('cross-instance revision detects ABA after settings return to prior bytes',async()=>{
  const {io,session}=create();const b=new GearhubCh585Session(channelAlias(io),{expectedSyntheticFirmware:0x1234});const sa=await session.refresh();let sb=await b.refresh();sb=await b.setSetting(sb,'debounce',7);await b.setSetting(sb,'debounce',4);
  await assert.rejects(session.setSetting(sa,'debounce',9),/revision/);assert.equal(io.writes.length,2);
});
test('concurrent edits using one snapshot cannot double-write',async()=>{const {io,session}=create();const s=await session.refresh();const r=await Promise.allSettled([session.setSetting(s,'debounce',7),session.setSetting(s,'scrollUpTime',11)]);assert.equal(r.filter(x=>x.status==='fulfilled').length,1);assert.equal(io.writes.length,1);});

test('pre-aborted operation performs no reads or writes',async()=>{const {io,session}=create();const c=new AbortController();c.abort();await assert.rejects(session.refresh(c.signal));assert.equal(io.reads.length,0);assert.equal(io.writes.length,0);});
test('timeout closes shared epoch and rejects late completion without overlap',async()=>{
  const {io,session}=create({timeoutMs:15}),gate=deferred();let late;
  io.transformReply=async r=>{late=r;await gate.promise;return r;};
  await assert.rejects(session.refresh(),/timed out/);assert.equal(session.status,'closed');
  await assert.rejects(session.refresh(),/closed/);io.epoch='ch585-epoch-2';
  await assert.rejects(session.refresh(),/draining/);assert.equal(io.reads.length,1);
  gate.resolve();await delay(0);io.transformReply=undefined;
  const n=await session.refresh();assert.equal(n.epoch,'ch585-epoch-2');assert.equal(late.epoch,'ch585-epoch-1');assert.equal(io.maxActive,1);
});
test('replay with an old token on a new connection is rejected',async()=>{const {io,session}=create();let saved;io.transformReply=r=>{saved??=r;return r;};await session.refresh();io.epoch='new';io.transformReply=()=>saved;await assert.rejects(session.refresh(),/Uncorrelated/);});
test('postwrite timeout requires drained new epoch; recovery never repeats SET',async()=>{
  const {io,session}=create({timeoutMs:15});const s=await session.refresh(),gate=deferred();
  io.afterWrite=async()=>{await gate.promise;};await assert.rejects(session.setSetting(s,'debounce',7),/timed out/);
  assert.equal(io.state.options[9],7);assert.equal(session.status,'closed');assert.equal(io.writes.length,1);
  gate.resolve();await delay(0);io.epoch='recovered';io.afterWrite=undefined;
  assert.equal((await session.refresh()).ordinary.debounce,7);assert.equal(io.writes.length,1);
});
test('abort after applied SET cannot publish requested state',async()=>{
  const {io,session}=create();const s=await session.refresh(),c=new AbortController();io.afterWrite=()=>c.abort();
  await assert.rejects(session.setSetting(s,'debounce',7,c.signal));assert.equal(session.status,'closed');assert.equal(io.writes.length,1);
});
test('late shared-handle work blocks a second instance too',async()=>{
  const {io,session}=create({timeoutMs:15});const b=new GearhubCh585Session(channelAlias(io),{expectedSyntheticFirmware:0x1234,timeoutMs:15}),gate=deferred();
  io.transformReply=async r=>{await gate.promise;return r;};await assert.rejects(session.refresh(),/timed out/);
  await assert.rejects(b.refresh(),/closed/);io.epoch='second';await assert.rejects(b.refresh(),/draining/);gate.resolve();await delay(0);io.transformReply=undefined;
  await b.refresh();assert.equal(io.maxActive,1);
});

test('observed epoch rollover invalidates old snapshots and cannot roll back',async()=>{
  const {io,session}=create();const old=await session.refresh();
  io.epoch='rollover';const fresh=await session.refresh();assert.ok(fresh.revision>old.revision);
  io.epoch=old.epoch;await assert.rejects(session.refresh(),/closed/);assert.equal(io.writes.length,0);
});
test('epoch change while reading cannot publish a mixed-connection snapshot',async()=>{
  const {io,session}=create();io.beforeRead=(q,p)=>{if(p.reads.length===20)p.epoch='reconnected';};
  await assert.rejects(session.refresh(),/lease changed/);assert.equal(io.writes.length,0);
});
test('shared lease replacement during a read invalidates the session',async()=>{
  const {io,session}=create();io.beforeRead=(q,p)=>{p.leaseKey={};};
  await assert.rejects(session.refresh(),/lease changed/);assert.equal(io.writes.length,0);
});
test('wire format replacement during a read is rejected',async()=>{
  const {io,session}=create();io.beforeRead=(q,p)=>{p.reportFormat='report65';};
  await assert.rejects(session.refresh());assert.equal(io.writes.length,0);
});
test('abort while queued behind another read prevents its SET',async()=>{
  const {io,session}=create();const snapshot=await session.refresh(),gate=deferred(),entered=deferred(),controller=new AbortController();
  const b=new GearhubCh585Session(channelAlias(io),{expectedSyntheticFirmware:0x1234});
  let once=false;io.beforeRead=async()=>{if(!once){once=true;entered.resolve();await gate.promise;}};
  const reading=b.refresh();await entered.promise;const writing=session.setSetting(snapshot,'debounce',7,controller.signal);
  controller.abort();gate.resolve();await reading;await assert.rejects(writing);assert.equal(io.writes.length,0);
});
test('malformed post-SET response enters uncertain; recovery is read-only',async()=>{
  const {io,session}=create();const s=await session.refresh();
  io.afterWrite=()=>{io.transformReply=r=>({...r,data:new Uint8Array(2)});};
  await assert.rejects(session.setSetting(s,'debounce',7));assert.equal(session.status,'uncertain');
  io.transformReply=undefined;assert.equal((await session.refresh()).ordinary.debounce,7);assert.equal(io.writes.length,1);
});
test('active DPI index and full profile array are required',()=>{
  const {io}=create();const raw=structuredClone(io.state);raw.profiles[0].dpi[2]=8;
  assert.throws(()=>decodeCh585Ordinary(raw,0x1234));raw.profiles.pop();assert.throws(()=>decodeCh585Ordinary(raw,0x1234));
});
