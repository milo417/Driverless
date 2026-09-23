import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';

const vite = await createServer({
  root:fileURLToPath(new URL('..', import.meta.url)),
  configFile:false, appType:'custom',
  optimizeDeps:{noDiscovery:true, include:[]},
  server:{middlewareMode:true, hmr:false},
});
after(() => vite.close());
const codec=await vite.ssrLoadModule('/lib/protocols/mchose-codec.ts');
const macro=await vite.ssrLoadModule('/research/protocols/mchose-macro-codec.ts');
const runtime=await vite.ssrLoadModule('/lib/protocols/mchose-session.ts');
const actions=await vite.ssrLoadModule('/lib/protocols/control-actions.ts');
const commands=await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const oracle=JSON.parse(await readFile('tests/fixtures/mchose-official-operations.json','utf8'));

test('fixtures record selected official functions with synthetic inputs, not hardware',()=>{
  assert.equal(oracle.source.sha256,codec.MCHOSE_ADVANCED_SOURCE_SHA256);
  assert.equal(oracle.hardwareVerified,false);
  assert.equal(oracle.evidence,'isolated-selected-vendor-functions-with-synthetic-inputs');
  assert.equal(oracle.advanced.length,21);
  assert.equal(oracle.macros.length,13);
});
for(const [index,row] of oracle.advanced.entries())test(`official SET42 bytes ${index}: ${row.kind}`,()=>{
  const change=row.kind==='ripple'?{rippleControl:row.enabled}:{angleTuning:row.angle};
  const args=codec.encodeMchosePerformance(row.lod,change);
  const frame=codec.encodeMchoseFrame(0x42,args,20);
  assert.deepEqual([{reportId:0x11,bytes:[...frame]}],row.frames);
});
for(const row of oracle.macros)test(`official SET55 and SET53 bytes: ${row.name}`,()=>{
  const before=structuredClone(row.input);
  const frames=[...macro.encodeMchoseMacroUpload(row.input),macro.encodeMchoseMacroName(row.input.wireButtonIndex,row.macroName)];
  assert.deepEqual(frames.map(bytes=>({reportId:0x12,bytes:[...bytes]})),row.frames);
  assert.deepEqual(row.input,before);
});

test('signed angle boundaries and optional toggle validation',()=>{
  assert.equal(codec.decodeMchoseAngle(226),-30);
  assert.equal(codec.decodeMchoseAngle(255),-1);
  assert.equal(codec.decodeMchoseAngle(0),0);
  assert.equal(codec.decodeMchoseAngle(30),30);
  for(const raw of [31,127,128,225,-1,256,0.5,NaN])assert.equal(codec.decodeMchoseAngle(raw),undefined);
  for(const value of [-31,31,0.5,NaN])assert.throws(()=>codec.encodeMchosePerformance(1,{angleTuning:value}));
  for(const key of ['rippleControl','motionSync','angleSnapping'])assert.throws(()=>codec.encodeMchosePerformance(1,{[key]:1}));
  const change=Object.freeze({angleTuning:-5,rippleControl:false});
  assert.deepEqual([...codec.encodeMchosePerformance(0xd9,change)],[1,2,0,0,0,0,0,1,251]);
});

test('macro count and integer fields do not silently truncate',()=>{
  const one={wireButtonIndex:0,vendorMode:0,rows:[{type:'delay',milliseconds:1}]};
  for(const value of [-1,6,0.5])assert.throws(()=>macro.encodeMchoseMacroUpload({...one,wireButtonIndex:value}));
  for(const value of [-1,4,0.5])assert.throws(()=>macro.encodeMchoseMacroUpload({...one,vendorMode:value}));
  for(const value of [-1,65536,1.5]){
    assert.throws(()=>macro.encodeMchoseMacroUpload({...one,delayOverrideMs:value}));
    assert.throws(()=>macro.encodeMchoseMacroRows([{type:'delay',milliseconds:value}]));
  }
  assert.throws(()=>macro.encodeMchoseMacroRows([]));
  assert.throws(()=>macro.encodeMchoseMacroRows(Array(256).fill(one.rows[0])));
  assert.throws(()=>macro.encodeMchoseMacroRows([{type:'key',usage:999,pressed:true}]));
  assert.throws(()=>macro.encodeMchoseMacroRows([{type:'key',usage:4,pressed:1}]));
  assert.throws(()=>macro.encodeMchoseMacroRows([{type:'button',mask:3,pressed:true}]));
  assert.throws(()=>macro.encodeMchoseMacroRows([{type:'wheel',delta:0}]));
  assert.throws(()=>macro.encodeMchoseMacroRows([{type:'unknown'}]));
});

test('macro pagination retains the source first-page length and wire offset',()=>{
  const frames=macro.encodeMchoseMacroUpload({wireButtonIndex:3,vendorMode:0,rows:Array.from({length:28},()=>({type:'delay',milliseconds:1}))});
  const plain=frames.map(frame=>Array.from(frame,value=>value^255));
  assert.equal(frames.length,3);
  assert.deepEqual(plain[0].slice(0,12),[0x55,3,1,0,0,58,1,1,32,0,0,28]);
  assert.deepEqual(plain[1].slice(0,6),[0x55,3,1,58,0,58]);
  assert.deepEqual(plain[2].slice(0,6),[0x55,3,0,116,0,2]);
  assert.deepEqual([...macro.encodeMchoseMacroRows([{type:'button',mask:1,pressed:true},{type:'wheel',delta:1}])],[255,119,254,0,255,250,254,0]);
  const short=macro.encodeMchoseMacroUpload({wireButtonIndex:0,vendorMode:2,rows:[{type:'delay',milliseconds:0}]})[0];
  assert.equal(short[5]^255,58);
  assert.equal(short.length,64);
});

test('macro names use UTF-8 byte bounds and do not alter contents encoding',()=>{
  const bytes=macro.encodeMchoseMacroName(1,'α🎮');
  assert.equal(bytes[2]^255,6);
  assert.deepEqual([...bytes.slice(3,9)].map(v=>v^255),[206,177,240,159,142,174]);
  assert.equal(macro.encodeMchoseMacroName(0,'a'.repeat(61)).length,64);
  for(const text of ['a'.repeat(62),'α'.repeat(31),'bad\0name'])assert.throws(()=>macro.encodeMchoseMacroName(0,text));
});

const put16=(bytes,offset,value)=>new DataView(bytes.buffer).setUint16(offset,value,true);
const report=(reportId,count)=>({reportId,items:[{reportSize:8,reportCount:count}]});
class MemoryDevice extends EventTarget {
  vendorId=0x3837;productId=0x100b;productName='Synthetic M HUB';opened=false;closes=0;sent=[];
  mouseId=0x4021;mode=1;firmware=0xdeadc0de;native=true;command=0;
  constructor(shortBytes=64){
    super();
    this.collections=[{usagePage:0xff01,usage:1,children:[],featureReports:[report(0x11,shortBytes),report(0x12,64)],inputReports:[],outputReports:[]}];
    this.raw=Uint8Array.from({length:63},(_,i)=>(i*13+31)&255);
    this.raw[0]=2;this.raw[1]=0x31;this.raw[2]=0x22;this.raw[16]=4;this.raw[17]=0xd5;this.raw[18]=9;this.raw[19]=17;this.raw[49]=1;
    [400,800,1600,3200,6400,26000].forEach((value,index)=>put16(this.raw,4+index*2,value));
    [450,850,1650,3250,6450,25950].forEach((value,index)=>put16(this.raw,51+index*2,value));
    // Keep opaque button/macro records to test unrelated-byte preservation.
    this.raw.set([0x44,0x67,0x89,0xab],20+4*4);
  }
  async open(){this.opened=true;}
  async close(){this.opened=false;this.closes++;}
  async sendFeatureReport(id,wire){
    this.sent.push({reportId:id,bytes:[...wire]});
    if(this.rejectSend)throw new Error('Synthetic transport failure');
    const b=Uint8Array.from(wire,v=>v^255);this.command=b[0];
    if(this.command===0x42){
      assert.equal(id,0x11);assert.equal(wire.length,20);
      if(this.ignoreWrites)return;
      this.raw[17]=(this.raw[17]&0xfc)|b[1];
      for(const [index,mask] of [[2,4],[3,8],[4,16]])if(b[index])this.raw[17]=(this.raw[17]&~mask)|(b[index]===1?mask:0);
      if(b[8]===1)this.raw[49]=b[9];
      if(this.corruptNeighbor)this.raw[44]^=1;
    }else if(this.command===0x57){
      assert.equal(id,0x12);assert.equal(wire.length,64);
      if(!this.ignoreWrites)this.raw=b.slice(1);
    }else if(this.command!==0x06&&this.command!==0x67)throw new Error('Unexpected command in memory device');
  }
  async receiveFeatureReport(id){
    if(this.rejectReceive)throw new Error('Synthetic receive failure');
    let body;
    if(this.command===0x06){body=new Uint8Array(11);put16(body,0,this.vendorId);put16(body,2,this.mouseId);new DataView(body.buffer).setUint32(4,this.firmware,true);body[8]=(this.mode<<5)|0x10;body[9]=83;body[10]=1;}
    else{assert.equal(this.command,0x67);body=this.raw.slice();}
    const size=this.collections[0].featureReports.find(item=>item.reportId===id).items[0].reportCount;
    const data=new Uint8Array(size+(this.native?1:0)).fill(255),at=this.native?1:0;
    if(this.native)data[0]=id;data[at]=this.command^255;body.forEach((value,i)=>data[at+1+i]=value^255);
    const storage=new Uint8Array(data.length+19).fill(0xcc);storage.set(data,7);return new DataView(storage.buffer,7,data.length);
  }
  writes(){return this.sent.filter(row=>[0x42,0x57].includes(row.bytes[0]^255));}
}
const options={confirmRead:true,pollDelayMs:0,settleAfterWriteMs:0,sleepSettleMs:0,timeoutMs:120};
const session=device=>runtime.createMchoseSession(device,options);
const ripple=enabled=>({kind:'settingGroup',groupId:'mchose-ripple',values:{enabled:Number(enabled)}});
const rippleValue=state=>state.settingGroups.find(row=>row.id==='mchose-ripple').fields[0].current;

for(const mode of [0,1])for(const short of [20,32,64])for(const native of [false,true])test(`session and UI dispatch: mode ${mode}, short ${short}, prefix ${native}`,async t=>{
  const d=new MemoryDevice(short);d.mode=mode;d.native=native;const s=session(d);t.after(()=>s.disconnect());
  const initial=d.raw.slice(),state=await s.connect();
  assert.equal(state.hardwareVerified,false);
  assert.equal(state.angleTuning.current,1);
  assert.equal(rippleValue(state),1);
  assert.equal(commands.canDispatchHardwareCommand(state,s,ripple(false)),true);
  const off=await commands.performHardwareCommand(s,ripple(false));
  const expected=initial.slice();expected[17]&=~4;
  assert.deepEqual(d.raw,expected);assert.equal(rippleValue(off),0);
  const offOracle=oracle.advanced.find(row=>row.kind==='ripple'&&row.lod===1&&!row.enabled);
  assert.deepEqual(d.writes()[0],offOracle.frames[0]);
  assert.equal(actions.canDispatchHardwareWrite(off,s,'angleTuning',-30),true);
  const rotated=await actions.performHardwareWrite(s,'angleTuning',-30);expected[49]=226;
  assert.deepEqual(d.raw,expected);assert.equal(rotated.angleTuning.current,-30);
  assert.deepEqual(d.writes()[1],oracle.advanced.find(row=>row.kind==='rotation'&&row.lod===1&&row.angle===-30).frames[0]);
  assert.equal(d.sent.some(row=>(row.bytes[0]^255)===0x67&&d.sent.indexOf(row)>d.sent.indexOf(d.writes()[1])),true);
  const restored=await commands.performHardwareCommand(s,ripple(true));expected[17]|=4;
  assert.deepEqual(d.raw,expected);assert.equal(rippleValue(restored),1);
  assert.equal(restored.telemetry.activeProfile,state.telemetry.activeProfile);
  assert.equal(typeof s.setMacro,'undefined');assert.equal(restored.macros,undefined);
});

test('firmware observation changes do not remove source-backed scalar capabilities',async t=>{
  const d=new MemoryDevice(),s=session(d);t.after(()=>s.disconnect());
  await s.connect();d.firmware=0x12345678;
  const changed=await s.read();
  assert.equal(changed.telemetry.firmware,'0x12345678');assert.equal(changed.angleTuning.current,1);
  const state=await s.setAngleTuning(0,{confirm:true});
  assert.equal(state.hardwareVerified,false);assert.equal(state.angleTuning.current,0);
});

test('unknown angle is unavailable without disabling ripple or DPI',async t=>{
  const d=new MemoryDevice();d.raw[49]=200;const s=session(d);t.after(()=>s.disconnect());
  const state=await s.connect();assert.equal(state.angleTuning,undefined);assert.ok(state.dpi);
  const readCount=d.sent.length;
  await assert.rejects(s.setAngleTuning(1,{confirm:true}),/cannot be decoded/);
  assert.equal(d.sent.length,readCount);assert.equal(d.opened,true);
  const off=await commands.performHardwareCommand(s,ripple(false));assert.equal(rippleValue(off),0);assert.equal(d.raw[49],200);
  const dpi=await s.setDpi(1250,{confirm:true});assert.equal(dpi.dpi.current,1250);assert.equal(d.raw[49],200);
});

test('invalid values and missing consent emit no requests and retain the session',async t=>{
  const d=new MemoryDevice(),s=session(d);t.after(()=>s.disconnect());await s.connect();const count=d.sent.length;
  for(const bad of [-31,31,1.5,NaN])await assert.rejects(s.setAngleTuning(bad,{confirm:true}));
  for(const bad of [{enabled:2},{enabled:1,extra:0},{},null,[]])await assert.rejects(s.setSettingGroup('mchose-ripple',bad,{confirm:true}));
  await assert.rejects(s.setSettingGroup('other',{enabled:1},{confirm:true}));
  await assert.rejects(s.setAngleTuning(0));await assert.rejects(s.setSettingGroup('mchose-ripple',{enabled:0}));
  assert.equal(d.sent.length,count);assert.equal(d.opened,true);assert.ok((await s.read()).dpi);
});

test('fresh profile conflict prevents SET and allows an explicit reread',async t=>{
  const d=new MemoryDevice(),s=session(d);t.after(()=>s.disconnect());await s.connect();d.raw[0]=1;
  await assert.rejects(s.setAngleTuning(2,{confirm:true}),/changed|Refresh/i);
  assert.equal(d.writes().length,0);assert.equal(d.opened,true);
  const latest=await s.read();assert.equal(latest.telemetry.activeProfile,2);
  assert.equal((await s.setAngleTuning(2,{confirm:true})).angleTuning.current,2);
});

test('unchanged scalar values do not issue SET',async t=>{
  const d=new MemoryDevice(),s=session(d);t.after(()=>s.disconnect());await s.connect();
  await s.setAngleTuning(1,{confirm:true});await s.setSettingGroup('mchose-ripple',{enabled:1},{confirm:true});
  assert.equal(d.writes().length,0);
});

for(const failure of ['ignoreWrites','corruptNeighbor'])test(`independent GET67 detects ${failure} without repeating SET`,async t=>{
  const d=new MemoryDevice(),s=session(d);t.after(()=>s.disconnect());await s.connect();d[failure]=true;
  await assert.rejects(s.setAngleTuning(-10,{confirm:true}),/readback mismatch/);
  assert.equal(d.writes().length,1);
  assert.equal(d.writes()[0].bytes[0]^255,0x42);
});

test('actual transport rejection remains terminal',async t=>{
  const d=new MemoryDevice(),s=session(d);t.after(()=>s.disconnect());await s.connect();d.rejectSend=true;
  await assert.rejects(s.setAngleTuning(-10,{confirm:true}),/transport failure/);
  d.rejectSend=false;await assert.rejects(s.read(),/transport failure/);assert.equal(d.writes().length,0);
});
