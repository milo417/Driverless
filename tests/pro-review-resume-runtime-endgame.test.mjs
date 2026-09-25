import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false}});
after(()=>vite.close());
const {createEndgameSession}=await vite.ssrLoadModule('/lib/protocols/endgame-session.ts');
// Literal A0/A1 fixture adapted from hid-endgame.test.mjs; no hardware.
class Device extends EventTarget {
  vendorId=0x3367;productId=0x1980;opened=false;closes=0;sends=[];reads=[];
  collections=[{usagePage:0xff01,usage:2,children:[],inputReports:[],outputReports:[],featureReports:[{reportId:0xa0,items:[{reportSize:8,reportCount:1040}]},{reportId:0xa1,items:[{reportSize:8,reportCount:63}]}]}];
  bytes=new Uint8Array(1024);
  constructor(){super();this.bytes[5]=8;this.bytes[9]=1;this.bytes[14]=3;const v=new DataView(this.bytes.buffer);for(let i=0;i<4;i++){v.setUint16(36+5*i,400*(i+1),true);v.setUint16(38+5*i,400*(i+1),true);}}
  async open(){this.opened=true;}
  async close(){this.opened=false;this.closes++;}
  async sendFeatureReport(id,data){assert.equal(this.opened,true);this.sends.push({id,data:[...data]});if(id===0xa0){if(!this.ignoreWrite)this.bytes=Uint8Array.from(data.slice(15,1039));await this.afterSet?.();}else{assert.equal(id,0xa1);assert.equal(data[0],0x12);}}
  async receiveFeatureReport(id){this.reads.push(id);if(this.afterReceive){const result=await this.afterReceive(id);if(result)return result;}const raw=new Uint8Array(id===0xa0?1040:63);raw[0]=1;if(id===0xa0)raw.set(this.bytes,15);return new DataView(raw.buffer);}
  get sets(){return this.sends.filter(row=>row.id===0xa0);}
}
const consent={confirm:true};
const session=d=>createEndgameSession(d,{confirmRead:true,timeoutMs:80});
const paths=[
  ['DPI stage',s=>s.setDpiStage(1,800,consent),d=>d.bytes[35]=2],
  ['polling',s=>s.setPollingRate(500,consent),d=>d.bytes[35]=2],
  ['LOD',s=>s.setLiftOffDistance(1.2,consent),d=>d.bytes[35]=2],
  ['motion',s=>s.setMotionSync(true,consent),d=>d.bytes[35]=2],
  ['force FPS',s=>s.setSettingGroup('forceMaxSensorFps',{enabled:1},consent),d=>d.bytes[35]=2],
  ['downshift',s=>s.setSettingGroup('cpiDownshift',{mode:1},consent),d=>d.bytes[35]=2],
  ['smoothing',s=>s.setSettingGroup('smoothing',{mode:1},consent),d=>d.bytes[35]=2],
  ['axes',s=>s.setSettingGroup('endgame-dpi-1-axes',{x:800,y:1600},consent),d=>d.bytes[5]=0],
];
for(const [name,apply,degrade] of paths)test(`Endgame displayed readonly ${name} rejects only this edit and retains queued read`,async()=>{
  const d=new Device(),healthy=d.bytes.slice();degrade(d);const s=session(d);let disconnects=0;s.addEventListener('disconnect',()=>disconnects++);
  try{
    assert.equal((await s.connect()).writeMode,'read-only');const sends=d.sends.length;
    const result=await Promise.allSettled([apply(s),s.read()]);
    assert.equal(result[0].status,'rejected');assert.match(result[0].reason.message,/read-only/);
    assert.equal(d.sets.length,0);assert.equal(disconnects,0,'ordinary refusal must not disconnect');assert.equal(d.opened,true);
    assert.equal(result[1].status,'fulfilled','queued read remains usable');assert.equal(result[1].value.writeMode,'read-only');assert.equal(d.sends.length,sends+2,'only the explicit read queries');
    d.bytes=healthy;assert.equal((await s.read()).writeMode,'experimental-device');assert.equal((await s.setPollingRate(500,consent)).pollingRate.current,500);assert.equal(d.sets.length,1);
  }finally{await s.disconnect();}
});
for(const [name,apply,degrade] of paths.filter(([name])=>['DPI stage','polling','axes'].includes(name)))test(`Endgame fresh readonly ${name} rejects without poisoning a queued read`,async()=>{
  const d=new Device(),s=session(d);let disconnects=0;s.addEventListener('disconnect',()=>disconnects++);
  try{await s.connect();degrade(d);const result=await Promise.allSettled([apply(s),s.read()]);assert.equal(result[0].status,'rejected');assert.match(result[0].reason.message,/read-only/);assert.equal(d.sets.length,0);assert.equal(disconnects,0);assert.equal(d.opened,true);assert.equal(result[1].status,'fulfilled');assert.equal(result[1].value.writeMode,'read-only');}
  finally{await s.disconnect();}
});
test('Endgame unsupported running DPI refuses without device I/O',async()=>{
  const d=new Device(),s=session(d);try{await s.connect();const n=d.sends.length;await assert.rejects(s.setDpi(800,consent),/specific DPI stage/);assert.equal(d.sends.length,n);assert.equal(d.opened,true);await s.read();}finally{await s.disconnect();}
});
for(const fault of ['send','readback','framing','timeout','cancel'])test(`Endgame post-SET ${fault} remains terminal and never retries`,async()=>{
  const d=new Device(),s=session(d);let published=0,disconnects=0;
  try{
    await s.connect();s.addEventListener('statechange',()=>published++);s.addEventListener('disconnect',()=>disconnects++);
    d.ignoreWrite=fault==='readback';d.afterSet=()=>{if(fault==='send')throw Error('Synthetic send failure');if(fault==='cancel')s.cancel();};
    d.afterReceive=id=>{if(!d.sets.length)return;if(fault==='timeout')return new Promise(()=>{});if(fault==='framing'&&id===0xa0)return new DataView(new ArrayBuffer(3));};
    const result=await Promise.allSettled([s.setPollingRate(500,consent),s.read()]);
    assert.ok(result.every(row=>row.status==='rejected'));assert.equal(d.sets.length,1);assert.equal(published,0);assert.equal(disconnects,1);assert.equal(d.opened,false);
  }finally{await s.disconnect();}
});
