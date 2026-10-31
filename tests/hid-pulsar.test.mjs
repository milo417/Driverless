import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {visibleMarkup} from './helpers/visible-markup.mjs';

const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  resolve: {alias: {'@': fileURLToPath(new URL('..', import.meta.url))}},
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false },
});
after(() => vite.close());
const codec = await vite.ssrLoadModule('/lib/protocols/pulsar-vmouse-codec.ts');
const { matchPulsarVAdapter, createPulsarVSession } = await vite.ssrLoadModule('/lib/protocols/pulsar-vmouse-session.ts');
const {canApplyHardwareCommand,canDispatchHardwareCommand,performHardwareCommand}=await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const {canApplyHardwareValue,canDispatchHardwareWrite,performHardwareWrite}=await vite.ssrLoadModule('/lib/protocols/control-actions.ts');
const {HardwareControls}=await vite.ssrLoadModule('/components/mouse-controls/hardware-controls.tsx');

function channel() {
  return {
    usagePage: 0xff05,
    usage: 1,
    featureReports: [{ reportId: 14, items: [{ reportSize: 8, reportCount: 63 }] }],
    inputReports: [],
    outputReports: [],
    children: [],
  };
}

function reply(query, data, status = 0, prefixed = false) {
  const bytes = new Uint8Array(prefixed ? 64 : 63);
  const offset = prefixed ? 1 : 0;
  if (prefixed) bytes[0] = 14;
  bytes.set([0xa5, query[1], status, data.length, ...data], offset);
  return new DataView(bytes.buffer);
}

class Receiver extends EventTarget {
  vendorId = 0x3710;
  productId = 0x5602;
  productName = 'Synthetic Pulsar';
  collections = [channel()];
  opened = false;
  opens = 0;
  closes = 0;
  reads = 0;
  sends = [];
  profile = 1;
  firmware = [0x12,0x02];
  activeStage = 2;
  mousePid = 0x9604;
  wireless = 1;
  battery = 17;
  rate = 4;
  colors=[[1,255,0,0],[2,0,255,0]];
  sensorSettings=[1,0]; lod=2; angleSnap=0; angleTune=[0,0];
  stages = [[1,1,144,1,144,1],[2,0,64,6,32,3]];
  async open() {
    this.opens++;
    this.opened = true;
  }
  async close() {
    this.closes++;
    this.opened = false;
  }
  async sendFeatureReport(id, data) {
    assert.equal(id, 14);
    assert.equal(data.length, 63);
    assert.ok([1,2].includes(data[2]));
    assert.equal(this.opened, true);
    this.sends.push([...data]);
    if(data[2]===2&&!this.ignoreWrite){
      if(data[1]===3)this.colors[data[4]-1]=[...data.slice(4,8)];
      else if(data[1]===4)this.stages[data[4]-1]=[...data.slice(4,10)];
      else if(data[1]===5)this.debounce=data[4];
      else if(data[1]===7)this.rate=data[4];
      else if(data[1]===8)this.sensorSettings=[...data.slice(4,6)];
      else if(data[1]===9)this.lod=data[4];
      else if(data[1]===28)this.angleSnap=data[4];
      else if(data[1]===24)this.angleTune=[...data.slice(4,6)];
      else if(data[1]===30)this.dongleLed=data[4];
      else if(data[1]===31)this.mouseLed=[...data.slice(4,6)];
      else if(data[1]===2){assert.equal(data[4],this.stages.length);this.activeStage=data[5];}
      else assert.fail('Unexpected Pulsar write');
    }
    if (this.onSend) return this.onSend(data);
  }
  async receiveFeatureReport(id) {
    assert.equal(id, 14);
    this.reads++;
    const query = this.sends.at(-1);
    return this.onRead ? this.onRead(query) : this.response(query);
  }
  response(query) {
    const stages = this.stages;
    if(query[1]===5)return reply(query,this.debounce===undefined?[]:[this.debounce],this.debounce===undefined?4:0);
    if(query[1]===30||query[1]===31){
      const value=query[1]===30?(this.dongleLed===undefined?undefined:[this.dongleLed]):this.mouseLed;
      return reply(query,value??[],value?0:4);
    }
    const payloads = {
      10: [this.mousePid & 255, this.mousePid >> 8],
      15: [this.wireless],
      20: [this.profile],
      1: this.firmware,
      2: [stages.length, this.activeStage],
      3: this.colors[query[4]-1],
      4: stages[query[4] - 1],
      7: [this.rate],
      8: this.sensorSettings,
      9: [this.lod],
      28: [this.angleSnap],
      24: this.angleTune,
      11: [this.battery],
      16: [0],
    };
    assert.ok(payloads[query[1]], `Unexpected read command ${query[1]}`);
    return reply(query, payloads[query[1]]);
  }
}

const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const sessionFor = (device, options = {}) => createPulsarVSession(device, {
  confirmRead: true,
  timeoutMs: 100,
  commandIntervalMs: 0,
  ...options,
});

test('Pulsar debounce source vectors retain only the three consistent UI mappings',()=>{
  const get=new Uint8Array(63);get.set([0xa5,5,1,1]);
  assert.deepEqual(codec.encodePulsarVRead({operation:'debounce'}),get);
  for(const [ms,raw] of [[0,0],[2,1],[4,2]]){
    const set=new Uint8Array(63);set.set([0xa5,5,2,1,raw]);
    assert.deepEqual(codec.encodePulsarVDebounceWrite(ms),set);
    assert.equal(codec.decodePulsarVDebounce(Uint8Array.of(raw)),ms);
  }
  // Initial fetch and post-write fetch disagree about codes 3/4. Neither is a default.
  for(const raw of [3,4,5,255])assert.equal(codec.decodePulsarVDebounce(Uint8Array.of(raw)),undefined);
  for(const raw of [[],[0,0]])assert.equal(codec.decodePulsarVDebounce(Uint8Array.from(raw)),undefined);
  for(const ms of [-1,1,3,6,255,2.5,NaN,Infinity,'2',null,undefined])assert.throws(()=>codec.encodePulsarVDebounceWrite(ms));
});

for(const connection of ['wired','receiver'])test(`Pulsar debounce ${connection} dispatches exact values and independently verifies full settings`,async()=>{
  const d=new Receiver();if(connection==='wired')d.productId=0x9604;
  d.debounce=0;d.mouseLed=[1,7];d.dongleLed=1;
  const s=sessionFor(d);try{
    let state=await s.connect();
    assert.deepEqual(state.debounce,{current:0,min:0,max:4,step:2,values:[0,2,4]});
    assert.equal(state.hardwareVerified,false);
    const original=structuredClone(state.telemetry);delete original.debounceRaw;
    for(const [ms,raw] of [[4,2],[2,1],[0,0]]){
      const start=d.sends.length;
      assert.equal(canApplyHardwareValue(state,'debounce',ms),true);
      assert.equal(canDispatchHardwareWrite(state,s,'debounce',ms),true);
      state=await performHardwareWrite(s,'debounce',ms);
      assert.equal(state.debounce.current,ms);assert.equal(state.telemetry.debounceRaw,raw);
      const sent=d.sends.slice(start),sets=sent.filter(frame=>frame[2]===2);
      const expected=new Uint8Array(63);expected.set([0xa5,5,2,1,raw]);
      assert.deepEqual(sets,[[...expected]]);
      const setIndex=sent.findIndex(frame=>frame[2]===2);
      assert.equal(sent.slice(setIndex+1).filter(frame=>frame[1]===5&&frame[2]===1).length,2);
      const retained=structuredClone(state.telemetry);delete retained.debounceRaw;assert.deepEqual(retained,original);
      const writes=d.sends.filter(frame=>frame[2]===2).length;
      await s.setDebounce(ms,{confirm:true});assert.equal(d.sends.filter(frame=>frame[2]===2).length,writes);
    }
  }finally{await s.disconnect();}
});

test('Pulsar debounce unknown or missing replies hide only the control and preserve observed bytes',async()=>{
  for(const raw of [undefined,3,4,255]){
    const d=new Receiver();d.debounce=raw;const s=sessionFor(d);
    try{
      const state=await s.connect(),count=d.sends.length;
      assert.equal(state.debounce,undefined);assert.equal(state.telemetry.debounceRaw,raw);
      assert.equal(canApplyHardwareValue(state,'debounce',2),false);
      await assert.rejects(s.setDebounce(2,{confirm:true}),/unavailable/);assert.equal(d.sends.length,count);
      const changed=await s.setPollingRate(500,{confirm:true});
      assert.equal(changed.pollingRate.current,500);assert.equal(changed.telemetry.debounceRaw,raw);assert.equal(d.debounce,raw);
    }finally{await s.disconnect();}
  }
});

test('Pulsar debounce validation and consent precede all I/O',async()=>{
  const d=new Receiver();d.debounce=0;const s=sessionFor(d);
  try{
    await s.connect();const count=d.sends.length;
    for(const value of [-1,1,3,6,255,2.5,NaN,Infinity,'2',null])await assert.rejects(s.setDebounce(value,{confirm:true}));
    await assert.rejects(s.setDebounce(2));assert.equal(d.sends.length,count);assert.equal(d.opened,true);
  }finally{await s.disconnect();}
});

test('Pulsar debounce renders only source-defined milliseconds and respects busy state',async()=>{
  const d=new Receiver();d.debounce=1;const s=sessionFor(d);try{
    const state=await s.connect(),count=d.sends.length,neverWrite=()=>assert.fail('Rendering must not write');
    const render=extra=>visibleMarkup(renderToStaticMarkup(React.createElement(HardwareControls,{state,connected:true,onApply:neverWrite,onApplyCommand:neverWrite,...extra})));
    const html=render({});assert.match(html,/按键去抖/);
    for(const value of [0,2,4])assert.match(html,new RegExp('>'+value+' ms<'));
    for(const value of [1,3,6])assert.doesNotMatch(html,new RegExp('>'+value+' ms<'));
    const choices=(render({busy:true}).match(/<button\b[^>]*>[^<]* ms<\/button>/g)||[]);
    assert.equal(choices.length,3);assert.ok(choices.every(tag=>tag.includes('disabled=""')));assert.equal(d.sends.length,count);
  }finally{await s.disconnect();}
});

for(const fault of ['length','status','pending','command'])test(`Pulsar debounce optional ${fault} reply does not erase other capabilities`,async()=>{
  const d=new Receiver();d.debounce=0;
  d.onRead=q=>q[1]!==5?d.response(q):fault==='length'?reply(q,[0,0]):fault==='status'?reply(q,[0],4):fault==='pending'?reply(q,[],3):reply([0,99],[0]);
  const s=sessionFor(d);try{
    const state=await s.connect();assert.equal(state.debounce,undefined);assert.equal(state.dpi.current,1600);
    assert.equal((await s.setLiftOffDistance(1.2,{confirm:true})).liftOffDistance.current,1.2);
    assert.equal(d.sends.some(q=>q[1]===5&&q[2]===2),false);
  }finally{await s.disconnect();}
});

for(const drift of ['value','availability','unknown'])test(`Pulsar debounce repeated-read ${drift} drift fails before publishing`,async()=>{
  const d=new Receiver();d.debounce=drift==='unknown'?3:0;let reads=0;
  d.onRead=q=>{
    if(q[1]===5&&++reads===2)return drift==='availability'?reply(q,[],4):reply(q,[drift==='unknown'?4:1]);
    return d.response(q);
  };
  const s=sessionFor(d);let published=0;s.addEventListener('statechange',()=>published++);
  try{await assert.rejects(s.connect(),/debounce changed/);assert.equal(published,0);assert.equal(d.sends.some(q=>q[2]===2),false);}finally{await s.disconnect();}
});

for(const fault of ['stale','profile','identity','ignored','other-dpi','lighting','unavailable'])test(`Pulsar debounce ${fault} cannot publish an unverified write`,async()=>{
  const d=new Receiver();d.debounce=0;d.mouseLed=[1,7];const s=sessionFor(d);
  try{
    await s.connect();let published=0;s.addEventListener('statechange',()=>published++);
    if(fault==='stale')d.debounce=1;
    else if(fault==='profile')d.profile=2;
    else if(fault==='identity')d.mousePid=0x9605;
    else if(fault==='ignored')d.ignoreWrite=true;
    else d.onSend=q=>{if(q[2]===2){if(fault==='other-dpi')d.stages[0][2]++;else if(fault==='lighting')d.mouseLed[1]=6;else d.debounce=undefined;}};
    await assert.rejects(s.setDebounce(4,{confirm:true}));assert.equal(published,0);assert.equal(d.opened,false);
    assert.equal(d.sends.filter(q=>q[2]===2).length,['stale','profile','identity'].includes(fault)?0:1);
  }finally{await s.disconnect();}
});

test('Pulsar debounce queues bind to the displayed snapshot',async()=>{
  const d=new Receiver();d.debounce=0;const s=sessionFor(d);try{
    await s.connect();const results=await Promise.allSettled([s.setDebounce(2,{confirm:true}),s.setDebounce(4,{confirm:true})]);
    assert.equal(results[0].status,'fulfilled');assert.equal(results[1].status,'rejected');
    assert.equal(d.debounce,1);assert.equal(d.sends.filter(q=>q[2]===2).length,1);
  }finally{await s.disconnect();}
});

for(const phase of ['preflight','readback'])test(`Pulsar late optional reads cannot hide debounce drift during ${phase}`,async()=>{
  const d=new Receiver();d.debounce=0;d.mouseLed=[1,7];const s=sessionFor(d);try{
    await s.connect();let lightingReads=0,published=0;s.addEventListener('statechange',()=>published++);
    d.onRead=q=>{
      const response=d.response(q),written=d.sends.some(frame=>frame[2]===2);
      if(q[1]===31&&(phase==='preflight'?!written:written)&&++lightingReads===2)d.debounce=1;
      return response;
    };
    await assert.rejects(s.setPollingRate(500,{confirm:true}),/debounce changed/);
    assert.equal(published,0);assert.equal(d.sends.filter(q=>q[2]===2).length,phase==='preflight'?0:1);
  }finally{await s.disconnect();}
});

for(const transport of ['send','receive'])test(`Pulsar debounce hung ${transport} is terminal`,async()=>{
  const d=new Receiver();d.debounce=0;
  if(transport==='send')d.onSend=q=>q[1]===5?new Promise(()=>{}):undefined;
  else d.onRead=q=>q[1]===5?new Promise(()=>{}):d.response(q);
  const s=sessionFor(d,{timeoutMs:25});try{
    await assert.rejects(s.connect(),/timed out/);assert.equal(d.sends.at(-1)[1],5);assert.equal(d.opened,false);
    const count=d.sends.length;await assert.rejects(s.read());assert.equal(d.sends.length,count);
  }finally{await s.disconnect();}
});

test('Pulsar lighting codec reproduces exact native LED frames without fallback defaults',()=>{
  const mouse=new Uint8Array(63);mouse.set([0xa5,31,2,2,0,7]);assert.deepEqual(codec.encodePulsarVMouseLedWrite(false,7),mouse);
  const dongle=new Uint8Array(63);dongle.set([0xa5,30,2,1,1]);assert.deepEqual(codec.encodePulsarVDongleLedWrite(true),dongle);
  assert.deepEqual([...codec.encodePulsarVRead({operation:'mouse-led'}).slice(0,5)],[0xa5,31,1,2,0]);
  assert.deepEqual([...codec.encodePulsarVRead({operation:'dongle-led'}).slice(0,5)],[0xa5,30,1,1,0]);
  for(const brightness of[0,11,2.5,NaN])assert.throws(()=>codec.encodePulsarVMouseLedWrite(true,brightness));
  for(const enabled of[0,1,null,'true']){assert.throws(()=>codec.encodePulsarVMouseLedWrite(enabled,5));assert.throws(()=>codec.encodePulsarVDongleLedWrite(enabled));}
});

for(const connection of['wired','receiver'])test(`Pulsar lighting ${connection} uses independent full readback and exact native brightness units`,async()=>{
  const d=new Receiver();if(connection==='wired')d.productId=0x9604;d.mouseLed=[1,7];d.dongleLed=1;
  const s=sessionFor(d);try{
    const state=await s.connect(),group=state.settingGroups.find(row=>row.id==='mouseLed');
    assert.equal(group.section,'lighting');assert.deepEqual(group.fields.map(({key,current})=>({key,current})),[{key:'enabled',current:1},{key:'brightness',current:7}]);
    assert.equal(group.fields[1].min,1);assert.equal(group.fields[1].max,10);
    assert.equal(state.settingGroups.some(row=>row.id==='dongleLed'),connection==='receiver');
    assert.equal(d.sends.some(frame=>frame[1]===30),connection==='receiver');
    const command={kind:'settingGroup',groupId:'mouseLed',values:{enabled:0,brightness:3}};
    assert.equal(canApplyHardwareCommand(state,command),true);assert.equal(canDispatchHardwareCommand(state,s,command),true);
    const before=structuredClone(d.stages),colors=structuredClone(d.colors),start=d.sends.length;
    const pending=s.setSettingGroup(command.groupId,command.values,{confirm:true});command.values.brightness=10;
    const next=await pending;assert.deepEqual(next.telemetry.mouseLed,[0,3]);assert.deepEqual(d.stages,before);assert.deepEqual(d.colors,colors);assert.equal(d.activeStage,2);assert.equal(d.profile,1);
    const sent=d.sends.slice(start),sets=sent.filter(frame=>frame[2]===2);assert.equal(sets.length,1);assert.deepEqual(sets[0].slice(0,6),[0xa5,31,2,2,0,3]);
    const lastSet=sent.findLastIndex(frame=>frame[2]===2);assert.ok(sent.slice(lastSet+1).filter(frame=>frame[1]===31&&frame[2]===1).length>=2);
    const count=d.sends.filter(frame=>frame[2]===2).length;await performHardwareCommand(s,{kind:'settingGroup',groupId:'mouseLed',values:{enabled:0,brightness:3}});assert.equal(d.sends.filter(frame=>frame[2]===2).length,count);
    if(connection==='receiver'){const result=await performHardwareCommand(s,{kind:'settingGroup',groupId:'dongleLed',values:{enabled:0}});assert.equal(result.telemetry.dongleLed,0);assert.deepEqual(d.mouseLed,[0,3]);}
    else{const count=d.sends.length;await assert.rejects(s.setSettingGroup('dongleLed',{enabled:0},{confirm:true}));assert.equal(d.sends.length,count);}
  }finally{await s.disconnect();}
});

test('Pulsar lighting unsupported or unknown values hide only their own controls',async()=>{
  for(const mode of['unsupported','invalid-mouse','invalid-dongle']){
    const d=new Receiver();if(mode==='invalid-mouse'){d.mouseLed=[2,0];d.dongleLed=1;}if(mode==='invalid-dongle'){d.mouseLed=[1,4];d.dongleLed=2;}
    const s=sessionFor(d);try{
      const state=await s.connect();assert.equal(state.settingGroups.some(row=>row.id==='mouseLed'),mode==='invalid-dongle');assert.equal(state.settingGroups.some(row=>row.id==='dongleLed'),mode==='invalid-mouse');
      const before={mouse:structuredClone(d.mouseLed),dongle:d.dongleLed},count=d.sends.length;
      const id=mode==='invalid-dongle'?'dongleLed':'mouseLed';await assert.rejects(s.setSettingGroup(id,id==='mouseLed'?{enabled:1,brightness:4}:{enabled:1},{confirm:true}));assert.equal(d.sends.length,count);
      await s.setDpi(1800,{confirm:true});assert.deepEqual(d.mouseLed,before.mouse);assert.equal(d.dongleLed,before.dongle);
    }finally{await s.disconnect();}
  }
});

test('Pulsar lighting invalid groups, consent and ranges reject before I/O without closing the session',async()=>{
  const d=new Receiver();d.mouseLed=[1,7];d.dongleLed=1;const s=sessionFor(d);try{
    await s.connect();const sent=d.sends.length;
    for(const values of[null,[],{}, {enabled:1},{enabled:true,brightness:3},{enabled:1,brightness:0},{enabled:1,brightness:11},{enabled:1,brightness:2.5},{enabled:1,brightness:3,extra:0}])await assert.rejects(s.setSettingGroup('mouseLed',values,{confirm:true}));
    for(const values of[{}, {enabled:2},{enabled:false},{enabled:0,extra:1}])await assert.rejects(s.setSettingGroup('dongleLed',values,{confirm:true}));
    await assert.rejects(s.setSettingGroup('mouseLed',{enabled:1,brightness:5}));assert.equal(d.sends.length,sent);assert.equal(d.opened,true);
  }finally{await s.disconnect();}
});

for(const fault of['stale','ignored','other-light','profile','cancel'])test(`Pulsar lighting ${fault} never publishes success`,async()=>{
  const d=new Receiver();d.mouseLed=[1,7];d.dongleLed=1;const s=sessionFor(d);try{
    await s.connect();let published=0;s.addEventListener('statechange',()=>published++);
    if(fault==='stale')d.mouseLed=[1,6];if(fault==='ignored')d.ignoreWrite=true;
    d.onSend=frame=>{if(frame[1]!==31||frame[2]!==2)return;if(fault==='other-light')d.dongleLed=0;if(fault==='profile')d.profile=2;if(fault==='cancel')s.cancel();};
    await assert.rejects(s.setSettingGroup('mouseLed',{enabled:0,brightness:4},{confirm:true}));assert.equal(published,0);assert.equal(d.opened,false);assert.equal(d.sends.filter(frame=>frame[2]===2).length,fault==='stale'?0:1);
  }finally{await s.disconnect();}
});

test('Pulsar lighting queued mixed edits bind to the displayed full snapshot',async()=>{
  const d=new Receiver();d.mouseLed=[1,7];d.dongleLed=1;const s=sessionFor(d);try{
    await s.connect();const results=await Promise.allSettled([s.setSettingGroup('mouseLed',{enabled:0,brightness:5},{confirm:true}),s.setDpi(2400,{confirm:true})]);
    assert.equal(results[0].status,'fulfilled');assert.equal(results[1].status,'rejected');assert.equal(d.sends.filter(frame=>frame[2]===2).length,1);
  }finally{await s.disconnect();}
});

test('Pulsar lighting a hanging optional GET remains terminal and cannot overlap another request',async()=>{
  const d=new Receiver(),s=sessionFor(d,{timeoutMs:25});d.onRead=query=>query[1]===31?new Promise(()=>{}):d.response(query);
  try{await assert.rejects(s.connect(),/timed out/);assert.equal(d.sends.at(-1)[1],31);assert.equal(d.opened,false);assert.equal(d.sends.some(frame=>frame[2]===2),false);}finally{await s.disconnect();}
});

test('Pulsar lighting groups render in the unified lighting section with native bounds and busy locking',async()=>{
  const d=new Receiver();d.mouseLed=[1,7];d.dongleLed=1;const s=sessionFor(d);try{
    const state=await s.connect(),count=d.sends.length,neverWrite=()=>assert.fail('Render must not write');
    const render=extra=>visibleMarkup(renderToStaticMarkup(React.createElement(HardwareControls,{state,connected:true,initialTab:'lighting',onApply:neverWrite,onApplyCommand:neverWrite,...extra})));
    const html=render({});assert.match(html,/鼠标灯光/);assert.match(html,/接收器指示灯/);assert.match(html,/aria-label="灯光亮度"[^>]*min="1" max="10" step="1"[^>]*value="7"/);
    const busy=render({busy:true});const fields=(busy.match(/<input\b[^>]*>/g)||[]).filter(tag=>/aria-label="(?:鼠标灯光开关|接收器指示灯开关|灯光亮度)"/.test(tag));assert.equal(fields.length,3);assert.ok(fields.every(tag=>tag.includes('disabled=""')));assert.equal(d.sends.length,count);
  }finally{await s.disconnect();}
});

test('the minimum transfer timeout permits the default Pulsar command interval', async () => {
  const device = new Receiver();
  const session = createPulsarVSession(device, { confirmRead: true, timeoutMs: 20 });
  const state = await session.connect();
  assert.equal(state.hardwareVerified, false);
  assert.ok(device.sends.length > 1);
  assert.equal(device.reads, device.sends.length);
  await session.disconnect();
});

test('cancel and unplug interrupt the Pulsar interval before another command is sent', async () => {
  for (const action of ['cancel', 'unplug']) {
    const device = new Receiver();
    const hidApi = new EventTarget();
    const session = createPulsarVSession(device, { confirmRead: true, hidApi });
    const pending = session.connect();
    while (!device.reads) await tick();
    assert.equal(device.sends.length, 1);
    if (action === 'cancel') {
      session.cancel();
    } else {
      hidApi.dispatchEvent(Object.assign(new Event('disconnect'), { device }));
    }
    await assert.rejects(pending, /cancelled|disconnected/);
    await session.disconnect();
    assert.equal(device.sends.length, 1);
    assert.equal(device.reads, 1);
  }
});

test('Pulsar codec implements only documented read frames', () => {
  const dpi = codec.encodePulsarVRead({ operation: 'dpi-value', stage: 2 });
  assert.equal(dpi.length, 63);
  assert.deepEqual([...dpi.slice(0, 6)], [0xa5, 4, 1, 6, 2, 0]);
  assert.ok(dpi.slice(6).every(byte => byte === 0));
  assert.deepEqual([...codec.encodePulsarVRead({ operation: 'mouse-pid' }).slice(0, 5)], [0xa5, 10, 1, 2, 0]);
  for (const query of [
    { operation: 'pair' },
    { operation: 'reset' },
    { operation: 'write' },
    { operation: 'dpi-value', stage: 0 },
    { operation: 'dpi-value', stage: 7 },
    { operation: 'firmware', stage: 1 },
  ]) assert.throws(() => codec.encodePulsarVRead(query));
});

test('Pulsar replies accept only exact report layouts and honor DataView offsets', () => {
  const query = { operation: 'mouse-pid' };
  const request = codec.encodePulsarVRead(query);
  for (const prefixed of [false, true]) {
    const frame = reply(request, [4, 150], 0, prefixed);
    const backing = new Uint8Array(100);
    backing.set(new Uint8Array(frame.buffer), 7);
    const parsed = codec.decodePulsarVReply(new DataView(backing.buffer, 7, frame.byteLength), query);
    backing.fill(0);
    assert.deepEqual([...parsed.payload], [4, 150]);
  }
  for (const length of [0, 62, 65]) {
    assert.throws(() => codec.decodePulsarVReply(new DataView(new ArrayBuffer(length)), query));
  }
  for (const [offset, value] of [[0, 0], [1, 11], [2, 255], [3, 1], [3, 60]]) {
    const frame = reply(request, [4, 150]);
    frame.setUint8(offset, value);
    assert.throws(() => codec.decodePulsarVReply(frame, query));
  }
  const wrongReport = reply(request, [4, 150], 0, true);
  wrongReport.setUint8(0, 8);
  assert.throws(() => codec.decodePulsarVReply(wrongReport, query));
});

test('Pulsar value decoding preserves little endian XY, battery units and unavailable state', () => {
  assert.deepEqual(codec.decodePulsarVDpi(Uint8Array.from([2, 0, 64, 6, 32, 3]), 2), { x: 1600, y: 800, bound: false });
  assert.deepEqual(codec.decodePulsarVDpi(Uint8Array.from([2, 1, 64, 6, 32, 3]), 2), { x: 1600, y: 800, bound: true });
  assert.equal(codec.decodePulsarVBattery(Uint8Array.from([17])), 85);
  assert.equal(codec.decodePulsarVBattery(Uint8Array.from([255])), null);
  assert.equal(codec.decodePulsarVFirmware(Uint8Array.from([0x12, 0x02])), '0212');
  assert.equal(codec.decodePulsarVPid(Uint8Array.from([4, 150])), 0x9604);
  assert.equal(codec.decodePulsarVPolling(Uint8Array.from([4])), 4000);
  for (const call of [
    () => codec.decodePulsarVDpi(Uint8Array.from([1, 0, 64, 6, 32, 3]), 2),
    () => codec.decodePulsarVDpi(Uint8Array.from([2, 2, 64, 6, 32, 3]), 2),
    () => codec.decodePulsarVBattery(Uint8Array.from([21])),
    () => codec.decodePulsarVPolling(Uint8Array.from([6])),
    () => codec.decodePulsarVProfile(Uint8Array.from([0])),
    () => codec.decodePulsarVProfile(Uint8Array.from([5])),
    () => codec.decodePulsarVSelection(Uint8Array.from([2, 3])),
    () => codec.decodePulsarVBoolean(Uint8Array.from([2])),
    () => codec.decodePulsarVFirmware(Uint8Array.from([0, 0])),
  ]) assert.throws(call);
});

test('only eS Xlite identities and one precise vendor feature collection match', () => {
  for (const productId of [0x9604, 0x5602]) {
    const device = new Receiver();
    device.productId = productId;
    assert.equal(matchPulsarVAdapter(device).expectedMousePid, 0x9604);
  }
  for (const mutate of [
    device => { device.vendorId = 0x3057; },
    device => { device.productId = 0x9502; },
    device => { device.productId = 0x9503; },
    device => { device.productId = 0x9605; },
    device => { device.collections[0].usagePage = 0xff00; },
    device => { device.collections[0].usage = 2; },
    device => { device.collections[0].featureReports[0].reportId = 8; },
    device => { device.collections[0].featureReports[0].items[0].reportCount = 64; },
    device => { device.collections.push(channel()); },
    device => { device.collections[0].featureReports = []; },
    device => { device.collections = [{ ...channel(), usagePage: 1, usage: 2, featureReports: [], children: [channel()] }]; },
  ]) {
    const device = new Receiver();
    mutate(device);
    assert.equal(matchPulsarVAdapter(device), null);
    assert.throws(() => sessionFor(device));
    assert.equal(device.opens, 0);
  }
});

test('explicit experimental-read confirmation is required before opening', async () => {
  const device = new Receiver();
  const session = createPulsarVSession(device);
  await assert.rejects(session.connect(), /confirmation/);
  assert.equal(device.opens, 0);
  assert.equal(device.sends.length, 0);
  await session.disconnect();
});

test('Pulsar readback exposes only returned telemetry and rechecks identity and selection', async () => {
  const device = new Receiver();
  const session = sessionFor(device);
  const state = await session.connect();
  assert.deepEqual(device.sends.slice(0, 2).map(frame => frame[1]), [10, 15]);
  assert.deepEqual(device.sends.slice(-8).map(frame => frame[1]), [4,4,7,20,2,10,15,1]);
  assert.equal(state.telemetry.dpiX, 1600);
  assert.equal(state.telemetry.dpiY, 800);
  assert.equal(state.telemetry.batteryPercent, 85);
  assert.equal(state.telemetry.pollingRateHz, 4000);
  assert.equal(state.identityVerified, false);
  assert.equal(state.hardwareVerified, false);
  assert.equal(state.writeMode, 'experimental-device');
  assert.deepEqual(state.dpi,{current:1600,min:50,max:42000,step:1,axes:'x',stageAxes:{1:'xy',2:'x'},editableStages:[1,2]});
  assert.deepEqual(state.activeDpiStage,{current:2,options:[1,2]});
  state.telemetry.dpiStages[0].x = 9999;
  assert.equal((await session.read()).telemetry.dpiStages[0].x, 400);
  await session.disconnect();
  assert.equal(device.opened, false);
});

test('battery not ready stays null and wired mouse need not have a wireless link', async () => {
  const device = new Receiver();
  device.productId = 0x9604;
  device.wireless = 0;
  device.battery = 255;
  const session = sessionFor(device);
  const state = await session.connect();
  assert.equal(state.connection, 'wired');
  assert.equal(state.telemetry.wirelessConnected, false);
  assert.equal(state.telemetry.batteryPercent, null);
  await session.disconnect();
});

test('unpaired receivers and wrong attached mouse identities stop before settings queries', async () => {
  for (const field of ['wireless', 'mousePid']) {
    const device = new Receiver();
    device[field] = 0;
    const session = sessionFor(device);
    await assert.rejects(session.connect());
    assert.ok(device.sends.length <= 2);
    await assert.rejects(session.read());
    await session.disconnect();
  }
});

test('profile, stage and identity changes abort mixed snapshots', async () => {
  for (const field of ['profile', 'activeStage', 'mousePid', 'wireless']) {
    const device = new Receiver();
    device.onRead = query => {
      if (device.reads === 10) device[field] = field === 'wireless' ? 0 : 1;
      return device.response(query);
    };
    if (field === 'profile') device.profile = 2;
    const session = sessionFor(device);
    let published = 0;
    session.addEventListener('statechange', () => published++);
    await assert.rejects(session.connect());
    assert.equal(published, 0);
    await session.disconnect();
  }
});

test('DPI and polling writes require an initial snapshot without any HID IO', async () => {
  const device = new Receiver();
  const session = sessionFor(device);
  await assert.rejects(session.setDpi(800, { confirm: true }), /before writing/);
  await assert.rejects(session.setPollingRate(1000, { confirm: true }), /before writing/);
  assert.equal(device.opens, 0);
  assert.equal(device.sends.length, 0);
  assert.equal(session.pair, undefined);
  await session.disconnect();
});

test('pending responses poll without resending and have a finite retry budget', async () => {
  const device = new Receiver();
  device.onRead = query => {
    if (device.reads === 1) return reply(query, [], 3);
    if (device.reads === 2) {
      const waiting = reply(query, []);
      waiting.setUint8(1, 255);
      return waiting;
    }
    return device.response(query);
  };
  const session = sessionFor(device);
  await session.connect();
  assert.equal(device.reads, device.sends.length + 2);
  await session.disconnect();
  const pendingDevice = new Receiver();
  pendingDevice.onRead = query => reply(query, [], 3);
  const pendingSession = sessionFor(pendingDevice);
  await assert.rejects(pendingSession.connect(), /stayed pending/);
  assert.equal(pendingDevice.sends.length, 1);
  assert.equal(pendingDevice.reads, 8);
  await pendingSession.disconnect();
});

test('failed feature send stops without legacy output-report fallbacks', async () => {
  const device = new Receiver();
  device.onSend = () => Promise.reject(new Error('feature rejected'));
  device.sendReport = () => assert.fail('Legacy report must never be sent');
  const session = sessionFor(device);
  await assert.rejects(session.connect(), /feature rejected/);
  assert.equal(device.reads, 0);
  assert.equal(device.sends.length, 1);
  await session.disconnect();
});

test('concurrent reads are serialized as complete snapshots', async () => {
  const device = new Receiver();
  const session = sessionFor(device);
  const first = await session.connect();
  const snapshotLength = device.sends.length;
  const results = await Promise.all([session.read(), session.read()]);
  assert.deepEqual(results, [first, first]);
  assert.equal(device.sends.length, snapshotLength * 3);
  assert.deepEqual(device.sends.slice(snapshotLength, snapshotLength + 2).map(frame => frame[1]), [10, 15]);
  await session.disconnect();
});

test('unplugging rejects pending IO, emits an Error and publishes no stale state', async () => {
  const device = new Receiver();
  const hidApi = new EventTarget();
  let resolveReply;
  device.onRead = () => new Promise(resolve => { resolveReply = resolve; });
  const session = sessionFor(device, { hidApi });
  const errors = [];
  let published = 0;
  session.addEventListener('disconnect', event => errors.push(event.detail));
  session.addEventListener('statechange', () => published++);
  const result = assert.rejects(session.connect(), /disconnected/);
  await tick();
  const event = new Event('disconnect');
  event.device = device;
  hidApi.dispatchEvent(event);
  await result;
  resolveReply(device.response(device.sends[0]));
  await tick();
  assert.equal(published, 0);
  assert.equal(device.sends.length, 1);
  assert.ok(errors[0] instanceof Error);
  await session.disconnect();
});

test('unresponsive receive times out and cannot continue on that session', async () => {
  const device = new Receiver();
  device.onRead = () => new Promise(() => {});
  const session = sessionFor(device, { timeoutMs: 25 });
  await assert.rejects(session.connect(), /timed out/);
  await assert.rejects(session.read(), /timed out/);
  assert.equal(device.sends.length, 1);
  await session.disconnect();
});

test('cancelling delayed opening closes it later and rejects queued reads', async () => {
  const device = new Receiver();
  let finishOpen;
  device.open = () => new Promise(resolve => {
    finishOpen = () => { device.opened = true; resolve(); };
  });
  const session = sessionFor(device);
  const connect = assert.rejects(session.connect(), /cancelled/);
  const read = assert.rejects(session.read(), /cancelled/);
  await tick();
  session.cancel();
  await Promise.all([connect, read]);
  await assert.rejects(session.disconnect(),/close timed out/);
  finishOpen();
  await tick();
  assert.equal(device.opened, false);
  assert.equal(device.closes, 1);
  assert.equal(device.sends.length, 0);
});

test('a rejected second owner cannot close the first session device', async () => {
  const device = new Receiver();
  const first = sessionFor(device);
  await first.connect();
  const second = sessionFor(device);
  await assert.rejects(second.connect(), /already open/);
  await second.disconnect();
  assert.equal(device.opened, true);
  assert.equal(device.closes, 0);
  await first.read();
  await first.disconnect();
  assert.equal(device.closes, 1);
});

test('descriptor changes and external closes are checked again before refresh', async () => {
  for (const mutate of [
    device => { device.collections[0].usage = 2; },
    device => { device.opened = false; },
  ]) {
    const device = new Receiver();
    const session = sessionFor(device);
    await session.connect();
    const sends = device.sends.length;
    mutate(device);
    await assert.rejects(session.read());
    assert.equal(device.sends.length, sends);
    await session.disconnect();
  }
});


test('Pulsar writes follow source frame vectors and independently GET all changed values',async()=>{
  assert.deepEqual([...codec.encodePulsarVDpiWrite(2,1701,800,false).slice(0,10)],[0xa5,4,2,6,2,0,165,6,32,3]);
  assert.deepEqual([...codec.encodePulsarVSelectionWrite(2,2).slice(0,6)],[0xa5,2,2,2,2,2]);
  assert.deepEqual([...codec.encodePulsarVPollingWrite(500).slice(0,5)],[0xa5,7,2,1,1]);
  const device=new Receiver(),session=sessionFor(device);try{
    await session.connect();
    const changed=await session.setDpi(1701,{confirm:true});
    assert.equal(changed.dpi.current,1701);assert.equal(changed.dpi.axes,'x');assert.equal(changed.telemetry.dpiY,800);assert.equal(changed.telemetry.dpiStages[1].bound,false);
    assert.deepEqual(changed.telemetry.dpiStages[0],{x:400,y:400,bound:true});
    assert.equal((await session.setPollingRate(500,{confirm:true})).pollingRate.current,500);
    assert.deepEqual(device.sends.filter(q=>q[2]===2).map(q=>q[1]),[4,2,7]);
    assert.ok(device.sends.slice(device.sends.findIndex(q=>q[2]===2)+1).some(q=>q[2]===1&&q[1]===4));
    await session.setDpi(1701,{confirm:true});await session.setPollingRate(500,{confirm:true});assert.equal(device.sends.filter(q=>q[2]===2).length,3);
  }finally{await session.disconnect();}
});

test('Pulsar battery-only no-op publishes the fresh state without a SET',async()=>{
  const device=new Receiver(),session=sessionFor(device);try{
    const published=[];session.addEventListener('statechange',event=>published.push(event.detail));
    await session.connect();device.battery=18;
    const state=await session.setDpi(1600,{confirm:true});
    assert.equal(state.telemetry.batteryPercent,90);assert.deepEqual(published.at(-1),state);
    assert.equal(published.length,2);assert.equal(device.sends.filter(q=>q[2]===2).length,0);
  }finally{await session.disconnect();}
});

test('Pulsar bound DPI writes update both axes; independent stages remain untouched',async()=>{
  const device=new Receiver();device.activeStage=1;const session=sessionFor(device);try{
    await session.connect();const state=await session.setDpi(51,{confirm:true});assert.equal(state.dpi.axes,'xy');assert.equal(state.telemetry.dpiX,51);assert.equal(state.telemetry.dpiY,51);
    assert.deepEqual(device.stages[1],[2,0,64,6,32,3]);
  }finally{await session.disconnect();}
});

for(const kind of ['current','stored'])test(`Pulsar ${kind} bound DPI edit with unchanged X still aligns Y`,async()=>{
  const device=new Receiver();
  device.stages[0]=[1,1,144,1,32,3]; // Bound stage: X=400, Y=800.
  if(kind==='current')device.activeStage=1;
  const session=sessionFor(device);
  try{
    await session.connect();
    const state=kind==='current'?await session.setDpi(400,{confirm:true}):await session.setDpiStage(1,400,{confirm:true});
    assert.deepEqual(state.telemetry.dpiStages,[{x:400,y:400,bound:true},{x:1600,y:800,bound:false}]);
    assert.equal(state.telemetry.activeStage,kind==='current'?1:2);
    const writes=device.sends.filter(query=>query[2]===2);
    assert.deepEqual(writes.map(query=>query[1]),[4,2]);
    assert.deepEqual(writes[0].slice(4,10),[1,1,144,1,144,1]);
    assert.deepEqual(writes[1].slice(4,6),[2,kind==='current'?1:2]);
  }finally{await session.disconnect();}
});

test('Pulsar stored-stage edits and active-stage switches preserve bindings and the other stages',async()=>{
  const device=new Receiver(),session=sessionFor(device);try{
    const initial=await session.connect();assert.deepEqual(initial.dpi.editableStages,[1,2]);assert.deepEqual(initial.activeDpiStage,{current:2,options:[1,2]});
    const edited=await session.setDpiStage(1,1200,{confirm:true});
    assert.equal(edited.dpi.current,1600);assert.equal(edited.dpi.axes,'x');assert.equal(edited.activeDpiStage.current,2);
    assert.deepEqual(edited.telemetry.dpiStages,[{x:1200,y:1200,bound:true},{x:1600,y:800,bound:false}]);
    const independent=await session.setDpiStage(2,1701,{confirm:true});
    assert.equal(independent.dpi.current,1701);assert.equal(independent.telemetry.dpiY,800);
    assert.deepEqual(independent.telemetry.dpiStages[1],{x:1701,y:800,bound:false});
    const active=await session.setActiveDpiStage(1,{confirm:true});
    assert.equal(active.dpi.current,1200);assert.equal(active.dpi.axes,'xy');assert.equal(active.activeDpiStage.current,1);
    assert.deepEqual(device.sends.filter(q=>q[2]===2).map(q=>q[1]),[4,2,4,2,2]);
  }finally{await session.disconnect();}
});

test('Pulsar ignored active-stage switches fail independent readback without retry',async()=>{
  const device=new Receiver(),session=sessionFor(device);try{
    await session.connect();device.ignoreWrite=true;
    await assert.rejects(session.setActiveDpiStage(1,{confirm:true}),/readback/);
    assert.deepEqual(device.sends.filter(q=>q[2]===2).map(q=>q[1]),[2]);await assert.rejects(session.read());
  }finally{await session.disconnect();}
});

test('Pulsar invalid values and missing consent reject before any I/O without closing the session',async()=>{
  const device=new Receiver(),session=sessionFor(device);try{
    await session.connect();const count=device.sends.length;
    for(const value of [0,49,42001,1.5,NaN,Infinity])await assert.rejects(session.setDpi(value,{confirm:true}));
    for(const stage of [undefined,NaN,0,3,1.5]){await assert.rejects(session.setDpiStage(stage,800,{confirm:true}));await assert.rejects(session.setActiveDpiStage(stage,{confirm:true}));}
    await assert.rejects(session.setDpiStage(1,49,{confirm:true}));await assert.rejects(session.setPollingRate(250,{confirm:true}));await assert.rejects(session.setDpi(800));
    assert.equal(device.sends.length,count);assert.equal(device.opened,true);await session.read();
  }finally{await session.disconnect();}
});

test('Pulsar stale settings stop before writing and unrelated drift or ignored writes fail verification',async()=>{
  for(const fault of ['stale','ignored','unrelated','wrong-reply','selection-race']){
    const device=new Receiver(),session=sessionFor(device);try{
      await session.connect();
      if(fault==='stale')device.rate=1;
      else if(fault==='ignored')device.ignoreWrite=true;
      else if(fault==='wrong-reply')device.onRead=q=>{const view=device.response(q);if(device.sends.some(q=>q[2]===2))view.setUint8(1,99);return view;};
      else device.onSend=q=>{if(q[2]===2){if(fault==='selection-race')device.activeStage=1;else device.stages[0][2]=145;}};
      await assert.rejects(session.setDpi(1800,{confirm:true}));
      const writes=device.sends.filter(q=>q[2]===2);assert.equal(writes.length,fault==='stale'?0:['selection-race','wrong-reply'].includes(fault)?1:2);
      await assert.rejects(session.read());
    }finally{await session.disconnect();}
  }
});

test('Pulsar queued writes retain the configuration displayed when each edit was requested',async()=>{
  for(const firstKind of ['dpi','rate']){
    const device=new Receiver(),session=sessionFor(device);try{
      const published=[];session.addEventListener('statechange',event=>published.push(event.detail));
      await session.connect();
      const dpi=()=>session.setDpi(1800,{confirm:true}),rate=()=>session.setPollingRate(500,{confirm:true});
      const results=await Promise.allSettled(firstKind==='dpi'?[dpi(),rate()]:[rate(),dpi()]);
      assert.equal(results[0].status,'fulfilled');assert.equal(results[1].status,'rejected');
      assert.match(results[1].reason.message,/since this edit was requested/);
      assert.deepEqual(device.sends.filter(q=>q[2]===2).map(q=>q[1]),firstKind==='dpi'?[4,2]:[7]);
      assert.equal(published.length,2);assert.equal(device.opened,false);await assert.rejects(session.read());
    }finally{await session.disconnect();}
  }
});

test('Pulsar a queued refresh invalidates edits only when configuration changes',async()=>{
  for(const changed of [true,false]){
    const device=new Receiver(),session=sessionFor(device);try{
      await session.connect();device.battery=18;
      if(changed)device.rate=1;
      const results=await Promise.allSettled([session.read(),session.setDpi(1800,{confirm:true})]);
      assert.equal(results[0].status,'fulfilled');
      assert.equal(results[1].status,changed?'rejected':'fulfilled');
      assert.equal(device.sends.filter(q=>q[2]===2).length,changed?0:2);
      if(!changed)assert.equal(results[1].value.telemetry.batteryPercent,90);
    }finally{await session.disconnect();}
  }
});

test('Pulsar cancellation during a SET stops the queued edit and followup commands',async()=>{
  const device=new Receiver(),session=sessionFor(device);try{
    await session.connect();device.onSend=q=>{if(q[2]===2)session.cancel();};
    const results=await Promise.allSettled([session.setDpi(1800,{confirm:true}),session.setPollingRate(500,{confirm:true})]);
    assert.ok(results.every(result=>result.status==='rejected'&&/cancelled/.test(result.reason.message)));
    assert.equal(device.sends.filter(q=>q[2]===2).length,1);assert.equal(device.sends.at(-1)[2],2);
  }finally{await session.disconnect();}
});

test('Pulsar advanced writes preserve sensor mode and all known configuration',async()=>{
  for(const [method,value,command] of [['setLiftOffDistance',1.2,9],['setMotionSync',true,8]]) {
    const d=new Receiver(),s=sessionFor(d);try {
      const before=await s.connect();const next=await s[method](value,{confirm:true});assert.equal(next[method==='setMotionSync'?'motionSync':'liftOffDistance'].current,value);
      assert.deepEqual(next.telemetry.dpiStages,before.telemetry.dpiStages);assert.equal(next.telemetry.activeProfile,before.telemetry.activeProfile);assert.equal(next.pollingRate.current,before.pollingRate.current);assert.equal(d.sensorSettings[0],1);
      const q=d.sends.filter(q=>q[2]===2);assert.equal(q.length,1);assert.deepEqual(q[0].slice(0,command===8?6:5),command===8?[165,8,2,2,1,1]:[165,9,2,1,7]);
      await s[method](value,{confirm:true});assert.equal(d.sends.filter(q=>q[2]===2).length,1);
    }finally{await s.disconnect();}
  }
});
test('Pulsar absent optional responses leave legacy DPI usable',async()=>{
  const d=new Receiver();d.onRead=q=>[8,9].includes(q[1])?reply(q,[],2):d.response(q);const s=sessionFor(d);
  try{const state=await s.connect();assert.equal(state.motionSync,undefined);assert.equal(state.liftOffDistance,undefined);const count=d.sends.length;await assert.rejects(s.setMotionSync(true,{confirm:true}));await assert.rejects(s.setLiftOffDistance(1,{confirm:true}));assert.equal(d.sends.length,count);assert.equal((await s.setDpi(1800,{confirm:true})).dpi.current,1800);}finally{await s.disconnect();}
});
test('Pulsar unknown raw controls remain hidden and preserved by DPI writes',async()=>{
  const d=new Receiver();d.sensorSettings=[2,7];d.lod=3;const s=sessionFor(d);try{const state=await s.connect();assert.equal(state.motionSync,undefined);assert.equal(state.liftOffDistance,undefined);await s.setDpi(1800,{confirm:true});assert.deepEqual(d.sensorSettings,[2,7]);assert.equal(d.lod,3);}finally{await s.disconnect();}
});
for(const failure of ['stale','queued','ignored','mode-drift','cancel','hung-send'])test(`Pulsar advanced ${failure} rejects without false success`,async()=>{
  const d=new Receiver(),s=sessionFor(d);try{
    await s.connect();let published=0;s.addEventListener('statechange',()=>published++);
    if(failure==='stale')d.lod=7;if(failure==='ignored')d.ignoreWrite=true;
    if(failure==='queued'){const results=await Promise.allSettled([s.setMotionSync(true,{confirm:true}),s.setLiftOffDistance(1.2,{confirm:true})]);assert.equal(results[0].status,'fulfilled');assert.equal(results[1].status,'rejected');assert.equal(d.sends.filter(q=>q[2]===2).length,1);return;}
    d.onSend=q=>{if(q[2]===2){if(failure==='mode-drift')d.sensorSettings[0]=0;if(failure==='cancel')s.cancel();if(failure==='hung-send')return new Promise(()=>{});}};
    await assert.rejects(s.setMotionSync(true,{confirm:true}));assert.equal(published,0);assert.equal(d.sends.filter(q=>q[2]===2).length,failure==='stale'?0:1);
  }finally{await s.disconnect();}
});
test('Pulsar close rejection retains ownership until explicit retry succeeds',async()=>{
  const d=new Receiver(),s=sessionFor(d);await s.connect();let closes=0;d.close=async()=>{if(++closes===1)throw new Error('OS close failed');d.opened=false;};
  await assert.rejects(s.disconnect(),/OS close failed/);assert.equal(d.opened,true);const other=sessionFor(d);await assert.rejects(other.connect(),/already open/);await other.disconnect();await s.disconnect();assert.equal(d.opened,false);assert.equal(closes,2);
});
test('hung optional Pulsar send never downgrades into overlapping legacy queries',async()=>{
  const d=new Receiver();d.onSend=q=>q[1]===8?new Promise(()=>{}):undefined;const s=sessionFor(d,{timeoutMs:20});let published=0;s.addEventListener('statechange',()=>published++);
  await assert.rejects(s.connect(),/timed out/);assert.equal(d.sends.at(-1)[1],8);assert.equal(published,0);await assert.rejects(s.read());await s.disconnect();
});

test('Pulsar angle frames match source command, signed byte and UI range',()=>{
  for(const [operation,command,length] of [['angle-snap',28,1],['angle-tune',24,2]]){
    const frame=codec.encodePulsarVRead({operation});assert.deepEqual([...frame.slice(0,4)],[165,command,1,length]);assert.ok(frame.slice(4).every(byte=>byte===0));
  }
  for(const [degrees,enabled,byte] of [[-30,1,226],[-1,1,255],[0,0,0],[1,1,1],[30,1,30]]){
    const frame=codec.encodePulsarVAngleTuneWrite(degrees);assert.deepEqual([...frame.slice(0,6)],[165,24,2,2,enabled,byte]);assert.ok(frame.slice(6).every(byte=>byte===0));
    assert.equal(codec.decodePulsarVAngleTune(Uint8Array.of(enabled,byte)),degrees);
  }
  for(const value of [-31,31,0.5,NaN,Infinity,'1'])assert.throws(()=>codec.encodePulsarVAngleTuneWrite(value));
  for(const raw of [[0,1],[1,0],[2,1],[1,31],[1,225],[0],[0,0,0]])assert.equal(codec.decodePulsarVAngleTune(Uint8Array.from(raw)),undefined);
  for(const enabled of [false,true])assert.deepEqual([...codec.encodePulsarVAngleSnapWrite(enabled).slice(0,6)],[165,28,2,1,Number(enabled),0]);
  assert.throws(()=>codec.encodePulsarVAngleSnapWrite(1));
});

test('Pulsar angle and sensor mode settings roundtrip across both endpoints preserving independent axes',async()=>{
  for(const pid of [0x5602,0x9604]){
    const d=new Receiver();d.productId=pid;const s=sessionFor(d);
    try{
      let state=await s.connect();const stages=structuredClone(state.telemetry.dpiStages);
      assert.equal(state.angleTuning.current,0);assert.equal(state.angleSnapping.current,false);assert.equal(state.settingGroups[0].fields[0].current,1);
      for(let degrees=-30;degrees<=30;degrees++){
        state=await s.setAngleTuning(degrees,{confirm:true});assert.equal(state.angleTuning.current,degrees);assert.deepEqual(d.angleTune,[Number(degrees!==0),degrees&255]);
        assert.deepEqual(state.telemetry.dpiStages,stages);assert.deepEqual(d.sensorSettings,[1,0]);
      }
      state=await s.setAngleSnapping(true,{confirm:true});assert.equal(state.angleSnapping.current,true);
      state=await s.setSettingGroup('sensorMode',{mode:0},{confirm:true});assert.deepEqual(d.sensorSettings,[0,0]);assert.equal(state.motionSync.current,false);
      state=await s.setMotionSync(true,{confirm:true});assert.deepEqual(d.sensorSettings,[0,1]);
      state=await s.setSettingGroup('sensorMode',{mode:1},{confirm:true});assert.deepEqual(d.sensorSettings,[1,1]);assert.equal(state.motionSync.current,true);
      const writes=d.sends.filter(q=>q[2]===2).length;
      await s.setAngleTuning(30,{confirm:true});await s.setAngleSnapping(true,{confirm:true});await s.setSettingGroup('sensorMode',{mode:1},{confirm:true});assert.equal(d.sends.filter(q=>q[2]===2).length,writes);
      assert.deepEqual(state.telemetry.dpiStages,stages);assert.equal(state.pollingRate.current,4000);assert.equal(state.telemetry.activeProfile,1);
    }finally{await s.disconnect();}
  }
});

test('Pulsar unavailable or noncanonical angle state is preserved by unrelated writes',async()=>{
  for(const [snap,tune] of [[2,[0,5]],[255,[1,0]],[2,[1,31]],[7,[1,225]],[9,[2,255]]]){
    const d=new Receiver();d.angleSnap=snap;d.angleTune=tune;const s=sessionFor(d);
    try{
      const state=await s.connect();assert.equal(state.angleSnapping,undefined);assert.equal(state.angleTuning,undefined);assert.deepEqual(state.telemetry.angleTuneRaw,tune);
      const count=d.sends.length;await assert.rejects(s.setAngleSnapping(true,{confirm:true}));await assert.rejects(s.setAngleTuning(0,{confirm:true}));assert.equal(d.sends.length,count);
      await s.setPollingRate(500,{confirm:true});assert.equal(d.angleSnap,snap);assert.deepEqual(d.angleTune,tune);
    }finally{await s.disconnect();}
  }
});

test('Pulsar angle optional commands reject completed bad replies without blocking existing settings',async()=>{
  const d=new Receiver();d.onRead=q=>[24,28].includes(q[1])?reply(q,[],255):d.response(q);const s=sessionFor(d);
  try{const state=await s.connect();assert.equal(state.angleSnapping,undefined);assert.equal(state.angleTuning,undefined);assert.equal(state.telemetry.angleTuneRaw,undefined);await s.setMotionSync(true,{confirm:true});assert.deepEqual(d.sensorSettings,[1,1]);}finally{await s.disconnect();}
});

test('Pulsar new setting validation performs zero I/O and keeps session reusable',async()=>{
  const d=new Receiver();const s=sessionFor(d);
  try{
    await s.connect();const count=d.sends.length;
    for(const value of [-31,31,0.5,NaN,'1'])await assert.rejects(s.setAngleTuning(value,{confirm:true}));
    for(const value of [0,1,null,'true'])await assert.rejects(s.setAngleSnapping(value,{confirm:true}));
    for(const [id,values] of [['other',{mode:0}],['sensorMode',{}],['sensorMode',{mode:2}],['sensorMode',{mode:0,extra:1}],['sensorMode',[0]],['sensorMode',null]])await assert.rejects(s.setSettingGroup(id,values,{confirm:true}));
    await assert.rejects(s.setAngleTuning(1));await assert.rejects(s.setAngleSnapping(true));await assert.rejects(s.setSettingGroup('sensorMode',{mode:0}));
    assert.equal(d.sends.length,count);await s.setAngleTuning(-1,{confirm:true});assert.deepEqual(d.angleTune,[1,255]);
  }finally{await s.disconnect();}
});

for(const control of ['angle-snap','angle-tune','sensor-mode'])for(const fault of ['stale','ignored','preserve-drift','queued','profile','identity'])test(`Pulsar ${control} ${fault} never publishes unverified settings`,async()=>{
  const d=new Receiver();const s=sessionFor(d);const apply=()=>control==='angle-snap'?s.setAngleSnapping(true,{confirm:true}):control==='angle-tune'?s.setAngleTuning(-30,{confirm:true}):s.setSettingGroup('sensorMode',{mode:0},{confirm:true});
  try{
    await s.connect();let published=0;s.addEventListener('statechange',()=>published++);
    if(fault==='stale')d.angleTune=[1,3];
    if(fault==='ignored')d.ignoreWrite=true;
    if(fault==='profile')d.profile=2;
    if(fault==='identity')d.mousePid=0x9999;
    if(fault==='preserve-drift')d.onSend=q=>{if(q[2]===2)d.stages[0][2]++;};
    if(fault==='queued'){
      const results=await Promise.allSettled([apply(),s.setLiftOffDistance(1.2,{confirm:true})]);assert.equal(results[0].status,'fulfilled');assert.equal(results[1].status,'rejected');assert.equal(published,1);assert.equal(d.sends.filter(q=>q[2]===2).length,1);return;
    }
    await assert.rejects(apply());assert.equal(published,0);assert.equal(d.sends.filter(q=>q[2]===2).length,['stale','profile','identity'].includes(fault)?0:1);
  }finally{await s.disconnect();}
});

test('Pulsar angle state must agree across repeated optional reads',async()=>{
  for(const command of [24,28]){
    const d=new Receiver();let reads=0;d.onRead=q=>q[1]===command&&++reads===2?reply(q,command===24?[1,1]:[1]):d.response(q);const s=sessionFor(d);
    try{await assert.rejects(s.connect(),/changed during the read/);}finally{await s.disconnect();}
  }
});

test('Pulsar DPI colors use exact command 3 read/write and stage/RGB bounds',()=>{
  for(const stage of [1,6]){
    const query=codec.encodePulsarVRead({operation:'dpi-color',stage});assert.deepEqual([...query.slice(0,8)],[165,3,1,4,stage,0,0,0]);
    const frame=codec.encodePulsarVDpiColorWrite(stage,0,127,255);assert.deepEqual([...frame.slice(0,8)],[165,3,2,4,stage,0,127,255]);assert.ok(frame.slice(8).every(v=>v===0));
  }
  for(const stage of [0,7,1.5,undefined])assert.throws(()=>codec.encodePulsarVRead({operation:'dpi-color',stage}));
  for(const values of [[0,0,0,0],[7,0,0,0],[1,-1,0,0],[1,256,0,0],[1,1.5,0,0],[1,0,NaN,0],[1,0,0,'1']])assert.throws(()=>codec.encodePulsarVDpiColorWrite(...values));
});

test('Pulsar DPI color editing preserves all six DPI records, other colors and selected stage',async()=>{
  for(const productId of [0x5602,0x9604]){
    const d=new Receiver();d.productId=productId;
    d.stages=Array.from({length:6},(_,i)=>[i+1,0,144,1,32,3]);d.colors=Array.from({length:6},(_,i)=>[i+1,20+i,50+i,80+i]);
    const s=sessionFor(d);
    try{
      const original=await s.connect();assert.equal(original.dpiColors.colors.length,6);
      for(const stage of [6,1,3]){
        const before=structuredClone(d.colors),color={r:stage===6?0:255,g:stage,b:255};before[stage-1]=[stage,color.r,color.g,color.b];
        const state=await s.setDpiColor(stage,color,{confirm:true});assert.deepEqual(d.colors,before);assert.deepEqual(state.dpiColors.colors[stage-1],color);
        assert.deepEqual(state.telemetry.dpiStages,original.telemetry.dpiStages);assert.equal(state.activeDpiStage.current,original.activeDpiStage.current);
        assert.equal(state.pollingRate.current,original.pollingRate.current);assert.deepEqual(state.angleTuning,original.angleTuning);assert.deepEqual(state.motionSync,original.motionSync);
        assert.deepEqual(d.sends.filter(q=>q[2]===2).at(-1).slice(0,8),[165,3,2,4,stage,color.r,color.g,color.b]);
      }
      const writes=d.sends.filter(q=>q[2]===2).length;await s.setDpiColor(3,{r:255,g:3,b:255},{confirm:true});assert.equal(d.sends.filter(q=>q[2]===2).length,writes);
      const colors=structuredClone(d.colors);await s.setDpi(2000,{confirm:true});await s.setAngleTuning(-1,{confirm:true});assert.deepEqual(d.colors,colors);
    }finally{await s.disconnect();}
  }
});

test('Pulsar incomplete color reads hide only colors and preserve every observed raw result',async()=>{
  for(const issue of ['unsupported','wrong-stage']){
    const d=new Receiver();d.onRead=q=>q[1]===3&&q[4]===2?reply(q,issue==='unsupported'?[]:[1,20,30,40],issue==='unsupported'?255:0):d.response(q);const s=sessionFor(d);
    try{
      const state=await s.connect();assert.equal(state.dpiColors,undefined);assert.ok(state.angleTuning);assert.ok(state.motionSync);assert.ok(state.settingGroups);
      const count=d.sends.length;await assert.rejects(s.setDpiColor(1,{r:0,g:0,b:0},{confirm:true}));assert.equal(d.sends.length,count);
      const before=structuredClone(d.colors);await s.setMotionSync(true,{confirm:true});assert.deepEqual(d.colors,before);
    }finally{await s.disconnect();}
  }
});

test('Pulsar color validation has zero I/O and captures invocation values',async()=>{
  const d=new Receiver();const s=sessionFor(d);
  try{
    await s.connect();const count=d.sends.length;
    for(const stage of [0,3,7,1.5,NaN,'1'])await assert.rejects(s.setDpiColor(stage,{r:0,g:0,b:0},{confirm:true}));
    for(const color of [null,[],{}, {r:0,g:0},{r:-1,g:0,b:0},{r:256,g:0,b:0},{r:0,g:0.5,b:0},{r:0,g:0,b:NaN},{r:0,g:0,b:0,extra:1},{r:0,g:0,b:'0'}])await assert.rejects(s.setDpiColor(1,color,{confirm:true}));
    await assert.rejects(s.setDpiColor(1,{r:0,g:0,b:0}));assert.equal(d.sends.length,count);
    const color={r:0,g:0,b:0};const write=s.setDpiColor(1,color,{confirm:true});color.r=255;assert.deepEqual((await write).dpiColors.colors[0],{r:0,g:0,b:0});
  }finally{await s.disconnect();}
});

for(const fault of ['stale','ignored','other-color','stage-drift','profile','identity','queued'])test(`Pulsar DPI color ${fault} cannot publish unverified settings`,async()=>{
  const d=new Receiver();const s=sessionFor(d);
  try{
    await s.connect();let published=0;s.addEventListener('statechange',()=>published++);
    if(fault==='stale')d.colors[1][1]++;
    if(fault==='ignored')d.ignoreWrite=true;
    if(fault==='profile')d.profile=2;
    if(fault==='identity')d.mousePid=0x9999;
    if(['other-color','stage-drift'].includes(fault))d.onSend=q=>{if(q[2]===2){if(fault==='other-color')d.colors[1][1]++;else d.stages[1][2]++;}};
    if(fault==='queued'){
      const results=await Promise.allSettled([s.setDpiColor(1,{r:0,g:0,b:0},{confirm:true}),s.setAngleTuning(-1,{confirm:true})]);assert.equal(results[0].status,'fulfilled');assert.equal(results[1].status,'rejected');assert.equal(published,1);assert.equal(d.sends.filter(q=>q[2]===2).length,1);return;
    }
    await assert.rejects(s.setDpiColor(1,{r:0,g:0,b:0},{confirm:true}));assert.equal(published,0);assert.equal(d.sends.filter(q=>q[2]===2).length,['stale','profile','identity'].includes(fault)?0:1);
  }finally{await s.disconnect();}
});

test('Pulsar repeated color reads reject drift and a hung optional query remains terminal',async()=>{
  for(const issue of ['drift','hung']){
    const d=new Receiver();const s=sessionFor(d);let queries=0;
    if(issue==='drift')d.onRead=q=>{if(q[1]===3&&q[4]===1&&++queries===2)d.colors[0][1]--;return d.response(q);};
    else d.onSend=q=>q[1]===3?new Promise(()=>{}):undefined;
    try{await assert.rejects(s.connect());assert.equal(d.sends.filter(q=>q[2]===2).length,0);if(issue==='hung')assert.equal(d.sends.at(-1)[1],3);}finally{await s.disconnect();}
  }
});


test('Pulsar late color reads cannot hide firmware, non-target DPI or polling drift at preflight or readback',async()=>{
  await Promise.all([0x5602,0x9604].flatMap(productId=>['preflight','readback'].flatMap(phase=>['firmware','dpi','rate'].flatMap(field=>['color','angle','sensor'].map(async control=>{
    const d=new Receiver();d.productId=productId;const s=sessionFor(d);
    try{
      await s.connect();let colorReads=0,armed=false,published=0;
      s.addEventListener('statechange',()=>published++);
      d.onRead=q=>{
        const response=d.response(q),writes=d.sends.filter(q=>q[2]===2).length;
        // Change device storage after returning the final optional color GET,
        // when the first firmware, DPI and polling samples are already stale.
        if(q[1]===3&&(phase==='preflight'?writes===0:writes===1)&&++colorReads===4){
          if(field==='firmware')d.firmware[1]=3;
          else if(field==='dpi')d.stages[1][2]++;
          else d.rate=3;
          armed=true;
        }
        return response;
      };
      const apply=control==='color'?()=>s.setDpiColor(1,{r:1,g:2,b:3},{confirm:true}):control==='angle'?()=>s.setAngleTuning(-1,{confirm:true}):()=>s.setSettingGroup('sensorMode',{mode:0},{confirm:true});
      await assert.rejects(apply(),/Pulsar (firmware|DPI values|polling rate) changed during the read/);
      assert.equal(armed,true);assert.equal(d.sends.filter(q=>q[2]===2).length,phase==='preflight'?0:1);assert.equal(published,0);assert.equal(d.opened,false);
    }finally{await s.disconnect();}
  })))));
});

for (const operation of ['connect', 'read', 'write', 'no-op']) test('publication cancellation '+operation+' preserves terminal lifecycle', async () => {
  const device = new Receiver(); let io = 0;
  for (const method of ['sendReport', 'sendFeatureReport', 'receiveFeatureReport']) if (typeof device[method] === 'function') {
    const original = device[method].bind(device); device[method] = (...args) => { io++; return original(...args); };
  }
  const current = sessionFor(device, {confirmRead: true, timeoutMs: 1000});
  try {
    const state = operation === 'connect' ? undefined : await current.connect();
    let published = 0, disconnected = 0, cancelIo;
    current.addEventListener('disconnect', () => disconnected++);
    current.addEventListener('statechange', () => { published++; cancelIo = io; current.cancel(); }, {once:true});
    const pending = operation === 'connect' ? current.connect() : operation === 'read' ? current.read() : current.setPollingRate(operation === 'no-op' ? state.pollingRate.current : state.pollingRate.options.find(value => value !== state.pollingRate.current), {confirm:true});
    const [result] = await Promise.allSettled([pending]);
    if (operation === 'no-op' && published === 0) {
      assert.equal(result.status, 'fulfilled'); assert.equal(disconnected, 0); return;
    }
    assert.equal(published, 1); assert.equal(result.status, 'rejected'); assert.match(result.reason.message, /cancel/i);
    assert.equal(disconnected, 1); assert.equal(io, cancelIo);
    await assert.rejects(current.read(), /cancel/i); assert.equal(io, cancelIo);
  } finally { await current.disconnect(); assert.equal(device.opened, false); }
});

for (const unchanged of [false, true]) test(`publication cancellation rejects Pulsar color ${unchanged ? 'no-op' : 'write'}`, async () => {
  const device = new Receiver(), current = sessionFor(device);
  try {
    const before = await current.connect(); let published = 0, stoppedAt;
    current.addEventListener('statechange', () => { published++; stoppedAt = device.sends.length; current.cancel(); }, {once:true});
    await assert.rejects(current.setDpiColor(1, unchanged ? {...before.dpiColors.colors[0]} : {r:1,g:2,b:3}, {confirm:true}), /cancel/i);
    assert.equal(published, 1); assert.equal(device.sends.length, stoppedAt);
    await assert.rejects(current.read(), /cancel/i); assert.equal(device.sends.length, stoppedAt);
  } finally { await current.disconnect(); assert.equal(device.opened, false); }
});

for (const unchanged of [false, true]) test(`publication cancellation rejects Pulsar lighting ${unchanged ? 'no-op' : 'write'}`, async () => {
  const device = new Receiver(); device.mouseLed = [1,7]; device.dongleLed = 1;
  const current = sessionFor(device);
  try {
    await current.connect(); let published = 0, stoppedAt;
    current.addEventListener('statechange', () => { published++; stoppedAt = device.sends.length; current.cancel(); }, {once:true});
    await assert.rejects(current.setSettingGroup('mouseLed', {enabled:unchanged ? 1 : 0,brightness:unchanged ? 7 : 3}, {confirm:true}), /cancel/i);
    assert.equal(published, 1); assert.equal(device.sends.length, stoppedAt);
    await assert.rejects(current.read(), /cancel/i); assert.equal(device.sends.length, stoppedAt);
  } finally { await current.disconnect(); assert.equal(device.opened, false); }
});
