import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';

const vite = await createServer({
  root:fileURLToPath(new URL('..', import.meta.url)),
  configFile:false,
  appType:'custom',
  optimizeDeps:{noDiscovery:true, include:[]},
  server:{middlewareMode:true, hmr:false},
});
after(() => vite.close());
const codec = await vite.ssrLoadModule('/lib/protocols/mchose-codec.ts');
const runtime = await vite.ssrLoadModule('/lib/protocols/mchose-session.ts');
const candidates = await vite.ssrLoadModule('/lib/protocols/mchose-candidates.ts');
const {canApplyHardwareValue,canDispatchHardwareWrite,performHardwareWrite}=await vite.ssrLoadModule('/lib/protocols/control-actions.ts');
const {makeDpiSlotRequest,dpiSlotOffer}=await vite.ssrLoadModule('/lib/protocols/dpi-operations.ts');

const view = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const put16 = (bytes, offset, value) => new DataView(bytes.buffer).setUint16(offset, value, true);

test('source-derived GET06 body layout uses little endian fields and high connection bits first', () => {
  // Synthetic only: values are chosen to exercise byte order and every bit field.
  const body = Uint8Array.from([0x34,0x12,0xcd,0xab,0x78,0x56,0x34,0x12,0xbd,87,2]);
  const parsed = codec.decodeIdentity(view(body));
  assert.equal(parsed.vid, 0x1234);
  assert.equal(parsed.pid, 0xabcd);
  assert.equal(parsed.firmwareVersion, 0x12345678);
  assert.equal(parsed.connectionMode, 5);
  assert.equal(parsed.connectionStatus, 1);
  assert.equal(parsed.connectionReserved, 0x0d);
  assert.equal(parsed.connectionByte, 0xbd);
  assert.equal(parsed.batteryLevel, 87);
  assert.equal(parsed.chargeStatus, 2);
  assert.equal(parsed.runtimeEligible, false);
  assert.deepEqual(parsed.raw, body);
});

test('source-derived GET67 body preserves all slots and proves low-nibble index order', () => {
  // Synthetic only: this is not a captured hardware reply.
  const body = Uint8Array.from({length:63}, (_, index) => (index * 29 + 7) & 0xff);
  body[0] = 4;
  body[1] = 0xa3; // low=USB DPI 3, high=USB rate 10
  body[2] = 0x4d; // low=wireless DPI 13, high=wireless rate 4
  body[3] = 0xee;
  [400,800,1600,3200,6400,12800].forEach((value,index) => put16(body,4+index*2,value));
  body.set([6,0xa5,8,90],16);
  body.set([0x72,0x11,0x22,0x33],20); // low=type 2, high=index 7
  body.set([0xde,0xad,0xbe,0xef,0x55],44);
  body[49]=9; body[50]=0xf3;
  [450,850,1650,3250,6450,12850].forEach((value,index) => put16(body,51+index*2,value));

  const parsed = codec.decodeSettings(view(body));
  assert.equal(parsed.profileIndex,4);
  assert.deepEqual([parsed.wirelessDpiIndex,parsed.wirelessRateIndex],[13,4]);
  assert.deepEqual([parsed.usbDpiIndex,parsed.usbRateIndex],[3,10]);
  assert.deepEqual(parsed.indexBytes,Uint8Array.from([0xa3,0x4d]));
  assert.equal(parsed.reserved,0xee);
  assert.deepEqual(parsed.xDpi,[400,800,1600,3200,6400,12800]);
  assert.deepEqual(parsed.yDpi,[450,850,1650,3250,6450,12850]);
  assert.notDeepEqual(parsed.xDpi,parsed.yDpi);
  assert.equal(parsed.enabledDpiCount,6);
  assert.equal(parsed.sensorFlags,0xa5);
  assert.equal(parsed.keyDebounce,8);
  assert.equal(parsed.sleep,90);
  assert.deepEqual(parsed.buttonRecords[0].raw,Uint8Array.from([0x72,0x11,0x22,0x33]));
  assert.deepEqual([parsed.buttonRecords[0].type,parsed.buttonRecords[0].index],[2,7]);
  assert.deepEqual(parsed.buttonRecords[0].value,Uint8Array.from([0x11,0x22,0x33]));
  assert.deepEqual(parsed.reservedBytes,Uint8Array.from([0xde,0xad,0xbe,0xef,0x55]));
  assert.equal(parsed.rotationValue,9);
  assert.equal(parsed.val,0xf3);
  assert.equal(parsed.runtimeEligible,false);
  assert.deepEqual(parsed.raw,body);
});

test('exact body sizes are mandatory while exact-size DataView subviews are honored', () => {
  for (const length of [0,10,12,20]) assert.throws(() => codec.decodeIdentity(view(new Uint8Array(length))), /11-byte/);
  for (const length of [0,62,64,65]) assert.throws(() => codec.decodeSettings(view(new Uint8Array(length))), /63-byte/);
  assert.throws(() => codec.decodeIdentity(new Uint8Array(11)), /11-byte/);
  assert.throws(() => codec.decodeSettings(new Uint8Array(63)), /63-byte/);

  const identityStorage = new Uint8Array(19).fill(0xfa);
  identityStorage.set([1,2,3,4,5,6,7,8,9,10,11],5);
  const identity = codec.decodeIdentity(new DataView(identityStorage.buffer,5,11));
  assert.deepEqual(identity.raw,Uint8Array.from([1,2,3,4,5,6,7,8,9,10,11]));

  const settingsStorage = new Uint8Array(75).fill(0xfa);
  const settingsBody = Uint8Array.from({length:63},(_,index)=>index);
  settingsStorage.set(settingsBody,7);
  const settings = codec.decodeSettings(new DataView(settingsStorage.buffer,7,63));
  assert.deepEqual(settings.raw,settingsBody);
  assert.equal(settings.profileIndex,0);
  assert.equal(settings.rotationValue,49);
});

test('decoded raw and nested byte ranges do not alias caller storage', () => {
  const body = Uint8Array.from({length:63},(_,index)=>index+1);
  const before = body.slice();
  const parsed = codec.decodeSettings(view(body));
  body.fill(0);
  assert.deepEqual(parsed.raw,before);
  assert.deepEqual(parsed.indexBytes,before.slice(1,3));
  assert.deepEqual(parsed.buttonRecords[0].raw,before.slice(20,24));
  assert.deepEqual(parsed.buttonRecords[0].value,before.slice(21,24));
  assert.deepEqual(parsed.reservedBytes,before.slice(44,49));

  parsed.raw.fill(0xff);
  parsed.indexBytes.fill(0xff);
  parsed.buttonRecords[0].raw.fill(0xff);
  parsed.buttonRecords[0].value.fill(0xff);
  parsed.reservedBytes.fill(0xff);
  assert.deepEqual(body,new Uint8Array(63));
});

const report=(reportId,count)=>({reportId,items:[{reportSize:8,reportCount:count}]});
const collection=(shortBytes=64)=>({usagePage:0xff01,usage:1,children:[],featureReports:[report(0x11,shortBytes),report(0x12,64)],inputReports:[],outputReports:[]});
function settings(){
  const bytes=Uint8Array.from({length:63},(_,index)=>(index*13+31)&255);
  bytes[0]=2;bytes[1]=0x31;bytes[2]=0x22;bytes[16]=4;bytes[17]=0xd4;bytes[18]=9;bytes[19]=17;
  [400,800,1600,3200,6400,42000].forEach((value,index)=>put16(bytes,4+index*2,value));
  [450,850,1650,3250,6450,41950].forEach((value,index)=>put16(bytes,51+index*2,value));
  return bytes;
}
class Device extends EventTarget {
  vendorId=0x3837;productId=0x100b;productName='MCHOSE receiver';collections=[collection()];opened=false;opens=0;closes=0;sent=[];raw=settings();mouseId=0x4021;mouseVendorId=0x3837;mode=1;linkStatus=1;native=true;receiveCount=0;readReplies=[];
  async open(){this.opens++;if(this.openBarrier)await this.openBarrier;this.opened=true;}
  async close(){this.closes++;this.opened=false;}
  async sendFeatureReport(id,frame){
    const bytes=Uint8Array.from(frame,value=>value^255);this.sent.push({id,wire:Uint8Array.from(frame),bytes});this.command=bytes[0];
    if(this.rejectSend)throw new Error('send failed');
    if(this.ignoreWrites)return;
    if(this.command===0x57)this.raw=bytes.slice(1,64);
    if(this.command===0x52){const index=bytes[1];this.raw.set([(index<<4)|bytes[3],...bytes.slice(4,7)],20+index*4);}
    if(this.command===0x0a)this.raw[19]=bytes[1]?bytes[2]:0;
    if(this.command===0x42){
      this.raw[17]=(this.raw[17]&0xfc)|bytes[1];
      for(const [index,mask] of [[2,4],[3,8],[4,16]])if(bytes[index])this.raw[17]=(this.raw[17]&~mask)|(bytes[index]===1?mask:0);
    }
    if([0x57,0x0a,0x42,0x52].includes(this.command)&&this.corruptWrite)this.raw[44]^=1;
  }
  async receiveFeatureReport(id){
    this.receiveCount++;if(this.receiveBarrier)await this.receiveBarrier;
    let body;
    if(this.command===0x06){body=new Uint8Array(11);put16(body,0,this.mouseVendorId);put16(body,2,this.mouseId);new DataView(body.buffer).setUint32(4,0xdeadc0de,true);body[8]=(this.mode<<5)|((this.linkStatus??1)<<4);body[9]=83;body[10]=1;}
    else body=this.raw.slice();
    let reply=this.readReplies.shift();if(typeof reply==='function')reply=reply(this.command,body);
    if(reply){body=reply.body??body;}
    const command=reply?.command??this.command,size=this.collections[0].featureReports.find(item=>item.reportId===id).items[0].reportCount;
    const response=new Uint8Array(size+(this.native?1:0)).fill(0xad),offset=this.native?1:0;
    if(this.native)response[0]=id;response[offset]=command^255;body.forEach((value,index)=>{response[offset+1+index]=value^255;});
    const storage=new Uint8Array(response.length+19).fill(0xee);storage.set(response,7);return new DataView(storage.buffer,7,response.length);
  }
  writes(){return this.sent.filter(row=>[0x57,0x42,0x0a,0x52].includes(row.bytes[0]));}
}
const options={confirmRead:true,pollDelayMs:0,settleAfterWriteMs:0,sleepSettleMs:0,timeoutMs:120};
const session=device=>runtime.createMchoseSession(device,options);

test('MCHOSE independent Y edits preserve X, both links, profile, capability marker and opaque bytes',async()=>{
  for(const wired of[false,true]){
    const d=new Device();d.raw[50]=255;d.mode=Number(!wired);if(wired)d.productId=d.mouseId;const s=session(d);
    try{
      const initial=await s.connect(),group=initial.settingGroups.find(row=>row.id==='mchose-dpi-2-y');
      assert.equal(group.section,'performance');assert.deepEqual(group.fields.map(({key,current,min,max,step})=>({key,current,min,max,step})),[{key:'y',current:850,min:200,max:42000,step:50}]);
      const expected=d.raw.slice();put16(expected,53,1250);const values={y:1250},pending=s.setSettingGroup(group.id,values,{confirm:true});values.y=2000;
      const state=await pending;assert.deepEqual(d.raw,expected);assert.deepEqual(state.telemetry.dpiStages[1],{x:800,y:1250});assert.equal(state.dpiControl.operations[0].rule.axes,'x-only');
      assert.deepEqual(d.writes().map(row=>[row.id,...row.bytes]),[[0x12,0x57,...expected]]);
      const lastSet=d.sent.findLastIndex(row=>row.bytes[0]===0x57);assert.ok(d.sent.slice(lastSet+1).filter(row=>row.bytes[0]===0x67).length>=2);
      const writes=d.writes().length;await s.setSettingGroup(group.id,{y:1250},{confirm:true});assert.equal(d.writes().length,writes);
      assert.equal(d.raw[50],255);assert.equal(d.raw[16],4);assert.deepEqual(d.raw.slice(1,3),expected.slice(1,3));
    }finally{await s.disconnect();}
  }
});

test('MCHOSE independent Y requires the observed capability marker, valid slot and source input range',async()=>{
  for(const marker of[0,1,254,255]){
    const d=new Device();d.raw[50]=marker;put16(d.raw,55,0);const s=session(d);try{
      const state=await s.connect(),groups=(state.settingGroups??[]).filter(row=>row.id.startsWith('mchose-dpi-'));
      assert.equal(groups.length,marker===255?3:0);assert.ok(groups.every(group=>!['mchose-dpi-3-y','mchose-dpi-5-y','mchose-dpi-6-y'].includes(group.id)));
      const sends=d.sent.length;
      for(const id of['mchose-dpi-0-y','mchose-dpi-3-y','mchose-dpi-5-y'])await assert.rejects(s.setSettingGroup(id,{y:800},{confirm:true}));
      for(const values of[null,[],{}, {y:199},{y:825},{y:42050},{y:NaN},{y:true},{y:800,extra:0}])await assert.rejects(s.setSettingGroup('mchose-dpi-2-y',values,{confirm:true}));
      await assert.rejects(s.setSettingGroup('mchose-dpi-2-y',{y:800}));assert.equal(d.sent.length,sends);
      if(marker!==255){await assert.rejects(s.setSettingGroup('mchose-dpi-2-y',{y:800},{confirm:true}));assert.equal(d.sent.length,sends);}
      await s.setDpiStage(1,1000,{confirm:true});assert.equal(d.raw[50],marker);assert.equal(d.opened,true);
    }finally{await s.disconnect();}
  }
  const d=new Device();d.mouseId=0x7777;d.raw[50]=255;const s=session(d);try{const state=await s.connect();assert.equal(state.writeMode,'read-only');await assert.rejects(s.setSettingGroup('mchose-dpi-1-y',{y:800},{confirm:true}));assert.equal(d.writes().length,0);}finally{await s.disconnect();}
});

test('MCHOSE independent Y remains stored-slot editing when the active slot is unknown',async()=>{
  const d=new Device();d.raw[50]=255;d.raw[2]=(d.raw[2]&0xf0)|15;const s=session(d);try{
    const state=await s.connect();assert.equal(state.dpi,undefined);assert.equal(state.activeDpiStage,undefined);assert.equal(state.settingGroups.filter(row=>row.id.startsWith('mchose-dpi-')).length,4);
    const expected=d.raw.slice();put16(expected,51,600);await s.setSettingGroup('mchose-dpi-1-y',{y:600},{confirm:true});assert.deepEqual(d.raw,expected);assert.equal(d.raw[2]&15,15);
  }finally{await s.disconnect();}
});

test('MCHOSE independent Y stale and queued edits keep the original display fence',async()=>{
  for(const fault of['external','queued']){
    const d=new Device();d.raw[50]=255;const s=session(d);try{
      await s.connect();
      if(fault==='external'){d.raw[50]=0;await assert.rejects(s.setSettingGroup('mchose-dpi-1-y',{y:800},{confirm:true}));assert.equal(d.writes().length,0);}
      else{const results=await Promise.allSettled([s.setSettingGroup('mchose-dpi-1-y',{y:800},{confirm:true}),s.setDpiStage(1,1200,{confirm:true})]);assert.equal(results[0].status,'fulfilled');assert.equal(results[1].status,'rejected');assert.equal(d.writes().length,1);}
    }finally{await s.disconnect();}
  }
});

for(const fault of['ignored','other-byte','cancel'])test(`MCHOSE independent Y ${fault} cannot publish a confirmed setting`,async()=>{
  const d=new Device();d.raw[50]=255;const s=session(d);try{
    await s.connect();let published=0;s.addEventListener('statechange',()=>published++);if(fault==='ignored')d.ignoreWrites=true;if(fault==='other-byte')d.corruptWrite=true;
    if(fault==='cancel'){const send=d.sendFeatureReport.bind(d);d.sendFeatureReport=async(id,frame)=>{await send(id,frame);if((frame[0]^255)===0x57)s.cancel();};}
    await assert.rejects(s.setSettingGroup('mchose-dpi-1-y',{y:800},{confirm:true}));assert.equal(published,0);assert.equal(d.writes().length,1);assert.equal(d.opened,false);
  }finally{await s.disconnect();}
});

test('M HUB discovery accepts useful report capacity, ignores firmware interface and arbitrary firmware versions',async()=>{
  const d=new Device();const match=runtime.matchMchoseAdapter(d);
  assert.equal(match.discovery,'protocol-handshake');assert.equal(match.writeMode,'read-only');
  d.collections[0].featureReports[0]=report(0x11,20);assert.ok(runtime.matchMchoseAdapter(d));
  d.collections[0].featureReports[0]=report(0x11,32);assert.ok(runtime.matchMchoseAdapter(d));
  d.collections[0].usagePage=0xff0b;assert.equal(runtime.matchMchoseAdapter(d),null);
  d.collections=[collection()];d.productId=0x1012;assert.equal(runtime.matchMchoseAdapter(d),null);
  d.productId=0x100b;d.collections[0].featureReports[1]=report(0x12,63);assert.equal(runtime.matchMchoseAdapter(d),null);
  d.collections=[collection()];d.vendorId=0x1234;assert.equal(runtime.matchMchoseAdapter(d),null);
  d.vendorId=0x3837;const s=session(d);const state=await s.connect();assert.equal(state.telemetry.firmware,'0xdeadc0de');await s.disconnect();
});

test('19 model definitions use official model and link limits, not a receiver-name guess',()=>{
  assert.equal(candidates.MCHOSE_MODELS.length,19);
  const a7=candidates.findMchoseModel(0x70),ultra=candidates.findMchoseModel(0x4021);
  assert.equal(a7.model,'MCHOSE A7');assert.equal(candidates.findMchoseModel(0xa1).model,'MCHOSE AX5 V2');
  assert.deepEqual(candidates.mchosePollingRates(a7,0x70,true),[125,500,1000]);
  assert.deepEqual(candidates.mchosePollingRates(ultra,0x100a,false),[125,500,1000]);
  assert.deepEqual(candidates.mchosePollingRates(ultra,0x100b,false),[125,500,1000,2000,4000,8000]);
  assert.deepEqual(candidates.mchosePollingRates(ultra,0xbeef,false),[]);
  assert.equal(candidates.MCHOSE_CANDIDATES.length,26);
  assert.equal(candidates.MCHOSE_CANDIDATES.find(row=>row.productId===0x20).vendorId,0x5253);
  assert.equal(candidates.MCHOSE_CANDIDATES.find(row=>row.productId===0x1020).vendorId,0x5253);
  assert.equal(candidates.MCHOSE_CANDIDATES.find(row=>row.productId===0x100b).vendorId,0x3837);
  // The official picker spells this VID as decimal 21075 (0x5253).
  assert.ok(candidates.MCHOSE_VENDOR_IDS.includes(21075));
  assert.ok(!candidates.MCHOSE_VENDOR_IDS.includes(21043));
  assert.equal(candidates.MCHOSE_CANDIDATES.find(row=>row.productId===0x20).vendorId,21075);
  assert.equal(candidates.MCHOSE_CANDIDATES.find(row=>row.productId===0x1020).vendorId,21075);
});

test('original 5253 mice and shared 5253 receivers use the same verified GET/SET shapes',async()=>{
  const d=new Device();d.vendorId=0x5253;d.productId=0x1020;d.mouseId=0x20;d.mouseVendorId=0x5253;d.raw[17]=0x81;
  const s=session(d),state=await s.connect();assert.equal(state.model,'MCHOSE M7');assert.equal(state.connection,'receiver');assert.equal(state.dpi.max,26000);assert.equal(state.pollingRate.options.at(-1),8000);
  await s.setPollingRate(4000,{confirm:true});assert.equal(d.raw[2]>>>4,4);await s.disconnect();
  const wired=new Device();wired.vendorId=0x5253;wired.productId=0x20;wired.mouseId=0x20;wired.mouseVendorId=0x5253;wired.mode=0;wired.raw[1]=0x21;
  const s2=session(wired),state2=await s2.connect();assert.equal(state2.connection,'wired');assert.deepEqual(state2.pollingRate.options,[125,500,1000]);await s2.disconnect();
  const unsupported=new Device();unsupported.vendorId=21043;assert.equal(runtime.matchMchoseAdapter(unsupported),null);
});

test('frames invert the intended tokens, normalize subviews and reject wrong echoes and native IDs',()=>{
  const frame=codec.encodeMchoseFrame(6,new Uint8Array(),64,true);assert.equal(frame[0],0xf9);assert.ok(frame.slice(1,20).every(value=>value===255));assert.ok(frame.slice(20).every(value=>value===0));
  const raw=Uint8Array.from([0x11,0xf9,...new Uint8Array(19).fill(0xa5)]);
  assert.deepEqual(codec.decodeMchoseReply(view(raw),0x11,20,6,11),new Uint8Array(11).fill(0x5a));
  assert.equal(codec.decodeMchoseReply(view(raw),0x12,20,6,11),null);assert.equal(codec.decodeMchoseReply(view(raw),0x11,20,0x67,11),null);
  assert.deepEqual(codec.decodeMchoseReply(view(raw.slice(1)),0x11,20,6,11),new Uint8Array(11).fill(0x5a));
  assert.equal(codec.decodeMchoseReply(view(raw.slice(2)),0x11,20,6,11),null);
});

test('connect reads actual profile, link, independent axes and telemetry before exposing controls',async()=>{
  const d=new Device(),s=session(d);assert.equal(d.sent.length,0);const state=await s.connect();
  assert.equal(state.model,'MCHOSE A7 V2 Ultra+');assert.equal(state.connection,'receiver');assert.equal(state.writeMode,'experimental-device');
  assert.equal(state.dpi.current,1600);assert.equal(state.dpi.axes,'x');assert.equal(state.telemetry.dpiY,1650);assert.equal(state.activeDpiStage.current,3);assert.equal(state.pollingRate.current,1000);
  assert.equal(state.liftOffDistance.current,0.7);assert.equal(state.motionSync.current,true);assert.equal(state.angleSnapping.current,false);assert.equal(state.debounce.current,9);assert.equal(state.sleepTimeout.current,17);
  assert.equal(state.telemetry.activeProfile,3);assert.equal(state.telemetry.batteryPercent,83);assert.equal(state.telemetry.charging,true);assert.equal(d.writes().length,0);
  state.dpi.current=42;state.telemetry.dpiStages[0].x=42;assert.equal((await s.read()).dpi.current,1600);await s.disconnect();
});

test('both short report lengths and native/payload-only DataViews work',async()=>{
  for(const count of [20,64])for(const native of [true,false]){
    const d=new Device();d.collections=[collection(count)];d.native=native;const s=session(d);assert.equal((await s.connect()).dpi.current,1600);await s.disconnect();
  }
});

test('unknown GET06 model reads current values but cannot inherit another model ranges by product name',async()=>{
  const d=new Device();d.mouseId=0x7777;d.productName='MCHOSE A7 V2 Ultra+';const s=session(d),state=await s.connect();
  assert.equal(state.writeMode,'read-only');assert.equal(state.telemetry.dpiX,1600);assert.equal(state.dpi,undefined);assert.equal(state.pollingRate,undefined);
  assert.equal(state.dpiStageControls,undefined);
  await assert.rejects(s.setDpi(800,{confirm:true}),/model/);assert.equal(d.writes().length,0);await s.disconnect();
});

test('wrong command echoes and half-written bodies are polled until two current bodies agree',async()=>{
  const d=new Device();d.readReplies=[{command:0x67},{body:new Uint8Array(11)},undefined,undefined,{command:0x06},command=>({command,body:new Uint8Array(63)}),undefined,undefined];
  const s=session(d);assert.equal((await s.connect()).dpi.current,1600);assert.ok(d.receiveCount>=8);assert.equal(d.writes().length,0);await s.disconnect();
});

test('DPI edit changes only targeted X bytes and preserves full other-link/Y/button/reserved configuration',async()=>{
  const d=new Device(),s=session(d);await s.connect();const before=d.raw.slice();
  const state=await s.setDpi(650,{confirm:true});const expected=before.slice();put16(expected,8,650);
  assert.equal(state.dpi.current,650);assert.equal(state.telemetry.dpiY,1650);assert.deepEqual(d.raw,expected);
  assert.equal(d.writes().length,1);assert.deepEqual(d.writes()[0].bytes,Uint8Array.from([0x57,...expected]));
  const state2=await s.setDpiStage(1,1250,{confirm:true});put16(expected,4,1250);assert.deepEqual(d.raw,expected);assert.equal(state2.dpi.current,650);await s.disconnect();
});

test('valid stored MCHOSE stages stay editable when current DPI or active index is unavailable',async()=>{
  for(const fault of ['odd-current','unknown-active']){
    const d=new Device();
    if(fault==='odd-current')put16(d.raw,8,653);
    else d.raw[2]=(d.raw[2]&0xf0)|15;
    const s=session(d),state=await s.connect(),before=d.raw.slice();
    assert.equal(state.dpi,undefined);
    assert.equal(state.telemetry.activeStage,fault==='odd-current'?3:undefined);
    assert.equal(state.telemetry.dpiX,fault==='odd-current'?653:undefined);
    assert.deepEqual(state.dpiStageControls.stages.map(row=>row.stage),fault==='odd-current'?[1,2,4]:[1,2,3,4]);
    assert.equal(state.dpiStageControls.axes,'x');
    assert.equal(canApplyHardwareValue(state,'dpi',1250),false);
    assert.equal(canApplyHardwareValue(state,'dpiStage',1250,1),true);
    assert.equal(canApplyHardwareValue(state,'dpiStage',1250,5),false);
    if(fault==='odd-current')assert.equal(canApplyHardwareValue(state,'dpiStage',1250,3),false);
    else assert.equal(state.activeDpiStage,undefined);
    assert.equal(canDispatchHardwareWrite(state,s,'dpiStage',1250,1),true);
    const after=await performHardwareWrite(s,'dpiStage',1250,1),expected=before.slice();put16(expected,4,1250);
    assert.deepEqual(d.raw,expected);assert.equal(d.writes().length,1);
    assert.deepEqual(after.telemetry.dpiStages[0],{x:1250,y:450});
    assert.equal(after.telemetry.activeStage,state.telemetry.activeStage);
    assert.equal(after.telemetry.dpiX,state.telemetry.dpiX);assert.equal(after.dpi,undefined);
    await s.disconnect();
  }
});

test('native MCHOSE requests use registered handlers, preserve all bytes and invalidate old revisions',async()=>{
  const d=new Device(),s=session(d),initial=await s.connect();
  s.setDpiStage=()=>{throw new Error('Native dispatch selected a legacy setter');};
  const bank=initial.dpiControl.observed;
  assert.equal(bank.enabledSlots.length,4);
  assert.equal(bank.target.profileId,'2');assert.equal(bank.target.linkId,'receiver');
  const same=await s.read();
  assert.deepEqual(same.dpiControl.operations[0].expected,initial.dpiControl.operations[0].expected);
  const request=makeDpiSlotRequest(dpiSlotOffer(initial.dpiControl,1),1250),before=d.raw.slice();
  const result=await s.dpiOperations.execute(request),expected=before.slice();put16(expected,4,1250);
  assert.equal(result.kind,'confirmed');assert.equal(result.mutation,'issued');
  assert.deepEqual(d.raw,expected);assert.equal(d.writes().length,1);
  const sent=d.sent.length;
  assert.equal((await s.dpiOperations.execute(request)).kind,'conflict');
  assert.equal(d.sent.length,sent,'old revision is rejected before any protocol request');
  const noop=await s.dpiOperations.execute(makeDpiSlotRequest(dpiSlotOffer(result.state.dpiControl,1),1250));
  assert.equal(noop.kind,'confirmed');assert.equal(noop.mutation,'noop');assert.equal(d.writes().length,1);
  await s.disconnect();
});

test('native queued requests revalidate after acquiring the existing MCHOSE transaction queue',async()=>{
  const d=new Device(),s=session(d),state=await s.connect();
  const first=makeDpiSlotRequest(dpiSlotOffer(state.dpiControl,1),1250),second=makeDpiSlotRequest(dpiSlotOffer(state.dpiControl,2),950);
  const results=await Promise.all([s.dpiOperations.execute(first),s.dpiOperations.execute(second)]);
  assert.equal(results[0].kind,'confirmed');assert.equal(results[1].kind,'conflict');
  assert.equal(d.writes().length,1);assert.equal(codec.decodeSettings(view(d.raw)).xDpi[1],800);
  await s.disconnect();
});

test('native readback failure retains uncertainty for ignored SET and protected Y or opaque-byte drift',async()=>{
  for(const fault of ['ignore','opaque','y']){
    const d=new Device(),s=session(d),state=await s.connect();
    if(fault==='ignore')d.ignoreWrites=true;
    if(fault==='opaque')d.corruptWrite=true;
    if(fault==='y'){
      const send=d.sendFeatureReport.bind(d);
      d.sendFeatureReport=async(...args)=>{await send(...args);if(d.command===0x57)put16(d.raw,51,900);};
    }
    const result=await s.dpiOperations.execute(makeDpiSlotRequest(dpiSlotOffer(state.dpiControl,1),1250));
    assert.equal(result.kind,'uncertain');assert.equal(result.phase,'readback');
    assert.equal(result.state,undefined);assert.equal(d.writes().length,1);
    await s.disconnect();
  }
});

test('an offer from a previous MCHOSE session cannot write the same physical endpoint after reconnect',async()=>{
  const d=new Device(),old=session(d),state=await old.connect(),request=makeDpiSlotRequest(dpiSlotOffer(state.dpiControl,1),1250);
  await old.disconnect();
  const replacement=session(d);await replacement.connect();const before=d.sent.length;
  assert.equal((await replacement.dpiOperations.execute(request)).kind,'conflict');
  assert.equal(d.sent.length,before);assert.equal(d.writes().length,0);
  await replacement.disconnect();
});

test('polling and active stage edit only the current link while retaining its other nibble',async()=>{
  for(const mode of [0,1]){
    const d=new Device();d.mode=mode;if(mode===0)d.productId=0x4021;const s=session(d);await s.connect();const before=d.raw.slice(),byte=mode?2:1;
    await s.setPollingRate(500,{confirm:true});before[byte]=(before[byte]&15)|0x10;assert.deepEqual(d.raw,before);
    await s.setActiveDpiStage(4,{confirm:true});before[byte]=(before[byte]&0xf0)|3;assert.deepEqual(d.raw,before);await s.disconnect();
  }
});

test('debounce, sleep, lift-off and processing writes preserve unrelated settings',async()=>{
  const d=new Device(),s=session(d);await s.connect();const expected=d.raw.slice();
  await s.setDebounce(7,{confirm:true});expected[18]=7;assert.deepEqual(d.raw,expected);
  await s.setSleepTimeout(23,{confirm:true});expected[19]=23;assert.deepEqual(d.raw,expected);
  await s.setLiftOffDistance(1,{confirm:true});expected[17]=(expected[17]&0xfc)|1;assert.deepEqual(d.raw,expected);
  await s.setMotionSync(false,{confirm:true});expected[17]&=~16;assert.deepEqual(d.raw,expected);
  await s.setAngleSnapping(true,{confirm:true});expected[17]|=8;assert.deepEqual(d.raw,expected);
  const performance=d.writes().filter(row=>row.bytes[0]===0x42);assert.deepEqual([...performance[1].bytes.slice(1,10)],[1,0,0,2,0,0,0,0,0]);await s.disconnect();
});

test('two-level LOD models use real indices 1 and 2 and keep source limits',async()=>{
  const d=new Device();d.mouseId=0x4018;d.raw[17]=0x81;const s=session(d);const state=await s.connect();assert.deepEqual(state.liftOffDistance,{current:1,options:[1,2]});assert.equal(state.dpi.max,26000);
  await s.setLiftOffDistance(2,{confirm:true});assert.equal(d.raw[17],0x82);await assert.rejects(s.setLiftOffDistance(0.7,{confirm:true}),/Unsupported/);await s.disconnect();
});

test('unchanged requests perform fresh reads but do not write; invalid values and missing consent do not dispatch',async()=>{
  const d=new Device(),s=session(d);await s.connect();await s.setDpi(1600,{confirm:true});assert.equal(d.writes().length,0);const count=d.sent.length;
  for(const promise of [s.setDpi(1600),s.setDpi(653,{confirm:true}),s.setDpiStage(0,800,{confirm:true}),s.setPollingRate(250,{confirm:true}),s.setDebounce(21,{confirm:true}),s.setMotionSync('true',{confirm:true})])await assert.rejects(promise);
  assert.equal(d.sent.length,count);await s.disconnect();
  const denied=new Device(),unconfirmed=runtime.createMchoseSession(denied,{});await assert.rejects(unconfirmed.connect(),/confirmation/);assert.equal(denied.opens,0);assert.equal(denied.sent.length,0);
});

test('fresh full configuration preflight detects external changes and requires refresh without overwriting',async()=>{
  const d=new Device(),s=session(d);await s.connect();d.raw[44]^=1;
  await assert.rejects(s.setDpi(800,{confirm:true}),/changed since/);assert.equal(d.writes().length,0);
  await assert.rejects(s.setDpi(800,{confirm:true}),/Refresh/);await s.read();await s.setDpi(800,{confirm:true});assert.equal(d.writes().length,1);await s.disconnect();
});

test('queued edits cannot reuse the previous displayed snapshot after the first write',async()=>{
  const d=new Device(),s=session(d);await s.connect();const first=s.setDpi(800,{confirm:true}),second=s.setPollingRate(500,{confirm:true});
  const results=await Promise.allSettled([first,second]);assert.equal(results[0].status,'fulfilled');assert.equal(results[1].status,'rejected');assert.equal(d.writes().length,1);await s.disconnect();
});

test('ignored writes and corruption of preserved bytes fail whole-body readback and never retry SET',async()=>{
  for(const fault of ['ignoreWrites','corruptWrite']){
    const d=new Device(),s=session(d);await s.connect();d[fault]=true;await assert.rejects(s.setDpi(800,{confirm:true}),/readback mismatch/);assert.equal(d.writes().length,1);await assert.rejects(s.read(),/readback mismatch/);await s.disconnect();assert.equal(d.closes,1);
  }
});

test('a newly paired model or link cannot receive an edit for the previously displayed mouse',async()=>{
  const d=new Device(),s=session(d);await s.connect();d.mouseId=0x4018;await assert.rejects(s.setDpi(800,{confirm:true}),/mouse or connection changed/);assert.equal(d.writes().length,0);await s.disconnect();
});

for(const phase of ['connect','read','preflight'])test(`identity brackets ${phase} settings reads to detect receiver handoffs`,async()=>{
  const d=new Device(),s=session(d);if(phase!=='connect')await s.connect();
  let publications=0;s.addEventListener('statechange',()=>publications++);
  const send=d.sendFeatureReport.bind(d);
  d.sendFeatureReport=async(id,frame)=>{await send(id,frame);if(d.command===0x67)d.mouseId=0x4018;};
  const operation=phase==='connect'?s.connect():phase==='read'?s.read():s.setDpi(650,{confirm:true});
  await assert.rejects(operation,/mouse or connection changed/);assert.equal(publications,0);assert.equal(d.writes().length,0);await s.disconnect();
});

for(const timing of ['after SET57','during readback'])test(`receiver handoff ${timing} prevents write success and never retries SET`,async()=>{
  const d=new Device(),s=session(d);await s.connect();let publications=0,hasWritten=false;
  s.addEventListener('statechange',()=>publications++);const send=d.sendFeatureReport.bind(d);
  d.sendFeatureReport=async(id,frame)=>{
    await send(id,frame);if(d.command===0x57){hasWritten=true;if(timing==='after SET57')d.mouseId=0x4018;}
    if(hasWritten&&timing==='during readback'&&d.command===0x67)d.mouseId=0x4018;
  };
  await assert.rejects(s.setDpi(650,{confirm:true}),/mouse or connection changed/);
  assert.equal(publications,0);assert.equal(d.writes().length,1);await assert.rejects(s.read(),/mouse or connection changed/);assert.equal(d.writes().length,1);await s.disconnect();
});

test('identity checks tolerate changing battery, firmware and reserved telemetry while retaining model and connection',async()=>{
  const d=new Device();const receive=d.receiveFeatureReport.bind(d);let identityReads=0,lastBattery=0,lastFirmware=0;
  d.receiveFeatureReport=async id=>{
    const result=await receive(id);if(d.command!==0x06)return result;
    const storage=Uint8Array.from(new Uint8Array(result.buffer,result.byteOffset,result.byteLength));
    identityReads++;lastBattery=70+identityReads%20;lastFirmware=0xdead0000+identityReads;
    const decoded=Uint8Array.from(storage.slice(2,13),value=>value^255);
    new DataView(decoded.buffer).setUint32(4,lastFirmware,true);decoded[8]=(decoded[8]&0xf0)|(identityReads%16);decoded[9]=lastBattery;decoded[10]=identityReads%2;
    storage.set(Uint8Array.from(decoded,value=>value^255),2);return new DataView(storage.buffer);
  };
  const s=session(d);const initial=await s.connect();assert.equal(initial.model,'MCHOSE A7 V2 Ultra+');assert.equal(initial.telemetry.batteryPercent,lastBattery);
  const state=await s.setDpi(650,{confirm:true});assert.equal(state.dpi.current,650);assert.equal(state.telemetry.batteryPercent,lastBattery);assert.equal(state.telemetry.firmware,`0x${lastFirmware.toString(16)}`);assert.equal(d.writes().length,1);await s.disconnect();
});

test('cancel aborts a pending receive and prevents queued writes even when the old receive later resolves',async()=>{
  const d=new Device(),s=session(d);await s.connect();let release;d.receiveBarrier=new Promise(resolve=>{release=resolve;});const before=d.receiveCount;
  const reading=s.read(),writing=s.setDpi(800,{confirm:true});
  while(d.receiveCount===before)await new Promise(resolve=>setTimeout(resolve,1));s.cancel();
  const results=await Promise.allSettled([reading,writing]);assert.ok(results.every(row=>row.status==='rejected'));release();await s.disconnect();assert.equal(d.writes().length,0);assert.equal(d.closes,1);
});

test('open timeout still closes a late open and never closes somebody else’s device',async()=>{
  const d=new Device();let release;d.openBarrier=new Promise(resolve=>{release=resolve;});const s=runtime.createMchoseSession(d,{...options,timeoutMs:20});await assert.rejects(s.connect(),/timed out/);release();await new Promise(resolve=>setTimeout(resolve,5));await s.disconnect();assert.equal(d.closes,1);assert.equal(d.sent.length,0);
  const owned=new Device();owned.opened=true;const other=session(owned);await assert.rejects(other.connect(),/already open/);assert.equal(owned.closes,0);
});

function buttonDevice(){
  const d=new Device();
  // Hardware-documented factory pattern: default left/middle/right/DPI,
  // keyboard F9/F10 on forward/back. Separate from the production codecs.
  d.raw.set([0,0,0,0, 0x10,0,0,0, 0x20,0,0,0, 0x32,0,0x42,0, 0x42,0,0x43,0, 0x50,0,0,0],20);
  return d;
}

test('M HUB button codec uses independent UI-to-wire order and big-endian three-byte values',()=>{
  const order=[0,2,1,4,3,5];
  for(let id=1;id<=6;id++){
    assert.deepEqual([...codec.encodeMchoseButton(id,3,0xcd0000)],[order[id-1],0,3,0xcd,0,0]);
    const d=buttonDevice(),before=d.raw.slice(),parsed=codec.decodeSettings(view(d.raw)),after=codec.patchMchoseButton(parsed,id,1,0x00fe00);
    const expected=before.slice();expected.set([(order[id-1]<<4)|1,0,0xfe,0],20+order[id-1]*4);
    assert.deepEqual(after.raw,expected);assert.deepEqual(d.raw,before);
  }
  for(const args of [[0,1,1],[7,1,1],[1,16,1],[1,1,-1],[1,1,0x1000000]])assert.throws(()=>codec.encodeMchoseButton(...args));
  assert.equal(codec.mchoseButtonActionId({type:5,value:Uint8Array.from([1,0,0])}),'dpi.cycle');
  assert.equal(codec.mchoseButtonActionId({type:1,value:Uint8Array.from([1,0,0])}),'mouse.left');
  assert.equal(codec.mchoseButtonActionId({type:4,value:Uint8Array.from([1,0,0])}),'custom-4-010000');
  assert.equal(codec.mchoseButtonActionId({type:0,value:Uint8Array.from([1,0,0])}),'custom-0-010000');
});

test('button state normalizes physical labels, preserves unknown macro references, and gates malformed or unknown models',async()=>{
  const d=buttonDevice();d.raw.set([0x54,0xab,0xcd,0xef],40);
  const s=session(d),state=await s.connect();
  assert.deepEqual(state.buttonActions.buttons.map(row=>row.id),[1,2,3,4,5,6]);
  assert.equal(state.buttonActions.buttons[3].current,'keyboard.combo');assert.deepEqual(state.buttonActions.buttons[3].keyboard,{usage:0x43,modifiers:0});
  assert.equal(state.buttonActions.buttons[4].current,'keyboard.combo');assert.deepEqual(state.buttonActions.buttons[4].keyboard,{usage:0x42,modifiers:0});
  assert.equal(state.buttonActions.buttons[5].current,'custom-4-abcdef');assert.ok(state.buttonActions.buttons[5].options.includes('mouse.right'));
  assert.deepEqual(state.telemetry.buttonAssignments[4],{id:5,type:2,data:[0,0x42,0]});
  assert.equal(state.macros,undefined);assert.equal(state.buttonActions.macro,undefined);
  assert.equal(state.buttonActions.keyboard.modifierMask,15);assert.ok(state.buttonActions.keyboard.usages.every(row=>typeof row.label.en==='string'));
  state.buttonActions.buttons[0].options.push('injected');assert.ok(!(await s.read()).buttonActions.buttons[0].options.includes('injected'));await s.disconnect();
  for(const invalid of ['model','order']){
    const d2=buttonDevice();if(invalid==='model')d2.mouseId=0x7777;else d2.raw[24]=0x70;
    const s2=session(d2),state2=await s2.connect();assert.equal(state2.buttonActions,undefined);
    await assert.rejects(s2.setButtonAction(5,'mouse.right',{confirm:true}));assert.equal(d2.writes().length,0);await s2.disconnect();
  }
});

test('all fixed button actions use standalone SET52 and preserve full configuration on both links',async()=>{
  const vectors=[['mouse.default',0,0],['mouse.left',1,0x010000],['mouse.right',1,0x020000],['mouse.middle',1,0x040000],['mouse.back',1,0x080000],['mouse.forward',1,0x100000],['mouse.scroll-up',1,0x000200],['mouse.scroll-down',1,0x00fe00],['media.play-pause',3,0xcd0000],['media.next',3,0xb50000],['media.previous',3,0xb60000],['media.volume-up',3,0xe90000],['media.volume-down',3,0xea0000],['media.mute',3,0xe20000],['media.stop',3,0xb70000],['dpi.cycle',5,0x010000],['dpi.up',5,0x020000],['dpi.down',5,0x030000],['mouse.disabled',9,0xffffff]];
  assert.deepEqual(codec.MCHOSE_BUTTON_ACTIONS.map(row=>[row.id,row.type,row.value]),vectors);
  for(const mode of [0,1]){
    const d=buttonDevice();d.mode=mode;if(mode===0)d.productId=0x4021;d.raw.set([0x54,0xab,0xcd,0xef],40);
    const s=session(d);await s.connect();let expected=d.raw.slice();
    for(const [action,type,value] of vectors){
      const state=await s.setButtonAction(5,action,{confirm:true});
      expected.set([0x30|type,value>>>16,(value>>>8)&255,value&255],32);
      assert.deepEqual(d.raw,expected);assert.equal(state.buttonActions.buttons[4].current,action);
      const packet=d.writes().at(-1);assert.equal(packet.id,0x12);assert.equal(packet.wire.length,64);
      assert.deepEqual([...packet.bytes.slice(0,7)],[0x52,3,0,type,value>>>16,(value>>>8)&255,value&255]);
      assert.ok(packet.bytes.slice(7).every(value=>value===0));
    }
    assert.equal(d.writes().length,vectors.length);assert.ok(d.writes().every(row=>row.bytes[0]===0x52));await s.disconnect();
  }
});

test('each of the six physical buttons targets its own record, including factory-default restore',async()=>{
  const order=[0,2,1,4,3,5];
  for(let id=1;id<=6;id++){
    const d=buttonDevice();d.raw.set([0x41,1,0,0],36); // spare left-click binding
    const s=session(d);await s.connect();const expected=d.raw.slice(),offset=20+order[id-1]*4;
    await s.setButtonAction(id,'mouse.middle',{confirm:true});expected.set([(order[id-1]<<4)|1,4,0,0],offset);assert.deepEqual(d.raw,expected);
    await s.setButtonAction(id,'mouse.default',{confirm:true});expected.set([order[id-1]<<4,0,0,0],offset);assert.deepEqual(d.raw,expected);await s.disconnect();
  }
});

test('last-left protection understands factory default, exact type/value and current queued snapshots',async()=>{
  const d=buttonDevice(),s=session(d),state=await s.connect(),sent=d.sent.length;
  assert.deepEqual(state.buttonActions.buttons[0].options,['mouse.default','mouse.left']);
  await assert.rejects(s.setButtonAction(1,'mouse.right',{confirm:true}),/left-click/);
  await assert.rejects(s.setKeyboardBinding(1,{usage:4,modifiers:0},{confirm:true}),/left-click/);assert.equal(d.sent.length,sent);
  await s.setButtonAction(5,'mouse.left',{confirm:true});await s.setButtonAction(1,'mouse.right',{confirm:true});
  assert.ok(!(await s.read()).buttonActions.buttons[4].options.includes('mouse.default'));
  await assert.rejects(s.setButtonAction(5,'mouse.default',{confirm:true}),/left-click/);
  await s.setButtonAction(1,'mouse.default',{confirm:true});await s.setButtonAction(5,'mouse.default',{confirm:true});await s.disconnect();
  const noLeft=buttonDevice();noLeft.raw.set([5,1,0,0],20); // DPI cycle is not left click.
  const repair=session(noLeft),broken=await repair.connect();assert.deepEqual(broken.buttonActions.buttons[4].options,['mouse.left']);
  await assert.rejects(repair.setButtonAction(5,'mouse.right',{confirm:true}),/left-click/);await repair.setButtonAction(5,'mouse.left',{confirm:true});await repair.disconnect();
});

test('keyboard binding has reviewed usages/modifiers, snapshots caller input, and verifies every byte',async()=>{
  const d=buttonDevice(),s=session(d);await s.connect();const expected=d.raw.slice();
  const binding={usage:6,modifiers:1};const pending=s.setKeyboardBinding(5,binding,{confirm:true});binding.usage=4;binding.modifiers=0;
  const state=await pending;expected.set([0x32,1,6,0],32);assert.deepEqual(d.raw,expected);assert.deepEqual(state.buttonActions.buttons[4].keyboard,{usage:6,modifiers:1});
  await s.setKeyboardBinding(5,{usage:40,modifiers:9},{confirm:true});expected.set([0x32,9,40,0],32);assert.deepEqual(d.raw,expected);
  const count=d.sent.length;
  for(const invalid of [{usage:0,modifiers:0},{usage:50,modifiers:0},{usage:100,modifiers:0},{usage:4,modifiers:16},{usage:4.5,modifiers:0},null])await assert.rejects(s.setKeyboardBinding(5,invalid,{confirm:true}));
  await assert.rejects(s.setKeyboardBinding(5,{usage:4,modifiers:0}));await assert.rejects(s.setButtonAction(5,'keyboard.combo',{confirm:true}));assert.equal(d.sent.length,count);await s.disconnect();
});

test('button no-ops read freshly without SET and stale/queued/profile changes cannot overwrite settings',async()=>{
  const d=buttonDevice(),s=session(d);await s.connect();await s.setButtonAction(1,'mouse.default',{confirm:true});assert.equal(d.writes().length,0);
  d.raw[32]^=1;await assert.rejects(s.setButtonAction(5,'mouse.right',{confirm:true}),/changed since/);assert.equal(d.writes().length,0);await s.read();
  const results=await Promise.allSettled([s.setButtonAction(5,'mouse.right',{confirm:true}),s.setKeyboardBinding(4,{usage:4,modifiers:0},{confirm:true})]);
  assert.equal(results[0].status,'fulfilled');assert.equal(results[1].status,'rejected');assert.equal(d.writes().length,1);await s.read();
  d.raw[0]++;await assert.rejects(s.setButtonAction(4,'mouse.right',{confirm:true}),/changed since/);assert.equal(d.writes().length,1);await s.disconnect();
});

test('SET52 ignores no fault: missed writes, opaque drift and receiver handoff fail without publishing success or retry',async()=>{
  for(const fault of ['ignoreWrites','corruptWrite','handoff']){
    const d=buttonDevice(),s=session(d);await s.connect();let published=0;s.addEventListener('statechange',()=>published++);
    if(fault==='handoff'){const send=d.sendFeatureReport.bind(d);d.sendFeatureReport=async(...args)=>{await send(...args);if(d.command===0x52)d.mouseId=0x4018;};}else d[fault]=true;
    await assert.rejects(s.setButtonAction(5,'mouse.right',{confirm:true}),/readback mismatch|mouse or connection changed/);
    assert.equal(d.writes().length,1);assert.equal(published,0);await assert.rejects(s.read());assert.equal(d.writes().length,1);await s.disconnect();
  }
});

// Queue #6, audits/mchose/AUDIT.json: four of MCHOSE's twelve read-path throws are value
// checks the audit graded 已证实 degradable, and they live in the session's stability
// predicates rather than in the codec. Today each one retries twelve times and then
// throws 'did not return stable settings', so the device disappears.
test('an unrecorded MCHOSE link mode keeps the device and withholds only what the link selects',async()=>{
  const d=new Device();d.mode=2;const s=session(d);try{
    const state=await s.connect();
    assert.equal(state.connection,'unknown','neither wired nor receiver may be assumed');
    assert.match(state.settingsTarget,/link:unknown/);
    assert.equal(state.writeMode,'read-only');
    for(const key of ['dpi','activeDpiStage','pollingRate','dpiStageControls'])assert.equal(state[key],undefined,`${key} is selected by the link`);
    assert.equal(state.telemetry.pollingRateHz,undefined);assert.equal(state.telemetry.dpiX,undefined);assert.equal(state.telemetry.activeStage,undefined);
    // Everything the link does not select still reads.
    assert.deepEqual(state.telemetry.dpiStages.map(row=>row.x),[400,800,1600,3200]);
    assert.equal(state.debounce.current,9);assert.equal(state.sleepTimeout.current,17);
    const issue=(state.featureIssues??[]).find(row=>row.feature==='profile'||row.feature==='sensor');
    assert.ok(issue,'the unread field is named');assert.match(issue.message,/link mode 2/);
    const before=d.sent.length;await assert.rejects(s.setDpi(800,{confirm:true}),/read-only/);assert.equal(d.sent.length,before);
  }finally{await s.disconnect();}
});
test('an MCHOSE link reported disconnected is not treated as connected',async()=>{
  const d=new Device();d.linkStatus=0;const s=session(d);try{
    const state=await s.connect();
    assert.equal(state.writeMode,'read-only');
    assert.equal(state.connection,'receiver','the mode is still known, only the status is not');
    for(const key of ['dpi','activeDpiStage','pollingRate'])assert.equal(state[key],undefined);
    assert.deepEqual(state.telemetry.dpiStages.map(row=>row.x),[400,800,1600,3200],'the stored table is independent of the link');
    assert.ok((state.featureIssues??[]).some(row=>/link status/.test(row.message)));
  }finally{await s.disconnect();}
});
test('an out-of-range MCHOSE stage count withholds the whole DPI table, never a short one',async()=>{
  const d=new Device();d.raw[16]=7;const s=session(d);try{
    const state=await s.connect();
    assert.equal(state.writeMode,'read-only');
    for(const key of ['dpi','activeDpiStage','dpiStageControls'])assert.equal(state[key],undefined);
    for(const key of ['dpiStages','dpiX','dpiY','activeStage'])assert.equal(state.telemetry[key],undefined,`${key} must not be published from an unusable count`);
    assert.equal(state.pollingRate.current,1000,'the rate is independent of the stage count');
    assert.equal(state.debounce.current,9);
    const issue=(state.featureIssues??[]).find(row=>row.feature==='dpi');
    assert.ok(issue);assert.match(issue.message,/7/);
  }finally{await s.disconnect();}
});
test('a zero X on an enabled MCHOSE stage withholds the table; a disabled slot or Y does not',async()=>{
  const d=new Device();put16(d.raw,6,0);const s=session(d);try{
    const state=await s.connect();
    assert.equal(state.writeMode,'read-only');
    assert.equal(state.telemetry.dpiStages,undefined,'a short table would renumber the stages');
    const issue=(state.featureIssues??[]).find(row=>row.feature==='dpi');
    assert.ok(issue);assert.match(issue.message,/stage 2/);
  }finally{await s.disconnect();}
  // Count is 4, so slot 5 is not enabled; and the Y table is not part of this check.
  const ok=new Device();put16(ok.raw,12,0);put16(ok.raw,51,0);const s2=session(ok);try{
    const state=await s2.connect();
    assert.equal(state.writeMode,'experimental-device','a disabled slot and a zero Y are not issues');
    assert.equal(state.featureIssues,undefined);
    assert.equal(state.dpi.current,1600);
    assert.equal(state.telemetry.dpiStages.length,4);
  }finally{await s2.disconnect();}
});
