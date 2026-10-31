import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {readFile} from 'node:fs/promises';
const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,appType:'custom',cacheDir:'output/reviews/pro-library-handoff-20260911/config-change-pro/parallel-pro/keychron/vite-cache/m6-regression',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false}});
after(()=>vite.close());
const {matchKeychronAdapter,createKeychronSession}=await vite.ssrLoadModule('/lib/protocols/keychron-session.ts');
const codec=await vite.ssrLoadModule('/lib/protocols/keychron-codec.ts');
const legacyOfficial=JSON.parse(await readFile(new URL('./fixtures/keychron-m6-official-system.json',import.meta.url),'utf8'));
const official=JSON.parse(await readFile(new URL('./fixtures/keychron-m6-default-system.json',import.meta.url),'utf8'));
const report=(reportId,count)=>({reportId,items:[{reportSize:8,reportCount:count}]});
const collection=(out=20,ack=20)=>({usagePage:0xffc1,usage:1,children:[],featureReports:[],inputReports:[report(0xb4,63),report(0xb6,ack)],outputReports:[report(0xb3,63),report(0xb5,out)]});
const metadata=(mode=0,length=20)=>{const raw=new Uint8Array(length);raw.set([2,5,0,0x34,0x34,0x60,0xd0]);raw[9]=mode;return raw;};
const decodeStatus=view=>codec.decodeKeychronStatus(view,0,codec.decodeKeychronMetadata(new DataView(metadata().buffer),0));
const initial=()=>{
  const b=new Uint8Array(63);b[0]=6;b[1]=0;b[2]=0x10;b[3]=0x10;b[16]=5;b[42]=50;b[15]=0x55;b[18]=10;b[19]=75;b.set([0,1,2],43);b[49]=3;b[35]=0x96;b[52]=1;
  [400,800,1600,3200,5000].forEach((value,index)=>new DataView(b.buffer).setUint16(5+2*index,value,true));return b;
};
const receiverIdentity=()=>{const b=new Uint8Array(20);b.set([3,1,0x34,0x34,0x60,0xd0,1]);return b;};
class Mouse extends EventTarget {
  vendorId=0x3434;productId=0xd060;collections=[collection()];opened=false;sends=[];status=initial();receiver=receiverIdentity();opens=0;closes=0;
  async open(){this.opens++;if(this.onOpen)return this.onOpen();this.opened=true;}
  async close(){this.closes++;this.opened=false;}
  emit(id,bytes,device=this){this.dispatchEvent(Object.assign(new Event('inputreport'),{device,reportId:id,data:bytes instanceof DataView?bytes:new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)}));}
  async sendReport(id,data){const bytes=Uint8Array.from(data);this.sends.push({id,bytes});if(this.onSend)return this.onSend(id,bytes);this.respond(id,bytes);}
  respond(id,b){
    if(id===0xb3){assert.equal(b.length,63);if(b[0]===0x62){const reply=new Uint8Array(63);reply.set([0x62,b[1]]);this.emit(0xb4,reply);return;}if(b[0]===6){this.emit(0xb4,this.status.slice());return;}
      throw new Error('Unexpected legacy B3 system SET.');}
    assert.equal(id,0xb5);assert.equal(b.length,20);
    if(b[0]===2){this.emit(0xb6,metadata(b[1],this.collections[0].inputReports[1].items[0].reportCount));return;}
    if(b[0]===0x42){assert.equal(b[0],0x42);assert.ok([1,2].includes(b[1]));assert.ok([2,3,4,6,8].every(i=>[1,2].includes(b[i])));
      this.status[15]=(this.status[15]&0xa0)|b[1]|Number(b[2]===1)*4|Number(b[3]===1)*8|Number(b[4]===1)*16|((b[6]-1)<<6);
      this.status[52]=(this.status[52]&0xfe)|(b[8]-1);const ack=new Uint8Array(this.collections[0].inputReports[1].items[0].reportCount);ack[0]=0xe4;ack[2]=0x42;this.emit(0xb6,ack);return;}
    if(b[0]===3){this.emit(0xb6,this.receiver.slice());return;}
    if(b[0]===0x0a&&b[1]===2){const reply=new Uint8Array(this.collections[0].inputReports[1].items[0].reportCount);reply[0]=0x0a;reply[2]=this.status[18];this.emit(0xb6,reply);return;}
    if(b[0]===0x40){for(let i=2;i<=4;i++)this.status[i]=(this.status[i]&0xf0)|b[i-1];this.status.set(b.slice(4,14),5);}
    else if(b[0]===0x41){for(let i=2;i<=3;i++)this.status[i]=(b[i-1]<<4)|(this.status[i]&15);this.status.set(b.slice(3,9),43);this.status[49]=b[9];}
    else {assert.equal(b[0],0x0a);assert.equal(b[1],1);this.status[18]=b[2];}
    const ack=new Uint8Array(this.collections[0].inputReports[1].items[0].reportCount);ack[0]=b[0]===0x0a?0xe4:b[0];ack.fill(0x77,1);if(b[0]===0x0a)ack[2]=0x0a;this.emit(0xb6,ack);
  }
}
const session=(m,options={})=>createKeychronSession(m,{confirmRead:true,timeoutMs:80,...options});
const settings=m=>m.sends.filter(row=>row.id===0xb5 && [0x40,0x41].includes(row.bytes[0]));
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));

for(const [index,vector] of official.vectors.entries())test(`M6 system packet matches isolated default8k setter and rejects prior kc_lite vector ${index+1}`,()=>{
  const {lod,sensor,scrollDir,fps20k}=vector.input;
  const target=initial();target[15]=0xa0|lod|Number(sensor[0]===1)*4|Number(sensor[1]===1)*8|Number(sensor[2]===1)*16|(scrollDir<<6);target[52]=0x80|fps20k;
  for(const [operation,mask,value] of [['lift-off-distance',3,lod],['ripple-control',4,Number(sensor[0]===1)],['angle-snapping',8,Number(sensor[1]===1)],['motion-sync',16,Number(sensor[2]===1)]]){
    const raw=target.slice();raw[15]^=mask;
    const {packet,expected}=codec.encodeKeychronWrite(decodeStatus(new DataView(raw.buffer)),operation,value);
    assert.equal(vector.reportId,0xb5);assert.equal(Buffer.from(packet).toString('hex'),vector.hex);assert.notEqual(Buffer.from(packet).toString('hex'),legacyOfficial.vectors[index].hex);
    assert.deepEqual(expected.raw,target);
  }
});

test('M6 processing controls round-trip independently on wired and receiver endpoints',async()=>{
  for(const productId of [0xd060,0xd029]){
    const m=new Mouse();m.productId=productId;const s=session(m);await s.connect();const original=m.status.slice();
    for(const [method,key] of [['setMotionSync','motionSync'],['setAngleSnapping','angleSnapping']]){
      const baseline=(await s.read())[key].current;m.sends=[];
      const changed=await s[method](!baseline,{confirm:true});assert.equal(changed[key].current,!baseline);
      const writes=m.sends.filter(x=>x.bytes[0]===0x42);assert.equal(writes.length,1);
      assert.ok(m.sends.filter(x=>x.id===0xb3&&x.bytes[0]===6).length>=4);
      await s[method](baseline,{confirm:true});assert.deepEqual(m.status,original);
    }
    m.sends=[];const off=await s.setSettingGroup('keychron-ripple',{enabled:0},{confirm:true});assert.equal(off.settingGroups[0].fields[0].current,0);
    assert.equal(m.sends.filter(x=>x.bytes[0]===0x42).length,1);
    await s.setSettingGroup('keychron-ripple',{enabled:1},{confirm:true});assert.deepEqual(m.status,original);await s.disconnect();
  }
});

test('M6 processing validates input, consent and source-defined LOD before any I/O',async()=>{
  const m=new Mouse(),s=session(m);await s.connect();m.sends=[];
  for(const method of ['setMotionSync','setAngleSnapping']){
    await assert.rejects(s[method](true),/confirmation/);
    for(const value of [0,1,null,'true',{},undefined])await assert.rejects(s[method](value,{confirm:true}),/boolean/);
  }
  for(const [id,values] of [['bad',{enabled:1}],['keychron-ripple',{}],['keychron-ripple',{enabled:true}],['keychron-ripple',{enabled:2}],['keychron-ripple',{enabled:1,extra:0}],['keychron-ripple',[]]])await assert.rejects(s.setSettingGroup(id,values,{confirm:true}));
  assert.equal(m.sends.length,0);await s.disconnect();
  for(const lod of [0,3]){
    const unknown=new Mouse();unknown.status[15]=(unknown.status[15]&0xfc)|lod;const x=session(unknown);const state=await x.connect();unknown.sends=[];
    assert.equal(state.motionSync,undefined);assert.equal(state.angleSnapping,undefined);assert.equal(state.settingGroups,undefined);
    await assert.rejects(x.setMotionSync(false,{confirm:true}),/unavailable/);assert.equal(unknown.sends.length,0);
    assert.equal((await x.setDpi(1200,{confirm:true})).dpi.current,1200);await x.disconnect();
  }
});

test('M6 processing never accepts missing application, wrong ACK or adjacent-byte damage',async()=>{
  for(const fault of ['ignored','wrong-ack','unrelated']){
    const m=new Mouse(),s=session(m,{timeoutMs:25});await s.connect();let published=0;s.addEventListener('statechange',()=>published++);m.sends=[];
    m.onSend=(id,b)=>{
      if(id!==0xb5||b[0]!==0x42)return m.respond(id,b);
      if(fault==='unrelated'){m.respond(id,b);m.status[35]++;return;}
      const ack=new Uint8Array(20);ack[0]=0xe4;ack[2]=fault==='wrong-ack'?0x41:0x42;m.emit(0xb6,ack);
    };
    await assert.rejects(s.setMotionSync(false,{confirm:true}),/timed out|readback mismatch|another setting changed/);
    assert.equal(m.sends.filter(x=>x.bytes[0]===0x42).length,1);assert.equal(published,0);await s.disconnect();
  }
});

test('M6 optional sleep reply failures leave core controls live on both endpoints',async()=>{
  for(const productId of [0xd060,0xd029])for(const fault of ['timeout','malformed','disagreement']){
    const m=new Mouse();m.productId=productId;const s=session(m,{timeoutMs:25});let disconnected=0;s.addEventListener('disconnect',()=>disconnected++);
    m.onSend=(id,b)=>{
      if(id===0xb5&&b[0]===0x0a&&b[1]===2){
        if(fault==='timeout')return;
        const reply=new Uint8Array(fault==='malformed'?2:20);reply[0]=0x0a;if(reply.length>2)reply[2]=11;m.emit(0xb6,reply);return;
      }
      m.respond(id,b);
    };
    const connected=await s.connect();assert.equal(connected.sleepTimeout,undefined);assert.equal(connected.dpi.current,400);
    assert.equal(connected.featureIssues[0].feature,'power');assert.equal(disconnected,0);assert.equal(m.opened,true);
    await assert.rejects(s.setSleepTimeout(30,{confirm:true}),/unavailable/);
    assert.equal((await s.setDpi(1200,{confirm:true})).dpi.current,1200);
    assert.equal((await s.setMotionSync(false,{confirm:true})).motionSync.current,false);
    assert.equal(m.sends.filter(x=>x.bytes[0]===0x0a&&x.bytes[1]===2).length,1);
    assert.equal(m.sends.some(x=>x.bytes[0]===0x0a&&x.bytes[1]===1),false);
    m.onSend=undefined;const recovered=await s.read();assert.equal(recovered.sleepTimeout.current,10);assert.equal(recovered.featureIssues,undefined);
    assert.equal((await s.setSleepTimeout(30,{confirm:true})).sleepTimeout.current,30);assert.equal(disconnected,0);await s.disconnect();
  }
});

test('M6 optional GET never hides a failed or hanging transport send',async()=>{
  for(const fault of ['reject','hang']){
    const m=new Mouse(),s=session(m,{timeoutMs:25});
    m.onSend=(id,b)=>{
      if(id===0xb5&&b[0]===0x0a&&b[1]===2){
        m.respond(id,b);if(fault==='reject')throw new Error('send failed');return new Promise(()=>{});
      }
      m.respond(id,b);
    };
    await assert.rejects(s.connect(),/send failed|timed out/);await assert.rejects(s.setDpi(1200,{confirm:true}));assert.equal(settings(m).length,0);await s.disconnect();
  }
});

test('M6 lost independent sleep readback after SET is uncertain, local and never retried',async()=>{
  const m=new Mouse(),s=session(m,{timeoutMs:25});await s.connect();m.sends=[];let written=false,published=0,disconnected=0;
  s.addEventListener('statechange',()=>published++);s.addEventListener('disconnect',()=>disconnected++);
  m.onSend=(id,b)=>{
    if(b[0]===0x0a&&b[1]===1)written=true;
    if(written&&b[0]===0x0a&&b[1]===2)return;
    m.respond(id,b);
  };
  await assert.rejects(s.setSleepTimeout(30,{confirm:true}),/was sent but independent sleep readback failed/);
  assert.equal(m.status[18],30);assert.equal(published,0);assert.equal(disconnected,0);assert.equal(m.opened,true);
  assert.equal(m.sends.filter(x=>x.bytes[0]===0x0a&&x.bytes[1]===1).length,1);
  await assert.rejects(s.setDpi(1200,{confirm:true}),/changed since display/);
  const actual=await s.read();assert.equal(actual.sleepTimeout,undefined);assert.equal(actual.featureIssues[0].feature,'power');
  assert.equal((await s.setDpi(1200,{confirm:true})).dpi.current,1200);
  m.onSend=undefined;assert.equal((await s.read()).sleepTimeout.current,30);await s.disconnect();
});

test('M6 queued processing writes reject stale invocation state without replay',async()=>{
  const m=new Mouse(),s=session(m);await s.connect();m.sends=[];
  const results=await Promise.allSettled([s.setMotionSync(false,{confirm:true}),s.setAngleSnapping(true,{confirm:true})]);
  assert.deepEqual(results.map(x=>x.status),['fulfilled','rejected']);assert.equal(m.sends.filter(x=>x.bytes[0]===0x42).length,1);
  await s.read();assert.equal((await s.setAngleSnapping(true,{confirm:true})).angleSnapping.current,true);await s.disconnect();
});

test('only exact M6 USB identities and a unique vendor control layout are candidates',()=>{
  for(const productId of [0xd060,0xd029]){const m=new Mouse();m.productId=productId;const match=matchKeychronAdapter(m);assert.equal(match.adapterId,'keychron-m6-config');assert.equal(match.connection,productId===0xd060?'wired':'receiver');assert.equal(match.hardwareVerified,false);}
  for(const productId of ['53280',0xd026,0xd061,0x0440]){const m=new Mouse();m.productId=productId;assert.equal(matchKeychronAdapter(m),null);}
  for(const mutate of [m=>m.vendorId=0x3435,m=>m.collections=[],m=>m.collections[0].usagePage=0xff60,m=>m.collections[0].usage=2,m=>m.collections.push(collection()),m=>m.collections.push({...collection(),inputReports:[],outputReports:[]}),m=>m.collections[0].outputReports[0].items[0].reportCount=62,m=>m.collections[0].inputReports[0].items=[],m=>m.collections[0].children=[null],m=>m.collections[0].featureReports=[report(0xb5,20)]]){const m=new Mouse();mutate(m);assert.equal(matchKeychronAdapter(m),null);}
});
test('settings lengths are descriptor-derived and protected parents or cross-collection duplicates are rejected',()=>{
  for(const [out,ack] of [[20,16],[32,32],[63,63]]){const m=new Mouse();m.collections=[collection(out,ack)];assert.equal(matchKeychronAdapter(m).settingsInputBytes,ack);}
  for(const [out,ack] of [[19,20],[64,20],[20,2],[20,64]]){const m=new Mouse();m.collections=[collection(out,ack)];assert.equal(matchKeychronAdapter(m),null);}
  const m=new Mouse(),parent={usagePage:1,usage:2,children:m.collections,featureReports:[],inputReports:[],outputReports:[]};m.collections=[parent];assert.equal(matchKeychronAdapter(m),null);
  const duplicate=new Mouse();duplicate.collections.push({...collection(),usagePage:1,inputReports:[],outputReports:[report(0xb5,20)]});assert.equal(matchKeychronAdapter(duplicate),null);
});
test('wire vectors encode fixed table frames independently of status telemetry',()=>{
  const status=decodeStatus(new DataView(initial().buffer));
  assert.equal(Buffer.from(codec.encodeKeychronStatus()).toString('hex'),'06'.padEnd(126,'0'));
  assert.equal(Buffer.from(codec.encodeKeychronWrite(status,'dpi',1200).packet).toString('hex'),'40000000b00420034006800c8813050000000000');
  assert.equal(Buffer.from(codec.encodeKeychronWrite(status,'dpi-stage',1200,2).packet).toString('hex'),'4000000090012003b004800c8813050000000000');
  assert.equal(Buffer.from(codec.encodeKeychronWrite(status,'active-stage',3).packet).toString('hex'),'40030303900120034006800c8813050000000000');
  assert.equal(Buffer.from(codec.encodeKeychronWrite(status,'polling-rate',1000).packet).toString('hex'),'4102020001020000000300000000000000000000');
  assert.equal(Buffer.from(codec.encodeKeychronSleepRead()).toString('hex'),'0a02'.padEnd(40,'0'));
  assert.equal(Buffer.from(codec.encodeKeychronWrite(status,'sleep-timeout',30).packet).toString('hex'),'0a011e'.padEnd(40,'0'));
  const lod=codec.encodeKeychronWrite(status,'lift-off-distance',2).packet;
  assert.equal(lod.length,20);assert.deepEqual([...lod.slice(0,10)],[0x42,2,1,2,1,0,2,0,2,0]);assert.ok(lod.slice(10).every(byte=>byte===0));
});
test('invalid framing fails closed while field failures have no invented defaults',()=>{
  const wrong=initial();wrong[0]=7;assert.throws(()=>decodeStatus(new DataView(wrong.buffer)));
  assert.throws(()=>decodeStatus(new DataView(new ArrayBuffer(62))));
  for(const mutate of [b=>b[2]=(b[2]&0xf0)|5,b=>b[5]=0,b=>b[6]=0xff]){const b=initial();mutate(b);const status=decodeStatus(new DataView(b.buffer));assert.deepEqual(status.stages,[]);assert.equal(status.rate,500);assert.throws(()=>codec.encodeKeychronWrite(status,'dpi',800));}
  for(const mutate of [b=>b[49]=0,b=>b[49]=7,b=>b[2]=0x60,b=>b[43]=3]){const b=initial();mutate(b);const status=decodeStatus(new DataView(b.buffer));assert.equal(status.rate,b[43]===3?500:undefined);assert.equal(codec.keychronPollingWritable(status),false);assert.deepEqual(status.pollingCodes,[]);assert.equal(status.stages.length,5);assert.throws(()=>codec.encodeKeychronWrite(status,'polling-rate',500));}
  const b=initial();b[19]=127;assert.equal(decodeStatus(new DataView(b.buffer)).batteryPercent,undefined);
});
for(const pid of [0xd060,0xd029])for(const fault of ['dpi','polling','both'])test(`M6 ${pid} isolates ${fault} fields through independent writes and refresh`,async t=>{
  const m=new Mouse();m.productId=pid;const original=m.status.slice();
  if(fault!=='polling')for(let i=2;i<=4;i++)m.status[i]=(m.status[i]&0xf0)|7;
  if(fault!=='dpi')m.status[43]=9;
  const s=session(m);t.after(()=>s.disconnect());const state=await s.connect(),before=m.status.slice();
  assert.equal(!!state.dpi,fault==='polling');assert.equal(!!state.pollingRate,fault==='dpi');
  if(fault!=='polling'){assert.equal(state.activeDpiStage,undefined);assert.equal(state.telemetry.dpiStages,undefined);assert.ok(state.featureIssues.some(issue=>issue.feature==='dpi'));}
  if(fault!=='dpi')assert.ok(state.featureIssues.some(issue=>issue.feature==='polling-rate'));
  const sent=m.sends.length;
  if(fault!=='polling')await assert.rejects(s.setDpi(800,{confirm:true}),/unavailable/);
  if(fault!=='dpi')await assert.rejects(s.setPollingRate(1000,{confirm:true}),/not present/);
  assert.equal(m.sends.length,sent);
  const changed=await s.setMotionSync(false,{confirm:true});assert.equal(changed.motionSync.current,false);
  const expected=before.slice();expected[15]&=~0x10;assert.deepEqual(m.status,expected);
  assert.equal((await s.setSleepTimeout(20,{confirm:true})).sleepTimeout.current,20);expected[18]=20;assert.deepEqual(m.status,expected);
  m.status=original.slice();const restored=await s.read();assert.ok(restored.dpi);assert.ok(restored.pollingRate);assert.equal(restored.featureIssues,undefined);
});
test('status read uses two matching independent GETs and reports no invented unsupported capability',async()=>{
  const m=new Mouse(),s=session(m),state=await s.connect();assert.equal(state.dpi.current,400);assert.equal(state.pollingRate.current,500);assert.equal(state.telemetry.activeStage,1);assert.equal(state.hardwareVerified,false);assert.equal(state.identityVerified,false);
  assert.deepEqual(state.dpi.editableStages,[1,2,3,4,5]);assert.equal(state.dpi.axes,'xy');assert.deepEqual(state.activeDpiStage,{current:1,options:[1,2,3,4,5]});
  for(const key of ['dpiStageControls','buttonMappings'])assert.equal(state[key],undefined);
  assert.deepEqual(state.motionSync,{current:true});assert.deepEqual(state.angleSnapping,{current:false});assert.equal(state.settingGroups[0].fields[0].current,1);
  assert.deepEqual(state.liftOffDistance,{current:1,options:[1,2]});
  assert.deepEqual(state.sleepTimeout,{current:10,min:1,max:240,step:1});
  assert.equal(state.telemetry.firmware,undefined);assert.equal(state.telemetry.activeProfile,undefined);assert.equal(m.sends.filter(row=>row.bytes[0]!==0x62).length,6);await s.disconnect();
});
test('M6 LOD uses the exact default8k B5/42 packet and preserves sensor settings on both endpoints',async()=>{
  for(const pid of [0xd060,0xd029]){const m=new Mouse();m.productId=pid;const s=session(m);await s.connect();m.sends=[];const before=m.status.slice();
    const state=await s.setLiftOffDistance(2,{confirm:true});const writes=m.sends.filter(row=>row.id===0xb5&&row.bytes[0]===0x42);
    assert.equal(writes.length,1);assert.deepEqual([...writes[0].bytes.slice(0,10)],[0x42,2,1,2,1,0,2,0,2,0]);
    assert.equal(state.liftOffDistance.current,2);assert.equal(m.status[15],(before[15]&0xfc)|2);
    assert.deepEqual([...m.status.slice(0,15)],[...before.slice(0,15)]);assert.deepEqual([...m.status.slice(16)],[...before.slice(16)]);
    assert.ok(m.sends.filter(row=>row.id===0xb3&&row.bytes[0]===6).length>=4);await s.disconnect();}
});
test('M6 LOD rejects absent capability, invalid input, wrong ACK and failed readback',async()=>{
  const invalid=new Mouse(),s=session(invalid);await s.connect();invalid.sends=[];await assert.rejects(s.setLiftOffDistance(2),/confirmation/);
  for(const value of [0,3,1.5,NaN])await assert.rejects(s.setLiftOffDistance(value,{confirm:true}));assert.equal(invalid.sends.length,0);await s.disconnect();
  for(const raw of [0,3]){const m=new Mouse();m.status[15]=(m.status[15]&0xfc)|raw;const hidden=session(m);const state=await hidden.connect();assert.equal(state.liftOffDistance,undefined);m.sends=[];
    await assert.rejects(hidden.setLiftOffDistance(1,{confirm:true}),/unavailable/);assert.equal(m.sends.length,0);await hidden.disconnect();}
  for(const fault of ['wrong-ack','ignored','unrelated']){const m=new Mouse(),x=session(m,{timeoutMs:25});await x.connect();m.onSend=(id,b)=>{
      if(id!==0xb5||b[0]!==0x42)return m.respond(id,b);const ack=new Uint8Array(20);ack[0]=0xe4;ack[2]=fault==='wrong-ack'?0x41:0x42;m.emit(0xb6,ack);
      if(fault!=='ignored')m.status[15]=(m.status[15]&0xfc)|b[1];if(fault==='unrelated')m.status[35]++;
    };await assert.rejects(x.setLiftOffDistance(2,{confirm:true}),/timed out|readback mismatch|another setting changed/);assert.equal(m.sends.filter(row=>row.id===0xb5&&row.bytes[0]===0x42).length,1);await x.disconnect();}
});
test('both M6 endpoints edit an inactive stage and select it with one full-table command each',async()=>{
  for(const pid of [0xd060,0xd029]){const m=new Mouse();m.productId=pid;const s=session(m);await s.connect();m.sends=[];
    const edited=await s.setDpiStage(3,1200,{confirm:true});assert.equal(edited.dpi.current,400);assert.equal(edited.activeDpiStage.current,1);
    assert.deepEqual(edited.telemetry.dpiStages.map(row=>row.x),[400,800,1200,3200,5000]);
    const selected=await s.setActiveDpiStage(3,{confirm:true});assert.equal(selected.dpi.current,1200);assert.equal(selected.activeDpiStage.current,3);
    assert.deepEqual(selected.telemetry.dpiStages,edited.telemetry.dpiStages);
    const writes=settings(m);assert.equal(writes.length,2);assert.deepEqual([...writes[0].bytes.slice(1,4)],[0,0,0]);assert.deepEqual([...writes[1].bytes.slice(1,4)],[2,2,2]);
    assert.ok(writes.every(row=>row.bytes.length===20&&row.bytes[14]===5));await s.disconnect();}
});
test('M6 stage actions validate consent and displayed stage bounds before I/O',async()=>{
  const m=new Mouse(),s=session(m);await s.connect();m.sends=[];
  await assert.rejects(s.setDpiStage(2,1200),/confirmation/);await assert.rejects(s.setActiveDpiStage(2),/confirmation/);
  for(const stage of [0,6,1.5,NaN]){await assert.rejects(s.setDpiStage(stage,1200,{confirm:true}));await assert.rejects(s.setActiveDpiStage(stage,{confirm:true}));}
  await assert.rejects(s.setDpiStage(2,125,{confirm:true}));assert.equal(m.sends.length,0);await s.disconnect();
});
test('wired and receiver reversible writes preserve inactive table and all other settings',async()=>{
  for(const pid of [0xd060,0xd029]){const m=new Mouse();m.productId=pid;const s=session(m);await s.connect();
    for(const value of [1200,400])assert.equal((await s.setDpi(value,{confirm:true})).dpi.current,value);
    for(const value of [1000,500])assert.equal((await s.setPollingRate(value,{confirm:true})).pollingRate.current,value);
    assert.deepEqual([...m.status],[...initial()]);assert.equal(settings(m).length,4);await s.disconnect();}
});
test('wired and authenticated receiver expose and verify 1-240 minute sleep timeout',async()=>{
  for(const pid of [0xd060,0xd029]){
    const m=new Mouse();m.productId=pid;const s=session(m);const connected=await s.connect();assert.equal(connected.sleepTimeout.current,10);m.sends=[];
    const changed=await s.setSleepTimeout(30,{confirm:true});assert.equal(changed.sleepTimeout.current,30);assert.equal(m.status[18],30);
    const writes=m.sends.filter(row=>row.id===0xb5&&row.bytes[0]===0x0a&&row.bytes[1]===1);assert.equal(writes.length,1);assert.deepEqual([...writes[0].bytes.slice(0,4)],[0x0a,1,30,0]);
    assert.ok(m.sends.filter(row=>row.bytes[0]===0x0a&&row.bytes[1]===2).length>=4);await s.disconnect();
  }
});
test('sleep validation and B4/direct-GET disagreement fail before unsafe writes',async()=>{
  const m=new Mouse(),s=session(m);await s.connect();m.sends=[];
  await assert.rejects(s.setSleepTimeout(30),/confirmation/);
  for(const value of [0,241,1.5,NaN])await assert.rejects(s.setSleepTimeout(value,{confirm:true}),/Unsupported/);
  assert.equal(m.sends.length,0);await s.disconnect();
  const drift=new Mouse();drift.onSend=(id,b)=>{
    if(id===0xb5&&b[0]===0x0a&&b[1]===2){const reply=new Uint8Array(20);reply[0]=0x0a;reply[2]=11;drift.emit(0xb6,reply);return;}
    drift.respond(id,b);
  };
  const mismatched=session(drift),partial=await mismatched.connect();assert.equal(partial.sleepTimeout,undefined);assert.equal(partial.featureIssues[0].feature,'power');
  await assert.rejects(mismatched.setSleepTimeout(30,{confirm:true}),/unavailable/);assert.equal(drift.sends.some(row=>row.bytes[0]===0x0a&&row.bytes[1]===1),false);
  assert.equal((await mismatched.setDpi(1200,{confirm:true})).dpi.current,1200);await mismatched.disconnect();
});
test('unknown raw sleep values stay preserved while DPI and polling remain usable',async()=>{
  for(const raw of [0,255]){
    const m=new Mouse();m.status[18]=raw;const s=session(m);const connected=await s.connect();
    assert.equal(connected.sleepTimeout,undefined);assert.equal(connected.dpi.current,400);assert.equal(connected.pollingRate.current,500);
    assert.equal(codec.decodeKeychronSleep(new DataView(Uint8Array.of(0x0a,2,raw).buffer)),raw);
    m.sends=[];assert.equal((await s.setDpi(1200,{confirm:true})).dpi.current,1200);
    assert.equal((await s.setPollingRate(1000,{confirm:true})).pollingRate.current,1000);assert.equal(m.status[18],raw);
    const sends=m.sends.length;await assert.rejects(s.setSleepTimeout(30,{confirm:true}),/unavailable/);assert.equal(m.sends.length,sends);
    assert.equal(m.sends.some(row=>row.id===0xb5&&row.bytes[0]===0x0a&&row.bytes[1]===1),false);await s.disconnect();
  }
});
test('sleep SET requires its own acknowledgement and independent status preservation',async()=>{
  for(const fault of ['wrong-ack','ignored','unrelated']){
    const m=new Mouse(),s=session(m,{timeoutMs:25});await s.connect();let events=0;s.addEventListener('statechange',()=>events++);
    m.onSend=(id,b)=>{
      if(id!==0xb5||b[0]!==0x0a||b[1]!==1)return m.respond(id,b);
      const ack=new Uint8Array(20);ack[0]=0xe4;ack[2]=fault==='wrong-ack'?0x41:0x0a;m.emit(0xb6,ack);
      if(fault!=='ignored')m.status[18]=b[2];
      if(fault==='unrelated')m.status[35]++;
    };
    await assert.rejects(s.setSleepTimeout(30,{confirm:true}),/timed out|readback mismatch|another setting changed/);assert.equal(events,0);assert.equal(m.sends.filter(row=>row.bytes[0]===0x0a&&row.bytes[1]===1).length,1);await s.disconnect();
  }
});
test('each mutation is one SET bracketed by fresh status and sleep GET pairs; B6 is opaque',async()=>{
  const m=new Mouse(),s=session(m);await s.connect();m.sends=[];await s.setDpi(1200,{confirm:true});assert.deepEqual(m.sends.filter(r=>r.bytes[0]!==0x62).map(r=>[r.id,r.bytes[0]]),[[0xb3,6],[0xb5,2],[0xb5,10],[0xb3,6],[0xb5,2],[0xb5,10],[0xb5,64],[0xb3,6],[0xb5,2],[0xb5,10],[0xb3,6],[0xb5,2],[0xb5,10]]);await s.disconnect();
});
test('stale active stage, inactive value, polling and unknown settings block SET until explicit refresh',async()=>{
  for(const op of ['setDpi','setPollingRate'])for(const mutate of [b=>b[1]=1,b=>b[7]=0x84,b=>{for(let i=2;i<=4;i++)b[i]=(i<4?0x20:0)|3;},b=>b[35]++]){
    const m=new Mouse(),s=session(m);await s.connect();mutate(m.status);m.sends=[];await assert.rejects(s[op](1000,{confirm:true}),/changed since display/);assert.equal(settings(m).length,0);
    const count=m.sends.length;await assert.rejects(s[op](1000,{confirm:true}),/refresh/);assert.equal(m.sends.length,count);
    await s.read();assert.equal((await s[op](1000,{confirm:true}))[op==='setDpi'?'dpi':'pollingRate'].current,1000);await s.disconnect();
  }
});
test('queued changes use invocation snapshots and do not silently reinterpret the second action',async()=>{
  const m=new Mouse(),s=session(m);await s.connect();m.sends=[];const r=await Promise.allSettled([s.setDpi(1200,{confirm:true}),s.setPollingRate(1000,{confirm:true})]);assert.equal(r[0].status,'fulfilled');assert.equal(r[1].status,'rejected');assert.equal(settings(m).length,1);await s.disconnect();
});
test('battery fluctuations are excluded from stale and write confirmation comparisons',async()=>{
  const m=new Mouse(),s=session(m);await s.connect();m.onSend=(id,b)=>{m.status[19]=0x80|60;m.respond(id,b);};const result=await s.setDpi(1200,{confirm:true});assert.equal(result.telemetry.batteryPercent,60);assert.equal(result.telemetry.charging,true);await s.disconnect();
});
test('SET acknowledgement cannot substitute for target or preserved-setting GET verification',async()=>{
  for(const fault of ['nochange','inactive','rate','unknown']){const m=new Mouse(),s=session(m);await s.connect();let events=0;s.addEventListener('statechange',()=>events++);
    m.onSend=(id,b)=>{if(id!==0xb5||[2,3].includes(b[0])||b[0]===0x0a&&b[1]===2)return m.respond(id,b);if(fault==='nochange'){const ack=new Uint8Array(20);ack[0]=0xe4;m.emit(0xb6,ack);return;}m.respond(id,b);if(fault==='inactive')m.status[7]=0x84;if(fault==='rate')m.status[2]=0x23;if(fault==='unknown')m.status[35]++;};
    await assert.rejects(s.setDpi(1200,{confirm:true}),/readback mismatch/);assert.equal(events,0);assert.equal(settings(m).length,1);await assert.rejects(s.read());await s.disconnect();}
});
test('consent, range and unsupported rate rejection perform no I/O',async()=>{
  const m=new Mouse(),s=session(m);await s.connect();m.sends=[];await assert.rejects(s.setDpi(1200),/confirmation/);
  for(const value of [0,99,125,26050,NaN])await assert.rejects(s.setDpi(value,{confirm:true}));for(const value of [250,2000,NaN])await assert.rejects(s.setPollingRate(value,{confirm:true}));assert.equal(m.sends.length,0);await s.disconnect();
  const noConsent=new Mouse(),r=createKeychronSession(noConsent);await assert.rejects(r.connect(),/confirmation/);assert.equal(noConsent.opens,0);await r.disconnect();
});
test('DPI/polling options derive from strict actual status and narrower rate table stays narrow',async()=>{
  const m=new Mouse();m.status[43]=1;m.status[44]=2;m.status[49]=2;m.status[26]=16;m.status[2]=3;m.status[3]=0;const s=session(m);const state=await s.connect();assert.deepEqual(state.pollingRate.options,[500,1000]);const before=m.sends.length;await assert.rejects(s.setPollingRate(125,{confirm:true}),/not present/);assert.equal(m.sends.length,before);await s.disconnect();
});
test('synchronous input arrives after pending installation but successful send completion is still required',async()=>{
  const m=new Mouse(),s=session(m);await s.connect();m.onSend=(id,b)=>{m.respond(id,b);return new Promise(()=>{});};let published=0;s.addEventListener('statechange',()=>published++);await assert.rejects(s.read(),/timed out/);assert.equal(published,0);await s.disconnect();
});
test('unrelated device and report events cannot satisfy a status request',async()=>{
  const m=new Mouse(),s=session(m,{timeoutMs:25});m.onSend=()=>{m.emit(0xb4,m.status,{});m.emit(0xb6,new Uint8Array(20));};await assert.rejects(s.connect(),/timed out/);await s.disconnect();
});
test('wrong response length, send rejection and unknown command close without retry',async()=>{
  for(const fault of ['length','reject','command']){const m=new Mouse(),s=session(m,{timeoutMs:25});m.onSend=()=>{if(fault==='reject')throw new Error('transport failed');const b=fault==='length'?new Uint8Array(62):initial();if(fault==='command')b[0]=7;m.emit(0xb4,b);};await assert.rejects(s.connect(),/length|transport failed|timed out/);assert.equal(m.sends.length,1);await s.disconnect();}
});
test('cancel and unplug interrupt pending status and prevent queued writes',async()=>{
  for(const unplug of [false,true]){const m=new Mouse(),api=new EventTarget(),s=session(m,{hidApi:api});await s.connect();m.onSend=()=>new Promise(()=>{});const a=s.read(),b=s.setDpi(1200,{confirm:true});await tick();if(unplug)api.dispatchEvent(Object.assign(new Event('disconnect'),{device:m}));else s.cancel();await assert.rejects(a,/cancelled|disconnected/);await assert.rejects(b,/cancelled|disconnected/);assert.equal(settings(m).length,0);await s.disconnect();}
});
test('ownership rejects a second session without closing the first and descriptor drift blocks I/O',async()=>{
  const m=new Mouse(),a=session(m),b=session(m);await a.connect();await assert.rejects(b.connect(),/already open/);assert.equal(m.opened,true);await a.read();m.collections[0].usage=2;const count=m.sends.length;await assert.rejects(a.read(),/descriptor/);assert.equal(m.sends.length,count);await a.disconnect();await b.disconnect();
});
test('timed-out open is closed when the late open eventually succeeds',async()=>{
  const m=new Mouse();let resolve;m.onOpen=()=>new Promise(done=>{resolve=()=>{m.opened=true;done();};});const s=session(m,{timeoutMs:20});await assert.rejects(s.connect(),/timed out/);resolve();await tick();assert.equal(m.opened,false);assert.equal(m.sends.length,0);await s.disconnect();
});
test('a failed Keychron close retains ownership and the same session can explicitly retry',async()=>{
  const m=new Mouse(),s=session(m);await s.connect();let reject=true;
  m.close=async()=>{m.closes++;if(reject){reject=false;throw new Error('close rejected');}m.opened=false;};
  await assert.rejects(s.disconnect(),/close rejected/);assert.equal(m.opened,true);
  await assert.rejects(session(m).connect(),/already open/);await s.disconnect();assert.equal(m.opened,false);assert.equal(m.closes,2);
  const next=session(m);await next.connect();await next.disconnect();
});
test('DataView offsets are honored and caller-mutated returned state never alters the internal snapshot',async()=>{
  const m=new Mouse(),s=session(m);m.onSend=(id,b)=>{if(id!==0xb3||b[0]!==6)return m.respond(id,b);const buffer=new Uint8Array(70);buffer.set(m.status,3);m.emit(0xb4,new DataView(buffer.buffer,3,63));};const state=await s.connect();state.telemetry.dpiStages[0].x=12000;state.dpi.current=12000;assert.equal((await s.setDpi(1200,{confirm:true})).dpi.current,1200);await s.disconnect();
});

test('same-value actions validate freshness but issue no settings write',async()=>{
  const m=new Mouse(),s=session(m);await s.connect();m.sends=[];
  assert.equal((await s.setDpi(400,{confirm:true})).dpi.current,400);
  assert.equal((await s.setPollingRate(500,{confirm:true})).pollingRate.current,500);
  assert.equal((await s.setLiftOffDistance(1,{confirm:true})).liftOffDistance.current,1);
  assert.equal(settings(m).length,0);assert.equal(m.sends.filter(row=>row.bytes[0]===0x42).length,0);assert.equal(m.sends.filter(row=>row.bytes[0]!==0x62).length,18);await s.disconnect();
});
test('B6 E4 notifications at actual declared sizes are followed by independent status reads',async()=>{
  for(const [out,ackSize] of [[20,16],[32,32],[63,63]]){const m=new Mouse();m.collections=[collection(out,ackSize)];const s=session(m);await s.connect();
    m.onSend=(id,b)=>{if(id!==0xb5||[2,3].includes(b[0])||b[0]===0x0a&&b[1]===2)return m.respond(id,b);m.status.set(b.slice(4,14),5);const ack=new Uint8Array(ackSize);ack[0]=0xe4;m.emit(0xb6,ack);};
    assert.equal((await s.setDpi(1200,{confirm:true})).dpi.current,1200);assert.equal(settings(m)[0].bytes.length,20);await s.disconnect();}
});
test('missing, malformed and hanging SET completion never resend or publish success',async()=>{
  for(const fault of ['missing','short','hang','reject']){const m=new Mouse(),s=session(m,{timeoutMs:25});await s.connect();let events=0;s.addEventListener('statechange',()=>events++);
    m.onSend=(id,b)=>{if(id!==0xb5||[2,3].includes(b[0])||b[0]===0x0a&&b[1]===2)return m.respond(id,b);if(fault==='reject')throw new Error('write failed');if(fault==='short'){m.emit(0xb6,Uint8Array.of(0x40));return;}if(fault==='hang'){m.respond(id,b);return new Promise(()=>{});}return;};
    await assert.rejects(s.setDpi(1200,{confirm:true}),/timed out|length|write failed/);assert.equal(settings(m).length,1);assert.equal(events,0);await assert.rejects(s.read());await s.disconnect();}
});
test('configuration movement between preflight samples rejects before SET',async()=>{
  const m=new Mouse(),s=session(m);await s.connect();let reads=0;m.onSend=(id,b)=>{if(id===0xb3&&b[0]===6&&++reads===2)m.status[1]=1;m.respond(id,b);};
  await assert.rejects(s.setDpi(1200,{confirm:true}),/changed since display/);assert.equal(settings(m).length,0);await s.disconnect();
});

test('receiver identity codec preserves all slots and respects bounded DataViews',()=>{
  const b=receiverIdentity();const storage=new Uint8Array(28);storage.set(b,4);
  const identity=codec.decodeKeychronReceiver(new DataView(storage.buffer,4,20));
  assert.equal(identity.activeSlot,0);assert.equal(identity.slots[0].vendorId,0x3434);assert.equal(identity.slots[0].productId,0xd060);
  assert.deepEqual(identity.raw,b);assert.equal(identity.slots.length,3);
  const q=codec.encodeKeychronReceiver();assert.equal(q.length,20);assert.deepEqual([...q],[3,...new Array(19).fill(0)]);
  for(const mutate of [b=>b[0]=6,b=>b[1]=0,b=>b[1]=4,b=>b[6]=2,b=>b[6]=0,b=>b[4]=0x49,b=>{b[1]=2;b.set([0x34,0x34,0x60,0xd0,1],7);},b=>b[16]=1]){
    const bad=receiverIdentity();mutate(bad);assert.throws(()=>codec.decodeKeychronReceiver(new DataView(bad.buffer)));
  }
  assert.throws(()=>codec.decodeKeychronReceiver(new DataView(new ArrayBuffer(16))));
});

test('receiver status is bracketed by paired-M6 identity queries and SET remains 20 bytes',async()=>{
  const m=new Mouse();m.productId=0xd029;const s=session(m);await s.connect();
  assert.deepEqual(m.sends.filter(row=>row.bytes[0]!==0x62).map(({id,bytes})=>[id,bytes[0]]),[[0xb5,3],[0xb3,6],[0xb5,2],[0xb5,10],[0xb5,3],[0xb5,3],[0xb3,6],[0xb5,2],[0xb5,10],[0xb5,3]]);
  assert.equal(settings(m).length,0);
  assert.equal((await s.setDpi(1200,{confirm:true})).dpi.current,1200);
  assert.equal((await s.setPollingRate(1000,{confirm:true})).pollingRate.current,1000);
  assert.ok(m.sends.filter(row=>row.id===0xb5).every(row=>row.bytes.length===20));await s.disconnect();
  const short=new Mouse();short.productId=0xd029;short.collections=[collection(20,16)];assert.equal(matchKeychronAdapter(short),null);
});

test('other paired model, multiple or no active slots, malformed and unsupported identity never enable SET',async()=>{
  for(const mode of ['other','multiple','none','count','status','short','wrong','unsupported']){
    const m=new Mouse();m.productId=0xd029;
    if(mode==='other')m.receiver[4]=0x49;
    if(mode==='multiple'){m.receiver[1]=2;m.receiver.set([0x34,0x34,0x60,0xd0,1],7);}
    if(mode==='none')m.receiver[6]=0;
    if(mode==='count')m.receiver[1]=4;
    if(mode==='status')m.receiver[6]=2;
    if(mode==='short')m.receiver=m.receiver.slice(0,16);
    if(mode==='wrong')m.receiver[0]=2;
    if(mode==='unsupported')m.onSend=()=>{};
    const s=session(m,{timeoutMs:25});await assert.rejects(s.connect());await assert.rejects(s.setDpi(1200,{confirm:true}));
    assert.equal(settings(m).length,0);assert.equal(m.sends.some(row=>row.id===0xb3),false);await s.disconnect();
  }
});

test('receiver identity changes before an edit send no SET, including inactive slots and raw identity bytes',async()=>{
  for(const change of [b=>b[4]=0x49,b=>{b[1]=2;b[6]=0;b.set([0x34,0x34,0x60,0xd0,1],7);},b=>b[9]=0x49,b=>b[19]=1]){
    const m=new Mouse();m.productId=0xd029;const s=session(m);await s.connect();change(m.receiver);
    await assert.rejects(s.setDpi(1200,{confirm:true}));assert.equal(settings(m).length,0);await s.disconnect();
  }
});
test('receiver stage actions require the same unique active M6 identity before SET',async()=>{
  for(const action of [s=>s.setDpiStage(2,1200,{confirm:true}),s=>s.setActiveDpiStage(2,{confirm:true})]){
    const m=new Mouse();m.productId=0xd029;const s=session(m);await s.connect();m.receiver[4]=0x49;m.sends=[];
    await assert.rejects(action(s));assert.equal(settings(m).length,0);assert.equal(m.sends.some(row=>row.id===0xb3),false);await s.disconnect();
  }
});

test('receiver identity changing around a status read cannot publish it or authorize a write',async()=>{
  const m=new Mouse();m.productId=0xd029;const s=session(m);await s.connect();let states=0;s.addEventListener('statechange',()=>states++);
  m.onSend=(id,b)=>{if(id===0xb3&&b[0]===6)m.receiver[9]^=1;m.respond(id,b);};
  await assert.rejects(s.setDpi(1200,{confirm:true}),/changed since display/);assert.equal(states,0);assert.equal(settings(m).length,0);await s.disconnect();
});

test('post-SET receiver swap or unrelated identity drift ends the session without publishing success',async()=>{
  for(const mutate of [b=>b[4]=0x49,b=>b[9]=0x49]){
    const m=new Mouse();m.productId=0xd029;const s=session(m);await s.connect();let states=0;s.addEventListener('statechange',()=>states++);
    m.onSend=(id,b)=>{m.respond(id,b);if(id===0xb5&&b[0]===0x40)mutate(m.receiver);};
    await assert.rejects(s.setDpi(1200,{confirm:true}),/post-write|readback/);assert.equal(states,0);assert.equal(settings(m).length,1);await assert.rejects(s.read());await s.disconnect();
  }
});

test('queued receiver refresh and edits cannot adopt a changed paired identity implicitly',async()=>{
  const m=new Mouse();m.productId=0xd029;const s=session(m);await s.connect();m.receiver[9]=0x49;
  const refresh=s.read(),write=s.setDpi(1200,{confirm:true});assert.equal((await refresh).dpi.current,400);await assert.rejects(write,/changed since display/);assert.equal(settings(m).length,0);
  await s.read();const results=await Promise.allSettled([s.setDpi(1200,{confirm:true}),s.setPollingRate(1000,{confirm:true})]);
  assert.deepEqual(results.map(result=>result.status),['fulfilled','rejected']);assert.equal(settings(m).length,1);await s.disconnect();
});

test('cancel, unplug and timeout during receiver authentication prevent queued settings writes',async()=>{
  for(const mode of ['cancel','unplug','timeout']){
    const m=new Mouse();m.productId=0xd029;const api=new EventTarget(),s=session(m,{hidApi:api,timeoutMs:25});await s.connect();
    m.onSend=()=>{if(mode==='cancel')s.cancel();if(mode==='unplug')api.dispatchEvent(Object.assign(new Event('disconnect'),{device:m}));};
    const results=await Promise.allSettled([s.read(),s.setDpi(1200,{confirm:true})]);assert.ok(results.every(result=>result.status==='rejected'));
    assert.equal(settings(m).length,0);await s.disconnect();
  }
});

for (const operation of ['connect', 'read', 'write', 'no-op']) test('publication cancellation rejects '+operation+' after a state subscriber closes the session', async () => {
  const device = new Mouse(); let io = 0;
  for (const method of ['sendReport', 'sendFeatureReport', 'receiveFeatureReport']) if (typeof device[method] === 'function') {
    const original = device[method].bind(device); device[method] = (...args) => { io++; return original(...args); };
  }
  const current = session(device, {timeoutMs: 1000});
  try {
    const state = operation === 'connect' ? undefined : await current.connect();
    let published = 0, disconnected = 0;
    current.addEventListener('disconnect', () => disconnected++);
    current.addEventListener('statechange', () => { published++; current.cancel(); }, {once: true});
    const pending = operation === 'connect' ? current.connect() : operation === 'read' ? current.read()
      : current.setPollingRate(operation === 'no-op' ? state.pollingRate.current : state.pollingRate.current === 500 ? 1000 : 500, {confirm: true});
    await assert.rejects(pending, /cancel/i);
    const stoppedAt = io; await assert.rejects(current.read(), /cancel/i);
    assert.equal(io, stoppedAt); assert.equal(published, 1); assert.equal(disconnected, 1);
  } finally { await current.disconnect(); assert.equal(device.opened, false); }
});


// A completed close is observable during the operation; later asynchronous close is outside this check.
function observedHandleFixture() {
  const device = new Mouse(); let io = 0, closeAt, closes = 0;
  device.close = async () => { closes++; device.opened = false; };
  for (const method of ['sendReport', 'sendFeatureReport', 'receiveFeatureReport']) if (typeof device[method] === 'function') {
    const original = device[method].bind(device);
    device[method] = (...args) => { const ordinal = ++io; return Promise.resolve(original(...args)).then(reply => { if (ordinal === closeAt) void device.close(); return reply; }); };
  }
  const current = session(device, {timeoutMs:1000});
  return {device, current, io:()=>io, closes:()=>closes, closeOn:ordinal=>{closeAt=ordinal;}};
}
for (const operation of ['connect', 'read']) for (const fault of ['none', 'final-reply', 'state-observer']) test('Keychron observed handle '+operation+' '+fault, async () => {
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

for (const changed of [true, false]) test('Keychron observed handle subscriber '+(changed ? 'write' : 'no-op'), async () => {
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
