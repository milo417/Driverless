import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {AulaMemoryDevice,aulaFrame} from './helpers/aula-memory-device.mjs';

const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false}});
after(()=>vite.close());
const codec=await vite.ssrLoadModule('/lib/protocols/aula-codec.ts');
const {createAulaSession}=await vite.ssrLoadModule('/lib/protocols/aula-session.ts');
const yes={confirm:true},hex=bytes=>Buffer.from(bytes).toString('hex');
const open=async(device)=>{const session=createAulaSession(device,{confirmRead:true,timeoutMs:40});await session.connect();device.sends=[];return session;};

// Source-derived independent oracle: original Mouse-Btys7r-O Set_MS_DPIValue,
// Set_MS_CurrentDPI and Get_Device_Eeprom_Buffer. No production codec imports,
// vendor execution, physical device or captured hardware traffic.
class DpiDevice extends AulaMemoryDevice{
  constructor(){super();this.scalar(2,3);this.scalar(4,1);this.flash.set([7,7,0,71,15,15,0,55,31,31,0,23],12);}
  async sendReport(id,bytes){
    const address=(bytes[2]<<8)|bytes[3];
    if(bytes[0]!==7||!(address===4||(address>=12&&address<=40)))return super.sendReport(id,bytes);
    assert.equal(id,8);assert.equal(bytes.length,16);assert.equal(this.opened,true);
    const request=Uint8Array.from(bytes);assert.equal((8+request.reduce((sum,value)=>sum+value,0))&255,85);
    assert.equal(request[4],address===4?2:4);assert.equal(address===4?true:(address-12)%4===0,true);
    assert.equal(request.slice(5+request[4],15).some(value=>value!==0),false);
    assert.equal(request.slice(5,5+request[4]).reduce((sum,value)=>sum+value,0)&255,85);
    this.sends.push(request);if(await this.onSend?.(request)===false)return;
    if(!this.ignoreWrite)this.flash.set(request.slice(5,5+request[4]),address);
    await this.afterWrite?.(request);
    const frame=aulaFrame(7,request.slice(5,5+request[4]),address),changed=await this.transform?.(frame,request);
    if(changed!==null)this.emit(changed??frame);
  }
}

for(const [index,dpi,count,expected] of [
  [0,400,3,'0700000c0407070047000000000000e1'],
  [0,100,3,'0700000c0401010053000000000000e1'],
  [0,26000,3,'0700000c04070788bf000000000000e1'],
  [7,800,8,'07000028040f0f0037000000000000c5'],
])test(`AULA original one-record DPI vector slot${index} value${dpi}`,()=>{
  assert.equal(hex(codec.encodeAulaDpiStage(index,dpi,count)),expected);
});
test('AULA active-stage scalar vector and disabled-stage input validation',()=>{
  assert.equal(hex(codec.encodeAulaActiveDpiStage(2,3)),'070000040202530000000000000000eb');
  for(const args of [[-1,800,3],[3,800,3],[0,50,3],[0,150,3],[0,26100,3],[0,NaN,3],[0,800,0]])assert.throws(()=>codec.encodeAulaDpiStage(...args));
  for(const args of [[3,3],[-1,3],[0,9],[1.5,3]])assert.throws(()=>codec.encodeAulaActiveDpiStage(...args));
});

test('AULA complete native DPI read publishes current/stored stages without assuming disabled values',async()=>{
  const device=new DpiDevice(),session=createAulaSession(device,{confirmRead:true});
  try{
    const state=await session.connect();assert.equal(state.hardwareVerified,false);
    assert.deepEqual(state.dpi,{current:800,min:100,max:26000,step:100,editableStages:[1,2,3]});
    assert.deepEqual(state.telemetry.dpiStages,[{x:400,y:400},{x:800,y:800},{x:1600,y:1600}]);
    assert.equal(state.activeDpiStage.current,2);assert.equal(device.writes().length,0);assert.equal(state.dpiTable,undefined);
    assert.equal(state.firmware,undefined);assert.equal(state.persistenceVerified,undefined);
  }finally{await session.disconnect();}
});

for(const [pid,mid,type] of [[62737,5,2],[62737,8,2],[62933,5,0],[62933,8,0],[64310,4,3],[64310,7,3]])test(`AULA reviewed DPI lane ${pid}/${mid}/${type}`,async()=>{
  const device=new DpiDevice();device.productId=pid;device.mid=mid;device.type=type;const session=await open(device);
  try{assert.equal((await session.read()).dpi.current,800);await session.setDpi(1600,yes);assert.equal(device.writes().length,1);}finally{await session.disconnect();}
});
for(const [pid,mid,type] of [[64309,4,5],[62737,9,2],[62933,9,0],[64310,5,2],[62737,4,3]])test(`AULA unreviewed DPI lane ${pid}/${mid}/${type} keeps independent controls available`,async()=>{
  const device=new DpiDevice();device.productId=pid;device.mid=mid;device.type=type;const session=await open(device);
  try{const state=await session.read();assert.equal(state.dpi,undefined);assert.equal(state.motionSync.current,true);assert.ok(state.featureIssues.some(row=>row.feature==='dpi'));
    const sent=device.sends.length;await assert.rejects(session.setDpi(1600,yes));await assert.rejects(session.setDpiStage(1,1600,yes));assert.equal(device.sends.length,sent);
    await session.setMotionSync(false,yes);assert.equal(device.writes().length,1);
  }finally{await session.disconnect();}
});

test('AULA DPI edits preserve the other seven raw records, all colors and complete configuration',async()=>{
  const device=new DpiDevice(),session=await open(device),initial=device.flash.slice();
  try{
    let state=await session.setDpiStage(1,26000,yes);assert.equal(state.dpi.current,800);assert.equal(state.telemetry.dpiStages[0].x,26000);
    const expected=initial.slice();expected.set([7,7,136,191],12);assert.deepEqual(device.flash,expected);
    assert.equal(device.writes().length,1);assert.equal(device.writes()[0][3],12);assert.equal(device.writes()[0][4],4);
    const position=device.sends.findIndex(row=>row[0]===7);assert.equal(device.sends.slice(0,position).filter(row=>row[0]===8).length,52);assert.equal(device.sends.slice(position+1).filter(row=>row[0]===8).length,52);
    state=await session.setActiveDpiStage(1,yes);assert.equal(state.dpi.current,26000);assert.equal(state.activeDpiStage.current,1);
    state=await session.setDpi(100,yes);assert.equal(state.dpi.current,100);assert.equal(device.writes().length,3);
    assert.deepEqual(device.flash.slice(24),initial.slice(24));
  }finally{await session.disconnect();}
});

test('AULA invalid DPI, stage, consent and unavailable-profile edits perform no I/O',async()=>{
  const device=new DpiDevice(),session=await open(device);
  try{
    for(const value of [0,50,150,26001,NaN,Infinity,'800'])await assert.rejects(session.setDpi(value,yes));
    for(const stage of [0,4,NaN,1.5]){await assert.rejects(session.setDpiStage(stage,800,yes));await assert.rejects(session.setActiveDpiStage(stage,yes));}
    await assert.rejects(session.setDpi(1600));assert.equal(device.sends.length,0);
    await session.setDpi(800,yes);await session.setDpiStage(1,400,yes);await session.setActiveDpiStage(2,yes);assert.equal(device.writes().length,0);
  }finally{await session.disconnect();}
  const unavailable=new DpiDevice();unavailable.failedProfile=true;const blocked=await open(unavailable);
  try{await assert.rejects(blocked.setDpi(1600,yes));assert.equal(unavailable.writes().length,0);}finally{await blocked.disconnect();}
});

for(const fault of ['count','active','record-crc','asymmetric','extended','out-of-range','page'])test(`AULA ${fault} DPI read is bounded and never replaced with defaults`,async()=>{
  const device=new DpiDevice();
  if(fault==='count')device.scalar(2,0);if(fault==='active')device.scalar(4,3);
  if(fault==='record-crc')device.flash[15]^=1;
  if(fault==='asymmetric')device.flash.set([7,15,0,63],12);
  if(fault==='extended')device.flash.set([7,7,17,54],12);
  if(fault==='out-of-range')device.flash.set([0,0,0,85],12);
  if(fault==='page')device.failedPages.add(250);
  const session=await open(device),original=device.flash.slice();
  try{const state=await session.read();assert.equal(state.dpi,undefined);assert.equal(state.telemetry.dpiStages,undefined);assert.equal(state.motionSync.current,true);
    await assert.rejects(session.setDpi(1600,yes));assert.equal(device.writes().length,0);assert.deepEqual(device.flash,original);
  }finally{await session.disconnect();}
});

for(const fault of ['ignored','disabled-record','color','profile','identity','lost-page'])test(`AULA ${fault} after DPI SET prevents optimistic publication and retry`,async()=>{
  const device=new DpiDevice(),session=await open(device);let published=0;session.addEventListener('statechange',()=>published++);
  if(fault==='ignored')device.ignoreWrite=true;
  if(fault==='disabled-record')device.afterWrite=()=>device.flash[40]^=1;
  if(fault==='color')device.afterWrite=()=>device.flash[60]^=1;
  if(fault==='profile')device.afterWrite=()=>device.profile=1;
  if(fault==='identity')device.afterWrite=()=>device.mid=8;
  if(fault==='lost-page')device.afterWrite=()=>device.failedPages.add(250);
  try{await assert.rejects(session.setDpi(1600,yes),/readback|changed|configuration/);assert.equal(device.writes().length,1);assert.equal(published,0);
    const sent=device.sends.length;await assert.rejects(session.setDpi(2000,yes));assert.equal(device.sends.length,sent);
    device.ignoreWrite=false;device.afterWrite=undefined;device.failedPages.clear();await session.read();
  }finally{await session.disconnect();}
});

test('AULA stale preflight and queued edits cannot overwrite a newly observed configuration',async()=>{
  const device=new DpiDevice(),session=await open(device);
  try{
    device.flash[100]^=1;await assert.rejects(session.setDpi(1600,yes),/preflight/);assert.equal(device.writes().length,0);await session.read();
    const results=await Promise.allSettled([session.setDpi(1600,yes),session.setActiveDpiStage(1,yes)]);
    assert.equal(results[0].status,'fulfilled');assert.equal(results[1].status,'rejected');assert.equal(device.writes().length,1);
  }finally{await session.disconnect();}
});

test('AULA page loss during scalar preflight cannot pass the preserving snapshot comparison',async()=>{
  const device=new DpiDevice(),session=await open(device);device.failedPages.add(250);
  try{await assert.rejects(session.setMotionSync(false,yes),/preflight|changed/);assert.equal(device.writes().length,0);}finally{await session.disconnect();}
});
for(const fault of ['send-reject','send-hang','cancel'])test(`AULA uncertain DPI ${fault} closes without retries`,async()=>{
  const device=new DpiDevice(),session=await open(device);
  device.onSend=request=>{if(request[0]===7){if(fault==='send-reject')throw new Error('synthetic DPI send rejection');if(fault==='cancel'){session.cancel();return false;}return new Promise(()=>{});}};
  try{await assert.rejects(session.setDpi(1600,yes),/rejection|timed out|cancel/);assert.equal(device.writes().length,1);const sent=device.sends.length;await assert.rejects(session.read());assert.equal(device.sends.length,sent);}finally{await session.disconnect();assert.equal(device.opened,false);}
});
