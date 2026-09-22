import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
const vite = await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,
  appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false}});
after(() => vite.close());
const {createCompxSession} = await vite.ssrLoadModule('/lib/protocols/compx-session.ts');
const consent = {confirm:true};
const events = [{type:'key',usage:5,pressed:true},{type:'key',usage:5,pressed:false}];
const expectedBytes = [2,5,3,5];
const u32 = n => [Math.floor(n/16777216)%256,Math.floor(n/65536)%256,Math.floor(n/256)%256,n%256];
function reply(q,payload) {
  const raw = new Uint8Array(75); raw.set([0xa1,0,q[2],payload.length,q[4],q[5],...payload],7);
  return new DataView(raw.buffer,7,64);
}
// Independent synthetic wire model, matching the existing GW_056 macro fixture.
class Mouse extends EventTarget {
  vendorId=0x33e4; productId=0x5608; opened=false; closes=0; sends=[]; battery=[0,87];
  collections=[{usagePage:0xffff,usage:0,children:[],inputReports:[],outputReports:[],
    featureReports:[{reportId:0,items:[{reportSize:8,reportCount:64}]}]}];
  slots=new Map([[1,[2,4,32,15,3,4]],[2,[16,1]]]);
  bindings=[16,17,1,2,3,4,5].flatMap(id=>[0,1].map(mode=>({id,mode,type:1,data:[id]})));
  constructor() {
    super(); Object.assign(this.bindings.find(r=>r.id===4&&r.mode===0),{type:16,data:[0,1,2]});
    Object.assign(this.bindings.find(r=>r.id===16&&r.mode===1),{type:17,data:[0,1]});
  }
  async open() {this.opened=true;}
  async close() {this.closes++;this.opened=false;}
  get writes() {return this.sends.filter(q=>q[5]<128);}
  async sendFeatureReport(id,data) {
    assert.equal(id,0); assert.equal(data.length,64); assert.equal(this.opened,true);
    const q=[...data]; this.sends.push(q);
    if(q[5]<128) {
      if(q[4]===3&&q[5]===0) {
        const row=this.bindings.find(r=>r.id===q[7]&&r.mode===q[8]); assert.ok(row);
        Object.assign(row,{type:q[9],data:q.slice(11,11+q[10])});
      } else {
        assert.equal(q[4],4);const slot=q[6]*256+q[7],offset=q.slice(8,12).reduce((a,b)=>a*256+b,0);
        if(q[5]===1)this.slots.set(slot,Array(offset).fill(255));
        else if(q[5]===2)this.slots.delete(slot);
        else {assert.equal(q[5],3);this.slots.get(slot).splice(offset,q[12],...q.slice(13,13+q[12]));}
      }
    }
    this.onSend?.(q);
  }
  async receiveFeatureReport(id) {
    assert.equal(id,0);assert.equal(this.opened,true);const q=this.sends.at(-1);
    if(q[5]<128)return reply(q,q.slice(6,6+q[3]));
    if(q[4]===3&&q[5]===128) {
      const r=this.bindings.find(r=>r.id===q[7]&&r.mode===q[8]);assert.ok(r);
      return reply(q,[1,r.id,r.mode,r.type,r.data.length,...r.data,...Array(10-r.data.length).fill(0)]);
    }
    if(q[4]===4) {
      const id=q[6]*256+q[7],data=this.slots.get(id);
      if(q[5]===128)return reply(q,[...u32(102400),...u32(102400-this.slots.size*4096),0,0,0,0,0,0]);
      if(q[5]===132)return reply(q,[0,this.slots.size]);
      if(q[5]===133){const ids=[...this.slots.keys()].slice(q[9],q[9]+26);return reply(q,[0,ids.length,0,q[9],...ids.flatMap(id=>[id>>8,id&255])]);}
      assert.ok(data);
      if(q[5]===129)return reply(q,[q[6],q[7],...u32(data.length)]);
      assert.equal(q[5],131);const offset=q.slice(8,12).reduce((a,b)=>a*256+b,0);
      return reply(q,[...q.slice(6,13),...data.slice(offset,offset+q[12])]);
    }
    const payload={
      '0:129':[0,0,9,4,0x56,0x08],'0:131':this.battery,
      '1:129':[1,2,1,144,1,144,3,32,3,32],'1:130':[1,1],'1:128':[1,128],
      '1:136':[1,1],'1:137':[1,0],'1:132':[1,0],
      '2:128':[1,0,4,0,3,...Array(21).fill(1)],'2:130':[1,1,136],
      '0:155':[1,5],'0:156':[1,1,20],'2:129':[1,...Array(21).fill(1)],
      '3:131':[1,0,1],'1:147':[1,0],'0:136':[1,2,5,35,10],
      '1:148':[1,0],'0:135':[1,0,180],
    }[`${q[4]}:${q[5]}`];
    assert.ok(payload,`Unexpected GET ${q[4]}:${q[5]}`);return reply(q,payload);
  }
}
const sessionFor = device => createCompxSession(device,{confirmRead:true,timeoutMs:300});
const restorations = device => device.writes.filter(q=>q[4]===3&&q[5]===0&&[16,17,18].includes(q[9]));

test('GW macro healthy replacement restores both reference modes after independent GETs',async()=>{
  const d=new Mouse(),s=sessionFor(d),original=structuredClone(d.bindings);
  try {
    await s.connect();const next=await s.setMacro(1,events,consent);
    assert.equal(next.writeMode,'experimental-device');assert.deepEqual(d.slots.get(1),expectedBytes);
    assert.deepEqual(d.bindings,original);assert.equal(restorations(d).length,2);
    assert.deepEqual(d.writes.map(q=>[q[4],q[5]]),[[3,0],[3,0],[4,1],[4,3],[3,0],[3,0]]);
    const end=d.sends.findLastIndex(q=>q[5]<128);
    assert.ok(d.sends.slice(end+1).some(q=>q[4]===4&&q[5]===131));
  } finally {await s.disconnect();}
});
for(const [name,battery] of [['battery',[0,200]],['charging',[2,87]]])test(`GW macro ${name} degrades after upload: no old reference is restored`,async()=>{
  const d=new Mouse(),s=sessionFor(d);
  try {
    await s.connect();let published=0;s.addEventListener('statechange',()=>published++);
    d.onSend=q=>{if(q[4]===4&&q[5]===3)d.battery=battery;};
    await assert.rejects(s.setMacro(1,events,consent),/read-only/);
    assert.deepEqual(d.slots.get(1),expectedBytes);assert.equal(published,0);
    assert.equal(restorations(d).length,0,'Read-only readback must stop restoration SETs');
    assert.deepEqual(d.writes.map(q=>[q[4],q[5]]),[[3,0],[3,0],[4,1],[4,3]]);
    const count=d.sends.length;await assert.rejects(s.read());assert.equal(d.sends.length,count);
  } finally {await s.disconnect();}
});
for(const operation of ['create','delete'])test(`GW unreferenced macro ${operation}: degraded readback cannot publish success`,async()=>{
  const d=new Mouse(),s=sessionFor(d);
  try {
    await s.connect();let published=0;s.addEventListener('statechange',()=>published++);
    d.onSend=q=>{if(q[4]===4&&q[5]===(operation==='create'?3:2))d.battery=[0,200];};
    await assert.rejects(operation==='create'?s.setMacro(3,events,consent):s.deleteMacro(2,consent),/read-only/);
    assert.equal(published,0);assert.equal(restorations(d).length,0);
    assert.deepEqual(d.writes.map(q=>q[5]),operation==='create'?[1,3]:[2]);
  } finally {await s.disconnect();}
});
test('GW cancellation during upload rejects queued edits and stops restoration',async()=>{
  const d=new Mouse(),s=sessionFor(d);
  try {
    await s.connect();let published=0;s.addEventListener('statechange',()=>published++);
    d.onSend=q=>{if(q[4]===4&&q[5]===3)s.cancel();};
    const results=await Promise.allSettled([s.setMacro(1,events,consent),s.deleteMacro(2,consent)]);
    assert.deepEqual(results.map(r=>r.status),['rejected','rejected']);assert.equal(published,0);
    assert.equal(restorations(d).length,0);assert.equal(d.writes.filter(q=>q[4]===4&&q[5]===2).length,0);
    assert.equal(d.opened,false);
  } finally {await s.disconnect();}
});
