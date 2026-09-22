import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,
  appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false}});
after(()=>vite.close());
const {createMchoseSession}=await vite.ssrLoadModule('/lib/protocols/mchose-session.ts');
const put16=(b,o,v)=>new DataView(b.buffer).setUint16(o,v,true);
class Mouse extends EventTarget {
  vendorId=0x3837;productId=0x100b;opened=false;sends=[];status=1;
  collections=[{usagePage:0xff01,usage:1,children:[],inputReports:[],outputReports:[],
    featureReports:[0x11,0x12].map(reportId=>({reportId,items:[{reportSize:8,reportCount:64}]}))}];
  raw=(()=>{const b=new Uint8Array(63);b[0]=2;b[1]=0x31;b[2]=0x2f;b[16]=4;b[17]=0xd4;b[50]=255;
    [400,800,1600,3200,6400,12800].forEach((v,i)=>{put16(b,4+i*2,v);put16(b,51+i*2,v+50);});
    for(let i=0;i<6;i++)b[20+i*4]=i<<4;return b;})();
  async open(){this.opened=true;}
  async close(){this.opened=false;}
  async sendFeatureReport(id,data){assert.equal(this.opened,true);const b=Uint8Array.from(data,v=>v^255);this.sends.push({id,b});this.command=b[0];if(b[0]===0x57)this.raw=b.slice(1,64);}
  async receiveFeatureReport(id){let b=this.raw;if(this.command===6){b=new Uint8Array(11);put16(b,0,0x3837);put16(b,2,0x4021);b[8]=0x20|(this.status<<4);b[9]=87;}else assert.equal(this.command,0x67);
    const r=new Uint8Array(65);r[0]=id;r[1]=this.command^255;b.forEach((v,i)=>r[2+i]=v^255);return new DataView(r.buffer);}
  get writes(){return this.sends.filter(q=>q.b[0]===0x57);}
}
const create=d=>createMchoseSession(d,{confirmRead:true,timeoutMs:200,pollDelayMs:0,settleAfterWriteMs:0,sleepSettleMs:0});
const edit=s=>s.setSettingGroup('mchose-dpi-2-y',{y:1250},{confirm:true});
test('MCHOSE Y edit preserves unknown active index, X and all opaque bytes',async()=>{
  const d=new Mouse(),s=create(d);try{const state=await s.connect();assert.equal(state.dpi,undefined);const expected=d.raw.slice();put16(expected,53,1250);
    const next=await edit(s);assert.deepEqual(d.raw,expected);assert.equal(next.telemetry.dpiStages[1].y,1250);assert.equal(d.writes.length,1);
    assert.equal(d.writes[0].id,0x12);assert.deepEqual(d.writes[0].b,Uint8Array.from([0x57,...expected]));
    const last=d.sends.findLastIndex(q=>q.b[0]===0x57);assert.ok(d.sends.slice(last+1).some(q=>q.b[0]===0x67));
  }finally{await s.disconnect();}
});
for(const fault of ['link','stage-count','zero-x'])test(`MCHOSE Y ${fault} degradation offers no edits and sends nothing`,async()=>{
  const d=new Mouse();if(fault==='link')d.status=0;else if(fault==='stage-count')d.raw[16]=0;else put16(d.raw,4,0);const s=create(d);
  try{const state=await s.connect();assert.equal(state.writeMode,'read-only');assert.ok(!(state.settingGroups??[]).some(g=>g.id.startsWith('mchose-dpi-')));
    const count=d.sends.length;await assert.rejects(edit(s),/read-only/);assert.equal(d.sends.length,count);assert.equal(d.opened,true);
  }finally{await s.disconnect();}
});
test('MCHOSE Y fresh link loss blocks SET and remains refreshable',async()=>{
  const d=new Mouse(),s=create(d);try{await s.connect();d.status=0;await assert.rejects(edit(s),/read-only/);assert.equal(d.writes.length,0);
    assert.equal((await s.read()).writeMode,'read-only');d.status=1;await s.read();await edit(s);assert.equal(d.writes.length,1);
  }finally{await s.disconnect();}
});
test('MCHOSE Y queued edit retains invocation capability marker and value',async()=>{
  const d=new Mouse(),s=create(d);try{await s.connect();const draft={y:1250};const first=s.setSettingGroup('mchose-dpi-2-y',draft,{confirm:true}),second=edit(s);draft.y=2000;
    const result=await Promise.allSettled([first,second]);assert.deepEqual(result.map(r=>r.status),['fulfilled','rejected']);assert.equal(d.writes.length,1);
    assert.equal(new DataView(d.raw.buffer).getUint16(53,true),1250);assert.equal(d.raw[50],255);
  }finally{await s.disconnect();}
});
