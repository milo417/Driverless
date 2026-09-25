import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,
  appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false}});
after(()=>vite.close());
const {createEeprom16Session}=await vite.ssrLoadModule('/lib/protocols/eeprom16-session.ts');
const consent={confirm:true};
const scalar=value=>[value,(85-value)&255];
function reply(q,payload){const b=new Uint8Array(16);b.set([q[0],0,q[2],q[3],payload.length,...payload]);b[15]=(85-8-b.slice(0,15).reduce((a,v)=>a+v,0))&255;return b;}
// Independent fixture copied from documented vectors in hid-eeprom16.test.mjs.
class Mouse extends EventTarget {
  vendorId=0x3554;productId=0xfb57;opened=false;sends=[];cid=109;mid=28;memory=new Uint8Array(7000);
  collections=[{usagePage:0xff02,usage:2,children:[],featureReports:[],
    inputReports:[{reportId:8,items:[{reportSize:8,reportCount:16}]}],outputReports:[{reportId:8,items:[{reportSize:8,reportCount:16}]}]}];
  constructor(family){super();if(family==='atk'){this.productId=0xf502;this.cid=2;this.mid=1;}
    this.memory.set([1,84,3,82,1,84,161,178,195,212]);this.memory.set([1,84],10);
    this.memory.set([8,77,0,85,6,79,0,85,0,85],169);this.memory.set([1,84,6,79,0,85],181);
    for(const [i,v] of [1,2,4,8,16,1].entries()){const type=i===5?2:1;this.memory.set([type,v,0,(85-type-v)&255],96+i*4);}
    this.memory.set([7,7,0,71,15,15,0,55,31,31,0,23,3,3,0,79,1,1,0,83,2,2,0,81,4,4,0,77,5,5,0,75],12);
  }
  async open(){this.opened=true;}
  async close(){this.opened=false;}
  async sendReport(id,data){assert.equal(id,8);assert.equal(this.opened,true);const q=[...data];this.sends.push(q);
    if(q[0]===7){this.memory.set(q.slice(5,5+q[4]),q[2]*256+q[3]);return;}
    const p=q[0]===1?[...q.slice(5,9),this.cid,this.mid,2,0]:q[0]===14?[1]:q[0]===16?[this.cid,this.mid,0,0,0,0,1,2,3,4]:q[0]===8?this.memory.slice(q[2]*256+q[3],q[2]*256+q[3]+q[4]):undefined;
    assert.ok(p,`Unexpected command ${q[0]}`);const b=reply(q,p),storage=new Uint8Array(22);storage.set(b,3);
    const event=new Event('inputreport');Object.assign(event,{device:this,reportId:8,data:new DataView(storage.buffer,3,16)});this.dispatchEvent(event);
  }
  get writes(){return this.sends.filter(q=>q[0]===7);}
}
const create=d=>createEeprom16Session(d,{confirmRead:true,timeoutMs:200});
const edits=[['lod',s=>s.setLiftOffDistance(2,consent)],['debounce',s=>s.setDebounce(4,consent)],
  ['motion',s=>s.setMotionSync(true,consent)],['snap',s=>s.setAngleSnapping(true,consent)],
  ['sleep',s=>s.setSleepTimeout(2,consent)],['ripple',s=>s.setSettingGroup('rippleControl',{enabled:1},consent)]];
for(const family of ['atk','vgn'])for(const [name,edit] of [...edits,...(family==='atk'?[['sensor',s=>s.setSettingGroup('sensorMode',{mode:1},consent)]]:[])]){
  test(`${family} ${name} healthy control has independent readback`,async()=>{const d=new Mouse(family),s=create(d);try{
    await s.connect();assert.equal((await edit(s)).writeMode,'experimental-device');assert.ok(d.writes.length>0);
    const last=d.sends.findLastIndex(q=>q[0]===7);assert.ok(d.sends.slice(last+1).some(q=>q[0]===8));
  }finally{await s.disconnect();}});
  test(`${family} ${name} readonly control rejects before I/O`,async()=>{const d=new Mouse(family);d.memory.set(scalar(9),0);const s=create(d);try{
    assert.equal((await s.connect()).writeMode,'read-only');const count=d.sends.length;
    await assert.rejects(edit(s),/read-only/);assert.equal(d.sends.length,count);assert.equal(d.writes.length,0);assert.equal(d.opened,true);
  }finally{await s.disconnect();}});
  test(`${family} ${name} fresh raw degradation stops SET`,async()=>{const d=new Mouse(family),s=create(d);try{
    await s.connect();d.memory.set(scalar(9),0);await assert.rejects(edit(s),/changed|read-only/);assert.equal(d.writes.length,0);
  }finally{await s.disconnect();}});
}
