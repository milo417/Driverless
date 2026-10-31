import assert from 'node:assert/strict';
import {after,test} from 'node:test';
import {createServer} from 'vite';

const vite=await createServer({configFile:false,cacheDir:'output/reviews/pro-library-handoff-20260911/config-change-pro/parallel-pro/keychron/vite-cache/regression',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'});
after(()=>vite.close());
const {createNapeSession,matchNapeAdapter}=await vite.ssrLoadModule('/lib/protocols/nape-session.ts');
const codec=await vite.ssrLoadModule('/lib/protocols/nape-codec.ts');
const report=()=>({reportId:0,items:[{reportSize:8,reportCount:32}]});
const channel=()=>({usagePage:0xff60,usage:0x61,inputReports:[report()],outputReports:[report()],featureReports:[],children:[]});

// Independently model the official wire commands. SET completes without an input
// ACK; GET reads device memory. Never construct replies from the session's output state.
class Device extends EventTarget {
  vendorId=0x3434;productId=0x0440;productName='Nape fixture';collections=[channel()];opened=false;
  sent=[];stages=[400,800,1600];active=1;usb=3;rf=2;usbMask=0x78;rfMask=0x7f;
  layerCount=2;layer=0;angle=0;layerAngles=[0,2];firmware='1.3.0';
  keymaps=[[211,212,209,210,0,0,0],[1,1,1,1,1,1,0]];encoders=[[217,218],[1,1]];gestures=[0,0,0,0];
  slots=[{vid:0x3434,pid:0x0440,status:1},{vid:0,pid:0,status:0},{vid:0,pid:0,status:0}];
  ack=false;layerAck=true;ignoreWrite=false;closeCount=0;onSend;afterWrite;replyTransform;
  constructor(receiver=false){super();if(receiver)this.productId=0xd026;}
  async open(){this.opened=true;}
  async close(){this.opened=false;this.closeCount++;}
  emit(bytes,reportId=0){
    const backing=new Uint8Array(bytes.length+10);backing.set(bytes,5);
    const event=new Event('inputreport');Object.assign(event,{device:this,reportId,data:new DataView(backing.buffer,5,bytes.length)});this.dispatchEvent(event);
  }
  async sendReport(id,data){
    assert.equal(id,0);const p=Uint8Array.from(data);assert.equal(p.length,32);this.sent.push(p);
    if(this.onSend?.(p)===false)return;
    const b=new Uint8Array(32);b[0]=p[0];b[1]=p[1];
    if(p[0]===0xa1)b.set(new TextEncoder().encode(this.firmware),1);
    else if(p[0]===0x11)b[1]=this.layerCount;
    else if(p[0]===0xa3)b[1]=this.layer;
    else if(p[0]===0x12){b.set(p.slice(1,4),1);this.keymaps[(p[1]<<8|p[2])/14].forEach((value,index)=>b.set([value>>8,value&255],4+index*2));}
    else if(p[0]===0x14){b.set(p.slice(1,4),1);const value=this.encoders[p[1]][p[3]];b[4]=value>>8;b[5]=value&255;}
    else if(p[0]===0xb2)this.slots.forEach((s,i)=>b.set([s.vid&255,s.vid>>8,s.pid&255,s.pid>>8,s.status],2+5*i));
    else if(p[0]===0xa7){switch(p[1]){
      case 0x20:b[2]=this.angle;break;
      case 0x38:b[2]=this.layerAngles[p[2]];break;
      case 0x3c:b[2]=this.stages.length;break;
      case 0x21:b[2]=this.active;break;
      case 0x24:b[2]=this.stages[p[2]]&255;b[3]=this.stages[p[2]]>>8;break;
      case 0x0d:b[5]=this.usbMask;b[6]=this.usb;b[10]=this.rfMask;b[11]=this.rf;break;
      case 0x2a:this.gestures.forEach((value,index)=>b.set([value&255,value>>8],2+index*2));break;
      case 0x34:if(!this.ignoreWrite){this.angle=p[2];this.layerAngles[0]=p[2];}this.afterWrite?.();if(!this.ack)return;break;
      case 0x39:if(!this.ignoreWrite){this.layerAngles[p[2]]=p[3];if(this.layer===p[2])this.angle=p[3];}this.afterWrite?.();if(!this.ack)return;break;
      case 0x2d:if(!this.ignoreWrite){this.layer=p[2];this.angle=this.layerAngles[p[2]];}this.afterWrite?.();if(!this.layerAck)return;break;
      case 0x22:if(!this.ignoreWrite)this.active=p[2];this.afterWrite?.();if(!this.ack)return;break;
      case 0x23:if(!this.ignoreWrite)this.stages[p[2]]=p[3]|p[4]<<8;this.afterWrite?.();if(!this.ack)return;break;
      case 0x0e:if(!this.ignoreWrite){this.usb=p[2];this.rf=p[3];}this.afterWrite?.();if(!this.ack)return;break;
      default:assert.fail(`Unexpected A7 subcommand ${p[1]}`);
    }}else assert.fail(`Unexpected command ${p[0]}`);
    this.emit(this.replyTransform?.(b,p)??b);
  }
}
const session=(device,options={})=>createNapeSession(device,{confirmRead:true,timeoutMs:40,...options});
const mutations=device=>device.sent.filter(p=>p[0]===0xa7&&[0x22,0x23,0x0e,0x2d,0x34,0x39].includes(p[1]));

test('Nape exact descriptor excludes M6, protected parents and ambiguous report 0 channels',()=>{
  for(const receiver of [false,true])assert.equal(matchNapeAdapter(new Device(receiver))?.connection,receiver?'receiver':'wired');
  for(const change of [d=>d.productId=0xd029,d=>d.productId='1088',d=>d.vendorId=0x1234,d=>d.collections[0].inputReports[0].items[0].reportCount=31,
    d=>d.collections.push(channel()),d=>d.collections[0].featureReports.push(report()),d=>d.collections=[{...channel(),usagePage:1,usage:2,children:d.collections}],
    d=>d.collections.push({...channel(),usagePage:0xff61}),d=>d.collections[0].children=[d.collections[0]]]){
    const d=new Device();change(d);assert.equal(matchNapeAdapter(d),null);
  }
});

test('Nape codec validates offset views, ranges, receiver uniqueness and transport masks',()=>{
  assert.deepEqual([...codec.encodeNapeDpiStageValue(2,1600).slice(0,5)],[0xa7,0x23,2,0x40,6]);
  assert.deepEqual([...codec.encodeNapeActiveDpiStage(2).slice(0,4)],[0xa7,0x22,2,0]);
  assert.deepEqual([...codec.encodeNapeLayer(2).slice(0,4)],[0xa7,0x2d,2,0]);
  for(const layer of [-1,8,1.5,NaN])assert.throws(()=>codec.encodeNapeLayer(layer));
  assert.deepEqual([...codec.encodeNapeOrientation(0,315).slice(0,4)],[0xa7,0x34,7,0]);
  assert.deepEqual([...codec.encodeNapeOrientation(2,135).slice(0,5)],[0xa7,0x39,2,3,0]);
  for(const args of [[-1,0],[8,0],[0,44],[0,360],[1,NaN]])assert.throws(()=>codec.encodeNapeOrientation(...args));
  for(const value of [0,399,425,4001,NaN,Infinity])assert.throws(()=>codec.encodeNapeDpiStageValue(0,value));
  assert.throws(()=>codec.decodeNapeReply(new DataView(new ArrayBuffer(31)),0xa1));
  const bytes=new Uint8Array(32);bytes[0]=0xb2;bytes.set([0x34,0x34,0x40,4,1],2);
  assert.equal(codec.decodeNapeReceiver(new DataView(bytes.buffer)).productId,0x0440);
  bytes.set([0x34,0x34,0x40,4,1],7);assert.throws(()=>codec.decodeNapeReceiver(new DataView(bytes.buffer)),/exactly one/);
});

test('Nape connect reads actual firmware, orientation, stages and rates without settings writes',async()=>{
  const unconfirmed=new Device();await assert.rejects(createNapeSession(unconfirmed).connect(),/confirmation/);assert.equal(unconfirmed.sent.length,0);
  const d=new Device();const s=session(d);const state=await s.connect();
  assert.equal(state.dpi.current,800);assert.deepEqual(state.dpi.editableStages,[1,2,3]);
  assert.deepEqual(state.activeDpiStage,{current:2,options:[1,2,3]});
  assert.deepEqual(state.telemetry.dpiStages,[{x:400,y:400},{x:800,y:800},{x:1600,y:1600}]);
  assert.equal(state.telemetry.firmware,'1.3.0');assert.equal(state.orientation.layers[1].degrees,90);assert.equal(state.hardwareVerified,false);
  assert.equal(state.settingGroups[0].id,'trackballOrientation');assert.equal(state.settingGroups[0].fields[0].current,0);
  assert.equal(state.settingGroups[1].id,'activeLayer');assert.deepEqual(state.settingGroups[1].fields[0].options,[1,2]);
  assert.equal(state.identityVerified,false);assert.equal(state.evidenceLevel,'source-reviewed-synthetic-tested');
  assert.deepEqual(state.pollingRate.options,[1000,500,250,125]);assert.equal(mutations(d).length,0);
  await assert.rejects(s.setDpi(1200),/confirmation/);await assert.rejects(s.setDpiStage(4,1200,{confirm:true}));
  state.telemetry.dpiStages[1].x=4000;
  await s.disconnect();
});
test('Nape switches the active layer with A7/2D and preserves every stored layer orientation',async()=>{
  for(const receiver of [false,true]){const d=new Device(receiver),s=session(d);const before=await s.connect();const orientations=structuredClone(before.orientation.layers);
    const state=await s.setSettingGroup('activeLayer',{layer:2},{confirm:true});assert.equal(d.layer,1);assert.equal(d.angle,2);
    assert.equal(state.settingGroups.find(group=>group.id==='activeLayer').fields[0].current,2);assert.equal(state.orientation.current,90);
    assert.deepEqual(state.orientation.layers,orientations);assert.deepEqual([...mutations(d).at(-1).slice(0,4)],[0xa7,0x2d,1,0]);
    assert.deepEqual(d.stages,[400,800,1600]);assert.equal(d.usb,3);assert.equal(d.rf,2);await s.disconnect();}
});
test('Nape layer switching rejects unknown layers, drift, wrong ACK and failed readback',async()=>{
  const invalid=new Device(),s=session(invalid);await s.connect();const before=invalid.sent.length;
  for(const [values,consent] of [[{layer:2},undefined],[{layer:0},{confirm:true}],[{layer:3},{confirm:true}],[{layer:1.5},{confirm:true}],[{layer:2,extra:1},{confirm:true}]])await assert.rejects(s.setSettingGroup('activeLayer',values,consent));
  assert.equal(invalid.sent.length,before);invalid.layerAngles[1]=3;await assert.rejects(s.setSettingGroup('activeLayer',{layer:2},{confirm:true}),/changed since display/);assert.equal(mutations(invalid).length,0);await s.disconnect();
  const unknown=new Device();unknown.layer=2;await assert.rejects(session(unknown).connect(),/exceeds/);assert.equal(mutations(unknown).length,0);
  for(const fault of ['wrong-ack','ignored','other-layer']){const d=new Device(),x=session(d,{timeoutMs:25});await x.connect();
    if(fault==='wrong-ack')d.replyTransform=(b,p)=>{if(p[0]===0xa7&&p[1]===0x2d)b[1]=0x2c;return b;};
    if(fault==='ignored')d.ignoreWrite=true;
    if(fault==='other-layer')d.afterWrite=()=>{d.layerAngles[0]=1;};
    await assert.rejects(x.setSettingGroup('activeLayer',{layer:2},{confirm:true}),/timed out|readback mismatch/);assert.equal(mutations(d).length,1);await x.disconnect();}
});
test('Nape orientation uses the official global setter for layer zero and preserves full readback',async()=>{
  for(const receiver of [false,true]){const d=new Device(receiver),s=session(d);await s.connect();
    const values={degrees:315};const changed=s.setSettingGroup('trackballOrientation',values,{confirm:true});values.degrees=45;const state=await changed;
    assert.equal(d.angle,7);assert.equal(d.layerAngles[0],7);assert.equal(state.orientation.current,315);assert.equal(state.orientation.layers[0].degrees,315);
    assert.equal(state.settingGroups[0].fields[0].current,315);assert.deepEqual([...mutations(d).at(-1).slice(0,4)],[0xa7,0x34,7,0]);
    assert.deepEqual(d.stages,[400,800,1600]);assert.equal(d.usb,3);assert.equal(d.rf,2);await s.disconnect();}
});
test('Nape orientation uses the official per-layer setter for active layers above zero',async()=>{
  const d=new Device();d.layer=1;d.angle=2;const s=session(d);const before=await s.connect();assert.equal(before.orientation.current,90);
  const state=await s.setSettingGroup('trackballOrientation',{degrees:225},{confirm:true});
  assert.equal(d.angle,5);assert.deepEqual(d.layerAngles,[0,5]);assert.equal(state.orientation.current,225);
  assert.deepEqual([...mutations(d).at(-1).slice(0,5)],[0xa7,0x39,1,5,0]);await s.disconnect();
});
test('Nape orientation rejects invalid groups and inconsistent current-layer orientation without SET',async()=>{
  const d=new Device(),s=session(d);await s.connect();const before=d.sent.length;
  for(const [id,values,consent] of [['trackballOrientation',{degrees:45},undefined],['unknown',{degrees:45},{confirm:true}],['trackballOrientation',{degrees:44},{confirm:true}],['trackballOrientation',{degrees:45,extra:0},{confirm:true}]])await assert.rejects(s.setSettingGroup(id,values,consent));
  assert.equal(d.sent.length,before);d.angle=1;await assert.rejects(s.setSettingGroup('trackballOrientation',{degrees:90},{confirm:true}),/does not match|changed since display/);
  assert.equal(mutations(d).length,0);await s.disconnect();
});
test('Nape source-backed active-stage command works on direct and receiver endpoints with full readback',async()=>{
  for(const receiver of [false,true]){const d=new Device(receiver),s=session(d);await s.connect();
    const selected=await s.setActiveDpiStage(3,{confirm:true});assert.equal(d.active,2);assert.equal(selected.activeDpiStage.current,3);assert.equal(selected.dpi.current,1600);
    assert.deepEqual(d.stages,[400,800,1600]);assert.deepEqual([...mutations(d).at(-1).slice(0,4)],[0xa7,0x22,2,0]);
    await s.disconnect();}
});
test('Nape active-stage validation and receiver identity changes prevent SET',async()=>{
  const direct=new Device(),ds=session(direct);await ds.connect();const count=direct.sent.length;
  await assert.rejects(ds.setActiveDpiStage(1),/confirmation/);for(const stage of [0,4,1.5,NaN])await assert.rejects(ds.setActiveDpiStage(stage,{confirm:true}));
  assert.equal(direct.sent.length,count);await ds.disconnect();
  const receiver=new Device(true),rs=session(receiver);await rs.connect();receiver.slots[0].status=0;
  await assert.rejects(rs.setActiveDpiStage(3,{confirm:true}),/changed since display|exactly one/);assert.equal(mutations(receiver).length,0);await rs.disconnect();
});

test('Nape DPI and polling write without a SET ACK and require fresh GET readback',async()=>{
  for(const receiver of [false,true]){
    const d=new Device(receiver);const s=session(d);await s.connect();
    const changed=await s.setDpiStage(1,1200,{confirm:true});
    assert.deepEqual(d.stages,[1200,800,1600]);assert.equal(changed.dpi.current,800);
    const write=d.sent.findIndex(p=>p[0]===0xa7&&p[1]===0x23);
    assert.ok(d.sent.slice(write+1).some(p=>p[0]===0xa7&&p[1]===0x24));
    const rate=await s.setPollingRate(500,{confirm:true});assert.equal(rate.pollingRate.current,500);
    assert.equal(d.usb,receiver?3:4);assert.equal(d.rf,receiver?4:2);
    assert.equal(mutations(d).length,2);await s.disconnect();
  }
});

test('Nape no-op emits no SET and normal awaited writes keep working',async()=>{
  const d=new Device();const s=session(d);await s.connect();await s.setDpi(800,{confirm:true});await s.setPollingRate(1000,{confirm:true});await s.setSettingGroup('activeLayer',{layer:1},{confirm:true});assert.equal(mutations(d).length,0);
  await s.setDpi(1200,{confirm:true});await s.setPollingRate(500,{confirm:true});await s.read();await s.setDpiStage(3,2000,{confirm:true});
  assert.equal(mutations(d).length,3);assert.deepEqual(d.stages,[400,1200,2000]);await s.disconnect();
});

test('Nape rejects a rate missing from the displayed transport table before I/O and keeps the session usable',async()=>{
  const d=new Device();const s=session(d);await s.connect();const before=d.sent.length;
  await assert.rejects(s.setPollingRate(8000,{confirm:true}),/transport table/);
  assert.equal(d.sent.length,before);assert.equal(d.opened,true);
  const result=await s.setPollingRate(500,{confirm:true});assert.equal(result.pollingRate.current,500);await s.disconnect();
});

test('Nape stale state and queued refresh cannot authorize writes from the old display',async()=>{
  for(const queuedRefresh of [false,true]){
    const d=new Device();const s=session(d);await s.connect();d.usb=4;
    const read=queuedRefresh?s.read():Promise.resolve();const write=s.setDpi(1200,{confirm:true});
    await read;await assert.rejects(write,/changed since display/);assert.equal(mutations(d).length,0);
    await s.read();await s.setDpi(1200,{confirm:true});assert.equal(mutations(d).length,1);await s.disconnect();
  }
});

test('Nape two queued edits keep their own displayed snapshot',async()=>{
  const d=new Device();const s=session(d);await s.connect();
  const results=await Promise.allSettled([s.setDpi(1200,{confirm:true}),s.setPollingRate(500,{confirm:true})]);
  assert.equal(results[0].status,'fulfilled');assert.equal(results[1].status,'rejected');assert.equal(mutations(d).length,1);assert.equal(d.usb,3);await s.disconnect();
});

test('Nape rejects ignored setters and unrelated state changes even if an ACK arrives',async()=>{
  for(const mode of ['ignored','orientation','inactive-rate']){
    const d=new Device();d.ack=true;const s=session(d);let states=0;s.addEventListener('statechange',()=>states++);await s.connect();
    if(mode==='ignored')d.ignoreWrite=true;
    else d.afterWrite=()=>{if(mode==='orientation')d.layerAngles[1]=3;else d.rf=3;};
    await assert.rejects(s.setDpi(1200,{confirm:true}),/readback mismatch/);assert.equal(states,1);assert.equal(d.opened,false);assert.equal(mutations(d).length,1);
  }
});

test('Nape receiver authenticates before configuration and rejects slot changes',async()=>{
  for(const mode of ['wrong','multiple','offline']){
    const d=new Device(true);if(mode==='wrong')d.slots[0].pid=0x0600;if(mode==='multiple')d.slots[1]={...d.slots[0]};if(mode==='offline')d.slots[0].status=0;
    await assert.rejects(session(d).connect(),/exactly one/);assert.deepEqual(d.sent.map(p=>p[0]),[0xb2]);
  }
  const d=new Device(true);const s=session(d);await s.connect();d.slots[1]={...d.slots[0]};d.slots[0].status=0;
  await assert.rejects(s.setDpi(1200,{confirm:true}),/changed since display/);assert.equal(mutations(d).length,0);await s.disconnect();
});

test('Nape malformed, wrong-command and silent replies fail without publishing defaults',async()=>{
  for(const mode of ['length','wrong','silent','pollmask']){
    const d=new Device();if(mode==='silent')d.onSend=()=>false;
    else d.replyTransform=(b,p)=>{if(mode==='length')return b.slice(1);if(mode==='wrong'){b[0]=0;return b;}if(p[0]===0xa7&&p[1]===0x0d)b[5]=0;return b;};
    let states=0;const s=session(d);s.addEventListener('statechange',()=>states++);await assert.rejects(s.connect());assert.equal(states,0);assert.equal(mutations(d).length,0);assert.equal(d.opened,false);
  }
});

test('Nape timeout, cancellation and unplug prevent queued writes',async()=>{
  for(const mode of ['timeout','cancel','unplug']){
    const d=new Device();const hid=new EventTarget();const s=session(d,{hidApi:hid});await s.connect();
    d.onSend=()=>{if(mode==='cancel')s.cancel();if(mode==='unplug'){const e=new Event('disconnect');Object.assign(e,{device:d});hid.dispatchEvent(e);}return false;};
    const results=await Promise.allSettled([s.setDpi(1200,{confirm:true}),s.setPollingRate(500,{confirm:true})]);
    assert.ok(results.every(r=>r.status==='rejected'));assert.equal(mutations(d).length,0);assert.equal(d.opened,false);
  }
});

test('Nape preserves ownership across a late open and never closes another session',async()=>{
  const d=new Device();const owner=session(d);await owner.connect();await assert.rejects(session(d).connect(),/already open/);assert.equal(d.opened,true);await owner.disconnect();
  const late=new Device();let finish;late.open=()=>new Promise(resolve=>{finish=()=>{late.opened=true;resolve();};});
  const s=session(late);await assert.rejects(s.connect(),/timed out/);await assert.rejects(session(late).connect(),/already open/);finish();
  await new Promise(resolve=>setTimeout(resolve,5));assert.equal(late.opened,false);assert.equal(late.sent.length,0);
});

for (const operation of ['connect', 'read', 'write', 'no-op']) test('publication cancellation '+operation+' preserves terminal lifecycle', async () => {
  const device = new Device(); let io = 0;
  for (const method of ['sendReport', 'sendFeatureReport', 'receiveFeatureReport']) if (typeof device[method] === 'function') {
    const original = device[method].bind(device); device[method] = (...args) => { io++; return original(...args); };
  }
  const current = session(device, {confirmRead: true, timeoutMs: 1000});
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
for (const operation of ['connect', 'read']) for (const fault of ['none', 'final-reply', 'state-observer']) test('Nape observed handle '+operation+' '+fault, async () => {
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

for (const changed of [true, false]) test('Nape observed handle subscriber '+(changed ? 'write' : 'no-op'), async () => {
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
