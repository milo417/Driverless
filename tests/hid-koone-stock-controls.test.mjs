import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';

const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false}});
after(()=>vite.close());
const {createKooneSession,encodeKooneDpiTable}=await vite.ssrLoadModule('/lib/protocols/koone-session.ts');
const capture=JSON.parse(await readFile(new URL('../research/artifacts/koone-live-write-verified-20260908.json',import.meta.url),'utf8'));
const buttons=JSON.parse(await readFile(new URL('../research/artifacts/koone-wired-buttons-verified-20260908.json',import.meta.url),'utf8'));
const reads={'0:129':'firmware','0:133':'profile','1:129':'table','1:130':'stage','1:128':'rate','0:131':'battery','1:143':'sensor','0:136':'debounce','1:136':'lod','1:137':'motionSync','1:132':'angleSnap','1:148':'angleTune','0:135':'sleep','1:139':'hyper','1:141':'axes'};

// Synthetic stock protocol peer. It proves host framing and transactions only;
// none of these tests makes a hardware acceptance claim.
class StockPeer extends EventTarget {
  vendorId=0x373e;productId=0x006a;productName='KO-ONE stock synthetic';opened=false;sends=[];
  collections=[{usagePage:65535,usage:0,inputReports:[],outputReports:[],children:[],featureReports:[{reportId:0,items:[{reportSize:8,reportCount:64}]}]}];
  data={...structuredClone(capture.baseline),sensor:[0],debounce:[1,5],lod:[1,1],motionSync:[1,0],angleSnap:[1,0],angleTune:[1,0],sleep:[1,0,60],hyper:[1,0],axes:[1,0]};
  async open(){this.opened=true;}
  async close(){this.opened=false;}
  async sendFeatureReport(id,frame){assert.equal(id,0);assert.equal(this.opened,true);this.sends.push([...frame]);}
  async receiveFeatureReport(id){
    assert.equal(id,0);const q=this.sends.at(-1),key=`${q[4]}:${q[5]}`;
    const reply=Array(64).fill(0);reply.splice(0,6,0xa1,0,2,q[3],q[4],q[5]);
    if(q[5]<128){
      const setting={'1:11':'hyper','1:13':'axes','1:1':'table','1:0':'rate'}[key];assert.ok(setting,`Unexpected stock SET ${key}`);
      if(!this.ignoreWrite)this.data[setting]=q.slice(6,setting==='table'?8+q[7]*4:6+q[3]);
      reply.splice(0,64,...q);reply[0]=0xa1;
      this.afterWrite?.(this,q);
    }else if(key==='3:128')reply.splice(6,15,...buttons.baseline.buttons[q[7]]);
    else if(reads[key]){
      const payload=this.data[reads[key]];
      if(payload===undefined)reply[0]=0xa2;
      else {reply[3]=payload.length;reply.splice(6,payload.length,...payload);}
    }else reply[0]=0xa2;
    return new DataView(Uint8Array.from(this.alterReply?.(reply,q)??reply).buffer);
  }
  get writes(){return this.sends.filter(q=>q[5]<128);}
}
const session=d=>createKooneSession(d,{confirmRead:true});
const group=(state,id)=>state.settingGroups?.find(g=>g.id===id);

for(const productId of [0x006a,0x006b])test(`stock Hyper and axes work on ${productId.toString(16)} with exact frames and full readback`,async()=>{
  const d=new StockPeer();d.productId=productId;const s=session(d);
  try{
    const initial=await s.connect();assert.equal(group(initial,'hyperMode').fields[0].current,0);assert.equal(initial.dpiTable,undefined);
    const hyper=await s.setSettingGroup('hyperMode',{enabled:1},{confirm:true});assert.equal(group(hyper,'hyperMode').fields[0].current,1);
    const axes=await s.setSettingGroup('dpiAxes',{independent:1},{confirm:true});assert.equal(axes.dpi.axes,'x');assert.equal(axes.dpiTable.axes,'independent');
    assert.deepEqual(d.writes.map(q=>q.slice(0,8)),[[0,0,2,2,1,11,1,1],[0,0,2,2,1,13,1,1]]);
    assert.ok(d.writes.every(q=>q.slice(8).every(b=>b===0)));
    assert.deepEqual(axes.telemetry.dpiStages,initial.telemetry.dpiStages);assert.equal(axes.telemetry.activeStage,initial.telemetry.activeStage);
  }finally{await s.disconnect();}
});

test('unavailable and unfamiliar optional flags preserve raw replies and existing DPI controls',async()=>{
  for(const payload of [undefined,[1,2],[1,255]]){
    const d=new StockPeer();d.data.hyper=payload;d.data.axes=payload;const s=session(d);
    try{
      const state=await s.connect();assert.equal(state.writeMode,'experimental-device');assert.equal(state.dpi.current,1600);
      assert.equal(group(state,'hyperMode'),undefined);assert.equal(group(state,'dpiAxes'),undefined);assert.equal(state.dpiTable,undefined);
      assert.deepEqual(state.telemetry.kooneSettings.dpiAxes.payload,payload??[0,0]);
      const count=d.sends.length;await assert.rejects(s.setSettingGroup('dpiAxes',{independent:1},{confirm:true}));assert.equal(d.sends.length,count);
    }finally{await s.disconnect();}
  }
});

test('invalid setting objects, absent consent, locked axes, and high-rate Hyper have zero I/O',async()=>{
  const d=new StockPeer();d.data.axes=[1,1];d.data.rate=[1,32];d.data.table[4]=1;d.data.table[5]=244;const s=session(d);
  try{
    const state=await s.connect();assert.equal(group(state,'hyperMode'),undefined);assert.deepEqual(group(state,'dpiAxes').fields[0].options,[1]);
    const count=d.sends.length;
    for(const [id,value,consent] of [['dpiAxes',{independent:0},{confirm:true}],['dpiAxes',{independent:2},{confirm:true}],['dpiAxes',{independent:1,extra:0},{confirm:true}],['dpiAxes',{}, {confirm:true}],['dpiAxes',{independent:1},undefined],['hyperMode',{enabled:1},{confirm:true}]])await assert.rejects(s.setSettingGroup(id,value,consent));
    for(const table of [[],Array(state.telemetry.dpiStages.length),state.telemetry.dpiStages.map(()=>({x:75,y:50})),state.telemetry.dpiStages.map(()=>({x:30050,y:50}))])await assert.rejects(s.setDpiTable(table,{confirm:true}));
    assert.equal(d.sends.length,count);
  }finally{await s.disconnect();}
});

test('unknown axis mode with unequal stored pairs hides scalar DPI and preserves both axes',async()=>{
  for(const payload of [undefined,[1,2],[1,255]]){
    const d=new StockPeer();d.data.axes=payload;d.data.table[4]=1;d.data.table[5]=244;const s=session(d);
    try{
      const state=await s.connect(),table=structuredClone(state.telemetry.dpiStages);
      assert.deepEqual(table[0],{x:400,y:500});assert.equal(state.dpi,undefined);assert.equal(state.dpiTable,undefined);
      assert.equal(state.writeMode,'experimental-device');assert.equal(state.pollingRate.current,1000);assert.equal(state.activeDpiStage.current,3);assert.equal(state.debounce.current,5);
      assert.deepEqual(state.telemetry.kooneSettings.dpiAxes.payload,payload??[0,0]);
      const count=d.sends.length;await assert.rejects(s.setDpi(1700,{confirm:true}),/axis mode/);await assert.rejects(s.setDpiStage(1,450,{confirm:true}),/axis mode/);
      assert.equal(d.sends.length,count);assert.equal(d.writes.length,0);assert.deepEqual((await s.read()).telemetry.dpiStages,table);
    }finally{await s.disconnect();}
  }
});

test('unknown axis mode with equal legacy pairs keeps explicit linked scalar edits',async()=>{
  const d=new StockPeer();delete d.data.axes;const s=session(d);
  try{
    const state=await s.connect();assert.equal(state.dpi.axes,'xy');
    const after=await s.setDpiStage(1,450,{confirm:true});assert.deepEqual(after.telemetry.dpiStages[0],{x:450,y:450});assert.equal(d.writes.length,1);
  }finally{await s.disconnect();}
});

test('KO-ONE table encoder accepts five stages and rejects the proven unsafe sixth pair',()=>{
  const five=Array.from({length:5},()=>({x:800,y:800}));assert.equal(encodeKooneDpiTable(five)[7],5);
  assert.throws(()=>encodeKooneDpiTable([...five,{x:800,y:800}]),/Invalid KO-ONE DPI table/);
});

test('six-stage KO-ONE snapshots retain telemetry and other settings while rejecting all DPI writes',async()=>{
  for(const independent of [0,1]){
    const d=new StockPeer();d.data.axes=[1,independent];d.data.table[1]=6;d.data.table.push(...(independent?[2,0,2,0]:[3,32,3,32]));d.data.stage=[1,6];const s=session(d);
    try{
      const state=await s.connect();assert.equal(state.telemetry.dpiStages.length,6);assert.equal(state.telemetry.activeStage,6);assert.equal(state.telemetry.dpiX,independent?512:800);
      assert.equal(state.dpi,undefined);assert.equal(state.dpiTable,undefined);assert.equal(state.activeDpiStage,undefined);
      assert.equal(state.writeMode,'experimental-device');assert.equal(state.pollingRate.current,1000);assert.equal(state.debounce.current,5);assert.equal(group(state,'hyperMode').fields[0].current,0);
      assert.ok(state.featureIssues.some(issue=>issue.feature==='dpi'&&issue.message.includes('five')));
      const count=d.sends.length;
      for(const invoke of [()=>s.setDpi(1700,{confirm:true}),()=>s.setDpiStage(1,450,{confirm:true}),()=>s.setActiveDpiStage(1,{confirm:true}),()=>s.setDpiTable(state.telemetry.dpiStages,{confirm:true})])await assert.rejects(invoke(),/five stages/);
      assert.equal(d.sends.length,count);assert.equal(d.writes.length,0);
      const after=await s.setSettingGroup('hyperMode',{enabled:1},{confirm:true});assert.equal(group(after,'hyperMode').fields[0].current,1);assert.deepEqual(after.telemetry.dpiStages,state.telemetry.dpiStages);
    }finally{await s.disconnect();}
  }
});

test('fresh preflight blocks DPI writes when a five-stage snapshot becomes six stages',async()=>{
  for(const kind of ['scalar','inactive','active','table']){
    const d=new StockPeer();d.data.axes=[1,1];const s=session(d);
    try{
      const state=await s.connect();d.data.table[1]=6;d.data.table.push(3,32,3,32);
      const invoke={scalar:()=>s.setDpi(1700,{confirm:true}),inactive:()=>s.setDpiStage(1,450,{confirm:true}),active:()=>s.setActiveDpiStage(1,{confirm:true}),table:()=>s.setDpiTable(state.telemetry.dpiStages,{confirm:true})}[kind];
      await assert.rejects(invoke(),/five stages/);assert.equal(d.writes.length,0);
    }finally{await s.disconnect();}
  }
});

test('independent scalar edits preserve active and inactive Y plus all sibling stages',async()=>{
  const d=new StockPeer();d.data.axes=[1,1];const s=session(d);
  try{
    const initial=await s.connect(),original=structuredClone(initial.telemetry.dpiStages);
    const first=await s.setDpi(1700,{confirm:true});assert.deepEqual(first.telemetry.dpiStages[2],{x:1700,y:original[2].y});
    const second=await s.setDpiStage(1,450,{confirm:true});assert.deepEqual(second.telemetry.dpiStages[0],{x:450,y:original[0].y});
    assert.deepEqual(second.telemetry.dpiStages.slice(3),original.slice(3));assert.equal(second.telemetry.activeStage,3);assert.equal(second.telemetry.kooneSettings.dpiAxes.payload[1],1);
  }finally{await s.disconnect();}
});

test('whole-table editing copies inputs, preserves the selected stage, and allows explicit relinking',async()=>{
  const d=new StockPeer();d.data.axes=[1,1];const s=session(d);
  try{
    const initial=await s.connect(),draft=structuredClone(initial.telemetry.dpiStages);draft[0]={x:450,y:500};
    const pending=s.setDpiTable(draft,{confirm:true});draft[0].y=600;draft.push({x:50,y:50});
    const after=await pending;assert.deepEqual(after.telemetry.dpiStages[0],{x:450,y:500});assert.equal(after.telemetry.activeStage,3);
    assert.deepEqual(d.writes[0].slice(0,12),[0,0,2,26,1,1,1,5,1,194,1,244]);
    const linked=after.telemetry.dpiStages.map(({x})=>({x,y:x}));await s.setDpiTable(linked,{confirm:true});
    const disabled=await s.setSettingGroup('dpiAxes',{independent:0},{confirm:true});assert.equal(disabled.dpiTable,undefined);assert.equal(disabled.dpi.axes,'xy');
  }finally{await s.disconnect();}
});

test('no-op flags and tables still read a fresh snapshot without issuing SET',async()=>{
  const d=new StockPeer();d.data.axes=[1,1];const s=session(d);
  try{const state=await s.connect(),count=d.sends.length;await s.setSettingGroup('hyperMode',{enabled:0},{confirm:true});await s.setDpiTable(state.telemetry.dpiStages,{confirm:true});assert.ok(d.sends.length>count);assert.equal(d.writes.length,0);}finally{await s.disconnect();}
});

test('Hyper must be disabled before increasing polling above the original panel limit',async()=>{
  const d=new StockPeer();d.data.hyper=[1,1];const s=session(d);
  try{await s.connect();const count=d.sends.length;await assert.rejects(s.setPollingRate(2000,{confirm:true}),/Disable.*Hyper/);assert.equal(d.sends.length,count);}finally{await s.disconnect();}
});

test('fresh preflight catches sibling raw changes before a flag SET',async()=>{
  const d=new StockPeer(),s=session(d);
  try{await s.connect();d.data.axes=[1,1];await assert.rejects(s.setSettingGroup('hyperMode',{enabled:1},{confirm:true}),/changed/);assert.equal(d.writes.length,0);}finally{await s.disconnect();}
});

test('post-readback catches ignored writes and changed sibling values',async()=>{
  for(const fault of ['ignored','sibling']){
    const d=new StockPeer(),s=session(d);
    try{await s.connect();if(fault==='ignored')d.ignoreWrite=true;else d.afterWrite=peer=>{peer.data.axes=[1,1];};await assert.rejects(s.setSettingGroup('hyperMode',{enabled:1},{confirm:true}),/readback/);assert.equal(d.writes.length,1);const count=d.sends.length;await assert.rejects(s.read());assert.equal(d.sends.length,count);}finally{await s.disconnect();}
  }
});

test('queued stock controls retain invocation snapshots and reject later stale edits',async()=>{
  const d=new StockPeer(),s=session(d);
  try{await s.connect();const results=await Promise.allSettled([s.setSettingGroup('hyperMode',{enabled:1},{confirm:true}),s.setSettingGroup('dpiAxes',{independent:1},{confirm:true})]);assert.equal(results[0].status,'fulfilled');assert.equal(results[1].status,'rejected');assert.match(results[1].reason.message,/since this edit/);assert.equal(d.writes.length,1);}finally{await s.disconnect();}
});

test('malformed ready optional identity fails closed before publishing controls',async()=>{
  for(const fault of ['profile','length','target']){
    const d=new StockPeer();d.alterReply=(reply,q)=>{if(q[5]===0x8d){if(fault==='profile')reply[6]=2;else if(fault==='length')reply[3]=3;else reply[2]=0;}return reply;};const s=session(d);
    try{await assert.rejects(s.connect(),/optional-setting/);assert.equal(d.writes.length,0);}finally{await s.disconnect();}
  }
});

for(const mode of ['capture','invalid','throws'])test(`DPI table capture-once koone: ${mode} uses one request tuple and rejects access errors asynchronously`,async()=>{
  const d=new StockPeer();d.data.axes=[1,1];const s=session(d);
  try{
    const before=await s.connect(),rows=structuredClone(before.telemetry.dpiStages),expected=structuredClone(rows);expected[0]={x:800,y:850};
    const start=d.sends.length,writes=d.writes.length;let xReads=0,yReads=0;
    rows[0]={get x(){xReads++;if(mode==='throws')throw new Error('DPI accessor failed');return mode==='invalid'?401:xReads===1?800:401;},get y(){yReads++;return yReads===1?850:401;}};
    let pending;assert.doesNotThrow(()=>{pending=s.setDpiTable(rows,{confirm:true});});assert.ok(pending instanceof Promise);
    rows[1]={x:9999,y:9999};rows.push({x:50,y:50});
    if(mode==='capture'){
      const after=await pending;assert.deepEqual(after.telemetry.dpiStages,expected);assert.equal(xReads,1);assert.equal(yReads,1);
      assert.equal(after.telemetry.activeStage,before.telemetry.activeStage);assert.equal(d.writes.length,writes+1);
    }else{
      await assert.rejects(pending,mode==='throws'?/DPI accessor failed/:/Invalid/);assert.equal(xReads,1);assert.equal(d.sends.length,start);assert.equal(d.writes.length,writes);assert.equal(d.opened,true);
    }
  }finally{await s.disconnect();}
});
