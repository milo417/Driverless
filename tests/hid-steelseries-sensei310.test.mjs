import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {Sensei310Device,sensei310Channel,fixtureKind} from './helpers/steelseries-sensei310-device.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));
const vite=await createServer({root,configFile:false,envDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});
after(()=>vite.close());
const r=await vite.ssrLoadModule('/lib/protocols/steelseries-sensei310-session.ts');
const session=(d,options={})=>r.createSteelSeriesSensei310Session(d,{confirmRead:true,timeoutMs:50,...options});
const round=[0x90,0x92,0xd3,0xd3,0xd6,0xd4,0xfd,0x90];
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('Sensei 310 descriptor admits only ordinary wired PID1722 with 64/64/262 unnumbered reports',()=>{
  const original=new Sensei310Device();assert.equal(r.matchSteelSeriesSensei310Adapter(original).writeMode,'read-only');
  for(const mutate of [d=>d.vendorId=0x1039,d=>d.productId=0x1723,d=>d.productId=0x1720,d=>d.productId=0x171e,d=>d.productId=0x1736,
    d=>d.collections=[],d=>d.collections.push(sensei310Channel()),d=>d.collections[0].usagePage=0xff00,d=>d.collections[0].usage=2,
    d=>d.collections[0].children.push(sensei310Channel()),d=>d.collections[0].children=undefined,d=>d.collections[0].inputReports[0].items[0].reportCount=63,
    d=>d.collections[0].outputReports[0].reportId=1,d=>d.collections[0].featureReports[0].items[0].reportCount=514,
    d=>d.collections[0].featureReports[0].items[0].reportCount=263,d=>d.collections[0].inputReports=[null],d=>d.collections[0].inputReports[0].items=[null]]){
    const d=new Sensei310Device();mutate(d);assert.equal(r.matchSteelSeriesSensei310Adapter(d),null);assert.throws(()=>session(d));assert.equal(d.openCalls,0);assert.equal(d.sent.length,0);
  }
});
test('Sensei 310 missing read consent performs no open or transport operations',async()=>{
  const d=new Sensei310Device(),s=r.createSteelSeriesSensei310Session(d);
  try{await assert.rejects(s.connect(),/confirmation/);assert.equal(d.openCalls,0);assert.equal(d.sent.length,0);}finally{await s.disconnect();assert.equal(d.closeCalls,0);}
});
test('Sensei 310 performs two independent normal-GET rounds and reports only confirmed read-only observations',async()=>{
  const d=new Sensei310Device(),s=session(d);
  try{
    assert.match(fixtureKind,/not a hardware capture/);assert.equal(s.getRawSnapshot(),null);
    const state=await s.connect();assert.deepEqual(d.sent.map(b=>b[0]),[...round,...round]);
    for(let i=0;i<16;i++){assert.equal(d.sent[i][1],0);if(d.sent[i][0]===0xd3)assert.equal(d.sent[i][2],i%8===2?1:2);}
    assert.equal(state.adapterId,'steelseries-sensei310');assert.equal(state.writeMode,'read-only');assert.equal(state.hardwareVerified,false);
    assert.deepEqual(state.telemetry,{firmware:'1.36',activeStage:2,dpiX:1600,dpiY:1600,dpiStages:[{x:800,y:800},{x:1600,y:1600}],pollingRateHz:250});
    for(const key of ['dpi','dpiStageControls','dpiTable','activeDpiStage','pollingRate','buttonActions','macros'])assert.equal(state[key],undefined);
    assert.equal(state.featureIssues,undefined);assert.match(state.protocolVersion,/nominal configuration telemetry/);
    const raw=s.getRawSnapshot();assert.deepEqual(raw.dpiUnits,[7,15]);assert.equal(raw.pollingSelector,3);assert.equal(raw.mode,1);assert.equal(raw.frames.status[0],1);
    raw.dpiUnits[0]=200;raw.frames.status[2]=200;assert.equal(s.getRawSnapshot().dpiUnits[0],7);assert.equal(s.getRawSnapshot().frames.status[2],7);
    state.telemetry.activeStage=1;assert.equal((await s.read()).telemetry.activeStage,2);
    // Dynamic RGB really changed between rounds; the snapshot did not require equal animation pixels.
    assert.ok(d.rgbTick>=4);
  }finally{await s.disconnect();assert.equal(d.closeCalls,1);}
});
for(const firmware of [[0x23,1],[0x24,2],[0,0]])test(`Sensei 310 rejects unknown reported revision ${firmware.join(':')} before other GETs`,async()=>{
  const d=new Sensei310Device();d.firmware=firmware;const s=session(d);let published=0;s.addEventListener('statechange',()=>published++);
  try{await assert.rejects(s.connect(),/firmware/);assert.equal(published,0);assert.deepEqual(d.sent.map(b=>b[0]),[0x90]);}finally{await s.disconnect();}
});
test('Sensei 310 all required public writers reject without any transport, even after a successful read',async()=>{
  const d=new Sensei310Device(),s=session(d);
  try{await s.connect();const count=d.sent.length;await assert.rejects(s.setDpi(800,{confirm:true}),/read-only/);await assert.rejects(s.setPollingRate(500,{confirm:true}),/read-only/);
    for(const key of ['setDpiStage','setDpiTable','setActiveDpiStage','setButtonAction','setMacro'])assert.equal(s[key],undefined);
    assert.equal(d.sent.length,count);assert.ok(d.sent.every(b=>[0x90,0x92,0xd3,0xd4,0xd6,0xfd].includes(b[0])));
  }finally{await s.disconnect();}
});
test('Sensei 310 unknown native polling and mode bytes remain raw rather than invented Hz or mode semantics',async()=>{
  const d=new Sensei310Device();d.poll=255;d.mode=0xfe;d.units=[0,255];const s=session(d);
  try{const state=await s.connect();assert.equal(state.telemetry.pollingRateHz,undefined);assert.equal(state.pollingRate,undefined);assert.deepEqual(s.getRawSnapshot().dpiUnits,[0,255]);assert.equal(s.getRawSnapshot().mode,0xfe);assert.match(state.featureIssues[1].message,/255/);}finally{await s.disconnect();}
});
test('Sensei 310 independently rejects a slot mismatch without publishing and can reread after settings settle',async()=>{
  const d=new Sensei310Device(),s=session(d);let published=0;s.addEventListener('statechange',()=>published++);
  d.onReply=(reply,request)=>{if(request[0]===0xd3&&request[2]===2)reply[0]^=1;};
  try{await assert.rejects(s.connect(),/disagree/);assert.equal(published,0);assert.equal(s.getRawSnapshot(),null);delete d.onReply;assert.equal((await s.read()).telemetry.activeStage,2);assert.equal(published,1);}finally{await s.disconnect();}
});
test('Sensei 310 changed stored settings between full rounds cannot publish a stable snapshot',async()=>{
  const d=new Sensei310Device(),s=session(d);let statuses=0;d.onSend=request=>{if(request[0]===0x92&&++statuses===2)d.poll=4;};
  try{await assert.rejects(s.connect(),/changed during read/);assert.equal(s.getRawSnapshot(),null);delete d.onSend;await s.read();assert.equal(s.getRawSnapshot().pollingSelector,4);}finally{await s.disconnect();}
});
for(const fault of ['padding','length','reportId','duplicate'])test(`Sensei 310 ${fault} reply is terminal and never publishes`,async()=>{
  const d=new Sensei310Device(),s=session(d);let published=0;s.addEventListener('statechange',()=>published++);
  d.onReply=(reply,request)=>{if(request[0]!==0x90)return;if(fault==='padding')reply[63]=1;else if(fault==='length'){d.emitReply(reply.subarray(0,63));return false;}else if(fault==='reportId'){d.emitReply(reply,1);return false;}else{d.emitReply(reply);d.emitReply(reply);return false;}};
  try{await assert.rejects(s.connect());assert.equal(published,0);const sent=d.sent.length;await assert.rejects(s.read());assert.equal(d.sent.length,sent);}finally{await s.disconnect();}
});
test('Sensei 310 timeout forbids late-response reuse or further requests',async()=>{
  const d=new Sensei310Device(),s=session(d,{timeoutMs:20});d.onSend=()=>false;
  try{await assert.rejects(s.connect(),/timed out/);d.emitReply(new Uint8Array(64));const count=d.sent.length;await assert.rejects(s.read());assert.equal(d.sent.length,count);}finally{await s.disconnect();}
});
test('Sensei 310 an already-owned open cannot be stolen or closed by another session',async()=>{
  const d=new Sensei310Device(),a=session(d),b=session(d);const first=a.connect();await tick();
  try{await assert.rejects(b.connect(),/already open/);await first;assert.equal(d.openCalls,1);assert.equal(d.closeCalls,0);await b.disconnect();assert.equal(d.closeCalls,0);}finally{await a.disconnect();await b.disconnect();assert.equal(d.closeCalls,1);}
});
test('Sensei 310 cancellation during pending open closes a late open once and sends no query',async()=>{
  const d=new Sensei310Device();let finish;d.onOpen=()=>new Promise(resolve=>{finish=resolve;});const s=session(d);
  const pending=s.connect();await tick();s.cancel();await assert.rejects(pending,/cancelled/);finish();await tick();await s.disconnect();assert.equal(d.closeCalls,1);assert.equal(d.sent.length,0);
});
test('Sensei 310 identity change at final response is detected before publication',async()=>{
  const d=new Sensei310Device(),s=session(d);let firmware=0,published=0;s.addEventListener('statechange',()=>published++);
  d.onReply=(_reply,request)=>{if(request[0]===0x90&&++firmware===4)d.productId=0x1720;};
  try{await assert.rejects(s.connect(),/identity|descriptor/);assert.equal(published,0);}finally{await s.disconnect();}
});
test('Sensei 310 cancellation inside statechange prevents returning a successful connected state',async()=>{
  const d=new Sensei310Device(),s=session(d);s.addEventListener('statechange',()=>s.cancel(),{once:true});
  try{await assert.rejects(s.connect(),/cancelled/);assert.throws(()=>s.getRawSnapshot(),/cancelled/);}finally{await s.disconnect();}
});
test('Sensei 310 queued reads remain serialized and recheck firmware on every round',async()=>{
  const d=new Sensei310Device(),s=session(d);
  try{await s.connect();const count=d.sent.length;await Promise.all([s.read(),s.read()]);assert.deepEqual(d.sent.slice(count).map(b=>b[0]),[...round,...round,...round,...round]);
    d.firmware=[0x25,1];await assert.rejects(s.read(),/firmware/);const sent=d.sent.length;await assert.rejects(s.read());assert.equal(d.sent.length,sent);
  }finally{await s.disconnect();}
});
test('Sensei 310 selected-device unplug rejects an outstanding GET and does not publish another state',async()=>{
  const d=new Sensei310Device(),hidApi=new EventTarget(),s=session(d,{hidApi});let published=0;s.addEventListener('statechange',()=>published++);
  try{await s.connect();d.onSend=request=>{if(request[0]===0x92){hidApi.dispatchEvent(Object.assign(new Event('disconnect'),{device:d}));return false;}};
    await assert.rejects(s.read(),/disconnected/);assert.equal(published,1);const sent=d.sent.length;await assert.rejects(s.read());assert.equal(d.sent.length,sent);
  }finally{await s.disconnect();}
});

for(const [units,active,current,complete] of [
  [[0,119],1,100,true],[[0,119],2,12000,true],
  [[0,120],1,100,false],[[0,120],2,undefined,false],
  [[120,119],1,undefined,false],[[120,119],2,12000,false],[[120,255],2,undefined,false],
])test(`Sensei 310 nominal telemetry preserves partial unknown slots ${units} active${active}`,async()=>{
  const d=new Sensei310Device();d.units=[...units];d.active=active;const s=session(d);
  try{
    const state=await s.connect();assert.equal(state.telemetry.dpiX,current);assert.equal(state.telemetry.dpiY,current);
    assert.deepEqual(state.telemetry.dpiStages,complete?[{x:100,y:100},{x:12000,y:12000}]:undefined);
    assert.equal(state.telemetry.activeStage,active);assert.equal(state.telemetry.pollingRateHz,250);assert.deepEqual(s.getRawSnapshot().dpiUnits,units);
    assert.equal(Boolean(state.featureIssues?.some(issue=>issue.feature==='dpi')),!complete);
    for(const key of ['dpi','dpiStageControls','dpiTable','activeDpiStage','pollingRate'])assert.equal(state[key],undefined);
    assert.equal(state.writeMode,'read-only');assert.equal(state.hardwareVerified,false);
    const sent=d.sent.length;await assert.rejects(s.setDpi(100,{confirm:true}),/read-only/);await assert.rejects(s.setPollingRate(1000,{confirm:true}),/read-only/);assert.equal(d.sent.length,sent);
  }finally{await s.disconnect();}
});
test('Sensei 310 publishes nominal polling labels while unknown selectors remain raw and do not affect known DPI',async()=>{
  const d=new Sensei310Device(),s=session(d);
  try{
    await s.connect();
    for(const [selector,hz] of [[1,1000],[2,500],[3,250],[4,125],[0,undefined],[5,undefined],[255,undefined]]){
      d.poll=selector;const state=await s.read();assert.equal(state.telemetry.pollingRateHz,hz);assert.equal(state.telemetry.dpiX,1600);
      assert.deepEqual(state.telemetry.dpiStages,[{x:800,y:800},{x:1600,y:1600}]);assert.equal(s.getRawSnapshot().pollingSelector,selector);
      assert.equal(Boolean(state.featureIssues?.some(issue=>issue.feature==='polling-rate')),hz===undefined);assert.equal(state.pollingRate,undefined);
    }
  }finally{await s.disconnect();}
});

test('Sensei 310 native asynchronous CPI notification remains terminal unexpected input',async()=>{
  const d=new Sensei310Device(),s=session(d);let published=0;s.addEventListener('statechange',()=>published++);
  try{
    await s.connect();const notification=new Uint8Array(64);notification.set([0xaa,0x55,0xf0,1,7,15]);d.emitReply(notification);
    const sent=d.sent.length;await assert.rejects(s.read(),/Unexpected/);assert.throws(()=>s.getRawSnapshot(),/Unexpected/);assert.equal(d.sent.length,sent);assert.equal(published,1);
  }finally{await s.disconnect();}
});
