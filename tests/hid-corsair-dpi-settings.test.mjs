import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';

const root=fileURLToPath(new URL('..',import.meta.url));
const vite=await createServer({root,configFile:false,appType:'custom',resolve:{alias:{'@':root}},optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false}});
after(async()=>{
  try{
    const current=await inputHashes();
    const run=process.env.CORSAIR_VALIDATION_RUN;
    if(run&&/^RUN\d{2}$/.test(run)){
      const output=path.join(root,'output/reviews/pro-library-handoff-20260911/config-change-pro/parallel-pro/corsair/validation',run,'VITE_INPUTS.json');
      await writeFile(output,JSON.stringify({scope:'Local modules in this test suite Vite graph, excluding installed packages',before:loadedInputs,after:current,unchanged:JSON.stringify(loadedInputs)===JSON.stringify(current)},null,2)+'\n');
    }
    assert.deepEqual(current,loadedInputs,'Loaded local module inputs changed during validation');
  }finally{await vite.close();}
});
const {CorsairR01Device:Device,corsairR01Api}=await vite.ssrLoadModule('/tests/helpers/corsair-r01-device.ts');
const {createCorsairSession}=await vite.ssrLoadModule('/lib/protocols/corsair-session.ts');
const {parseCorsairDpiEdit,applyCorsairDpiEdit}=await vite.ssrLoadModule('/lib/protocols/corsair-dpi-settings.ts');
const {corsairReply}=await vite.ssrLoadModule('/lib/protocols/corsair-codec.ts');
const {canApplyHardwareCommand,canDispatchHardwareCommand,performHardwareCommand}=await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const {SettingGroupControl}=await vite.ssrLoadModule('/components/mouse-controls/hardware-settings.tsx');
const {CORSAIR_R01_CASES,createCorsairR01Fixture}=await vite.ssrLoadModule('/tests/helpers/corsair-r01-ui.tsx');
const loadedFiles=[...new Set([...vite.moduleGraph.idToModuleMap.values()].map(module=>module.file).filter(file=>file?.startsWith(root)&&!file.includes('/node_modules/')))].sort();
async function inputHashes(){return Object.fromEntries(await Promise.all(loadedFiles.map(async file=>[path.relative(root,file),createHash('sha256').update(await readFile(file)).digest('hex')])));}
const loadedInputs=await inputHashes();
const consent={confirm:true},enabledId='corsair-dpi-enabled',axesId=slot=>`corsair-dpi-${slot}-axes`;
const flags=(stage1=1,stage2=1,stage3=1)=>({stage1,stage2,stage3});
const command=(id,values)=>({kind:'settingGroup',groupId:id,values});
const group=(state,id)=>state.settingGroups.find(item=>item.id===id);
const values=group=>Object.fromEntries(group.fields.map(field=>[field.key,field.current]));
const makeSession=(device,options={})=>createCorsairSession(device,{confirmRead:true,settleMs:0,timeoutMs:100,hidApi:corsairR01Api(device),...options});
async function withDevice(action,setup=()=>{}){
  const d=new Device();setup(d);const s=makeSession(d);
  try{await action(d,s,await s.connect());}finally{await s.disconnect();}
}

test('native metadata and saved capture prefixes remain distinct from source-derived synthetic write vectors',async()=>{
  const evidence=JSON.parse(await readFile(new URL('./fixtures/corsair-r01-evidence.json',import.meta.url),'utf8'));
  assert.equal(evidence.hardwareVerified,false);assert.equal(evidence.platform_json_equal,true);
  assert.equal(evidence.native.json_offset,28);assert.equal(evidence.native.json_length,60315);
  assert.equal(evidence.native.json_sha256,'e933585eea4848b6ff3325f81a63ba654946dbc96bed50e8f7596c354f7fdaeb');
  const metadata=evidence.native.selected_common;
  assert.equal(metadata.MaxDpiSlots,3);assert.equal(metadata.SupportsIndependentXYDpi,true);
  assert.equal(metadata.MinDpi,100);assert.equal(metadata.MaxDpi,18000);assert.equal(metadata.DpiStep,1);
  const d=new Device();d.active=2;d.stages[2]={x:2400,y:2400,rgb:[0,191,255]};d.stages[3].rgb=[0,191,255];
  for(const name of ['ident.hex','dpi-current.hex','dpi-mask.hex','stages-icue.hex','lift.hex','snap.hex']){
    for(const line of evidence.captures[name].text.split('\n').filter(line=>/^[\da-f]{2} /.test(line))){
      const prefix=Uint8Array.from(line.trim().split(/\s+/).map(byte=>parseInt(byte,16)));
      const request=new Uint8Array(64);request.set(prefix.slice(0,4));
      assert.deepEqual(d.reply(request).slice(0,prefix.length),prefix);
      assert.throws(()=>corsairReply(new DataView(prefix.buffer),request),/does not match/);
    }
  }
  const snapshot={mask:15,active:1,current:{x:800,y:800},stages:structuredClone(d.stages)};
  const vector=evidence.vectors[0];assert.equal(vector.kind,'source-derived-mask');
  assert.deepEqual([...applyCorsairDpiEdit(snapshot,parseCorsairDpiEdit(enabledId,flags(1,0,1))).slice(0,5)],vector.prefix);
});

test('complete DPI payloads are parsed without accepting inherited, extra or non-numeric fields',()=>{
  assert.deepEqual(parseCorsairDpiEdit(enabledId,flags(1,0,1)),{kind:'enabled',flags:[1,0,1]});
  assert.deepEqual(parseCorsairDpiEdit(axesId(2),{x:100,y:18000}),{kind:'axes',slot:2,x:100,y:18000});
  const malformed=[null,[],{},Object.create(flags()),{...flags(),extra:1},{stage1:1,stage2:1},{...flags(),stage1:true},{...flags(),stage2:2},{...flags(),stage3:NaN},{...flags(),stage1:'1'},{...flags(),[Symbol('hidden')]:0}];
  for(const input of malformed)assert.throws(()=>parseCorsairDpiEdit(enabledId,input));
  for(const input of [null,[],{x:800},{x:800,y:800,z:1},{x:99,y:800},{x:800,y:18001},{x:NaN,y:800},{x:800,y:100.5},{x:'800',y:800},Object.create({x:800,y:800})])assert.throws(()=>parseCorsairDpiEdit(axesId(1),input));
  for(const id of [axesId(0),axesId(4),axesId(5),'corsair-dpi-01-axes','other'])assert.equal(parseCorsairDpiEdit(id,{x:800,y:800}),undefined);
});

test('isolated UI fixture cases connect only to the explicit in-memory transport',async()=>{
  for(const name of CORSAIR_R01_CASES){
    const {device,session}=createCorsairR01Fixture(name);
    try{
      const state=await session.connect();assert.equal(device.gets.length,22);assert.equal(device.writes.length,0);assert.equal(state.hardwareVerified,false);
      assert.equal(device.mask,['sparse','uninitialized'].includes(name)?11:15);assert.equal(device.active,name==='sniper'?0:1);
      if(name==='uninitialized')assert.deepEqual(group(state,enabledId).fields[1].options,[0]);
    }finally{await session.disconnect();assert.equal(device.opened,false);}
  }
  assert.throws(()=>createCorsairR01Fixture('hardware'));
});

test('all valid mask transitions preserve Sniper, opaque slots and active selection',()=>{
  const d=new Device();d.stages[4]={x:900,y:1000,rgb:[4,5,6]};d.stages[5]={x:1100,y:1200,rgb:[7,8,9]};
  let accepted=0,rejected=0;
  for(let mask=1;mask<=63;mask++)for(let active=0;active<6;active++){
    if(!(mask&(1<<active)))continue;
    for(let bits=0;bits<8;bits++){
      const snapshot={mask,active,current:{x:d.stages[active].x,y:d.stages[active].y},stages:structuredClone(d.stages)};
      const before=structuredClone(snapshot),edit=parseCorsairDpiEdit(enabledId,flags(bits&1,(bits>>1)&1,(bits>>2)&1));
      const wanted=(mask&~14)|(bits<<1);
      if(!bits||!(wanted&(1<<active))){assert.throws(()=>applyCorsairDpiEdit(snapshot,edit));rejected++;continue;}
      const packet=applyCorsairDpiEdit(snapshot,edit);accepted++;
      assert.deepEqual([...packet.slice(0,5)],[7,19,5,0,wanted]);assert.ok(packet.slice(5).every(byte=>byte===0));
      assert.deepEqual(snapshot,{...before,mask:wanted});assert.equal(snapshot.mask&49,mask&49);
    }
  }
  assert.equal(accepted+rejected,1536);assert.ok(accepted>0&&rejected>0);
});

test('new capabilities expose exactly three numbered flags and initialized enabled X/Y editors',async()=>{
  await withDevice(async(d,s,state)=>{
    assert.deepEqual(group(state,enabledId).fields.map(field=>field.key),['stage1','stage2','stage3']);
    assert.deepEqual(group(state,enabledId).fields.map(field=>field.options),[[1],[0,1],[0,1]]);
    assert.deepEqual(values(group(state,axesId(2))),{x:2400,y:2600});
    assert.equal(group(state,axesId(0)),undefined);assert.equal(group(state,axesId(4)),undefined);assert.equal(group(state,axesId(5)),undefined);
    assert.equal(state.hardwareVerified,false);assert.equal(state.writeMode,'experimental-volatile');
    assert.equal(d.gets.length,22);assert.equal(d.writes.length,0);
  });
});

test('sparse mask writes and re-enabling an initialized stage confirm every observed setting through new GETs',async()=>{
  await withDevice(async(d,s,state)=>{
    const before=d.observed(),cmd=command(enabledId,flags(1,0,1));
    assert.equal(canApplyHardwareCommand(state,cmd),true);assert.equal(canDispatchHardwareCommand(state,s,cmd),true);
    const gets=d.gets.length,next=await performHardwareCommand(s,cmd);
    assert.deepEqual(d.observed(),{...before,mask:11});assert.equal(d.gets.length-gets,44);assert.equal(d.writes.length,1);
    assert.deepEqual([...d.writes[0].slice(0,5)],[7,19,5,0,11]);assert.ok(d.writes[0].slice(5).every(byte=>byte===0));
    assert.deepEqual(next.activeDpiStage.options,[1,3]);assert.equal(group(next,axesId(2)),undefined);assert.deepEqual(values(group(next,enabledId)),flags(1,0,1));
    await s.setSettingGroup(enabledId,flags(),consent);assert.deepEqual(d.observed(),before);assert.equal(d.writes.length,2);
  });
});

test('mask edits preserve an absent Sniper bit and existing fourth/fifth slot contents',async()=>{
  await withDevice(async(d,s)=>{
    const before=d.observed();await s.setSettingGroup(enabledId,flags(1,0,1),consent);
    assert.deepEqual(d.observed(),{...before,mask:58});assert.equal(d.mask&49,48);
  },d=>{d.mask=62;d.stages[4]={x:900,y:1000,rgb:[4,5,6]};d.stages[5]={x:1100,y:1200,rgb:[7,8,9]};});
});

test('held Sniper remains selected while the numbered enable table changes',async()=>{
  await withDevice(async(d,s,state)=>{
    const before=d.observed();assert.equal(state.dpi,undefined);
    const next=await s.setSettingGroup(enabledId,flags(0,1,0),consent);
    assert.deepEqual(d.observed(),{...before,mask:5});assert.equal(next.dpi,undefined);
    assert.deepEqual(next.dpiStageControls.stages.map(stage=>stage.stage),[2]);
  },d=>{d.active=0;});
});

test('invalid masks, disabling the active stage and absent consent produce no I/O and leave the session usable',async()=>{
  await withDevice(async(d,s)=>{
    const count=d.sent.length;
    for(const draft of [flags(0,0,0),flags(0,1,1),{stage1:1},{...flags(),extra:0},flags(1,NaN,1)])await assert.rejects(s.setSettingGroup(enabledId,draft,consent));
    await assert.rejects(s.setSettingGroup(enabledId,flags(1,0,1)));
    assert.equal(d.sent.length,count);assert.equal(d.writes.length,0);
    await s.setSettingGroup(enabledId,flags(1,0,1),consent);assert.equal(d.writes.length,1);
  });
});

test('uninitialized disabled stages cannot be enabled or silently seeded',async()=>{
  await withDevice(async(d,s,state)=>{
    assert.deepEqual(group(state,enabledId).fields[1].options,[0]);
    assert.equal(canApplyHardwareCommand(state,command(enabledId,flags())),false);
    const count=d.sent.length;
    await assert.rejects(s.setSettingGroup(enabledId,flags(),consent),/no valid stored DPI/);
    await assert.rejects(s.setSettingGroup(axesId(2),{x:800,y:800},consent),/Enable this/);
    assert.equal(d.sent.length,count);assert.equal(d.writes.length,0);assert.equal(d.stages[2].x,0);
  },d=>{d.mask=11;d.stages[2]={x:0,y:0,rgb:[23,45,67]};});
});

test('X/Y edits encode little-endian values, retain RGB and update active telemetry only after independent reads',async()=>{
  await withDevice(async(d,s,state)=>{
    const before=d.observed(),cmd=command(axesId(2),{x:3200,y:3600}),gets=d.gets.length;
    assert.equal(canApplyHardwareCommand(state,cmd),true);
    const next=await performHardwareCommand(s,cmd),expected=structuredClone(before);expected.stages[2]={...expected.stages[2],x:3200,y:3600};
    assert.deepEqual(d.observed(),expected);assert.deepEqual([...d.writes[0].slice(0,12)],[7,19,210,0,1,128,12,16,14,61,78,99]);
    assert.ok(d.writes[0].slice(12).every(byte=>byte===0));assert.equal(d.gets.length-gets,44);
    assert.deepEqual(values(group(next,axesId(2))),{x:3200,y:3600});assert.equal(next.telemetry.dpiX,3200);assert.equal(next.telemetry.dpiY,3600);
  },d=>{d.active=2;d.prefixed=true;});
});

test('linked axes and held Sniper edits retain unrelated stages and selection',async()=>{
  await withDevice(async(d,s)=>{
    const before=d.observed();await s.setSettingGroup(axesId(2),{x:1600,y:1600},consent);
    assert.equal(d.writes[0][4],0);const expected=structuredClone(before);expected.stages[2]={...expected.stages[2],x:1600,y:1600};
    assert.deepEqual(d.observed(),expected);
  },d=>{d.active=0;});
});

test('DPI no-ops do not write, and caller draft mutations cannot alter queued commands',async()=>{
  await withDevice(async(d,s)=>{
    await s.setSettingGroup(enabledId,flags(),consent);await s.setSettingGroup(axesId(2),{x:2400,y:2600},consent);assert.equal(d.writes.length,0);
    const draft=flags(1,0,1),pending=s.setSettingGroup(enabledId,draft,consent);draft.stage1=0;draft.stage2=1;await pending;assert.equal(d.mask,11);
    const axes={x:1600,y:1700},edit=s.setSettingGroup(axesId(1),axes,consent);axes.x=18000;axes.y=18000;await edit;assert.equal(d.stages[1].x,1600);assert.equal(d.stages[1].y,1700);
  });
});

test('published state mutation cannot change the internal edit baseline',async()=>{
  await withDevice(async(d,s,state)=>{
    group(state,enabledId).fields[0].current=0;group(state,axesId(2)).fields[1].current=1;state.telemetry.dpiStages[1].y=1;
    await s.setSettingGroup(axesId(2),{x:3200,y:3600},consent);assert.equal(d.stages[2].y,3600);assert.equal(d.mask,15);
  });
});

for(const edit of ['mask','axes'])for(const fault of ['stale-mask','stale-other-slot','ignored','other-slot','wrong-value','short-get','bad-echo','cancel','timeout'])test(`${edit}: ${fault} cannot publish success`,async()=>{
  const d=new Device(),s=makeSession(d,{timeoutMs:40});let publications=0;
  s.addEventListener('statechange',()=>publications++);
  try{
    await s.connect();
    if(fault==='stale-mask')d.mask=11;
    if(fault==='stale-other-slot')d.stages[4].rgb[0]=27;
    if(fault==='ignored')d.ignoreWrites=true;
    d.onSend=q=>{
      if(q[0]!==7)return;
      if(fault==='other-slot')d.stages[0].rgb[0]=0;
      if(fault==='wrong-value'){if(edit==='mask')d.mask=3;else d.stages[2].y++;}
      if(fault==='cancel')s.cancel();
    };
    d.onRead=q=>{
      if(d.writes.length&&fault==='timeout')return new Promise(()=>{});
      const p=d.reply(q);
      if(d.writes.length&&fault==='short-get')return p.slice(0,63);
      if(d.writes.length&&fault==='bad-echo')p[1]^=1;
      return p;
    };
    await assert.rejects(s.setSettingGroup(edit==='mask'?enabledId:axesId(2),edit==='mask'?flags(1,0,1):{x:3200,y:3600},consent));
    assert.equal(publications,1);assert.equal(d.writes.length,fault.startsWith('stale-')?0:1);
    if(['short-get','bad-echo'].includes(fault))assert.equal(d.gets.length,47);
  }finally{await s.disconnect();}
});

test('stale drafts require a fresh read before another write',async()=>{
  await withDevice(async(d,s)=>{
    d.stages[3].rgb[1]++;
    await assert.rejects(s.setSettingGroup(enabledId,flags(1,0,1),consent),/changed/);
    await assert.rejects(s.setSettingGroup(axesId(2),{x:3200,y:3600},consent),/Read Corsair/);
    assert.equal(d.writes.length,0);await s.read();await s.setSettingGroup(enabledId,flags(1,0,1),consent);assert.equal(d.writes.length,1);
  });
});

test('queued table and axis changes cannot silently use a preceding edit result',async()=>{
  await withDevice(async(d,s)=>{
    const results=await Promise.allSettled([s.setSettingGroup(enabledId,flags(1,0,1),consent),s.setSettingGroup(axesId(1),{x:1600,y:1700},consent)]);
    assert.equal(results[0].status,'fulfilled');assert.equal(results[1].status,'rejected');assert.equal(d.writes.length,1);assert.equal(d.stages[1].x,800);
  });
});

test('shared setting controls render real slot labels, independent axes and read-only locks without I/O',async()=>{
  await withDevice(async(d,s,state)=>{
    const count=d.sent.length,never=()=>assert.fail('Rendering cannot write');
    const render=(g,enabled=true,current=state)=>renderToStaticMarkup(React.createElement(SettingGroupControl,{state:current,group:g,enabled,onApply:never}));
    const html=render(group(state,enabledId));assert.match(html,/DPI 档位启用表/);
    for(const slot of [1,2,3])assert.match(html,new RegExp(`启用档位 ${slot}`));
    const controls=html.match(/<input\b[^>]*role="switch"[^>]*>/g)||[];assert.equal(controls.length,3);
    assert.match(controls[0],/disabled/);assert.doesNotMatch(controls[1],/disabled/);
    for(const locked of [render(group(state,enabledId),false),render(group(state,enabledId),true,{...state,writeMode:'read-only'})]){
      for(const input of locked.match(/<input\b[^>]*role="switch"[^>]*>/g)||[])assert.match(input,/disabled/);
    }
    const axes=render(group(state,axesId(2)));assert.match(axes,/X 轴 DPI/);assert.match(axes,/Y 轴 DPI/);assert.match(axes,/value="2400"/);assert.match(axes,/value="2600"/);
    assert.equal(d.sent.length,count);
  });
});
