import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {EndgameButtonsDevice} from './helpers/endgame-buttons-device.mjs';
const root=fileURLToPath(new URL('..',import.meta.url)).replace(/\/$/,'');
const vite=await createServer({root,configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false}});
after(()=>vite.close());
const c=await vite.ssrLoadModule('/lib/protocols/endgame-codec.ts');
const {createEndgameSession}=await vite.ssrLoadModule('/lib/protocols/endgame-session.ts');
const {ENDGAME_CANDIDATES}=await vite.ssrLoadModule('/lib/protocols/endgame-candidates.ts');
const {canApplyHardwareCommand,performHardwareCommand}=await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const candidate=pid=>ENDGAME_CANDIDATES.find(row=>row.productId===pid);
const parsed=(bytes,pid)=>{const payload=new Uint8Array(1040);payload[0]=1;payload.set(bytes,15);return c.decodeEndgameConfig(payload,candidate(pid));};
const group=(side)=>`endgame-${side}-multiclick`;
const command=(side,value)=>({kind:'settingGroup',groupId:group(side),values:{value}});
function peer(pid=0x1964){const d=new EndgameButtonsDevice(pid);d.bytes[6]=0x10;d.bytes[61]=8;d.bytes[68]=9;d.bytes[114]=1;return d;}
const make=(d,opts={})=>createEndgameSession(d,{confirmRead:true,timeoutMs:60,...opts});
const diff=(before,offset,value)=>{const expected=before.slice();expected[offset]=value;return expected;};
const clickGroups=state=>state.settingGroups.filter(row=>row.id.includes('multiclick')||row.id==='endgame-slamclick');
for(const pid of [0x1964,0x1980])test(`actual session PID${pid.toString(16)} exposes source labels and verified single-byte mode transitions`,async()=>{
 const d=peer(pid),s=make(d);d.prefix=pid===0x1980;
 try{const state=await s.connect();const left=state.settingGroups.find(row=>row.id===group('left'));
  assert.ok(left,'source-qualified physical Left setting');assert.equal(left.section,'buttons');assert.match(left.label.en,/Left.*Multiclick Filter/);
  assert.equal(left.fields[0].current,8);assert.equal(left.fields[0].unit,undefined);assert.deepEqual(left.fields[0].options,[...Array.from({length:26},(_,i)=>i),0xf1,0xf0]);
  assert.equal(left.fields[0].optionLabels[0xf1].en,'GX Speed Mode');assert.equal(left.fields[0].optionLabels[0xf0].en,'GX Safe Mode');assert.doesNotMatch(JSON.stringify(left),/milliseconds|debounce time|latency reduction/);
  assert.equal(canApplyHardwareCommand(state,command('left',0xf1)),true);
  const before=d.bytes.slice(),after=await performHardwareCommand(s,command('left',0xf1));assert.deepEqual(d.bytes,diff(before,61,0xf1));assert.equal(after.settingGroups.find(row=>row.id===group('left')).fields[0].current,0xf1);
  assert.deepEqual(d.sends.map(row=>row.id),[0xa1,0xa1,0xa1,0xa1,0xa0,0xa1,0xa1]);assert.deepEqual(d.reads,[0xa0,0xa0,0xa0,0xa0,0xa1,0xa0,0xa0]);
  await s.setSettingGroup(group('left'),{value:0},{confirm:true});assert.equal(d.bytes[61],0);
  await s.setSettingGroup(group('right'),{value:0xf0},{confirm:true});assert.equal(d.bytes[68],0xf0);assert.equal(d.bytes[114],1);
  const count=d.writes.length;await s.setSettingGroup(group('right'),{value:0xf0},{confirm:true});assert.equal(d.writes.length,count);
 }finally{await s.disconnect();}
});
test('both own PIDs: all28 encodings, all256 current codes and entire1024-byte preservation',()=>{
 for(const pid of [0x1964,0x1980])for(const [side,offset]of [['left',61],['right',68]]){
  const bytes=peer(pid).bytes;for(const value of [...Array.from({length:26},(_,i)=>i),0xf0,0xf1]){
   const cfg=parsed(bytes,pid),before=cfg.bytes.slice(),result=c.encodeEndgameClickSetting(cfg,candidate(pid),side,value);
   assert.deepEqual(result.expected,diff(before,offset,value));assert.deepEqual(result.frame.slice(15,1039),result.expected);assert.deepEqual(cfg.bytes,before);
  }
  for(let raw=0;raw<256;raw++){const body=bytes.slice();body[offset]=raw;const cfg=parsed(body,pid),known=raw<=25||raw===240||raw===241;
   assert.equal(c.decodeEndgameClickSettings(cfg,candidate(pid))[side]!==undefined,known);
   if(!known)assert.throws(()=>c.encodeEndgameClickSetting(cfg,candidate(pid),side,8));
  }
 }
});
test('XM2 acknowledgment0/1/2/255 gates only click filters; Slamclick preserves all otherbits',async()=>{
 for(const ack of [0,1,2,255]){const d=peer(0x1980);d.bytes[114]=ack;d.bytes[6]=0xee;const s=make(d);
  try{const state=await s.connect();assert.equal(clickGroups(state).some(row=>row.id===group('left')),ack===1);assert.ok(clickGroups(state).some(row=>row.id==='endgame-slamclick'));
   if(ack!==1){const io=d.sends.length;await assert.rejects(s.setSettingGroup(group('left'),{value:5},{confirm:true}));assert.equal(d.sends.length,io);}
   const before=d.bytes.slice();await s.setSettingGroup('endgame-slamclick',{enabled:1},{confirm:true});assert.deepEqual(d.bytes,diff(before,6,0xef));assert.equal(d.bytes[114],ack);
  }finally{await s.disconnect();}
 }
});
test('OP1 flags known0/1/16/17 only; masked Slamclick never changes Motion Jitter or unknownfields',()=>{
 for(let flags=0;flags<256;flags++){const d=peer();d.bytes[6]=flags;const cfg=parsed(d.bytes,d.productId),known=[0,1,16,17].includes(flags);
  assert.equal(c.decodeEndgameClickSettings(cfg,candidate(d.productId)).slamclick!==undefined,known);
  for(const enabled of [false,true])if(known)assert.deepEqual(c.encodeEndgameSlamclick(cfg,candidate(d.productId),enabled).expected,diff(d.bytes,6,(flags&0xfe)|Number(enabled)));else assert.throws(()=>c.encodeEndgameSlamclick(cfg,candidate(d.productId),enabled));
 }
 for(let flags=0;flags<256;flags++){const d=peer(0x1980);d.bytes[6]=flags;assert.deepEqual(c.encodeEndgameSlamclick(parsed(d.bytes,d.productId),candidate(d.productId),false).expected,diff(d.bytes,6,flags&0xfe));}
});
test('unknown channel remains preserved; other known channel works even without known primary action',async()=>{
 const d=peer();d.bytes[61]=255;for(let i=0;i<5;i++)d.bytes[55+7*i]=0x81;const before=d.bytes.slice(),s=make(d);
 try{const state=await s.connect();assert.equal(clickGroups(state).some(row=>row.id===group('left')),false);assert.equal(clickGroups(state).some(row=>row.id===group('right')),true);
  const io=d.sends.length;await assert.rejects(s.setSettingGroup(group('left'),{value:5},{confirm:true}));assert.equal(d.sends.length,io);
  await s.setSettingGroup(group('right'),{value:25},{confirm:true});assert.deepEqual(d.bytes,diff(before,68,25));
 }finally{await s.disconnect();}
});
test('other three Endgame candidates never acquire these click controls',async()=>{
 for(const pid of [0x1966,0x1978,0x1976]){const d=peer(pid),s=make(d);try{const state=await s.connect();assert.deepEqual(clickGroups(state),[]);const io=d.sends.length;
  await assert.rejects(s.setSettingGroup(group('left'),{value:8},{confirm:true}));await assert.rejects(s.setSettingGroup('endgame-slamclick',{enabled:1},{confirm:true}));assert.equal(d.sends.length,io);
  assert.throws(()=>c.encodeEndgameClickSetting(parsed(d.bytes,pid),candidate(pid),'left',8));assert.throws(()=>c.encodeEndgameSlamclick(parsed(d.bytes,pid),candidate(pid),true));
 }finally{await s.disconnect();}}
});
test('strict input shape/range and throwing getters return rejected Promises with no new I/O',async()=>{
 const d=peer(),s=make(d);try{await s.connect();const io=d.sends.length;
  for(const value of [-1,26,239,242,255,256,0.5,NaN,Infinity,'8',true,null,{},undefined])await assert.rejects(s.setSettingGroup(group('left'),{value},{confirm:true}));
  for(const values of [null,[],{},Object.create({value:8}),{value:8,other:0},{enabled:1}])await assert.rejects(s.setSettingGroup(group('left'),values,{confirm:true}));
  for(const enabled of [-1,2,0.5,true,'1',NaN])await assert.rejects(s.setSettingGroup('endgame-slamclick',{enabled},{confirm:true}));
  await assert.rejects(s.setSettingGroup(group('left'),{value:8}));let p;
  for(const [values,consent]of [[{get value(){throw new Error('value getter');}},{confirm:true}],[{value:8},{get confirm(){throw new Error('consent getter');}}]]){assert.doesNotThrow(()=>p=s.setSettingGroup(group('left'),values,consent));await assert.rejects(p,/getter/);}
  assert.equal(d.sends.length,io);
 }finally{await s.disconnect();}
});
test('captures value and consent getters once before queue; later edits cannot replace request',async()=>{
 const d=peer(),s=make(d);try{await s.connect();let reads=0,confirmReads=0;const values={get value(){return ++reads===1?0xf1:26;}},consent={get confirm(){confirmReads++;return true;}};
  const p=s.setSettingGroup(group('left'),values,consent);assert.equal(reads,1);assert.equal(confirmReads,1);await p;assert.equal(reads,1);assert.equal(d.bytes[61],0xf1);
  const mutable={value:7},queued=s.setSettingGroup(group('right'),mutable,{confirm:true});mutable.value=255;await queued;assert.equal(d.bytes[68],7);
 }finally{await s.disconnect();}
});
for(const offset of [6,61,68,114,1023])test(`fresh preflight drift at${offset} prevents SET`,async()=>{
 const d=peer(0x1980),s=make(d);try{await s.connect();d.bytes[offset]^=1;await assert.rejects(s.setSettingGroup(group('left'),{value:2},{confirm:true}),/changed/);assert.equal(d.writes.length,0);}finally{await s.disconnect();}
});
for(const mode of ['ignored','drift','unstable','status','uncertain'])test(`click ${mode} failure is terminal with no retry or success publication`,async()=>{
 const d=peer(),s=make(d);try{await s.connect();const before=d.bytes.slice();let states=0,readsAfter=0;s.addEventListener('statechange',()=>states++);
  d.onSend=id=>{if(id===0xa0){if(mode==='ignored')d.bytes=before.slice();if(mode==='drift')d.bytes[1023]^=1;if(mode==='uncertain')throw new Error('uncertain');}};
  d.onRead=id=>{if(d.writes.length){if(mode==='status'&&id===0xa1){const bytes=new Uint8Array(63);bytes[0]=2;return new DataView(bytes.buffer);}if(mode==='unstable'&&id===0xa0&&++readsAfter===2)d.bytes[1023]^=1;}};
  await assert.rejects(s.setSettingGroup(group('left'),{value:0xf0},{confirm:true}));assert.equal(d.writes.length,1);assert.equal(states,0);const io=d.sends.length;await assert.rejects(s.read());assert.equal(d.sends.length,io);
 }finally{await s.disconnect();}
});
test('cancel before/during preflight and closed final publication cannot succeed',async()=>{
 for(const when of ['before','preflight','publish']){const d=peer(),s=make(d);try{await s.connect();let states=0;s.addEventListener('statechange',()=>states++);
  if(when==='before')s.cancel();if(when==='preflight')d.onRead=()=>s.cancel();if(when==='publish')s.addEventListener('statechange',()=>{void d.close();});
  await assert.rejects(s.setSettingGroup(group('left'),{value:3},{confirm:true}));assert.equal(d.writes.length,when==='publish'?1:0);assert.equal(states,when==='publish'?1:0);
 }finally{await s.disconnect();}}
});
test('queued distinct edits reject stale baseline and cannot overwrite accepted change',async()=>{
 const d=peer(),s=make(d);try{await s.connect();const a=s.setSettingGroup(group('left'),{value:1},{confirm:true}),b=s.setSettingGroup(group('right'),{value:2},{confirm:true});const rejected=assert.rejects(b,/changed since this edit/);await a;await rejected;assert.equal(d.writes.length,1);assert.equal(d.bytes[61],1);assert.equal(d.bytes[68],9);}finally{await s.disconnect();}
});
test('click edits coexist with keyboard/basic assignments and independent X/Y/DPI/polling',async()=>{
 const d=peer(),s=make(d);try{await s.connect();await s.setKeyboardBinding(3,{usage:0x28,modifiers:3},{confirm:true});const keyboard=d.bytes.slice(69,76);
  await s.setSettingGroup(group('left'),{value:0xf1},{confirm:true});assert.deepEqual(d.bytes.slice(69,76),keyboard);
  await s.setSettingGroup('endgame-dpi-2-axes',{x:1600,y:3200},{confirm:true});await s.setDpiStage(1,800,{confirm:true});await s.setPollingRate(2000,{confirm:true});assert.equal(d.bytes[61],0xf1);assert.deepEqual(d.bytes.slice(69,76),keyboard);
  await s.setButtonAction(4,'back',{confirm:true});const before=d.bytes.slice();await s.setSettingGroup(group('right'),{value:0},{confirm:true});assert.deepEqual(d.bytes,diff(before,68,0));
  assert.equal(new DataView(d.bytes.buffer).getUint16(41,true),1600);assert.equal(new DataView(d.bytes.buffer).getUint16(43,true),3200);
 }finally{await s.disconnect();}
});
for(const kind of ['axes','forceMaxSensorFps','cpiDownshift','smoothing'])test(`older ${kind} group captures accessors once before validation and queue`,async()=>{
 const d=peer(0x1980),s=make(d);try{await s.connect();const reads={},values=kind==='axes'?{get x(){reads.x=(reads.x??0)+1;return reads.x===1?1600:13;},get y(){reads.y=(reads.y??0)+1;return reads.y===1?3200:13;}}:{get [kind==='forceMaxSensorFps'?'enabled':'mode'](){reads.value=(reads.value??0)+1;return reads.value===1?1:kind==='forceMaxSensorFps'?2:2;}};
  await s.setSettingGroup(kind==='axes'?'endgame-dpi-2-axes':kind,values,{confirm:true});assert.deepEqual(reads,kind==='axes'?{x:1,y:1}:{value:1});
  if(kind==='axes'){assert.equal(new DataView(d.bytes.buffer).getUint16(41,true),1600);assert.equal(new DataView(d.bytes.buffer).getUint16(43,true),3200);}else assert.equal(kind==='forceMaxSensorFps'?d.bytes[113]:kind==='cpiDownshift'?(d.bytes[11]>>2)&3:d.bytes[11]&3,1);
  const io=d.sends.length;let p;const throwing=kind==='axes'?{get x(){throw new Error('old getter');},y:800}:{get [kind==='forceMaxSensorFps'?'enabled':'mode'](){throw new Error('old getter');}};
  assert.doesNotThrow(()=>p=s.setSettingGroup(kind==='axes'?'endgame-dpi-2-axes':kind,throwing,{confirm:true}));await assert.rejects(p,/old getter/);assert.equal(d.sends.length,io);
 }finally{await s.disconnect();}
});
test('OP1 Slamclick session preserves Jitter flag and full body, then no-op emits no SET',async()=>{
 const d=peer(),s=make(d);try{await s.connect();const before=d.bytes.slice();await s.setSettingGroup('endgame-slamclick',{enabled:1},{confirm:true});assert.deepEqual(d.bytes,diff(before,6,0x11));const writes=d.writes.length;await s.setSettingGroup('endgame-slamclick',{enabled:1},{confirm:true});assert.equal(d.writes.length,writes);}finally{await s.disconnect();}
});
test('cancel immediately after click SET prevents readback/publication and is terminal',async()=>{
 const d=peer(),s=make(d);try{await s.connect();let states=0;s.addEventListener('statechange',()=>states++);d.onSend=id=>{if(id===0xa0)s.cancel();};await assert.rejects(s.setSettingGroup(group('left'),{value:3},{confirm:true}),/cancelled/);assert.equal(d.writes.length,1);assert.equal(states,0);const io=d.sends.length;await assert.rejects(s.read(),/cancelled/);assert.equal(d.sends.length,io);}finally{await s.disconnect();}
});
