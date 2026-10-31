import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';

const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});
after(()=>vite.close());
const codec=await vite.ssrLoadModule('/lib/protocols/pulsar-cmouse-codec.ts');
const buttons=await vite.ssrLoadModule('/lib/protocols/pulsar-cmouse-buttons.ts');
const candidates=await vite.ssrLoadModule('/lib/protocols/pulsar-cmouse-candidates.ts');
const {matchPulsarCAdapter,createPulsarCSession}=await vite.ssrLoadModule('/lib/protocols/pulsar-cmouse-session.ts');
const yes={confirm:true};
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
// Synthetic fixtures use independently stated official packet/EEPROM facts.
// No vendor application or device firmware is executed by these tests.
function finish(data){data[15]=(0x55-8-data.slice(0,15).reduce((a,b)=>a+b,0))&255;return data;}
function reply(q,data=[],status=0){const b=new Uint8Array(16);b.set([q[0],status,q[2],q[3],q[0]===8?q[4]:0]);b.set(data,5);return finish(b);}
function record(data){return [...data,(0x55-data.reduce((a,b)=>a+b,0))&255];}
function channel(){const r=()=>[{reportId:8,items:[{reportSize:8,reportCount:16}]}];return {usagePage:0xff02,usage:2,inputReports:r(),outputReports:r(),featureReports:[],children:[]};}
class Mouse extends EventTarget {
  vendorId=0x3710;productId=0x3506;productName='Pulsar mouse';collections=[channel()];opened=false;opens=0;closes=0;sent=[];mid=1;cid=87;type=3;profile=0;online=1;busy=0;rfid=[1,2,3];memory=new Uint8Array(7000);
  constructor(sensor='pulsar x1'){
    super();this.mid=sensor==='3955'?101:sensor==='3950'?68:1;
    this.memory.set([1,84,3,82,1,84,0xaa,0xbb,0xcc,0xdd,1,84]);
    const rows=sensor==='pulsar x1'?[[39,39,0],[79,159,0],[159,159,0]]:[[7,7,0],[15,31,0],[31,31,0]];
    for(let index=0;index<8;index++){
      this.memory.set(record(rows[index%3]),12+index*4);
      this.memory.set(record([index*20,10,50]),44+index*4);
      this.memory.set(record(index===1?[31,3,63,6,0]:[143,1,143,1,0]),6912+index*6);
    }
    this.memory.set([5,80,0,85,6,79,0,85,0,85],169);
  }
  async open(){this.opens++;if(this.onOpen)await this.onOpen();this.opened=true;}
  async close(){this.closes++;this.opened=false;}
  emit(frame,id=8){const backing=new Uint8Array(30);backing.set(frame,5);const event=new Event('inputreport');Object.assign(event,{device:this,reportId:id,data:new DataView(backing.buffer,5,frame.length)});this.dispatchEvent(event);}
  response(q){switch(q[0]){
    case 1:return reply(q,[0,0,0,0,this.cid,this.mid,this.type,0]);
    case 3:return reply(q,[this.online,...this.rfid,this.busy]);
    case 14:return reply(q,[this.profile],this.fixedProfile?1:0);
    case 8:return reply(q,this.memory.slice((q[2]<<8)+q[3],(q[2]<<8)+q[3]+q[4]),this.noControls&&q[2]===0&&q[3]===169?1:0);
    case 7:{const ack=reply(q);ack[3]=0;ack[4]=0;return finish(ack);}
    default:assert.fail(`Unexpected cMouse command ${q[0]}`);
  }}
  async sendReport(id,data){
    assert.equal(id,8);assert.equal(this.opened,true);const q=Uint8Array.from(data);assert.equal(q.length,16);assert.equal((q.reduce((a,b)=>a+b,8)&255),0x55);this.sent.push([...q]);
    if(this.onSend&&await this.onSend(q)===false)return;
    if(q[0]===7){if(!this.ignoreWrite)this.memory.set(q.slice(5,5+q[4]),(q[2]<<8)+q[3]);this.afterWrite?.(q);}
    this.emit(this.transform?this.transform(this.response(q),q):this.response(q));
  }
  writes(){return this.sent.filter(q=>q[0]===7);}
}
const sessionFor=(mouse,options={})=>createPulsarCSession(mouse,{confirmRead:true,timeoutMs:70,...options});
async function connected(sensor='pulsar x1',options={}){const d=new Mouse(sensor);Object.assign(d,options);const s=sessionFor(d);const state=await s.connect();return {d,s,state};}

test('current official cMouse candidates are protocol candidates, not asserted model verification',()=>{
  assert.equal(candidates.PULSAR_C_CANDIDATES.length,62);assert.equal(candidates.PULSAR_C_IDENTITIES.length,136);
  for(const row of candidates.PULSAR_C_CANDIDATES){const d=new Mouse();d.productId=row.productId;assert.equal(matchPulsarCAdapter(d)?.adapterId,'pulsar-cmouse-config');}
  for(const row of candidates.PULSAR_C_IDENTITIES)assert.deepEqual(candidates.getPulsarCIdentity(row.cid,row.mid),row);
  for(const [vid,pid] of [[0x3554,0xf517],[0x3710,0xffff],[0x1234,0x3506]]){const d=new Mouse();d.vendorId=vid;d.productId=pid;assert.equal(matchPulsarCAdapter(d),null);}
  const d=new Mouse();d.collections[0].usagePage=0xff88;d.collections[0].usage=19;d.collections[0].inputReports[0].items=[];assert.ok(matchPulsarCAdapter(d));
  d.collections[0].outputReports=[];assert.equal(matchPulsarCAdapter(d),null);
});
test('request bytes include report ID in checksum and use big-endian address',()=>{
  assert.deepEqual([...codec.encodePulsarCRead(0x1b00,6)],[8,0,27,0,6,0,0,0,0,0,0,0,0,0,0,36]);
  assert.deepEqual([...codec.encodePulsarCHandshake(Uint8Array.of(1,2,3,4))],[1,0,0,0,8,1,2,3,4,0,0,0,0,0,0,58]);
  assert.equal(codec.encodePulsarCOnline(true)[4],0);assert.equal(codec.encodePulsarCOnline(true)[5],1);
  for(const [address,count] of [[0,0],[65535,2],[-1,4],[0,11]])assert.throws(()=>codec.encodePulsarCRead(address,count));
  for(const [address,length] of [[2,2],[11,2],[167,2],[181,2],[76,4],[6913,6],[0,8],[97,4],[124,4]])assert.throws(()=>codec.encodePulsarCWrite(address,Uint8Array.from(record(new Array(length-1).fill(0)))));
});
test('source boundary vectors cover all three distinct sensor layouts',()=>{
  const x1=candidates.getPulsarCIdentity(87,1),p50=candidates.getPulsarCIdentity(87,68),p55=candidates.getPulsarCIdentity(87,101);
  for(const [value,raw] of [[10,[0,0,0,85]],[10000,[231,231,204,187]],[10050,[0,0,34,51]],[30000,[143,143,102,209]],[30100,[100,100,51,90]],[32000,[119,119,51,52]]]){
    assert.deepEqual([...codec.encodePulsarCDpi(value,value,x1)],raw);assert.deepEqual(codec.decodePulsarCDpi(Uint8Array.from(raw),x1),{x:value,y:value});
  }
  assert.deepEqual([...codec.encodePulsarCDpi(800,1600,p50)],[15,31,0,39]);
  assert.deepEqual([...codec.encodePulsarCDpi(32000,32000,p50)],[63,63,85,130]);
  assert.deepEqual([...codec.encodePulsarCDpi(800,1600,p55)],[31,3,63,6,0,238]);
  assert.deepEqual([...codec.encodePulsarCDpi(42000,50,p55)],[15,164,49,0,0,113]);
  for(const value of [0,10001,10010,30050,32001])assert.throws(()=>codec.encodePulsarCDpi(value,value,x1));
  for(const value of [49,30050,30150,32001])assert.throws(()=>codec.encodePulsarCDpi(value,value,p50));
  for(const value of [49,42001,800.5])assert.throws(()=>codec.encodePulsarCDpi(value,value,p55));
});
test('simple reply count zero retains identity bytes and DataView bounds; malformed replies fail',()=>{
  const q=codec.encodePulsarCHandshake(Uint8Array.of(1,2,3,4)),r=reply(q,[9,9,9,9,87,101,5,0]);
  const backing=new Uint8Array(30);backing.set(r,7);
  const decoded=codec.decodePulsarCReply(new DataView(backing.buffer,7,16),q);assert.equal(codec.decodePulsarCIdentity(decoded).sensor,'3955');assert.equal(codec.decodePulsarCIdentity(decoded).maxRate,8000);
  for(const index of [0,1,2,15]){const bad=r.slice();bad[index]^=1;if(index!==15)finish(bad);assert.throws(()=>codec.decodePulsarCReply(new DataView(bad.buffer),q));}
  assert.throws(()=>codec.decodePulsarCReply(new DataView(new ArrayBuffer(15)),q));
  const read=codec.encodePulsarCRead(12,4),data=reply(read,[1,2,3,4]);data[3]++;finish(data);assert.throws(()=>codec.decodePulsarCReply(new DataView(data.buffer),read));
});
for(const sensor of ['pulsar x1','3950','3955'])test(`${sensor} connects through actual identity and independent-axis settings reads`,async()=>{
  const {d,s,state}=await connected(sensor);try{
    assert.equal(state.dpi.current,800);assert.equal(state.telemetry.dpiY,1600);assert.equal(state.telemetry.sensor,sensor);assert.equal(state.hardwareVerified,false);assert.equal(state.identityVerified,false);
    assert.equal(state.dpi.axes,'x');assert.deepEqual(state.dpi.stageAxes,{1:'xy',2:'x',3:'xy'});
    assert.equal(state.activeDpiStage.current,2);assert.equal(state.pollingRate.current,1000);assert.equal(d.writes().length,0);assert.equal(d.sent.at(-1)[0],3);assert.equal(d.sent.at(-1)[5],0);
    state.dpi.current=999;state.telemetry.receiverAddress[0]=99;assert.equal((await s.read()).dpi.current,800);
  }finally{await s.disconnect();}
});
for(const sensor of ['pulsar x1','3950','3955'])test(`${sensor} writes one active DPI record and verifies every preserved byte`,async()=>{
  const {d,s}=await connected(sensor);const before=d.memory.slice();try{
    const state=await s.setDpi(1200,yes);assert.equal(state.dpi.current,1200);assert.equal(state.telemetry.dpiY,1600);assert.equal(state.dpi.axes,'x');assert.equal(d.writes().length,1);
    const q=d.writes()[0],address=(q[2]<<8)+q[3];assert.equal(address,sensor==='3955'?6918:16);assert.equal(q[4],sensor==='3955'?6:4);
    before.set(q.slice(5,5+q[4]),address);assert.deepEqual(d.memory,before);assert.ok(d.sent.slice(d.sent.findIndex(r=>r[0]===7)+1).some(r=>r[0]===8));
  }finally{await s.disconnect();}
});
for(const sensor of ['pulsar x1','3950','3955'])test(`${sensor} ordinary stage edits preserve split Y and keep equal axes coupled`,async()=>{
  const {d,s}=await connected(sensor);try{
    let state=await s.setDpiStage(2,1000,yes);assert.deepEqual(state.telemetry.dpiStages[1],{x:1000,y:1600});assert.equal(state.dpi.stageAxes[2],'x');
    state=await s.setDpiStage(1,600,yes);assert.deepEqual(state.telemetry.dpiStages[0],{x:600,y:600});assert.equal(state.dpi.stageAxes[1],'xy');
    assert.equal(d.writes().length,2);
  }finally{await s.disconnect();}
});
for(const [name,run,address,value] of [
  ['inactive DPI',s=>s.setDpiStage(3,2000,yes),20,undefined],['stage',s=>s.setActiveDpiStage(3,yes),4,2],['polling',s=>s.setPollingRate(500,yes),0,2],
  ['color',s=>s.setDpiColor(2,{r:1,g:2,b:3},yes),48,1],['debounce',s=>s.setDebounce(8,yes),169,8],['Motion Sync',s=>s.setMotionSync(true,yes),171,1],['angle snapping',s=>s.setAngleSnapping(true,yes),175,1],
])test(`${name} writes precisely the permitted field with checked readback`,async()=>{
  const {d,s}=await connected();const before=d.memory.slice();try{await run(s);assert.equal(d.writes().length,1);const q=d.writes()[0];assert.equal((q[2]<<8)+q[3],address);if(value!==undefined)assert.equal(q[5],value);before.set(q.slice(5,5+q[4]),address);assert.deepEqual(d.memory,before);}finally{await s.disconnect();}
});
test('fixed profile and unsupported optional controls preserve core configuration access',async()=>{
  const {s,state}=await connected('3955',{fixedProfile:true,noControls:true});try{assert.equal(state.telemetry.activeProfile,undefined);assert.equal(state.debounce,undefined);assert.equal(state.motionSync,undefined);assert.equal((await s.setDpi(901,yes)).dpi.current,901);}finally{await s.disconnect();}
});
test('generic status-1 optional flash replies need no address/count echo and leave core writes usable',async()=>{
  const d=new Mouse();d.transform=(r,q)=>q[0]===8&&q[2]===0&&q[3]===169?finish(Uint8Array.of(8,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0)):r;
  const s=sessionFor(d);try{const state=await s.connect();assert.equal(state.debounce,undefined);assert.equal(state.angleSnapping,undefined);assert.equal((await s.setDpi(1200,yes)).dpi.current,1200);assert.equal(d.writes().length,1);}finally{await s.disconnect();}
  const q=codec.encodePulsarCRead(169,10),r=finish(Uint8Array.of(8,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0));
  assert.equal(codec.decodePulsarCReply(new DataView(r.buffer),q,true),null);assert.throws(()=>codec.decodePulsarCReply(new DataView(r.buffer),q));r[15]^=1;assert.throws(()=>codec.decodePulsarCReply(new DataView(r.buffer),q,true));
});
test('transport identity supplies actual connection/rate ceiling, without firmware allowlist',async()=>{
  for(const [type,connection,maxRate] of [[0,'receiver',1000],[1,'receiver',4000],[2,'wired',1000],[3,'wired',8000],[4,'receiver',2000],[5,'receiver',8000]]){
    const {s,state}=await connected('pulsar x1',{type});try{assert.equal(state.connection,connection);assert.equal(state.pollingRate.options.at(-1),maxRate);}finally{await s.disconnect();}
  }
});
test('invalid edits and missing consent cause no I/O and retain the session',async()=>{
  const {d,s}=await connected();try{
    for(const operation of [()=>s.setDpi(801,yes),()=>s.setDpi(900,{}),()=>s.setPollingRate(750,yes),()=>s.setDpiStage(4,1000,yes),()=>s.setDebounce(16,yes),()=>s.setMotionSync(1,yes),()=>s.setDpiColor(1,{r:256,g:0,b:0},yes)]){
      const before=d.sent.length;await assert.rejects(operation());assert.equal(d.sent.length,before);
    }
    assert.equal((await s.read()).dpi.current,800);
  }finally{await s.disconnect();}
});
for(const name of ['profile','address','sensor','active stage','unrelated byte','disabled DPI','optional control'])test(`${name} drift since display rejects before SET`,async()=>{
  const {d,s}=await connected();
  if(name==='profile')d.profile++;else if(name==='address')d.rfid[0]++;else if(name==='sensor')d.mid=2;else if(name==='active stage')d.memory.set([2,83],4);else if(name==='unrelated byte')d.memory[9]^=1;else if(name==='disabled DPI')d.memory[40]^=1;else d.memory.set([1,84],171);
  await assert.rejects(s.setDpi(1200,yes),/changed|stale/i);assert.equal(d.writes().length,0);await s.disconnect();
});
for(const name of ['ignored SET','collateral byte','profile'])test(`${name} fails readback and never publishes write success`,async()=>{
  const {d,s}=await connected();let publications=0;s.addEventListener('statechange',()=>publications++);
  if(name==='ignored SET')d.ignoreWrite=true;else d.afterWrite=()=>{if(name==='profile')d.profile++;else d.memory[9]^=1;};
  await assert.rejects(s.setDpi(1200,yes),/readback|changed/i);assert.equal(d.writes().length,1);assert.equal(publications,0);await s.disconnect();
});
test('queued writes remain tied to the snapshot displayed when each was requested',async()=>{
  const {d,s}=await connected();try{const result=await Promise.allSettled([s.setDpi(1200,yes),s.setPollingRate(500,yes)]);assert.equal(result[0].status,'fulfilled');assert.equal(result[1].status,'rejected');assert.equal(d.writes().length,1);}finally{await s.disconnect();}
});
test('a refresh queued before a write cannot reauthorize an old displayed snapshot',async()=>{
  const {d,s}=await connected();d.memory.set([2,83],0);try{const result=await Promise.allSettled([s.read(),s.setDpi(1200,yes)]);assert.equal(result[0].status,'fulfilled');assert.equal(result[1].status,'rejected');assert.equal(d.writes().length,0);}finally{await s.disconnect();}
});
test('no-op setting does not issue a flash write',async()=>{
  const {d,s}=await connected();try{await s.setPollingRate(1000,yes);assert.equal(d.writes().length,0);}finally{await s.disconnect();}
});
for(const name of ['offline','unknown CID','unknown MID','unknown transport','corrupt packet'])test(`${name} rejects configuration discovery`,async()=>{
  const d=new Mouse();if(name==='offline')d.online=0;else if(name==='unknown CID')d.cid=1;else if(name==='unknown MID')d.mid=255;else if(name==='unknown transport')d.type=9;else d.transform=r=>{r[15]^=1;return r;};
  const s=sessionFor(d);await assert.rejects(s.connect());assert.equal(d.writes().length,0);await s.disconnect();
});
test('late open after cancellation is closed exactly once and never queried',async()=>{
  let release;const d=new Mouse();d.onOpen=()=>new Promise(resolve=>release=resolve);const s=sessionFor(d);const connecting=s.connect();await tick();s.cancel();await assert.rejects(connecting);release();await tick();await s.disconnect();assert.equal(d.closes,1);assert.equal(d.sent.length,0);
});
test('early reply followed by a hung send cannot publish state or send another packet',async()=>{
  const d=new Mouse();d.sendReport=async function(_id,q){this.sent.push([...q]);this.emit(this.response(q));await new Promise(()=>{});};const s=sessionFor(d,{timeoutMs:20});let publications=0;s.addEventListener('statechange',()=>publications++);
  await assert.rejects(s.connect(),/timed out/i);assert.equal(d.sent.length,1);assert.equal(publications,0);await s.disconnect();
});
test('unplug cancels a pending query and ignores its later reply',async()=>{
  const hidApi=new EventTarget(),d=new Mouse();let held;d.onSend=q=>{held=q;return false;};const s=sessionFor(d,{hidApi});const connecting=s.connect();await tick();const e=new Event('disconnect');Object.assign(e,{device:d});hidApi.dispatchEvent(e);await assert.rejects(connecting,/disconnected/i);d.emit(d.response(held));assert.equal(d.sent.length,1);await s.disconnect();
});
test('settings changing within a repeated read never become a published snapshot',async()=>{
  const d=new Mouse();let reads=0;d.onSend=q=>{if(q[0]===8&&q[2]===0&&q[3]===0&&++reads===2)d.memory.set([2,83],0);};
  const s=sessionFor(d);let publications=0;s.addEventListener('statechange',()=>publications++);await assert.rejects(s.connect(),/changed/i);assert.equal(publications,0);await s.disconnect();
});
test('receiver handoff on the final control release prevents publication',async()=>{
  const d=new Mouse();d.onSend=q=>{if(q[0]===3&&q[5]===0)d.rfid[0]++;};const s=sessionFor(d);let publications=0;s.addEventListener('statechange',()=>publications++);
  await assert.rejects(s.connect(),/receiver changed/i);assert.equal(publications,0);await s.disconnect();
});
test('unsupported optional controls do not convert missing responses into support',async()=>{
  const d=new Mouse();d.onSend=q=>q[0]===8&&q[2]===0&&q[3]===169?false:undefined;const s=sessionFor(d,{timeoutMs:20});await assert.rejects(s.connect(),/timed out/i);assert.equal(d.writes().length,0);await s.disconnect();
});
test('a competing session cannot open or close the established owner',async()=>{
  const {d,s}=await connected();const other=sessionFor(d);await assert.rejects(other.connect(),/already open/i);await other.disconnect();assert.equal(d.closes,0);assert.equal((await s.read()).dpi.current,800);await s.disconnect();assert.equal(d.closes,1);
});
test('read confirmation is required before opening or sending',async()=>{
  const d=new Mouse(),s=createPulsarCSession(d,{timeoutMs:20});await assert.rejects(s.connect(),/confirmation/i);assert.equal(d.opens,0);assert.equal(d.sent.length,0);await s.disconnect();
});

// cMouse vendor lt/Bi/Ui/zs declarations supply the exact addresses and pairs.
// The official language table uses the 3950 LOD table for both X1 and 3950.
const rippleValue=state=>state.settingGroups?.find(group=>group.id==='rippleControl')?.fields.find(field=>field.key==='enabled')?.current;
const controls=[
  {name:'LOD',address:10,set:(s,value)=>s.setLiftOffDistance(value,yes),value:0.7,current:state=>state.liftOffDistance?.current},
  {name:'ripple',address:177,set:(s,value)=>s.setSettingGroup('rippleControl',{enabled:value},yes),value:1,current:rippleValue},
];
test('LOD and ripple source wire vectors admit only the two reviewed scalar locations',()=>{
  assert.deepEqual([...codec.encodePulsarCRead(10,2)],[8,0,0,10,2,0,0,0,0,0,0,0,0,0,0,57]);
  assert.deepEqual([...codec.encodePulsarCRead(177,2)],[8,0,0,177,2,0,0,0,0,0,0,0,0,0,0,146]);
  for(const [mm,code] of [[0.7,3],[1,1],[2,2]])assert.deepEqual([...codec.encodePulsarCWrite(10,codec.encodePulsarCScalar(code))],[7,0,0,10,2,code,85-code,0,0,0,0,0,0,0,0,229],`LOD ${mm} mm`);
  for(const code of [0,1])assert.deepEqual([...codec.encodePulsarCWrite(177,codec.encodePulsarCScalar(code))],[7,0,0,177,2,code,85-code,0,0,0,0,0,0,0,0,62]);
  for(const address of [10,177]){
    assert.throws(()=>codec.encodePulsarCWrite(address,Uint8Array.of(1,85)),/checksum/);
    assert.throws(()=>codec.encodePulsarCWrite(address,Uint8Array.of(85)),/location/);
  }
});
for(const sensor of ['pulsar x1','3950'])for(const type of [3,5])test(`${sensor} ${type===3?'wired':'receiver'} LOD uses exact mm codes and preserves every other byte`,async()=>{
  const {d,s,state}=await connected(sensor,{type});try{
    assert.deepEqual(state.liftOffDistance,{current:1,options:[0.7,1,2]});assert.equal(rippleValue(state),0);
    for(const [mm,code] of [[0.7,3],[2,2],[1,1]]){
      const before=d.memory.slice(),result=await s.setLiftOffDistance(mm,yes),q=d.writes().at(-1);
      assert.equal(result.liftOffDistance.current,mm);assert.equal((q[2]<<8)+q[3],10);assert.equal(q[4],2);assert.deepEqual(q.slice(5,7),[code,85-code]);
      before.set([code,85-code],10);assert.deepEqual(d.memory,before);assert.equal(result.telemetry.dpiY,1600);assert.equal(rippleValue(result),0);
    }
    assert.equal(d.writes().length,3);
  }finally{await s.disconnect();}
});
for(const sensor of ['pulsar x1','3950'])for(const type of [3,5])test(`${sensor} ${type===3?'wired':'receiver'} ripple toggles exactly one checked pair`,async()=>{
  const {d,s}=await connected(sensor,{type});try{
    for(const enabled of [1,0]){
      const before=d.memory.slice(),result=await s.setSettingGroup('rippleControl',{enabled},yes),q=d.writes().at(-1);
      assert.equal(rippleValue(result),enabled);assert.equal((q[2]<<8)+q[3],177);assert.equal(q[4],2);assert.deepEqual(q.slice(5,7),[enabled,85-enabled]);
      before.set([enabled,85-enabled],177);assert.deepEqual(d.memory,before);assert.equal(result.liftOffDistance.current,1);
    }
  }finally{await s.disconnect();}
});
test('3955 stays excluded despite valid LOD and ripple pairs; unrelated DPI remains editable',async()=>{
  const {d,s,state}=await connected('3955');try{
    assert.equal(state.liftOffDistance,undefined);assert.equal(rippleValue(state),undefined);
    const sent=d.sent.length;await assert.rejects(s.setLiftOffDistance(0.7,yes),/unavailable/);await assert.rejects(s.setSettingGroup('rippleControl',{enabled:1},yes),/unavailable/);assert.equal(d.sent.length,sent);
    assert.equal((await s.setDpi(901,yes)).dpi.current,901);assert.deepEqual([...d.memory.slice(10,12)],[1,84]);assert.deepEqual([...d.memory.slice(177,179)],[0,85]);
  }finally{await s.disconnect();}
});
for(const sensor of ['pulsar x1','3950'])for(const control of controls)for(const bad of ['unknown code','invalid checksum'])test(`${sensor} ${control.name} ${bad} hides only its control and preserves raw pairs`,async()=>{
  const d=new Mouse(sensor),raw=bad==='invalid checksum'?[1,85]:control.name==='LOD'?[4,81]:[2,83];d.memory.set(raw,control.address);
  const s=sessionFor(d);try{
    const state=await s.connect();assert.equal(control.current(state),undefined);
    assert.notEqual(control.name==='LOD'?rippleValue(state):state.liftOffDistance,undefined);
    const sent=d.sent.length;await assert.rejects(control.set(s,control.value),/unavailable/);assert.equal(d.sent.length,sent);
    await s.setDpi(1200,yes);assert.deepEqual([...d.memory.slice(control.address,control.address+2)],raw);
  }finally{await s.disconnect();}
});
test('unsupported optional control row withholds ripple while the core LOD stays readable',async()=>{
  const {d,s,state}=await connected('pulsar x1',{noControls:true});try{
    assert.equal(rippleValue(state),undefined);assert.equal(state.liftOffDistance.current,1);
    const sent=d.sent.length;await assert.rejects(s.setSettingGroup('rippleControl',{enabled:1},yes),/unavailable/);assert.equal(d.sent.length,sent);
    assert.equal((await s.setLiftOffDistance(0.7,yes)).liftOffDistance.current,0.7);assert.equal(d.writes().length,1);
  }finally{await s.disconnect();}
});
test('LOD and ripple validate complete input and consent before I/O',async()=>{
  const {d,s}=await connected();try{
    for(const invoke of [()=>s.setLiftOffDistance(0,yes),()=>s.setLiftOffDistance(3,yes),()=>s.setLiftOffDistance(NaN,yes),()=>s.setLiftOffDistance(0.7),
      ()=>s.setSettingGroup('rippleControl',{enabled:2},yes),()=>s.setSettingGroup('rippleControl',{enabled:true},yes),()=>s.setSettingGroup('rippleControl',{enabled:1,extra:0},yes),
      ()=>s.setSettingGroup('rippleControl',{},yes),()=>s.setSettingGroup('another',{enabled:1},yes),()=>s.setSettingGroup('rippleControl',{enabled:1})]){
      const sent=d.sent.length;await assert.rejects(invoke());assert.equal(d.sent.length,sent);
    }
    assert.equal((await s.read()).liftOffDistance.current,1);
  }finally{await s.disconnect();}
});
for(const control of controls)test(`${control.name} captures input before its queued transaction`,async()=>{
  const {d,s}=await connected();try{
    const values={enabled:1};const pending=control.name==='LOD'?s.setLiftOffDistance(0.7,yes):s.setSettingGroup('rippleControl',values,yes);values.enabled=0;
    assert.equal(control.current(await pending),control.value);assert.equal(d.writes().length,1);
  }finally{await s.disconnect();}
});
for(const control of controls)test(`${control.name} no-op rereads complete settings and issues no SET`,async()=>{
  const {d,s,state}=await connected();try{
    const sent=d.sent.length;assert.equal(control.current(await control.set(s,control.current(state))),control.current(state));
    assert.ok(d.sent.length>sent);assert.equal(d.writes().length,0);
  }finally{await s.disconnect();}
});
for(const control of controls)test(`${control.name} no-op rejects a stale other control before SET`,async()=>{
  const {d,s,state}=await connected();d.memory.set([1,84],171);
  try{await assert.rejects(control.set(s,control.current(state)),/changed|stale/);assert.equal(d.writes().length,0);}finally{await s.disconnect();}
});
for(const control of controls)test(`${control.name} change since display rejects before SET`,async()=>{
  const {d,s}=await connected();d.memory.set(control.name==='LOD'?[2,83]:[1,84],control.address);
  try{await assert.rejects(control.set(s,control.value),/changed|stale/);assert.equal(d.writes().length,0);}finally{await s.disconnect();}
});
for(const control of controls)test(`${control.name} queued after another write cannot adopt its new snapshot`,async()=>{
  const {d,s}=await connected();try{
    const results=await Promise.allSettled([s.setDpi(1200,yes),control.set(s,control.value)]);
    assert.equal(results[0].status,'fulfilled');assert.equal(results[1].status,'rejected');assert.equal(d.writes().length,1);
  }finally{await s.disconnect();}
});
for(const control of controls)for(const failure of ['ignored SET','other field drift','identity drift'])test(`${control.name} ${failure} rejects readback without success publication or retry`,async()=>{
  const {d,s}=await connected();let publications=0;s.addEventListener('statechange',()=>publications++);
  if(failure==='ignored SET')d.ignoreWrite=true;
  else d.afterWrite=()=>{if(failure==='identity drift')d.mid=2;else d.memory[9]^=1;};
  try{await assert.rejects(control.set(s,control.value),/readback|changed/);assert.equal(d.writes().length,1);assert.equal(publications,0);}finally{await s.disconnect();}
});

// Original model declarations, not the generic six-slot shared-brand layout.
function populateButtons(d){
  for(const [slot,type,parameter] of [[0,1,0x0100],[1,1,0x0200],[2,1,0x0400],[3,1,0x0800],[4,1,0x1000],[5,2,0x0100],[6,10,0x0018]])d.memory.set(record([type,parameter>>8,parameter&255]),96+slot*4);
  d.memory.set(record([6]),183);
}
for(const [mid,ids] of [[1,[1,2,3,4,5,6]],[68,[1,2,3,4,5]],[101,[1,2,3,4,5]],[111,[1,2,3,4,5,7]]])test(`cMouse MID ${mid} exposes precisely the original physical button slots`,async()=>{
  const d=new Mouse();d.mid=mid;populateButtons(d);const s=sessionFor(d);
  try{
    const state=await s.connect();assert.deepEqual(state.buttonActions.buttons.map(row=>row.id),ids);assert.equal(state.buttonActions.actions.length,11);
    assert.deepEqual(state.buttonActions.buttons[0].options,['mouse:left']);
    if(mid===111)assert.match(state.buttonActions.buttons.at(-1).current,/^raw:/);
    const target=ids.at(-1),before=d.memory.slice();const next=await s.setButtonAction(target,'wheel:down',yes);
    assert.equal(next.buttonActions.buttons.at(-1).current,'wheel:down');assert.equal(d.writes().length,1);
    const address=96+(target-1)*4;before.set([11,2,0,72],address);assert.deepEqual(d.memory,before);
    assert.equal(d.writes()[0][3],address);
    for(const invalid of ids.includes(6)?[7]:[6]){const sent=d.sent.length;await assert.rejects(s.setButtonAction(invalid,'mouse:left',yes));assert.equal(d.sent.length,sent);}
  }finally{await s.disconnect();}
});
test('button editing preserves opaque macro references and never rewrites macro storage',async()=>{
  const d=new Mouse();populateButtons(d);d.memory.set(record([6,0x12,0x34]),112);const s=sessionFor(d);
  try{const state=await s.connect();assert.equal(state.buttonActions.buttons[4].current,'raw:061234');const before=d.memory.slice();await s.setButtonAction(2,'mouse:back',yes);before.set(record([1,8,0]),100);assert.deepEqual(d.memory,before);assert.deepEqual(d.writes().map(q=>(q[2]<<8)+q[3]),[100]);}finally{await s.disconnect();}
});
test('left click must remain on an admitted physical button, including X5 slot exclusion',async()=>{
  const d=new Mouse('3955');d.mid=111;populateButtons(d);d.memory.set(record([1,1,0]),116);const s=sessionFor(d);
  try{
    await s.connect();const sent=d.sent.length;await assert.rejects(s.setButtonAction(1,'disabled',yes),/left-click/);assert.equal(d.sent.length,sent);
    await s.setButtonAction(2,'mouse:left',yes);const state=await s.setButtonAction(1,'disabled',yes);assert.equal(state.buttonActions.buttons[0].current,'disabled');assert.equal(state.buttonActions.buttons[1].current,'mouse:left');
  }finally{await s.disconnect();}
});
for(const fault of ['checksum','unsupported'])test(`${fault} optional button reads withhold remapping but preserve DPI writes`,async()=>{
  const d=new Mouse();populateButtons(d);
  if(fault==='checksum')d.memory[99]^=1;
  else d.transform=(r,q)=>q[0]===8&&q[3]===96?reply(q,[],1):r;
  const s=sessionFor(d);try{const state=await s.connect();assert.equal(state.buttonActions,undefined);const sent=d.sent.length;await assert.rejects(s.setButtonAction(2,'mouse:back',yes));assert.equal(d.sent.length,sent);assert.equal((await s.setDpi(1200,yes)).dpi.current,1200);}finally{await s.disconnect();}
});
test('a stale button outside the edited DPI field blocks all settings writes',async()=>{
  const d=new Mouse();populateButtons(d);const s=sessionFor(d);try{await s.connect();d.memory.set(record([1,16,0]),100);await assert.rejects(s.setDpi(1200,yes),/changed since display/);assert.equal(d.writes().length,0);}finally{await s.disconnect();}
});
test('button readback mismatch cannot publish an accepted assignment',async()=>{
  const d=new Mouse();populateButtons(d);const s=sessionFor(d);try{await s.connect();let publications=0;s.addEventListener('statechange',()=>publications++);d.ignoreWrite=true;await assert.rejects(s.setButtonAction(2,'mouse:back',yes),/readback/);assert.equal(publications,0);assert.equal(d.writes().length,1);}finally{await s.disconnect();}
});
test('sleep values are public minutes and confirmed writes update both original scalar records',async()=>{
  const d=new Mouse();populateButtons(d);const s=sessionFor(d);
  try{
    const state=await s.connect();assert.deepEqual(state.sleepTimeout.values,[1/6,0.5,1,5,10,30]);assert.equal(state.sleepTimeout.current,1);assert.equal(state.telemetry.sleepTimeoutSeconds,60);
    const before=d.memory.slice();let publications=0;s.addEventListener('statechange',()=>publications++);
    const next=await s.setSleepTimeout(0.5,yes);before.set([3,82],173);before.set([3,82],183);assert.deepEqual(d.memory,before);
    assert.equal(next.sleepTimeout.current,0.5);assert.equal(next.telemetry.sleepTimeoutSeconds,30);assert.equal(publications,1);
    const indexes=d.sent.map((q,i)=>q[0]===7?i:-1).filter(i=>i>=0);assert.deepEqual(indexes.map(i=>d.sent[i][3]),[173,183]);
    assert.ok(d.sent.slice(indexes[0]+1,indexes[1]).some(q=>q[0]===8&&q[3]===183));
    const sent=d.sent.length;for(const invalid of [0,2,3,6,31,NaN,Infinity])await assert.rejects(s.setSleepTimeout(invalid,yes));assert.equal(d.sent.length,sent);
    await assert.rejects(s.setSleepTimeout(5));assert.equal(d.sent.length,sent);
  }finally{await s.disconnect();}
});
for(const address of [173,183])test(`unknown coupled sleep field ${address} remains preserved and cannot authorize sleep writes`,async()=>{
  const d=new Mouse();populateButtons(d);d.memory.set(record([255]),address);const s=sessionFor(d);
  try{const state=await s.connect();assert.equal(state.sleepTimeout,undefined);const sent=d.sent.length;await assert.rejects(s.setSleepTimeout(5,yes),/unavailable/);assert.equal(d.sent.length,sent);const raw=d.memory.slice(address,address+2);await s.setDpi(1200,yes);assert.deepEqual(d.memory.slice(address,address+2),raw);}finally{await s.disconnect();}
});
test('unsupported performance query leaves known sleep telemetry readable without a setter',async()=>{
  const d=new Mouse();populateButtons(d);d.transform=(r,q)=>q[0]===8&&q[3]===183?reply(q,[],1):r;const s=sessionFor(d);
  try{const state=await s.connect();assert.equal(state.sleepTimeout,undefined);assert.equal(state.telemetry.sleepTimeoutSeconds,60);await s.setDpi(1200,yes);}finally{await s.disconnect();}
});
for(const step of [1,2])test(`sleep step ${step} readback failure never retries or publishes partial success`,async()=>{
  const d=new Mouse();populateButtons(d);const s=sessionFor(d);
  try{
    await s.connect();let publications=0,writes=0;s.addEventListener('statechange',()=>publications++);
    d.afterWrite=q=>{writes++;if(writes===step)d.memory.set([6,79],q[3]);};
    await assert.rejects(s.setSleepTimeout(5,yes),/readback/);assert.equal(publications,0);assert.equal(d.writes().length,step);assert.equal(d.opened,false);
    assert.equal(d.memory[173],step===1?6:30);assert.equal(d.memory[183],6);
  }finally{await s.disconnect();}
});
test('sleep editing preserves different known performance timeout and checks it for drift',async()=>{
  const d=new Mouse();populateButtons(d);d.memory.set([3,82],183);const s=sessionFor(d);
  try{const state=await s.connect();assert.equal(state.sleepTimeout.current,1);await s.setSleepTimeout(1,yes);assert.deepEqual(d.writes().map(q=>q[3]),[183]);assert.equal(d.memory[173],6);assert.equal(d.memory[183],6);}finally{await s.disconnect();}
});
test('button admission tables cover every reviewed identity and reject unknown CID/MID',()=>{
  for(const identity of candidates.PULSAR_C_IDENTITIES)assert.ok([5,6].includes(buttons.pulsarCButtonSlots(identity).length),JSON.stringify(identity));
  assert.deepEqual(buttons.pulsarCButtonSlots({cid:88,mid:1}),[]);assert.deepEqual(buttons.pulsarCButtonSlots({cid:87,mid:137}),[]);
});

for(const sensor of ['pulsar x1','3950','3955'])test(`${sensor} complete X/Y edit changes only requested enabled records`,async()=>{
  const {d,s,state}=await connected(sensor);try{
    const stages=structuredClone(state.telemetry.dpiStages);stages[1].y=2400;
    const before=d.memory.slice();const next=await s.setDpiTable(stages,yes);
    const address=sensor==='3955'?6918:16,expected=sensor==='3955'?[31,3,95,9,0,203]:sensor==='pulsar x1'?[79,239,0,23]:[15,47,0,23];
    before.set(expected,address);assert.deepEqual(d.memory,before);assert.equal(next.telemetry.dpiStages[1].x,800);assert.equal(next.telemetry.dpiStages[1].y,2400);
    assert.equal(d.writes().length,1);assert.deepEqual(state.dpiTable.minStages,3);assert.deepEqual(state.dpiTable.maxStages,3);
    const writes=d.writes().length;await s.setDpiTable(next.telemetry.dpiStages,yes);assert.equal(d.writes().length,writes);
  }finally{await s.disconnect();}
});
test('X/Y table rejects stage-count changes and nonrepresentable sensor values before I/O',async()=>{
  const {d,s,state}=await connected();try{
    const sent=d.sent.length;
    for(const stages of [[],[{x:800,y:800}],state.telemetry.dpiStages.map((row,i)=>i===1?{x:10010,y:800}:row),state.telemetry.dpiStages.map((row,i)=>i===1?{x:800,y:30150}:row)])await assert.rejects(s.setDpiTable(stages,yes));
    await assert.rejects(s.setDpiTable(state.telemetry.dpiStages));assert.equal(d.sent.length,sent);
  }finally{await s.disconnect();}
});
test('multi-stage X/Y operation captures its input and verifies each record before continuing',async()=>{
  const {d,s,state}=await connected();try{
    const stages=structuredClone(state.telemetry.dpiStages);stages[0]={x:600,y:700};stages[2]={x:1800,y:2000};
    const result=s.setDpiTable(stages,yes);stages[0].x=99999;stages[2].y=99999;
    const next=await result;assert.deepEqual(next.telemetry.dpiStages,[{x:600,y:700},{x:800,y:1600},{x:1800,y:2000}]);
    assert.deepEqual(d.writes().map(q=>q[3]),[12,20]);const positions=d.sent.map((q,i)=>q[0]===7?i:-1).filter(i=>i>=0);
    assert.ok(d.sent.slice(positions[0]+1,positions[1]).some(q=>q[0]===8&&q[3]===0));
  }finally{await s.disconnect();}
});
test('X/Y tables reject a missing row before any transport operation',async()=>{
  const {d,s,state}=await connected();try{
    const stages=structuredClone(state.telemetry.dpiStages);delete stages[0];stages[1].x=900;
    const sent=d.sent.length;await assert.rejects(s.setDpiTable(stages,yes),/Invalid Pulsar DPI stage/);
    assert.equal(d.sent.length,sent);
  }finally{await s.disconnect();}
});
test('a failed first X/Y stage prevents later writes and publishes no partial table',async()=>{
  const {d,s,state}=await connected();try{
    const stages=structuredClone(state.telemetry.dpiStages);stages[0].y=700;stages[2].x=2000;d.ignoreWrite=true;
    let publications=0;s.addEventListener('statechange',()=>publications++);
    await assert.rejects(s.setDpiTable(stages,yes),/readback/);assert.equal(d.writes().length,1);assert.equal(publications,0);
  }finally{await s.disconnect();}
});

for (const operation of ['connect', 'read', 'write', 'no-op']) test('publication cancellation rejects '+operation+' after a state subscriber closes the session', async () => {
  const device = new Mouse(); let io = 0;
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

for(const sensor of ['pulsar x1','3950','3955'])test(`capture-once: Pulsar ${sensor} compares the encoded request instead of rereading caller axes`,async()=>{
 const {d,s,state}=await connected(sensor);try{
  const rows=structuredClone(state.telemetry.dpiStages),before=d.memory.slice();let xr=0,yr=0;
  rows[0]={get x(){return ++xr===1?800:400;},get y(){return ++yr===1?800:400;}};
  const next=await s.setDpiTable(rows,yes);assert.deepEqual(next.telemetry.dpiStages[0],{x:800,y:800});assert.equal(xr,1);assert.equal(yr,1);
  const address=sensor==='3955'?6912:12,expected=sensor==='3955'?[31,3,31,3,0,17]:sensor==='3950'?[15,15,0,55]:[79,79,0,183];
  before.set(expected,address);assert.deepEqual(d.memory,before);assert.equal(d.writes().length,1);
 }finally{await s.disconnect();}
});
test('capture-once: Pulsar accessor exceptions reject the promise before I/O',async()=>{
 const {d,s,state}=await connected();try{
  const rows=structuredClone(state.telemetry.dpiStages),sent=d.sent.length,failure=new Error('caller axis failed');
  rows[0]={get x(){throw failure;},y:400};let pending;assert.doesNotThrow(()=>{pending=s.setDpiTable(rows,yes);});await assert.rejects(pending,error=>error===failure);assert.equal(d.sent.length,sent);
 }finally{await s.disconnect();}
});


// A completed close is observable during the operation; later asynchronous close is outside this check.
function observedHandleFixture() {
  const device = new Mouse(); let io = 0, closeAt, closes = 0;
  device.close = async () => { closes++; device.opened = false; };
  for (const method of ['sendReport', 'sendFeatureReport', 'receiveFeatureReport']) if (typeof device[method] === 'function') {
    const original = device[method].bind(device);
    device[method] = (...args) => { const ordinal = ++io; return Promise.resolve(original(...args)).then(reply => { if (ordinal === closeAt) void device.close(); return reply; }); };
  }
  const current = sessionFor(device, {timeoutMs:1000});
  return {device, current, io:()=>io, closes:()=>closes, closeOn:ordinal=>{closeAt=ordinal;}};
}
for (const operation of ['connect', 'read']) for (const fault of ['none', 'final-reply', 'state-observer']) test('Pulsar cMouse observed handle '+operation+' '+fault, async () => {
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

for (const changed of [true, false]) test('Pulsar cMouse observed handle subscriber '+(changed ? 'write' : 'no-op'), async () => {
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
