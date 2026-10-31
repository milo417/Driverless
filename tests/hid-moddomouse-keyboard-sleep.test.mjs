import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {ModdoNativeButtonsDevice} from './helpers/moddomouse-native-buttons-device.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
const vite=await createServer({root,configFile:false,envDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});
after(()=>vite.close());
const codec=await vite.ssrLoadModule('/lib/protocols/moddomouse-codec.ts');
const {createModdoNativeSession}=await vite.ssrLoadModule('/lib/protocols/moddomouse-native-session.ts');
const {canApplyHardwareCommand,performHardwareCommand}=await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const make=d=>createModdoNativeSession(d,{confirmRead:true,timeoutMs:100});
const consent={confirm:true};
const cycle=[3,2,13,10,3,3,2,13,10,3];
const changed=(before,offset,values)=>{const next=before.slice();next.set(values,offset);return next;};
const group=(state,id)=>state.settingGroups?.find(row=>row.id===id);
const keyboard=(usage=0x04,modifiers=0)=>({usage,modifiers});
const allowed=[...Array.from({length:0x45-0x04+1},(_,index)=>0x04+index),...Array.from({length:0x63-0x49+1},(_,index)=>0x49+index)];

test('93 source-listed ordinary keys with all 256 modifier masks roundtrip and preserve the other 12 bytes',()=>{
  assert.deepEqual(codec.MODDO_KEYBOARD_USAGES.map(key=>key.usage),allowed);assert.equal(new Set(allowed).size,93);
  const d=new ModdoNativeButtonsDevice(),before=d.reports.get(13).slice();
  for(const usage of allowed)for(let modifiers=0;modifiers<256;modifiers++){
    const next=codec.patchModdoCanonicalClick(before,2,{kind:'key',usage,modifiers});
    const expected=before.slice();expected[2]=5;expected[9]=modifiers;expected[10]=usage;
    assert.deepEqual(next,expected);
    // Byte 2 is option; bytes 9/10 are its modifier and usage.
    assert.equal(next[9],modifiers);assert.equal(next[10],usage);
    assert.deepEqual(codec.decodeModdoClickRecords(next)[2],{kind:'keyboard',usage,modifiers});
  }
  assert.deepEqual(d.reports.get(13),before);
  for(const usage of [0,0x46,0x48,0x66,0x7f,0xe0,0xff]){
    assert.equal(codec.isModdoKeyboardUsage(usage),false);
    assert.throws(()=>codec.patchModdoCanonicalClick(before,2,{kind:'key',usage,modifiers:0}));
  }
});

test('typed keyboard command writes one Feature13 image and converts back to canonical mouse',async()=>{
  const d=new ModdoNativeButtonsDevice(),s=make(d);
  try{let state=await s.connect();assert.equal(state.buttonActions.keyboard.actionId,codec.MODDO_KEYBOARD_ACTION_ID);
    assert.equal(state.buttonActions.keyboard.modifierMask,255);
    assert.deepEqual(state.buttonActions.buttons.map(row=>row.current),['primary','secondary','middle','backward','forward']);
    assert.equal(state.buttonActions.buttons[0].options.includes(codec.MODDO_KEYBOARD_ACTION_ID),false);
    const cmd={kind:'keyboardBinding',button:3,binding:keyboard(0x50,0xa5)};
    assert.equal(canApplyHardwareCommand(state,cmd),true);
    const before=new Map([...d.reports].map(([id,bytes])=>[id,bytes.slice()])),start=d.events.length;
    state=await performHardwareCommand(s,cmd);
    const expected=before.get(13).slice();expected[2]=5;expected[9]=0xa5;expected[10]=0x50;
    assert.deepEqual(d.reports.get(13),expected);assert.deepEqual(d.writes[0].bytes,expected);
    for(const id of [2,3,10])assert.deepEqual(d.reports.get(id),before.get(id));
    const rows=d.events.slice(start),set=rows.findIndex(row=>row.kind==='set');
    assert.deepEqual(rows.slice(0,set).map(row=>row.id),cycle);assert.equal(rows[set].id,13);assert.deepEqual(rows.slice(set+1).map(row=>row.id),cycle);
    assert.equal(state.buttonActions.buttons[2].current,codec.MODDO_KEYBOARD_ACTION_ID);
    assert.deepEqual(state.buttonActions.buttons[2].keyboard,keyboard(0x50,0xa5));
    const writes=d.writes.length;await s.setKeyboardBinding(3,keyboard(0x50,0xa5),consent);assert.equal(d.writes.length,writes);
    const keyboardImage=d.reports.get(13).slice();state=await s.setButtonAction(3,'middle',consent);
    const mouseImage=keyboardImage.slice();mouseImage[2]=2;mouseImage[9]=0;mouseImage[10]=0;
    assert.deepEqual(d.reports.get(13),mouseImage);
    assert.equal(state.buttonActions.buttons[2].current,'middle');
  }finally{await s.disconnect();}
});

test('opaque current mouse and keyboard rows cannot be edited; other rows preserve them',async()=>{
  for(const [option,modifier,usage] of [[2,1,0],[5,0,0],[5,0,0x7f],[201,0,0]]){
    const d=new ModdoNativeButtonsDevice();d.reports.get(13)[2]=option;d.reports.get(13)[9]=modifier;d.reports.get(13)[10]=usage;
    const s=make(d),original=d.reports.get(13).slice();
    try{const state=await s.connect();assert.match(state.buttonActions.buttons[2].current,/^raw:/);assert.deepEqual(state.buttonActions.buttons[2].options,[]);
      const start=d.events.length;await assert.rejects(s.setKeyboardBinding(3,keyboard(),consent));await assert.rejects(s.setButtonAction(3,'primary',consent));
      await assert.rejects(s.setButtonMapping(3,1,consent));assert.equal(d.events.length,start);
      await s.setKeyboardBinding(4,keyboard(0x28,3),consent);
      const expected=original.slice();expected[3]=5;expected[11]=3;expected[12]=0x28;assert.deepEqual(d.reports.get(13),expected);
    }finally{await s.disconnect();}
  }
});

test('last Primary guard spans keyboard and mouse; a canonical row can repair no-primary state',async()=>{
  const d=new ModdoNativeButtonsDevice(),s=make(d);
  try{let state=await s.connect();const io=d.events.length;
    await assert.rejects(s.setKeyboardBinding(1,keyboard(),consent),/primary/i);assert.equal(d.events.length,io);
    state=await s.setButtonAction(3,'primary',consent);assert.equal(state.buttonActions.buttons[2].current,'primary');
    state=await s.setKeyboardBinding(1,keyboard(0x29,255),consent);assert.equal(state.buttonActions.buttons[0].current,codec.MODDO_KEYBOARD_ACTION_ID);
    await assert.rejects(s.setKeyboardBinding(3,keyboard(0x2b,0),consent),/primary/i);
    state=await s.setButtonAction(1,'primary',consent);assert.equal(state.buttonActions.buttons[0].current,'primary');
  }finally{await s.disconnect();}
  const noPrimary=new ModdoNativeButtonsDevice();noPrimary.reports.get(13)[0]=5;noPrimary.reports.get(13)[5]=1;noPrimary.reports.get(13)[6]=0x04;
  const repair=make(noPrimary);
  try{const state=await repair.connect();assert.deepEqual(state.buttonActions.buttons[0].options,['primary']);
    const writes=noPrimary.writes.length;await repair.setKeyboardBinding(1,keyboard(0x04,1),consent);assert.equal(noPrimary.writes.length,writes);
    await assert.rejects(repair.setKeyboardBinding(1,keyboard(0x05,1),consent));
    assert.equal((await repair.setButtonAction(1,'primary',consent)).buttonActions.buttons[0].current,'primary');
  }finally{await repair.disconnect();}
});

test('Sleep Timeout is a power group only on exact 1.x mouse firmware at least 1.2.0',async()=>{
  for(const [major,minor,patch,allowedVersion] of [[1,1,255,false],[1,2,0,true],[1,2,255,true],[1,6,7,true],[0,2,0,false],[2,2,0,false]]){
    const d=new ModdoNativeButtonsDevice();d.reports.get(3).set([major,minor,patch,8],4);const s=make(d);
    try{const state=await s.connect();const sleep=group(state,'moddo-sleep-timeout');assert.equal(Boolean(sleep),allowedVersion);
      if(allowedVersion){assert.equal(sleep.section,'power');assert.deepEqual(sleep.fields.map(field=>[field.key,field.current,field.min,field.max,field.step]),[['minutes',30,0,255,1]]);assert.match(sleep.description.en,/Zero disables deep sleep/);}
      else {const start=d.events.length;await assert.rejects(s.setSettingGroup('moddo-sleep-timeout',{minutes:0},consent));assert.equal(d.events.length,start);}
    }finally{await s.disconnect();}
  }
});

test('Sleep 0/255 writes only Feature2 byte10 and leaves all peer reports intact',async()=>{
  const d=new ModdoNativeButtonsDevice(),s=make(d);
  try{let state=await s.connect();for(const minutes of [0,255,1]){
    const before=new Map([...d.reports].map(([id,bytes])=>[id,bytes.slice()])),start=d.events.length;
    state=await s.setSettingGroup('moddo-sleep-timeout',{minutes},consent);
    assert.deepEqual(d.reports.get(2),changed(before.get(2),10,[minutes]));
    for(const id of [3,10,13])assert.deepEqual(d.reports.get(id),before.get(id));
    const rows=d.events.slice(start),set=rows.findIndex(row=>row.kind==='set');
    assert.deepEqual(rows.slice(0,set).map(row=>row.id),cycle);assert.equal(rows[set].id,2);assert.equal(rows[set].bytes.length,11);assert.deepEqual(rows.slice(set+1).map(row=>row.id),cycle);
    assert.equal(group(state,'moddo-sleep-timeout').fields[0].current,minutes);
  }
  const writes=d.writes.length,start=d.events.length;await s.setSettingGroup('moddo-sleep-timeout',{minutes:1},consent);
  assert.equal(d.writes.length,writes);assert.deepEqual(d.events.slice(start).map(row=>row.id),cycle);
  }finally{await s.disconnect();}
});

test('keyboard and sleep inputs are captured once; invalid inputs never start I/O',async()=>{
  const d=new ModdoNativeButtonsDevice(),s=make(d);
  try{await s.connect();let start=d.events.length;
    for(const binding of [null,{},keyboard(0,0),keyboard(0x7f,0),keyboard(0x04,-1),keyboard(0x04,256),keyboard(0x04,0.5),{usage:0x04,modifiers:0,extra:1}])
      await assert.rejects(s.setKeyboardBinding(3,binding,consent));
    for(const minutes of [-1,256,0.5,NaN,'30',true,null])await assert.rejects(s.setSettingGroup('moddo-sleep-timeout',{minutes},consent));
    for(const values of [null,[],{},Object.create({minutes:10}),{minutes:10,other:1},{enabled:1}])await assert.rejects(s.setSettingGroup('moddo-sleep-timeout',values,consent));
    await assert.rejects(s.setKeyboardBinding(3,keyboard()));await assert.rejects(s.setSettingGroup('moddo-sleep-timeout',{minutes:10}));
    let pending;
    assert.doesNotThrow(()=>pending=s.setKeyboardBinding(3,{get usage(){throw new Error('key getter');},modifiers:0},consent));
    await assert.rejects(pending,/key getter/);
    assert.doesNotThrow(()=>pending=s.setSettingGroup('moddo-sleep-timeout',{get minutes(){throw new Error('minute getter');}},consent));
    await assert.rejects(pending,/minute getter/);
    assert.doesNotThrow(()=>pending=s.setSettingGroup('moddo-sleep-timeout',{minutes:1},{get confirm(){throw new Error('consent getter');}}));
    await assert.rejects(pending,/consent getter/);
    assert.equal(d.events.length,start);
    let usageReads=0,modifierReads=0,confirmReads=0;
    const binding={get usage(){usageReads++;return usageReads===1?0x28:0;},get modifiers(){modifierReads++;return modifierReads===1?3:256;}};
    const confirmation={get confirm(){confirmReads++;return true;}};
    await s.setKeyboardBinding(3,binding,confirmation);assert.deepEqual([usageReads,modifierReads,confirmReads],[1,1,1]);
    let minuteReads=0,groupConfirmReads=0;
    const values={get minutes(){minuteReads++;return minuteReads===1?0:256;}};
    const groupConsent={get confirm(){groupConfirmReads++;return true;}};
    await s.setSettingGroup('moddo-sleep-timeout',values,groupConsent);
    assert.deepEqual([minuteReads,groupConfirmReads],[1,1]);assert.equal(d.reports.get(2)[10],0);
  }finally{await s.disconnect();}
});

for(const target of ['keyboard','sleep'])test(`${target} preflight and readback preserve terminal conflict policy`,async()=>{
  const stale=new ModdoNativeButtonsDevice(),ss=make(stale);
  try{await ss.connect();stale.reports.get(10)[127]^=1;
    await assert.rejects(target==='keyboard'?ss.setKeyboardBinding(3,keyboard(),consent):ss.setSettingGroup('moddo-sleep-timeout',{minutes:0},consent),/changed/i);
    assert.equal(stale.writes.length,0);
  }finally{await ss.disconnect();}
  const corrupt=new ModdoNativeButtonsDevice(),sr=make(corrupt);
  try{await sr.connect();corrupt.onWrite=()=>{corrupt.reports.get(10)[127]^=1;};
    await assert.rejects(target==='keyboard'?sr.setKeyboardBinding(3,keyboard(),consent):sr.setSettingGroup('moddo-sleep-timeout',{minutes:0},consent),/readback mismatch/i);
    assert.equal(corrupt.writes.length,1);const io=corrupt.events.length;await assert.rejects(sr.read());assert.equal(corrupt.events.length,io);
  }finally{await sr.disconnect();}
});
