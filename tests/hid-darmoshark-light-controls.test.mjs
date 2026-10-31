import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
import {createServer} from 'vite';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {DarmosharkBatchDevice} from './helpers/darmoshark-batch-device.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
const vite=await createServer({root,configFile:false,appType:'custom',resolve:{alias:{'@':root}},optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false}});
after(()=>vite.close());
const codec=await vite.ssrLoadModule('/lib/protocols/darmoshark-light-codec.ts');
const {createDarmosharkSession}=await vite.ssrLoadModule('/lib/protocols/darmoshark-session.ts');
const commands=await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const {HardwareControls}=await vite.ssrLoadModule('/components/mouse-controls/hardware-controls.tsx');
const evidence=JSON.parse(await readFile(new URL('./fixtures/darmoshark-model-definitions.json',import.meta.url),'utf8'));
const yes={confirm:true},group=(mode,key)=>`darmoshark-light-${key}-${mode}`;
const locations=[[0,7],[0,35],[1,4]],controls=[[0,'brightness',5],[1,'brightness',5],[2,'brightness',5],[1,'speed',4],[2,'speed',4]];
const writes=d=>d.sends.filter(q=>q[0]===5&&q[3]===4);
function device(pid=0x073c,variant='dms_v2'){
  const d=new DarmosharkBatchDevice(pid,variant);
  for(const bank of d.banks)for(const [page,offset] of locations)bank.lightPages[page].set([0,7,1,3,0,0,20,30,40],offset);
  return d;
}
const session=d=>createDarmosharkSession(d,{confirmRead:true,timeoutMs:70});
const change=(s,mode,key,value)=>s.setSettingGroup(group(mode,key),{[key]:value},yes);

test('literal OEM record packets change one stored byte and preserve every other byte',()=>{
  const pages=device().current.lightPages;
  for(const [mode,key,max] of controls)for(const value of [0,max]){
    const [page,offset]=locations[mode],expected=structuredClone(pages);
    expected[page][offset+(key==='speed'?2:3)]=value;
    const packet=new Uint8Array(64);packet.set([5,0,157,4,mode,0,7,key==='speed'?value:1,key==='brightness'?value:3,0,0,20,30,40]);
    packet.set(pages[page].slice(offset+9,offset+28),14);
    packet[63]=(161-packet.slice(0,63).reduce((a,b)=>a+b,0))&255;
    assert.deepEqual(codec.planDarmosharkLightControl(pages,mode,key,value),{packet,expected});
  }
});

for(const model of evidence.models.filter(row=>Array.isArray(row.light)))test(`${model.sourceName}: all five controls in five profiles retain other bytes and active mode`,async()=>{
  const d=device(model.productId),s=session(d),expected=structuredClone(d.banks);
  try{
    await s.connect();
    for(let p=0;p<5;p++){
      let state=await s.setSettingGroup('darmoshark-profile',{profile:p+1},yes);
      for(const [mode,key,max] of controls){
        const cmd={kind:'settingGroup',groupId:group(mode,key),values:{[key]:max}};
        assert.equal(commands.canDispatchHardwareCommand(state,s,cmd),true);
        state=await commands.performHardwareCommand(s,cmd);
        const [page,offset]=locations[mode];expected[p].lightPages[page][offset+(key==='speed'?2:3)]=max;
        assert.deepEqual(d.banks,expected);
        const field=state.settingGroups.find(g=>g.id===group(mode,key)).fields[0];
        assert.deepEqual([field.current,field.min,field.max,field.step],[max,0,max,1]);
      }
    }
    assert.equal(writes(d).length,25);assert.equal(d.settingsWrites().length,0);
    assert.equal(d.sends.some(q=>q[0]===5&&q[3]===5),false);
  }finally{await s.disconnect();}
});

test('each control preserves an unknown peer without granting the peer edit permission',async()=>{
  for(const [mode,key] of controls){
    const d=device(),[page,offset]=locations[mode],peer=key==='speed'?'brightness':'speed';
    d.current.lightPages[page][offset+(peer==='speed'?2:3)]=173;
    const expected=structuredClone(d.current.lightPages),s=session(d);
    try{
      const state=await s.connect();assert.ok(state.settingGroups.some(g=>g.id===group(mode,key)));
      assert.equal(state.settingGroups.some(g=>g.id===group(mode,peer)),false);
      const n=d.sends.length;await assert.rejects(change(s,mode,peer,0));assert.equal(d.sends.length,n);
      expected[page][offset+(key==='speed'?2:3)]=0;
      await change(s,mode,key,0);assert.deepEqual(d.current.lightPages,expected);
    }finally{await s.disconnect();}
  }
});

test('unknown record constants withhold only affected effect controls',async()=>{
  for(const field of [0,1,4,5]){
    const d=device();d.current.lightPages[0][35+field]^=1;const original=structuredClone(d.current.lightPages),s=session(d);
    try{
      const state=await s.connect();
      for(const key of ['brightness','speed'])assert.equal(state.settingGroups.some(g=>g.id===group(1,key)),false);
      assert.ok(state.settingGroups.some(g=>g.id===group(2,'speed')));
      const n=d.sends.length;await assert.rejects(change(s,1,'brightness',0));assert.equal(d.sends.length,n);
      await change(s,2,'speed',0);assert.deepEqual(d.current.lightPages[0],original[0]);
    }finally{await s.disconnect();}
  }
});

test('legacy protocol and null lighting declarations do not get controls or lighting I/O',async()=>{
  for(const [pid,variant] of [[0x072d,'dms_v2'],[0x0722,'dms_v2'],[0x073c,'dms']]){
    const d=device(pid,variant),s=session(d);
    try{
      const state=await s.connect();assert.equal(state.settingGroups.some(g=>/darmoshark-light-(brightness|speed)-/.test(g.id)),false);
      const n=d.sends.length;await assert.rejects(change(s,2,'speed',0));assert.equal(d.sends.length,n);assert.equal(d.sends.some(q=>q[0]===5),false);
    }finally{await s.disconnect();}
  }
});

test('strict source bounds, scalar object shape and excluded modes reject before I/O',async()=>{
  const d=device(),s=session(d);
  try{
    await s.connect();const n=d.sends.length;
    for(const [mode,key,max] of controls){
      for(const value of [-1,max+1,0.5,NaN,Infinity,'0',null])await assert.rejects(change(s,mode,key,value));
      for(const values of [null,[],{},Object.assign(Object.create(null),{[key]:0}),{[key]:0,extra:0}])await assert.rejects(s.setSettingGroup(group(mode,key),values,yes));
      await assert.rejects(s.setSettingGroup(group(mode,key),{[key]:0}));
    }
    for(const [mode,key] of [[0,'speed'],[3,'speed'],[3,'brightness'],[-1,'brightness']])await assert.rejects(change(s,mode,key,0));
    assert.equal(d.sends.length,n);
    await change(s,2,'speed',1);assert.equal(writes(d).length,0);assert.equal(d.saves().length,0);
    const values={brightness:5},pending=s.setSettingGroup(group(2,'brightness'),values,yes);values.brightness=0;
    const result=await pending;assert.equal(result.settingGroups.find(g=>g.id===group(2,'brightness')).fields[0].current,5);
  }finally{await s.disconnect();}
});

for(const fault of ['stale','ignored','ignored-save','wrong-ack','neighbor','peer','mode','profile','sensor','lost-readback','cancel'])test(`stored lighting level ${fault} cannot publish success or repeat a write`,async()=>{
  const d=device(),s=session(d);let published=0;s.addEventListener('statechange',()=>published++);
  try{
    await s.connect();
    if(fault==='stale')d.current.lightPages[1][25]++;
    if(fault==='ignored')d.ignoreLight=true;if(fault==='ignored-save')d.ignoreSave=true;
    if(fault==='wrong-ack')d.onReply=(r,q)=>{if(q[0]===5&&q[3]===4)r[3]=5;return r;};
    if(fault==='cancel')d.onRequest=q=>{if(q[0]===5&&q[3]===4)s.cancel();};
    d.afterSave=()=>{
      if(fault==='neighbor')d.current.lightPages[0][60]++;
      if(fault==='peer')d.current.lightPages[1][6]++;
      if(fault==='mode')d.current.lightPages[0][6]=1;
      if(fault==='profile')d.selected=0;
      if(fault==='sensor')d.current.sensor[60]++;
      if(fault==='lost-readback')d.onReply=(r,q)=>q[0]===5?r.slice(0,7):r;
    };
    await assert.rejects(change(s,2,'brightness',5));assert.equal(published,1);assert.equal(writes(d).length,fault==='stale'?0:1);
    assert.equal(d.saves().length,['stale','wrong-ack','cancel'].includes(fault)?0:1);
  }finally{await s.disconnect();}
});

test('queued controls and profile switches retain invocation-time snapshot scope',async()=>{
  const d=device(),s=session(d);
  try{
    await s.connect();let results=await Promise.allSettled([change(s,1,'brightness',5),change(s,2,'speed',4)]);
    assert.deepEqual(results.map(r=>r.status),['fulfilled','rejected']);assert.equal(writes(d).length,1);
    await s.read();results=await Promise.allSettled([s.setSettingGroup('darmoshark-profile',{profile:1},yes),change(s,2,'speed',4)]);
    assert.deepEqual(results.map(r=>r.status),['fulfilled','rejected']);assert.equal(writes(d).length,1);
  }finally{await s.disconnect();}
});

test('shared lighting UI renders five bounded stored effect controls',async()=>{
  const d=device(),s=session(d);
  try{
    const state=await s.connect(),groups=state.settingGroups.filter(g=>/darmoshark-light-(brightness|speed)-/.test(g.id));assert.equal(groups.length,5);
    const html=renderToStaticMarkup(React.createElement(HardwareControls,{state,connected:true,initialTab:'lighting',onApply(){},onApplyCommand(){}}));
    for(const label of ['常亮亮度','全彩循环亮度','呼吸亮度','全彩循环速度','呼吸速度'])assert.ok(html.includes(label));
    assert.equal(groups.some(g=>g.id===group(0,'speed')),false);
  }finally{await s.disconnect();}
});
