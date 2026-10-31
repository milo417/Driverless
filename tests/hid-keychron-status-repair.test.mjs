import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {KeychronButtonsDevice} from './helpers/keychron-buttons-device.mjs';
const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,envDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});
after(()=>vite.close());
const codec=await vite.ssrLoadModule('/lib/protocols/keychron-codec.ts');
const {createKeychronSession}=await vite.ssrLoadModule('/lib/protocols/keychron-session.ts');
const yes={confirm:true},word=(raw,index)=>raw[index]|raw[index+1]<<8;
const frame=(size,...prefix)=>{const b=new Uint8Array(size);b.set(prefix);return b;};
class Device extends KeychronButtonsDevice {
 constructor(pid=0xd060){super();this.productId=pid;this.status[1]=4;this.status.set([0x12,0x12,0x22],2);this.status.set([0,1,2,0,1,2],43);this.status[50]=5;this.status[61]=7;this.metadata=frame(20,2,6,0,0x34,0x34,0x60,0xd0);this.metadata[9]=pid===0xd029?1:0;this.metadata[11]=16;}
 async sendReport(id,data){const q=Uint8Array.from(data);this.sent.push({id,q});if(await this.onSend?.(id,q)===false)return;let reply;
  if(id===0xb3&&q[0]===6)reply=this.status.slice();
  else if(id===0xb3&&q[0]===0x62)reply=this.buttons.get(q[1]).slice();
  else if(id===0xb3&&q[0]===0x52){if(!this.ignore){const r=q.slice();r[0]=0x62;r[2]=this.buttons.get(q[1])[2];this.buttons.set(q[1],r);}reply=frame(63,0xe4,0,0x52);}
  else if(id===0xb5&&q[0]===2){assert.equal(q[1],this.productId===0xd029?1:0);reply=this.metadata.slice();}
  else if(id===0xb5&&q[0]===3)reply=this.receiver.slice();
  else if(id===0xb5&&q[0]===10){if(q[1]===1)this.status[18]=q[2];reply=frame(20,10,2,this.status[18]);}
  else if(id===0xb5&&q[0]===0x40){if(!this.ignore){for(let i=2;i<=4;i++)this.status[i]=(this.status[i]&0xf0)|q[i-1];this.status.set(q.subarray(4,14),5);this.status[16]=q[14];}reply=frame(20,0xe4,0,0x40);}
  else if(id===0xb5&&q[0]===0x41){if(!this.ignore){for(let i=2;i<=3;i++)this.status[i]=(this.status[i]&15)|(q[i-1]<<4);this.status.set(q.subarray(3,9),43);this.status[49]=q[9];}reply=frame(20,0xe4,0,0x41);}
  else if(id===0xb5&&q[0]===0x42){if(!this.ignore){this.status[15]=(this.status[15]&0xa0)|q[1]|Number(q[2]===1)*4|Number(q[3]===1)*8|Number(q[4]===1)*16|((q[6]-1)<<6);this.status[52]=(this.status[52]&0xfe)|(q[8]-1);this.status[61]=q[11];}reply=frame(20,0xe4,0,0x42);}
  else throw new Error('Unqualified synthetic default8k command.');
  if(await this.onReply?.(reply,q,id)===false)return;this.emit(id===0xb3?0xb4:0xb6,reply);
 }
 mutations(){return this.sent.filter(({q})=>[0x40,0x41,0x42,0x52].includes(q[0])||q[0]===10&&q[1]===1);}
}
const connect=(d,timeoutMs=40)=>createKeychronSession(d,{confirmRead:true,timeoutMs});
const decoded=d=>codec.decodeKeychronStatus(new DataView(d.status.buffer),d.productId===0xd029?1:0,codec.decodeKeychronMetadata(new DataView(d.metadata.buffer),d.productId===0xd029?1:0));

test('GET02 exact request and offset-aware metadata parse reject unsupported modes and target mismatch',()=>{
 const d=new Device();assert.deepEqual(codec.encodeKeychronMetadata(1),frame(20,2,1));assert.throws(()=>codec.encodeKeychronMetadata(2));
 const b=frame(32);b.set(d.metadata,5);const parsed=codec.decodeKeychronMetadata(new DataView(b.buffer,5,20),0);assert.equal(parsed.version,6);assert.equal(parsed.workMode,0);assert.deepEqual(parsed.raw,d.metadata);
 for(const mutate of [b=>b[3]=1,b=>b[5]=0x29,b=>b[9]=1,b=>b[0]=3,b=>b[1]=0]){const raw=d.metadata.slice();mutate(raw);assert.throws(()=>codec.decodeKeychronMetadata(new DataView(raw.buffer),0));}
 assert.throws(()=>codec.decodeKeychronMetadata(new DataView(d.metadata.buffer),2));assert.throws(()=>codec.decodeKeychronMetadata(new DataView(new ArrayBuffer(15)),0));
});
for(const pid of [0xd060,0xd029])test(`source-correct ${pid.toString(16)} profile differs from active DPI; scalar/selection preserve complete metadata, profile and polling`,async()=>{
 const d=new Device(pid),s=connect(d);try{const state=await s.connect();assert.equal(state.dpi.current,1600);assert.equal(state.activeDpiStage.current,3);assert.equal(state.telemetry.activeStage,3);assert.equal(state.pollingRate.current,500);
  const before=d.status.slice(),metadata=d.metadata.slice();await s.setDpi(1800,yes);const first=d.mutations()[0];assert.deepEqual(first,{id:0xb5,q:frame(20,0x40,2,2,2,0x90,1,0x20,3,0x08,7,0x80,12,0x88,19,5)});const expected=before.slice();expected[9]=8;expected[10]=7;assert.deepEqual(d.status,expected);
  await s.setActiveDpiStage(4,yes);for(let i=2;i<=4;i++)expected[i]=(expected[i]&0xf0)|3;assert.deepEqual(d.status,expected);assert.equal(d.status[1],4);assert.deepEqual(d.metadata,metadata);
 }finally{await s.disconnect();}
});
test('SET41 preserves all six raw table positions, both DPI nibbles and entire third mode',async()=>{
 const d=new Device(),s=connect(d);try{await s.connect();const before=d.status.slice();await s.setPollingRate(125,yes);assert.deepEqual(d.mutations()[0],{id:0xb5,q:frame(20,0x41,0,0,0,1,2,0,1,2,3)});const expected=before.slice();expected[2]&=15;expected[3]&=15;assert.deepEqual(d.status,expected);assert.equal(d.status[4],0x22);}finally{await s.disconnect();}
});
test('SET41 preserves unknown disabled table tail while validating enabled prefix only',async()=>{
 const d=new Device(),s=connect(d);d.status.set([0xa7,0xef,0xff],46);try{await s.connect();const tail=d.status.slice(46,49);await s.setPollingRate(125,yes);assert.deepEqual(d.mutations()[0].q.slice(6,9),tail);assert.deepEqual(d.status.slice(46,49),tail);}finally{await s.disconnect();}
});
test('default B5/20 SET42 preserves arbitrary stored LOD-level and all raw peers',async()=>{
 const d=new Device(),s=connect(d);try{await s.connect();const before=d.status.slice();await s.setLiftOffDistance(2,yes);assert.deepEqual(d.mutations()[0],{id:0xb5,q:frame(20,0x42,2,1,2,1,0,2,0,2,0,0,7)});const expected=before.slice();expected[15]=(expected[15]&0xfc)|2;assert.deepEqual(d.status,expected);assert.equal(d.sent.some(row=>row.id===0xb3&&row.q[0]===0x42),false);}finally{await s.disconnect();}
});
for(const [name,mutate]of [['unequal mode',d=>d.status[3]=0x13],['count3',d=>d.status[16]=3],['count0',d=>d.status[16]=0],['grid100',d=>d.status[42]=100],['v6 XY',d=>d.metadata[13]=1],['v5 XY',d=>{d.metadata[1]=5;d.status[60]=1;}]])test(`${name} keeps observed current DPI but withholds scalar controls and direct writes`,async()=>{
 const d=new Device(),s=connect(d);mutate(d);try{const state=await s.connect();assert.equal(state.dpi,undefined);assert.equal(state.activeDpiStage,undefined);const observed=name!=='count0'&&!name.includes('XY');assert.equal(state.telemetry.dpiX,observed?1600:undefined);assert.equal(state.telemetry.activeStage,observed?3:undefined);if(name==='count3')assert.equal(state.telemetry.dpiStages.length,3);const sent=d.sent.length;await assert.rejects(s.setDpi(1200,yes),/unavailable/);await assert.rejects(s.setActiveDpiStage(2,yes),/unavailable/);assert.equal(d.sent.length,sent);}finally{await s.disconnect();}
});
for(const [version,raw,metadata,expected]of [[5,0,1,true],[5,1,0,false],[6,1,0,true],[6,0,1,false]])test(`version${version} resolves DPI feature from ${version<6?'GET06':'GET02'} only`,()=>{
 const d=new Device();d.metadata[1]=version;d.status[60]=raw;d.metadata[13]=metadata;assert.equal(codec.keychronDpiWritable(decoded(d)),expected);
});
for(const [name,mutate]of [['unequal modes',d=>d.status[3]=0x22],['v6 separate',d=>d.metadata[13]=2],['v5 separate',d=>{d.metadata[1]=5;d.status[60]=2;}],['nongears noncanonical',d=>{d.metadata[11]=0;d.status.set([2,0,1],43);}],['gears unsorted',d=>d.status.set([2,0,1],43)],['gears unknown code',d=>d.status[43]=3]])test(`${name} withholds scalar polling without guessing a mapping`,async()=>{
 const d=new Device(),s=connect(d);mutate(d);try{const state=await s.connect();assert.equal(state.pollingRate,undefined);const sent=d.sent.length;await assert.rejects(s.setPollingRate(125,yes),/not present/);assert.equal(d.sent.length,sent);}finally{await s.disconnect();}
});
test('nongears telemetry uses exact-model position while gears uses raw codes; noncanonical no-gears writes remain unavailable',()=>{
 const d=new Device();d.status[2]=2;d.status[3]=2;d.status.set([2,0,1],43);d.metadata[11]=0;assert.equal(decoded(d).rate,125);assert.equal(codec.keychronPollingWritable(decoded(d)),false);d.metadata[11]=16;assert.equal(decoded(d).rate,1000);assert.equal(codec.keychronPollingWritable(decoded(d)),false);
});
for(const fault of ['missing','wrong-report','short','zero-version'])test(`optional ${fault} metadata hides dependent controls while preserving button reads and explicit retry`,async()=>{
 const d=new Device(),s=connect(d,25);d.onReply=(reply,q)=>{if(q[0]!==2)return;if(fault==='missing')return false;if(fault==='wrong-report'){d.emit(0xb4,reply);return false;}if(fault==='short'){d.emit(0xb6,reply.subarray(0,15));return false;}reply[1]=0;};try{const state=await s.connect();assert.equal(state.dpi,undefined);assert.equal(state.pollingRate,undefined);assert.equal(state.sleepTimeout,undefined);assert.equal(state.motionSync,undefined);assert.equal(state.telemetry.dpiX,undefined);assert.equal(state.telemetry.dpiY,undefined);assert.equal(state.telemetry.activeStage,undefined);assert.equal(state.buttonActions.keyboard.usages.length,107);const before=d.sent.length;await assert.rejects(s.setDpi(1200,yes),/metadata/);await assert.rejects(s.setSleepTimeout(30,yes),/metadata/);await assert.rejects(s.setMotionSync(false,yes),/metadata/);assert.equal(d.sent.length,before);d.onReply=undefined;assert.ok((await s.read()).dpi);}finally{await s.disconnect();}
});
for(const fault of ['vendor','product','mode'])test(`contradictory GET02 ${fault} rejects session identity`,async()=>{
 const d=new Device(),s=connect(d);d.metadata[fault==='vendor'?3:fault==='product'?5:9]^=1;try{await assert.rejects(s.connect(),/target or work mode/);assert.equal(d.mutations().length,0);}finally{await s.disconnect();}
});
for(const fault of ['metadata-before','metadata-after','peer-after','ignored','bad-command','cancel'])test(`${fault} repaired control transaction never publishes false success or repeats mutation`,async()=>{
 const d=new Device(),s=connect(d);let states=0;s.addEventListener('statechange',()=>states++);try{await s.connect();if(fault==='metadata-before')d.metadata[12]^=1;if(fault==='ignored')d.ignore=true;d.onReply=(reply,q)=>{if(q[0]===0x42){if(fault==='metadata-after')d.metadata[12]^=1;if(fault==='peer-after')d.buttons.get(9)[42]^=1;if(fault==='bad-command')reply[2]=0x41;if(fault==='cancel'){s.cancel();return false;}}};await assert.rejects(s.setMotionSync(false,yes));assert.equal(states,1);assert.equal(d.mutations().length,fault==='metadata-before'?0:1);}finally{await s.disconnect();}
});
test('legacy byte1 layout cannot accidentally choose or rewrite profile even when values happen to look valid',()=>{
 const d=new Device();d.status[1]=0;d.status[2]=0x13;d.status[3]=0x13;d.status[4]=3;const status=decoded(d);assert.equal(status.activeStage,3);const {expected,packet}=codec.encodeKeychronWrite(status,'dpi',1200);assert.deepEqual(packet.slice(1,4),Uint8Array.of(3,3,3));assert.equal(expected.raw[1],0);assert.equal(word(expected.raw,11),1200);assert.equal(word(expected.raw,5),400);
});

test('GET02 feature4 uses raw15 rather than reserved raw14; legacy flag4 is zero',()=>{
 const d=new Device();d.metadata[14]=0x11;d.metadata[15]=0xa7;assert.equal(codec.keychronMetadataFeature(decoded(d),4),0xa7);d.metadata[1]=5;assert.equal(codec.keychronMetadataFeature(decoded(d),4),0);
});

for(const count of [0,6])test(`invalid count${count} retains raw five words but omits typed current DPI`,async()=>{
 const d=new Device(),s=connect(d);d.status[16]=count;try{const state=await s.connect();assert.equal(decoded(d).stages.length,5);for(const field of ['dpiX','dpiY','dpiStages','activeStage'])assert.equal(state.telemetry[field],undefined);}finally{await s.disconnect();}
});
test('current mode selection outside enabled count is not presented as a live DPI',async()=>{
 const d=new Device(),s=connect(d);d.status[16]=2;try{const state=await s.connect();assert.equal(state.telemetry.dpiX,undefined);assert.equal(state.telemetry.activeStage,undefined);assert.equal(state.dpi,undefined);}finally{await s.disconnect();}
});
for(const version of [5,6])test(`version${version} separate polling has no typed GET06 rate telemetry`,async()=>{
 const d=new Device(),s=connect(d);d.metadata[1]=version;if(version===5)d.status[60]=2;else d.metadata[13]=2;try{const state=await s.connect();assert.equal(state.pollingRate,undefined);assert.equal(state.telemetry.pollingRateHz,undefined);assert.equal(state.telemetry.dpiX,1600);}finally{await s.disconnect();}
});

test('nongears selected polling index outside enabled count has no typed Hz',async()=>{
 const d=new Device(),s=connect(d);d.metadata[11]=0;d.status[49]=1;try{const state=await s.connect();assert.equal(decoded(d).rate,undefined);assert.equal(state.telemetry.pollingRateHz,undefined);assert.equal(state.pollingRate,undefined);const sent=d.sent.length;await assert.rejects(s.setPollingRate(125,yes));assert.equal(d.sent.length,sent);}finally{await s.disconnect();}
});
