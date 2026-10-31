import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';

const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});
after(()=>vite.close());
const codec=await vite.ssrLoadModule('/lib/protocols/ksnake-codec.ts');
const {createKsnakeSession,matchKsnakeAdapter}=await vite.ssrLoadModule('/lib/protocols/ksnake-session.ts');
const {resolveMouseDriver}=await vite.ssrLoadModule('/lib/protocols/registry.ts');
const {ADAPTER_CANDIDATES}=await vite.ssrLoadModule('/lib/protocols/adapter-metadata.ts');
const report=()=>({reportId:0,items:[{reportSize:8,reportCount:64}]});
const collection=()=>({usagePage:0xff01,usage:16,children:[],inputReports:[report()],outputReports:[report()],featureReports:[]});
// Synthetic reply headers intentionally vary: no GET-header contract is claimed.
const configFixture=()=>{
  const bytes=new Uint8Array(64);bytes.set([0xaa,0x0e,0x73,0x2c,0x81,2,3,4]);
  bytes.set([2,4,6,3,0x20,3,0xb0,4,0x40,6,0x80,12,0x88,19,0xe0,46],9);
  bytes.set([0,1,53,2,10,0],48);bytes[55]=0x12;return bytes;
};
const keysFixture=()=>{
  const bytes=new Uint8Array(64);bytes.set([0xaa,8]);
  bytes.set([32,1,0,0,32,2,0,0,32,4,0,0,32,8,0,0,112,0,1,3,33,85,0,0,33,56,1,0],8);return bytes;
};
class Mouse extends EventTarget {
  vendorId=0xa8a5;productId=0x2255;productName='USB Receiver';collections=[collection()];
  opened=false;opens=0;closes=0;sends=[];config=configFixture();keys=keysFixture();
  async open(){this.opens++;if(this.onOpen)return this.onOpen();this.opened=true;}
  async close(){this.closes++;this.opened=false;}
  emit(bytes,options={}){
    const storage=new Uint8Array(bytes.length+8);storage.set(bytes,4);
    this.dispatchEvent(Object.assign(new Event('inputreport'),{device:this,reportId:0,data:new DataView(storage.buffer,4,bytes.length),...options}));
  }
  async sendReport(id,bytes){
    assert.equal(id,0);assert.equal(bytes.length,64);assert.equal(this.opened,true);this.sends.push(Uint8Array.from(bytes));
    if(this.onSend&&await this.onSend(bytes)===false)return;
    const command=bytes[1];
    if(command===14)this.emit(this.config);
    else if(command===8)this.emit(this.keys);
    else if(command===3){const reply=new Uint8Array(64);reply.set([50,49,55],23);this.emit(reply);}
    else if(command===48){const reply=new Uint8Array(64);reply[8]=81;this.emit(reply);}
    else if(command===15){
      if(!this.ignoreWrites){this.config.set(bytes.slice(9,25),9);this.config.set(bytes.slice(48,54),48);this.config[55]=(bytes[54]>>4)|((bytes[54]&15)<<4);}
      // ACK can be absent; only a separately issued GET proves the setting.
    }else if(command===9){if(!this.ignoreWrites)this.keys.set(bytes.slice(8,36),8);}
    else assert.fail(`Unexpected K-snake command ${command}`);
  }
}
const session=(mouse,extra={})=>createKsnakeSession(mouse,{confirmRead:true,timeoutMs:25,settleAfterWriteMs:0,...extra});
const commands=mouse=>mouse.sends.map(frame=>frame[1]);
const consent={confirm:true};

test('vendor wire fixtures, raw header independence and no invented blank defaults',()=>{
  assert.deepEqual([...codec.encodeKsnakeRead('config').slice(0,10)],[85,14,165,11,47,1,1,0,0,0]);
  const config=codec.decodeKsnakeConfig(new DataView(configFixture().buffer));
  assert.deepEqual(config.stages,[800,1200,1600,3200,5000,12000]);assert.equal(config.rate,1000);assert.equal(config.activeStage,3);
  const packet=codec.encodeKsnakeConfig(config);
  assert.deepEqual([...packet.slice(0,9)],[85,15,174,10,47,1,1,0,0]);
  assert.equal(packet[54],0x21);assert.equal(packet[55],0);
  assert.deepEqual([...packet.slice(9,25)],[2,4,6,3,32,3,176,4,64,6,128,12,136,19,224,46]);
  for(const raw of [new Uint8Array(64),new Uint8Array(64).fill(255)])assert.throws(()=>codec.decodeKsnakeConfig(new DataView(raw.buffer)));
  assert.throws(()=>codec.decodeKsnakeConfig(new DataView(new ArrayBuffer(55))));
  const asyncReport=configFixture();asyncReport[0]=0xaa;asyncReport[1]=0xfa;
  assert.throws(()=>codec.decodeKsnakeConfig(new DataView(asyncReport.buffer)),/notification/);
});

test('USB and receiver register in the shared runtime with source-defined polling choices',async()=>{
  for(const vendorId of [0xa8a4,0xa8a5]){
    const mouse=new Mouse();mouse.vendorId=vendorId;
    assert.equal(resolveMouseDriver(mouse)?.driver.id,'ksnake');
    assert.ok(ADAPTER_CANDIDATES.some(row=>row.vendorId===vendorId&&row.productId===0x2255&&row.adapterId==='ksnake-x11-config'));
    const s=session(mouse);const state=await s.connect();
    assert.equal(state.dpi.current,1600);assert.equal(state.telemetry.firmware,'2.1.7');assert.equal(state.telemetry.batteryPercent,81);
    assert.deepEqual(state.pollingRate.options,vendorId===0xa8a4?[1000]:[125,250,500,1000]);
    assert.equal(state.buttonActions.buttons[4].current,'custom-112-0-1-3');assert.deepEqual(state.buttonActions.buttons[0].options,[]);
    assert.equal(state.hardwareVerified,false);await s.disconnect();assert.equal(mouse.opened,false);
  }
  for(const mutate of [m=>m.vendorId=0xa8a6,m=>m.productId=1,m=>m.collections[0].usage=1,m=>m.collections[0].outputReports[0].items[0].reportCount=63,m=>m.collections.push(collection())]){
    const mouse=new Mouse();mutate(mouse);assert.equal(matchKsnakeAdapter(mouse),null);assert.equal(mouse.opens,0);
  }
});

test('DPI, individual stages, selection, polling and LOD preserve the full known configuration',async()=>{
  const mouse=new Mouse(),s=session(mouse);await s.connect();const original=codec.decodeKsnakeConfig(new DataView(mouse.config.buffer));
  let state=await s.setDpi(2400,consent);assert.equal(state.dpi.current,2400);
  state=await s.setDpiStage(1,600,consent);assert.equal(state.telemetry.dpiStages[0].x,600);assert.equal(state.dpi.current,2400);
  state=await s.setActiveDpiStage(1,consent);assert.equal(state.dpi.current,600);
  state=await s.setPollingRate(250,consent);assert.equal(state.pollingRate.current,250);
  state=await s.setLiftOffDistance(2,consent);assert.equal(state.liftOffDistance.current,2);
  const current=codec.decodeKsnakeConfig(new DataView(mouse.config.buffer));
  for(const field of ['lightMode','scroll','sensor','debounce','sleep','highspeed','wake','moveLight'])assert.equal(current[field],original[field]);
  for(let i=0;i<commands(mouse).length;i++)if(commands(mouse)[i]===15)assert.deepEqual(commands(mouse).slice(i+1,i+3),[14,14]);
  state.telemetry.dpiStages[0].x=9999;assert.equal((await s.read()).dpi.current,600);
  await s.disconnect();
});

test('button writes use corrected wire offset8, retain opaque references and keep left/scroll entries',async()=>{
  const mouse=new Mouse(),s=session(mouse);await s.connect();const before=mouse.keys.slice(8,36);
  const state=await s.setButtonAction(2,'forward',consent);assert.equal(state.buttonActions.buttons[1].current,'forward');
  const sent=mouse.sends.find(frame=>frame[1]===9);
  assert.deepEqual([...sent.slice(8,16)],[32,1,0,0,32,16,0,0]);
  assert.deepEqual(sent.slice(24,28),before.slice(16,20));
  assert.deepEqual([...sent.slice(32,40)],[33,56,1,0,33,56,255,0]);
  assert.deepEqual(mouse.keys.slice(24,28),new Uint8Array([112,0,1,3]));
  await assert.rejects(()=>s.setButtonAction(1,'disabled',consent),/not editable/);await s.disconnect();
});

test('button editing preserves the actual last left click and can restore a map without one',async()=>{
  const mouse=new Mouse();mouse.keys.set([32,0,0,0,32,1,0,0],8);
  const map=codec.decodeKsnakeButtons(new DataView(mouse.keys.buffer));
  assert.throws(()=>codec.encodeKsnakeButtons(map,2,[32,0,0,0]),/left-click/);
  const s=session(mouse),state=await s.connect();
  assert.deepEqual(state.buttonActions.buttons[0].options,[]);
  assert.deepEqual(state.buttonActions.buttons[1].options,['left']);
  const sends=mouse.sends.length;
  await assert.rejects(()=>s.setButtonAction(2,'disabled',consent),/left-click/);
  assert.equal(mouse.sends.length,sends);
  await s.setButtonAction(3,'left',consent);
  const changed=await s.setButtonAction(2,'disabled',consent);
  assert.equal(changed.buttonActions.buttons[1].current,'disabled');
  assert.equal(changed.buttonActions.buttons[2].current,'left');
  assert.deepEqual(changed.buttonActions.buttons[2].options,['left']);await s.disconnect();

  const broken=new Mouse();broken.keys.set([32,0,0,0],8);
  const repair=session(broken),before=await repair.connect();
  assert.ok(before.buttonActions.buttons.slice(1).every(button=>JSON.stringify(button.options)==='["left"]'));
  const repaired=await repair.setButtonAction(2,'left',consent);
  assert.equal(repaired.buttonActions.buttons[1].current,'left');await repair.disconnect();
});

test('stray reports, wrong device/report id, early replies and a lost GET never become settings',async()=>{
  const mouse=new Mouse();let first=true;
  mouse.onSend=bytes=>{
    if(bytes[1]!==14)return;
    if(first){first=false;return false;}
    const stray=configFixture();stray[0]=0xaa;stray[1]=0xfa;stray[13]=0xf0;
    mouse.emit(stray);mouse.emit(new Uint8Array(64));mouse.emit(stray,{device:new Mouse()});mouse.emit(stray,{reportId:1});
  };
  const s=session(mouse),state=await s.connect();assert.equal(state.dpi.current,1600);assert.equal(commands(mouse).filter(value=>value===14).length,5);await s.disconnect();
});

test('a firmware string outside2.1.7 or unavailable optional metadata does not block live DPI',async()=>{
  const mouse=new Mouse();mouse.onSend=bytes=>{
    if(bytes[1]===3){const frame=new Uint8Array(64);frame.set([51,48,49],23);mouse.emit(frame);return false;}
    if([48,8].includes(bytes[1]))return false;
  };
  const s=session(mouse),state=await s.connect();assert.equal(state.telemetry.firmware,'3.0.1');assert.equal(state.buttonActions,undefined);
  assert.equal((await s.setDpi(1800,consent)).dpi.current,1800);await s.disconnect();
});

test('consent/ranges/USB rates reject before I/O and blank config is never fabricated',async()=>{
  const mouse=new Mouse();mouse.vendorId=0xa8a4;const s=session(mouse);
  await assert.rejects(()=>s.setDpi(1600),/confirmation/);
  for(const value of [0,100,12001,1600.5])await assert.rejects(()=>s.setDpi(value,consent));
  await assert.rejects(()=>s.setPollingRate(250,consent));assert.equal(mouse.sends.length,0);s.cancel();
  const blank=new Mouse();blank.config.fill(0);const b=session(blank);
  await assert.rejects(()=>b.connect(),/readable settings/);await b.disconnect();assert.ok(!commands(blank).includes(15));
});

test('a silently ignored SET fails independent readback and closes the session',async()=>{
  const mouse=new Mouse(),s=session(mouse);await s.connect();mouse.ignoreWrites=true;
  await assert.rejects(()=>s.setDpi(2200,consent),/readback mismatch/);
  await s.disconnect();assert.equal(mouse.opened,false);assert.equal(commands(mouse).filter(value=>value===15).length,1);
});

test('stale state and queued edits do not overwrite newer settings; explicit refresh recovers',async()=>{
  const mouse=new Mouse(),s=session(mouse);await s.connect();mouse.config[12]=1;
  await assert.rejects(()=>s.setDpi(1800,consent),/changed since/);assert.ok(!commands(mouse).includes(15));
  await s.read();const results=await Promise.allSettled([s.setDpi(1800,consent),s.setPollingRate(500,consent)]);
  assert.equal(results[0].status,'fulfilled');assert.equal(results[1].status,'rejected');
  assert.equal(commands(mouse).filter(value=>value===15).length,1);await s.disconnect();
});

test('cancellation, send failures and ownership conflicts clean up without closing another session',async()=>{
  const mouse=new Mouse(),owner=session(mouse);await owner.connect();const other=session(mouse);
  await assert.rejects(()=>other.connect(),/already open/);assert.equal(mouse.opened,true);await other.disconnect();assert.equal(mouse.opened,true);
  mouse.onSend=()=>false;const pending=owner.read();await new Promise(resolve=>setTimeout(resolve,0));owner.cancel();await assert.rejects(()=>pending,/cancelled/);await owner.disconnect();
  const failing=new Mouse();failing.onSend=()=>{throw new Error('OS write failed');};const s=session(failing);
  await assert.rejects(()=>s.connect(),/OS write failed/);await s.disconnect();assert.equal(failing.opened,false);
  const hung=new Mouse();hung.onSend=()=>new Promise(()=>{});const h=session(hung);await assert.rejects(()=>h.connect(),/send timed out/);await h.disconnect();
});

test('a late OS open after cancellation is closed once it settles',async()=>{
  const mouse=new Mouse();let finish;mouse.onOpen=()=>new Promise(resolve=>{finish=()=>{mouse.opened=true;resolve();};});
  const s=session(mouse),pending=s.connect();await new Promise(resolve=>setTimeout(resolve,0));s.cancel();finish();
  await assert.rejects(()=>pending,/cancelled/);await s.disconnect();assert.equal(mouse.opened,false);assert.equal(mouse.closes,1);
});

for(const vendorId of [0xa8a4,0xa8a5])for(const [phase,command] of [['battery',48],['firmware',3],['buttons',8]])
test(`X11 ${vendorId.toString(16)} config change during ${phase} cannot publish the earlier snapshot`,async()=>{
  const mouse=new Mouse();mouse.vendorId=vendorId;const s=session(mouse);let changed=false,publications=0;
  s.addEventListener('statechange',()=>publications++);
  mouse.onSend=bytes=>{if(bytes[1]===command&&!changed){changed=true;mouse.config[12]=1;}};
  try{
    await assert.rejects(s.connect(),/changed.*reading|Refresh/i);
    assert.equal(changed,true);assert.equal(publications,0);assert.equal(mouse.opened,true);
    assert.ok(commands(mouse).every(value=>value!==15&&value!==9));
    const count=mouse.sends.length;await assert.rejects(s.setDpi(1800,consent),/Refresh/i);assert.equal(mouse.sends.length,count);
    mouse.onSend=undefined;const state=await s.read();assert.equal(state.activeDpiStage.current,1);assert.equal(state.dpi.current,800);
    assert.equal(publications,1);assert.equal((await s.setDpi(1800,consent)).dpi.current,1800);
  }finally{await s.disconnect();}
});

for(const vendorId of [0xa8a4,0xa8a5])
test(`X11 ${vendorId.toString(16)} refresh detects metadata-phase drift and invalidates queued writes`,async()=>{
  const mouse=new Mouse();mouse.vendorId=vendorId;const s=session(mouse);await s.connect();let changed=false,publications=0;
  s.addEventListener('statechange',()=>publications++);
  mouse.onSend=bytes=>{if(bytes[1]===8&&!changed){changed=true;mouse.config[51]=7;}};
  try{
    const result=await Promise.allSettled([s.read(),s.setDpi(1800,consent)]);
    assert.deepEqual(result.map(row=>row.status),['rejected','rejected']);assert.equal(publications,0);
    assert.ok(commands(mouse).every(value=>value!==15&&value!==9));
    mouse.onSend=undefined;await s.read();await s.setDpi(1800,consent);assert.equal(mouse.config[51],7);
  }finally{await s.disconnect();}
});

for(const vendorId of [0xa8a4,0xa8a5])
test(`X11 ${vendorId.toString(16)} final unreadable config cannot be replaced with the earlier valid read`,async()=>{
  const mouse=new Mouse();mouse.vendorId=vendorId;const s=session(mouse);let metadataRead=false,publications=0;
  s.addEventListener('statechange',()=>publications++);
  mouse.onSend=bytes=>{if(bytes[1]===8)metadataRead=true;else if(bytes[1]===14&&metadataRead)return false;};
  try{
    await assert.rejects(s.connect(),/readable settings/);assert.equal(publications,0);
    assert.ok(commands(mouse).every(value=>value!==15&&value!==9));
  }finally{await s.disconnect();}
});

// Synchronous publication callbacks may close the session before the method returns.
for (const [publicationModel, publicationOptions] of [['Ksnake', {}]]) for (const operation of ['connect', 'read', 'write', 'no-op']) test(`${publicationModel} publication cancellation wave5 ${operation}`, async () => {
  const device = new Mouse(); Object.assign(device, publicationOptions);
  const metrics = {io:0, closes:0, disconnects:0, published:0, cancelledAt:0};
  const mutations = () => device.sends.filter(frame => [9,15].includes(frame[1])).length;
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
