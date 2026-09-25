import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';

const root=fileURLToPath(new URL('..',import.meta.url));
const vite=await createServer({root,configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false}});
after(()=>vite.close());
const codec=await vite.ssrLoadModule('/lib/protocols/valkyrie-codec.ts');
const {VALKYRIE_CANDIDATES}=await vite.ssrLoadModule('/lib/protocols/valkyrie-candidates.ts');
const {createValkyrieSession}=await vite.ssrLoadModule('/lib/protocols/valkyrie-session.ts');
const consent={confirm:true};
const values=kind=>kind==='axes'?{x:850,y:1250}:{r:18,g:52,b:86};

// Independent wire fixture; no vendor code or hardware.
function rawDpi(){
  const raw=new Uint8Array(64);raw.set([0x90,0xa5,1,0xc7,0x18,0x2b,0x3c,0x4d]);
  const v=new DataView(raw.buffer);
  for(let i=0;i<8;i++){
    v.setUint16(8+2*i,i<6&&i!==3?400+i*400:0,true);
    v.setUint16(24+2*i,i<6&&i!==3?450+i*400:0,true);
    raw.set([i+1,85+i,144+i],40+3*i);
  }
  return raw;
}
class Device extends EventTarget {
  vendorId=0x374a;productId=0xa321;modelId=2914;profile=2;opened=false;closes=0;sends=[];writes=[];dpi=rawDpi();
  collections=[{usagePage:0xffff,usage:2,inputReports:[],outputReports:[],featureReports:[{reportId:0,items:[{reportSize:8,reportCount:64}]}],children:[]}];
  async open(){this.opened=true;}
  async close(){this.closes++;this.opened=false;}
  async sendFeatureReport(id,data){
    assert.equal(id,0);assert.equal(this.opened,true);
    const q=Uint8Array.from(data);assert.equal(q.length,64);
    assert.equal(q.slice(0,8).reduce((a,b)=>a+b,0)&255,255);
    this.sends.push(q);this.command=q;
    if(q[0]<128){
      assert.equal(q[0],0x10);assert.equal(q[1],this.profile);assert.equal(q[3],6);
      this.writes.push(q);this.dpi[2]=q[2];this.dpi.set(q.slice(8),8);
      await this.onSet?.();
    }
  }
  async receiveFeatureReport(id){
    assert.equal(id,0);const q=this.command;let raw=new Uint8Array(64);raw[0]=q[0];
    if(q[0]===0x8f){const v=new DataView(raw.buffer);v.setUint32(1,this.modelId,true);v.setUint16(5,0x1709,true);}
    else if(q[0]===0x82)raw[1]=this.profile;
    else if(q[0]===0x90)raw=this.dpi.slice();
    else if(q[0]===0x88||q[0]===0x91)raw[1]=1;
    else assert.ok([0x92,0x93,0x94].includes(q[0]));
    const backing=new Uint8Array(73);backing.fill(0xee);backing.set(raw,4);
    return new DataView(backing.buffer,4,64);
  }
}
const session=(d,options={})=>createValkyrieSession(d,{confirmRead:true,timeoutMs:80,commandDelayMs:0,settleAfterWriteMs:0,...options});

test('source excerpts have explicit byte spans, hashes and model-scoped axis eligibility',async()=>{
  const a=JSON.parse(await readFile(new URL('../research/artifacts/valkyrie-color-axes-source-20260921.json',import.meta.url),'utf8'));
  assert.equal(a.vendorCodeExecuted,false);assert.equal(a.hardwareValidated,false);
  for(const e of a.excerpts){
    assert.equal(Buffer.byteLength(e.excerpt),e.endByteExclusive-e.startByte);
    assert.equal(createHash('sha256').update(e.excerpt).digest('hex'),e.sha256);
    assert.ok(a.sources.some(s=>s.id===e.source&&e.endByteExclusive<=s.bytes));
  }
  assert.deepEqual(a.models.map(m=>[m.runtimeId,m.sensor,m.independentAxes]),[[2914,'PAW3395',true],[3090,'PAW3311',false],[3395,'PAW3950',true],[3572,'PAW3950',true]]);
});

for(const candidate of VALKYRIE_CANDIDATES)for(const id of candidate.modelIds)
test(`exact payload preservation across enabled slots for runtime ${id}`,()=>{
  const original=rawDpi(),identity={id,firmware:0x1709};
  for(const stage of [0,1,2,4,5])for(const kind of ['color',...(id===3090?[]:['axes'])]){
    const parsed=codec.decodeValkyrieDpi(original),expected=original.slice();
    if(kind==='color')expected.set([18,52,86],40+3*stage);
    else{const v=new DataView(expected.buffer);v.setUint16(8+2*stage,850,true);v.setUint16(24+2*stage,1250,true);}
    const next=codec.patchValkyrieDpiGroup(parsed,stage,kind,values(kind),candidate,identity);
    assert.deepEqual(next.raw,expected);assert.deepEqual(parsed.raw,original);
    const packet=codec.valkyrieDpiPacket(next,2,candidate);
    assert.deepEqual([...packet.slice(0,8)],[16,2,1,6,0,0,0,230]);assert.deepEqual(packet.slice(8),expected.slice(8));
    assert.equal(next.raw[3],0xc7);assert.equal(next.active,1);
  }
});

test('group codec rejects fabricated model eligibility and trusts raw disabled-slot evidence',()=>{
  const candidate=VALKYRIE_CANDIDATES[0],dpi=codec.decodeValkyrieDpi(rawDpi());
  for(const id of [3090,3395,3572,65535])for(const kind of ['axes','color'])assert.throws(()=>codec.patchValkyrieDpiGroup(dpi,0,kind,values(kind),candidate,{id,firmware:1}));
  dpi.stages[3]={x:800,y:800,rgb:1};
  assert.throws(()=>codec.patchValkyrieDpiGroup(dpi,3,'color',values('color'),candidate,{id:2914,firmware:1}),/write scope/);
  const lite=VALKYRIE_CANDIDATES[1];
  assert.throws(()=>codec.patchValkyrieDpiGroup(dpi,0,'axes',values('axes'),lite,{id:3090,firmware:1}),/axes/);
});

for(const fault of ['active','profile','zero-table'])
test(`both new group entries reject ${fault} read-only state with no I/O or disconnect`,async()=>{
  const d=new Device();if(fault==='active')d.dpi[2]=9;else if(fault==='profile')d.profile=9;else d.dpi.fill(0,8,24);
  const s=session(d);let disconnected=0;s.addEventListener('disconnect',()=>disconnected++);
  try{
    const state=await s.connect();assert.equal(state.writeMode,'read-only');
    assert.ok(!(state.settingGroups??[]).some(g=>/^valkyrie-(color|axes)-/.test(g.id)));
    const sent=d.sends.length;
    for(const kind of ['axes','color'])await assert.rejects(s.setSettingGroup(`valkyrie-${kind}-1`,values(kind),consent));
    assert.equal(d.sends.length,sent);assert.equal(d.writes.length,0);assert.equal(disconnected,0);
    d.dpi=rawDpi();d.profile=2;await s.read();await s.setSettingGroup('valkyrie-color-1',values('color'),consent);assert.equal(d.writes.length,1);
  }finally{await s.disconnect();}
});

for(const kind of ['axes','color'])
test(`${kind} fresh snapshot rejects changed unknown bytes before SET`,async()=>{
  const d=new Device(),s=session(d);
  try{
    await s.connect();d.dpi[63]^=1;
    await assert.rejects(s.setSettingGroup(`valkyrie-${kind}-1`,values(kind),consent),/changed/);
    assert.equal(d.writes.length,0);assert.equal(d.opened,true);
    await s.read();const last=d.dpi[63];await s.setSettingGroup(`valkyrie-${kind}-1`,values(kind),consent);
    assert.equal(d.dpi[63],last);assert.equal(d.writes.length,1);
  }finally{await s.disconnect();}
});

for(const kind of ['axes','color'])for(const phase of ['send','settle','timeout'])
test(`${kind} ${phase} interruption keeps one SET and terminal close behavior`,{timeout:3000},async()=>{
  const d=new Device(),s=session(d,{timeoutMs:40,settleAfterWriteMs:phase==='settle'?30:0});let published=0;
  try{
    await s.connect();s.addEventListener('statechange',()=>published++);
    d.onSet=phase==='send'?()=>s.cancel():phase==='settle'?()=>{setTimeout(()=>s.cancel(),1);}:()=>new Promise(()=>{});
    await assert.rejects(s.setSettingGroup(`valkyrie-${kind}-1`,values(kind),consent),/cancelled|timed out/);
    assert.equal(d.writes.length,1);assert.equal(published,0);
    assert.equal(d.sends.at(-1)[0],0x10);const sent=d.sends.length;
    await assert.rejects(s.setSettingGroup(`valkyrie-${kind}-1`,values(kind),consent));assert.equal(d.sends.length,sent);
  }finally{await s.disconnect();assert.equal(d.opened,false);assert.equal(d.closes,1);}
});

test('color drafts are copied before queuing and hidden Y never becomes an axis default',async()=>{
  const d=new Device();new DataView(d.dpi.buffer).setUint16(24,65535,true);const s=session(d);
  try{
    const state=await s.connect();assert.ok(state.settingGroups.some(g=>g.id==='valkyrie-color-1'));
    assert.ok(!state.settingGroups.some(g=>g.id==='valkyrie-axes-1'));
    const draft={r:18,g:52,b:86},pending=s.setSettingGroup('valkyrie-color-1',draft,consent);draft.r=255;
    await pending;assert.deepEqual([...d.dpi.slice(40,43)],[18,52,86]);
    assert.equal(new DataView(d.dpi.buffer).getUint16(24,true),65535);
  }finally{await s.disconnect();}
});
