import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {Aerox5Device,aerox5Channel,aerox5RoundRequests,aerox5LiteralFrame as frame,fixtureKind} from './helpers/steelseries-aerox5-device.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));
const vite=await createServer({root,configFile:false,envDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});
after(()=>vite.close());
const r=await vite.ssrLoadModule('/lib/protocols/steelseries-aerox5-session.ts');
const session=(d,options={})=>r.createSteelSeriesAerox5Session(d,{confirmRead:true,timeoutMs:80,...options});
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const writers=['setDpi','setPollingRate','setDpiStage','setDpiTable','setDpiColor','setSettingGroup','setActiveDpiStage','setLiftOffDistance','setDebounce','setMotionSync','setAngleSnapping','setAngleTuning','setSleepTimeout','setButtonMapping','setButtonAction','setKeyboardBinding','setButtonParameters','setMacro','deleteMacro','setMacroBinding'];
const noControls=state=>{for(const key of ['dpi','dpiControl','dpiStageControls','dpiTable','dpiColors','activeDpiStage','pollingRate','settingGroups','buttonMappings','buttonActions','macros','debounce','motionSync','liftOffDistance','angleSnapping','angleTuning','sleepTimeout'])assert.equal(state[key],undefined);};
const cycle=()=>[...aerox5RoundRequests(),...aerox5RoundRequests()];
test('Aerox 5 matcher accepts only own1850 one normal FFC0/1 ID0 exact8x64/64/514 descriptor',()=>{
  const d=new Aerox5Device();assert.equal(r.matchSteelSeriesAerox5Adapter(d).adapterId,'steelseries-aerox5');assert.equal(r.matchSteelSeriesAerox5Adapter(d).writeMode,'read-only');
  for(const mutate of [
    d=>d.vendorId=0x1039,d=>d.productId=0x1851,d=>d.productId=0x1836,d=>d.productId=0x1852,d=>d.collections=[],d=>d.collections.push(aerox5Channel()),
    d=>d.collections[0].usagePage=0xff00,d=>d.collections[0].usage=2,d=>d.collections[0].children.push(aerox5Channel()),d=>delete d.collections[0].children,
    d=>d.collections[0].inputReports[0].reportId=1,d=>d.collections[0].inputReports[0].items[0].reportCount=63,d=>d.collections[0].outputReports[0].items[0].reportCount=65,
    d=>d.collections[0].featureReports[0].items[0].reportCount=262,d=>d.collections[0].featureReports[0].items[0].reportCount=515,d=>d.collections[0].featureReports=[],
    d=>d.collections[0].inputReports[0].items=[{reportSize:1,reportCount:512}],d=>d.collections[0].inputReports[0].items=[{reportSize:16,reportCount:32}],
    d=>d.collections[0].inputReports[0].items=[{reportSize:8,reportCount:32},{reportSize:8,reportCount:32}],d=>d.collections[0].inputReports=[null],d=>d.collections[0].inputReports[0].items=[null],
  ]){const d=new Aerox5Device();mutate(d);assert.equal(r.matchSteelSeriesAerox5Adapter(d),null);assert.throws(()=>session(d));assert.equal(d.openCalls,0);assert.equal(d.sent.length,0);}
  for(const name of ['open','close','sendReport','addEventListener','removeEventListener']){const d=new Aerox5Device();d[name]=undefined;assert.throws(()=>session(d));}
});
for(const timeoutMs of [0,19,10001,NaN,Infinity,1.5,'80'])test(`Aerox 5 invalid timeout${timeoutMs} rejects without opening`,()=>{
  const d=new Aerox5Device();assert.throws(()=>session(d,{timeoutMs}),/timeout/);assert.equal(d.openCalls,0);
});
test('Aerox 5 explicit read consent is required, without open or requests',async()=>{
  const d=new Aerox5Device(),s=r.createSteelSeriesAerox5Session(d);
  try{await assert.rejects(s.connect(),/confirmation/);assert.equal(d.openCalls,0);assert.equal(d.sent.length,0);await assert.rejects(s.setDpi(100,{confirm:true}));}finally{await s.disconnect();assert.equal(d.closeCalls,0);}
});
test('Aerox 5 connect/read only use exact original20-GET stable cycles, report partial telemetry and cloned snapshots',async()=>{
  const d=new Aerox5Device(),s=session(d);let eventState;s.addEventListener('statechange',event=>{eventState=event.detail;event.detail.telemetry.dpiX=999;});
  try{
    assert.match(fixtureKind,/not a hardware capture/);assert.equal(s.getRawSnapshot(),null);const state=await s.connect();
    assert.deepEqual(d.sent,cycle());assert.equal(d.featureCalls,0);assert.equal(state.writeMode,'read-only');assert.equal(state.hardwareVerified,false);assert.equal(state.adapterId,'steelseries-aerox5');noControls(state);
    assert.deepEqual(state.telemetry,{firmware:'1.0.1 +local',activeStage:2,dpiX:1000,dpiY:1000,dpiStages:[{x:100,y:100},{x:1000,y:1000},{x:18000,y:18000}],pollingRateHz:500});
    assert.match(state.featureIssues[0].message,/does not authenticate an image hash/);assert.match(state.protocolVersion,/read-only/);assert.notEqual(eventState,state);
    const raw=s.getRawSnapshot();assert.deepEqual(raw.table,{count:3,active:1,codes:[0,11,214,1,255]});assert.equal(raw.frames.firmware.length,2);assert.equal(raw.frames.slots.length,5);
    assert.deepEqual(raw.frames.table,frame(0xad,3,1,0,11,214,1,255));assert.deepEqual(raw.frames.slots[4],frame(0xac,0,255));
    raw.table.codes[0]=99;raw.frames.slots[4][2]=99;assert.equal(s.getRawSnapshot().table.codes[0],0);assert.equal(s.getRawSnapshot().frames.slots[4][2],255);
    state.telemetry.activeStage=5;const count=d.sent.length;assert.equal((await s.read()).telemetry.activeStage,2);assert.deepEqual(d.sent.slice(count),cycle());
    const before=d.sent.length;assert.equal((await s.connect()).telemetry.firmware,'1.0.1 +local');assert.deepEqual(d.sent.slice(before),cycle());assert.equal(d.openCalls,1);
  }finally{await s.disconnect();assert.equal(d.closeCalls,1);}
});
test('Aerox 5 every public writer rejects before and after connect without a SET/init/SAVE/Feature request',async()=>{
  const d=new Aerox5Device(),s=session(d);
  try{
    for(const name of writers)await assert.rejects(s[name](1,100,{confirm:true}),/read-only/);assert.equal(d.openCalls,0);assert.equal(d.sent.length,0);
    await s.connect();const before=d.sent.length;for(const name of writers)await assert.rejects(s[name](1,100,{confirm:true}),/read-only/);
    assert.equal(d.sent.length,before);assert.equal(d.featureCalls,0);
  }finally{await s.disconnect();}
});
for(const [count,active,codes,current,knownStages]of [
  [1,0,[0,255,1,255,1],100,[100]],
  [5,4,[0,11,35,119,214],18000,[100,1000,3000,10000,18000]],
  [3,0,[0,1,214,255,1],100,null],
  [3,1,[0,1,214,255,1],undefined,null],
  [3,2,[0,1,214,255,1],18000,null],
  [3,2,[1,255,215,0,11],undefined,null],
])test(`Aerox 5 current/partial/enabled/disabled telemetry count${count} active${active} raw${codes}`,async()=>{
  const d=new Aerox5Device();Object.assign(d,{count,active,codes});const s=session(d);
  try{const state=await s.connect();assert.equal(state.telemetry.activeStage,active+1);assert.equal(state.telemetry.dpiX,current);assert.equal(state.telemetry.dpiY,current);
    assert.deepEqual(state.telemetry.dpiStages,knownStages?.map(x=>({x,y:x})));assert.equal(state.featureIssues.some(issue=>issue.feature==='dpi'),knownStages===null);assert.deepEqual(s.getRawSnapshot().table.codes,codes);noControls(state);
  }finally{await s.disconnect();}
});
test('Aerox 5 four nominal poll labels and0/5/255 unknown values never default to1000 or lose known DPI',async()=>{
  const d=new Aerox5Device(),s=session(d);
  try{await s.connect();for(const [poll,hz]of [[1,1000],[2,500],[3,250],[4,125],[0,undefined],[5,undefined],[255,undefined]]){
    d.poll=poll;const state=await s.read();assert.equal(state.telemetry.pollingRateHz,hz);assert.equal(state.telemetry.dpiX,1000);assert.equal(s.getRawSnapshot().pollingSelector,poll);assert.equal(state.featureIssues.some(issue=>issue.feature==='polling-rate'),hz===undefined);noControls(state);
  }}finally{await s.disconnect();}
});
for(const phase of [1,2,3,4])test(`Aerox 5 full firmware recheck${phase}/4 refuses changed/bare identity and prevents publication`,async()=>{
  const d=new Aerox5Device(),s=session(d);let firmware=0,published=0;s.addEventListener('statechange',()=>published++);
  d.onReply=(reply,request)=>{if(request[0]===0x90&&++firmware===phase){if(phase===1)reply.fill(0,6);else reply[5]=0x32;}};
  try{await assert.rejects(s.connect(),/firmware/);assert.equal(published,0);assert.equal(d.sent.filter(b=>b[0]===0x90).length,phase);const before=d.sent.length;await assert.rejects(s.read());assert.equal(d.sent.length,before);}finally{await s.disconnect();}
});
test('Aerox 5 read after connected rechecks fresh firmware before any core GET',async()=>{
  const d=new Aerox5Device(),s=session(d);let published=0;s.addEventListener('statechange',()=>published++);
  try{await s.connect();d.firmware[12]=0x64;const before=d.sent.length;await assert.rejects(s.read(),/firmware/);assert.deepEqual(d.sent.slice(before),[frame(0x90,1)]);assert.equal(published,1);}finally{await s.disconnect();}
});
for(const fault of ['slot-code','slot-enable','active'])test(`Aerox 5 independent ${fault} mismatch publishes nothing and can reread once settled`,async()=>{
  const d=new Aerox5Device(),s=session(d);let published=0;s.addEventListener('statechange',()=>published++);
  d.onReply=(reply,request)=>{if(fault==='active'&&request[0]===0xae)reply[1]=0;if(request[0]===0xac&&request[1]===4){if(fault==='slot-code')reply[2]^=1;if(fault==='slot-enable')reply[1]=1;}};
  try{await assert.rejects(s.connect(),/disagree/);assert.equal(published,0);assert.equal(s.getRawSnapshot(),null);delete d.onReply;await s.read();assert.equal(published,1);}finally{await s.disconnect();}
});
for(const field of ['enabled-code','disabled-code','count','active','poll'])test(`Aerox 5 two full rounds include ${field} in stability and recover without optimistic state`,async()=>{
  const d=new Aerox5Device(),s=session(d);let tables=0;d.onSend=request=>{if(request[0]===0xad&&++tables===2){if(field==='enabled-code')d.codes[0]=2;if(field==='disabled-code')d.codes[4]=0;if(field==='count')d.count=4;if(field==='active')d.active=2;if(field==='poll')d.poll=4;}};
  try{await assert.rejects(s.connect(),/changed during read/);assert.equal(s.getRawSnapshot(),null);delete d.onSend;await s.read();assert.equal(d.openCalls,1);}finally{await s.disconnect();}
});
for(const fault of ['length','opcode','padding','reportId','wrongDevice','duplicate','bad-count','bad-active','bad-enable'])test(`Aerox 5 malformed ${fault} is terminal and never publishes`,async()=>{
  const d=new Aerox5Device(),s=session(d);let published=0;s.addEventListener('statechange',()=>published++);
  d.onReply=(reply,request)=>{
    if(request[0]!==0xad&&fault!=='bad-enable')return;if(fault==='bad-enable'&&request[0]!==0xac)return;
    if(fault==='length'){d.emitReply(reply.subarray(0,63));return false;}if(fault==='reportId'){d.emitReply(reply,1);return false;}if(fault==='wrongDevice'){d.emitReply(reply,0,{});return false;}
    if(fault==='duplicate'){d.emitReply(reply);d.emitReply(reply);return false;}
    if(fault==='opcode')reply[0]=0xae;if(fault==='padding')reply[63]=1;if(fault==='bad-count')reply[1]=6;if(fault==='bad-active')reply[2]=3;if(fault==='bad-enable')reply[1]=2;
  };
  try{await assert.rejects(s.connect());assert.equal(published,0);const before=d.sent.length;await assert.rejects(s.connect());await assert.rejects(s.read());for(const name of writers)await assert.rejects(s[name]());assert.equal(d.sent.length,before);assert.throws(()=>s.getRawSnapshot());}finally{await s.disconnect();assert.equal(d.closeCalls,1);}
});
test('Aerox 5 fresh firmware success cannot mask malformed nonfirmware polling reply',async()=>{
  const d=new Aerox5Device(),s=session(d);d.onReply=(reply,request)=>{if(request[0]===0xab)reply[2]=1;};
  try{await assert.rejects(s.connect(),/padding/);assert.deepEqual(d.sent.map(b=>b[0]),[0x90,0xad,0xac,0xac,0xac,0xac,0xac,0xae,0xab]);}finally{await s.disconnect();}
});
test('Aerox 5 read before connect rejects with no requests or owned close',async()=>{
  const d=new Aerox5Device(),s=session(d);try{await assert.rejects(s.read(),/Connect/);assert.equal(d.sent.length,0);}finally{await s.disconnect();assert.equal(d.closeCalls,0);}
});
test('Aerox 5 pending-response timeout forbids reuse of late reply and every terminal entry adds zero I/O',async()=>{
  const d=new Aerox5Device(),s=session(d,{timeoutMs:20});let disconnected=0;s.addEventListener('disconnect',()=>disconnected++);d.onSend=()=>false;
  try{await assert.rejects(s.connect(),/timed out/);d.emitReply(frame(0x90));const count=d.sent.length;await assert.rejects(s.connect());await assert.rejects(s.read());for(const name of writers)await assert.rejects(s[name]());assert.equal(d.sent.length,count);}finally{await s.disconnect();await s.disconnect();assert.equal(d.closeCalls,1);assert.equal(disconnected,1);}
});
test('Aerox 5 concurrent connect/reads stay serialized and each uses its own fresh firmware-bounded cycle',async()=>{
  const d=new Aerox5Device(),s=session(d);
  try{const states=await Promise.all([s.connect(),s.connect(),s.read(),s.read()]);assert.equal(states.length,4);assert.equal(d.openCalls,1);assert.deepEqual(d.sent,[...cycle(),...cycle(),...cycle(),...cycle()]);}finally{await s.disconnect();}
});
test('Aerox 5 open handle cannot be stolen or closed by another session',async()=>{
  const d=new Aerox5Device(),a=session(d),b=session(d);const first=a.connect();await tick();
  try{await assert.rejects(b.connect(),/already open/);await first;await b.disconnect();assert.equal(d.openCalls,1);assert.equal(d.closeCalls,0);}finally{await a.disconnect();await b.disconnect();assert.equal(d.closeCalls,1);}
});
test('Aerox 5 externally opened handle is never closed by a refused session',async()=>{
  const d=new Aerox5Device();d.opened=true;const s=session(d);
  try{await assert.rejects(s.connect(),/already open/);assert.equal(d.sent.length,0);}finally{await s.disconnect();assert.equal(d.closeCalls,0);}
});
test('Aerox 5 cancel during pending open retains reservation and closes late open once without GET',async()=>{
  const d=new Aerox5Device();let finish;d.onOpen=()=>new Promise(resolve=>{finish=resolve;});const s=session(d),pending=s.connect();await tick();s.cancel();await assert.rejects(pending,/cancelled/);
  const b=session(d);await assert.rejects(b.connect(),/already open/);finish();await tick();await s.disconnect();await b.disconnect();assert.equal(d.closeCalls,1);assert.equal(d.sent.length,0);
});
test('Aerox 5 timeout during pending open still closes late open exactly once',async()=>{
  const d=new Aerox5Device();let finish;d.onOpen=()=>new Promise(resolve=>{finish=resolve;});const s=session(d,{timeoutMs:20}),pending=s.connect();
  await assert.rejects(pending,/timed out/);finish();await tick();await s.disconnect();assert.equal(d.closeCalls,1);assert.equal(d.sent.length,0);
});
test('Aerox 5 cancel during settle delay performs no GET and one disconnect',async()=>{
  const d=new Aerox5Device(),s=session(d);let disconnect=0;s.addEventListener('disconnect',()=>disconnect++);const pending=s.connect();await tick();s.cancel();await assert.rejects(pending,/cancelled/);await s.disconnect();assert.equal(d.sent.length,0);assert.equal(d.closeCalls,1);assert.equal(disconnect,1);
});
test('Aerox 5 cancel with queued reads rejects every waiter and stops all I/O',async()=>{
  const d=new Aerox5Device(),s=session(d);await s.connect();let began;const started=new Promise(resolve=>{began=resolve;});d.onSend=()=>{began();return false;};
  const one=s.read(),two=s.read(),three=s.connect();await started;s.cancel();const count=d.sent.length;
  const results=await Promise.allSettled([one,two,three]);assert.ok(results.every(result=>result.status==='rejected'));assert.equal(d.sent.length,count);await s.disconnect();assert.equal(d.closeCalls,1);
});
for(const entry of ['connect','read','repeat-connect'])test(`Aerox 5 ${entry} subscriber synchronous cancel rejects completion, clears raw and causes no further I/O`,async()=>{
  const d=new Aerox5Device(),s=session(d);let disconnect=0;s.addEventListener('disconnect',()=>disconnect++);
  try{
    if(entry!=='connect')await s.connect();let count;s.addEventListener('statechange',()=>{count=d.sent.length;s.cancel();},{once:true});
    await assert.rejects(entry==='read'?s.read():s.connect(),/cancelled/);assert.throws(()=>s.getRawSnapshot(),/cancelled/);
    await assert.rejects(s.connect(),/cancelled/);await assert.rejects(s.read(),/cancelled/);for(const name of writers)await assert.rejects(s[name](),/cancelled/);assert.equal(d.sent.length,count);
  }finally{await s.disconnect();await s.disconnect();assert.equal(d.closeCalls,1);assert.equal(disconnect,1);}
});
for(const mutate of [d=>d.productId=0x1851,d=>d.collections[0].inputReports[0].items[0].logicalMaximum=255])test('Aerox 5 exact identity/descriptor mutation at final firmware reply prevents publication',async()=>{
  const d=new Aerox5Device(),s=session(d);let firmware=0,published=0;s.addEventListener('statechange',()=>published++);d.onReply=(_reply,request)=>{if(request[0]===0x90&&++firmware===4)mutate(d);};
  try{await assert.rejects(s.connect(),/identity|descriptor/);assert.equal(published,0);}finally{await s.disconnect();}
});
test('Aerox 5 selected unplug rejects pending GET, unrelated unplug leaves current session usable',async()=>{
  const d=new Aerox5Device(),hidApi=new EventTarget(),s=session(d,{hidApi});let published=0;s.addEventListener('statechange',()=>published++);
  try{await s.connect();hidApi.dispatchEvent(Object.assign(new Event('disconnect'),{device:{}}));await s.read();
    d.onSend=()=>{hidApi.dispatchEvent(Object.assign(new Event('disconnect'),{device:d}));return false;};await assert.rejects(s.read(),/disconnected/);assert.equal(published,2);const count=d.sent.length;await assert.rejects(s.read());assert.equal(d.sent.length,count);
  }finally{await s.disconnect();assert.equal(d.closeCalls,1);}
});
test('Aerox 5 unsolicited normal input is terminal instead of becoming a later matching response',async()=>{
  const d=new Aerox5Device(),s=session(d);try{await s.connect();d.emitReply(frame(0xad,3,1,0,11,214,1,255));const count=d.sent.length;await assert.rejects(s.read(),/Unexpected/);assert.equal(d.sent.length,count);}finally{await s.disconnect();}
});
test('Aerox 5 close rejection stays owned and explicit disconnect can retry without another disconnect event',async()=>{
  const d=new Aerox5Device(),s=session(d);let disconnected=0;s.addEventListener('disconnect',()=>disconnected++);await s.connect();d.onClose=()=>{throw new Error('close denied');};s.cancel();await tick();
  const b=session(d);await assert.rejects(b.connect(),/already open/);await assert.rejects(s.disconnect(),/close denied/);delete d.onClose;await s.disconnect();await b.disconnect();assert.equal(d.opened,false);assert.equal(disconnected,1);assert.equal(d.sent.length,20);
});

test('Aerox 5 rejected OS open emits one disconnect and never claims/queries/closes an unopened handle',async()=>{
  const d=new Aerox5Device();d.onOpen=()=>{throw new Error('open denied');};const s=session(d);let count=0;s.addEventListener('disconnect',()=>count++);
  try{await assert.rejects(s.connect(),/open denied/);assert.equal(d.sent.length,0);await assert.rejects(s.connect(),/open denied/);}finally{await s.disconnect();assert.equal(d.closeCalls,0);assert.equal(count,1);}
});
test('Aerox 5 normal-output rejection is terminal even when the OS handle remains open',async()=>{
  const d=new Aerox5Device(),s=session(d);d.onSend=()=>{throw new Error('output denied');};let published=0;s.addEventListener('statechange',()=>published++);
  try{await assert.rejects(s.connect(),/output denied/);const before=d.sent.length;await assert.rejects(s.read(),/output denied/);assert.equal(d.sent.length,before);assert.equal(published,0);}finally{await s.disconnect();assert.equal(d.closeCalls,1);}
});
test('Aerox 5 pending close timeout retains ownership until the same late close completes',async()=>{
  const d=new Aerox5Device(),s=session(d,{timeoutMs:20});await s.connect();let finish;d.onClose=()=>new Promise(resolve=>{finish=resolve;});s.cancel();await tick();
  await assert.rejects(s.disconnect(),/close timed out/);const b=session(d);await assert.rejects(b.connect(),/already open/);assert.equal(d.closeCalls,1);
  finish();await tick();await s.disconnect();await b.disconnect();assert.equal(d.closeCalls,1);assert.equal(d.opened,false);assert.equal(d.sent.length,20);
});
