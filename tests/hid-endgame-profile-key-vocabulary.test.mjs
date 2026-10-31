import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {EndgameProfileMemoryDevice as Device} from './helpers/endgame-profile-memory-device.mjs';
const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false}});
after(()=>vite.close());
const codec=await vite.ssrLoadModule('/lib/protocols/endgame-profile-codec.ts');
const {endgameProfileState,ENDGAME_PROFILE_KEYS}=await vite.ssrLoadModule('/lib/protocols/endgame-profile-state.ts');
const {ENDGAME_PROFILE_CANDIDATES}=await vite.ssrLoadModule('/lib/protocols/endgame-profile-candidates.ts');
const {createEndgameProfileSession,matchEndgameProfileAdapter}=await vite.ssrLoadModule('/lib/protocols/endgame-profile-session.ts');
const {canApplyHardwareCommand}=await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const oracle=JSON.parse(await readFile(new URL('./fixtures/endgame-profile-key-vocabulary-oracle.json',import.meta.url),'utf8'));
const candidate=ENDGAME_PROFILE_CANDIDATES.find(item=>item.productId===0x1905);
const pages=record=>Object.fromEntries(Object.entries(record).map(([page,data])=>[page,Uint8Array.from(Buffer.from(data,'hex'))]));
const snapshot=()=>codec.decodeEndgameProfilePages(pages(oracle.baseline.pages),candidate);
const fingerprint=record=>JSON.stringify(Object.fromEntries(Object.entries(record).map(([page,data])=>[page,[...data]])));
const consent={confirm:true};

test('report0 finite vocabulary equals 79 independently source-qualified page7 usages without duplicates',()=>{
 assert.equal(ENDGAME_PROFILE_KEYS.length,79);assert.equal(new Set(ENDGAME_PROFILE_KEYS.map(key=>key.usage)).size,79);
 assert.deepEqual(ENDGAME_PROFILE_KEYS.map(key=>key.usage),oracle.admittedUsages.map(row=>row.usage));
 assert.deepEqual(ENDGAME_PROFILE_CANDIDATES.map(c=>c.productId),[0x1903,0x1906,0x1905]);
});
for(const {usage,vk} of oracle.admittedUsages)test(`source UI VK ${vk} to page7 usage ${usage} matches all five complete raw SET52 transactions`,()=>{
 const base=snapshot(),before=fingerprint(base.pages);
 for(const vector of oracle.vectors.filter(item=>item.usage===usage)){
  const changed=codec.changeEndgameProfile(base,candidate,{kind:'button',button:vector.button,action:7,usage,modifiers:vector.modifiers});
  assert.deepEqual(changed,pages(vector.pages));assert.deepEqual(codec.encodeEndgameProfileSave(changed).map(frame=>Buffer.from(frame).toString('hex')),vector.frames);
  const state=endgameProfileState(codec.decodeEndgameProfilePages(changed,candidate),candidate),button=state.buttonActions.buttons.find(row=>row.id===vector.button);
  assert.equal(button.current,'keyboard');assert.deepEqual(button.keyboard,{usage,modifiers:vector.modifiers});
 }
 assert.equal(fingerprint(base.pages),before);
});
test('all eight independent modifier bits and all 256 masks serialize unchanged for an expanded key',()=>{
 for(let modifiers=0;modifiers<256;modifiers++){
  const base=snapshot(),changed=codec.changeEndgameProfile(base,candidate,{kind:'button',button:7,action:7,usage:115,modifiers});
  const expected=pages(oracle.baseline.pages);expected[0][45]=7;expected[1][16]=115;expected[1][17]=7;expected[1][24]=modifiers;
  assert.deepEqual(changed,expected);
 }
 assert.equal(oracle.modifierMasksChecked,256);
});
test('direct API rejects every unadmitted byte, page-qualified word, invalid value, modifier and fixed button without mutation',()=>{
 const base=snapshot(),before=fingerprint(base.pages),admitted=new Set(oracle.admittedUsages.map(row=>row.usage));
 for(const usage of [...Array.from({length:256},(_,i)=>i).filter(i=>!admitted.has(i)),0x704,-1,256,NaN,Infinity,57.5,'58',null,undefined])
  assert.throws(()=>codec.changeEndgameProfile(base,candidate,{kind:'button',button:3,action:7,usage,modifiers:0}),/keyboard/);
 for(const modifiers of [-1,256,NaN,Infinity,0.5,'1',null,undefined])assert.throws(()=>codec.changeEndgameProfile(base,candidate,{kind:'button',button:3,action:7,usage:115,modifiers}),/keyboard/);
 for(const button of [0,1,2,8,3.5,NaN])assert.throws(()=>codec.changeEndgameProfile(base,candidate,{kind:'button',button,action:7,usage:115,modifiers:0}),/button/);
 assert.equal(fingerprint(base.pages),before);
});
test('unknown usage/page/action words and every modifier remain raw and survive an unrelated edit byte for byte',()=>{
 for(const [action,word] of [[7,0x733],[7,0x758],[7,0x763],[7,0x7e1],[7,0x873],[99,0x773]])for(const modifiers of [0,1,128,165,255]){
  const raw=pages(oracle.baseline.pages);raw[0][41]=action;raw[1][8]=word&255;raw[1][9]=word>>8;raw[1][20]=modifiers;raw[1][18]=247;raw[0][49]=219;
  const base=codec.decodeEndgameProfilePages(raw,candidate),state=endgameProfileState(base,candidate),button=state.buttonActions.buttons.find(row=>row.id===3);
  assert.match(button.current,/^raw-/);assert.equal(button.keyboard,undefined);
  assert.deepEqual(state.telemetry.buttonAssignments.find(row=>row.id===3).data,[word&255,word>>8,modifiers]);
  const changed=codec.changeEndgameProfile(base,candidate,{kind:'dpi',stage:1,value:600}),expected=structuredClone(raw);expected[0][4]=89;expected[0][5]=2;
  assert.deepEqual(changed,expected);assert.deepEqual(base.pages,raw);
  const replacement=codec.changeEndgameProfile(base,candidate,{kind:'button',button:3,action:7,usage:115,modifiers:255});
  expected[0][4]=raw[0][4];expected[0][5]=raw[0][5];expected[0][41]=7;expected[1][8]=115;expected[1][9]=7;expected[1][20]=255;
  assert.deepEqual(replacement,expected);
 }
});
for(const model of ENDGAME_PROFILE_CANDIDATES)test(`actual profile factory ${model.model} validates expanded binding, preserves unknown peers, and reads all pages before publishing`,async()=>{
 const device=new Device();device.productId=model.productId;const s=createEndgameProfileSession(device,{confirmRead:true,timeoutMs:200});let publications=0;s.addEventListener('statechange',()=>publications++);
 device.activePages[0][41]=7;device.activePages[1][8]=51;device.activePages[1][9]=7;device.activePages[1][20]=165;
 try{
  const state=await s.connect();assert.equal(matchEndgameProfileAdapter(device).adapterId,'endgame-profile-config');assert.equal(state.hardwareVerified,false);
  assert.equal(canApplyHardwareCommand(state,{kind:'keyboardBinding',button:4,binding:{usage:115,modifiers:255}}),true);
  const before=structuredClone(device.activePages),inactive=fingerprint(device.profiles[0]),start=device.sends.length;
  await assert.rejects(s.setKeyboardBinding(4,{usage:51,modifiers:0},consent),/keyboard/);assert.equal(device.sends.length,start);
  const updated=await s.setKeyboardBinding(4,{usage:115,modifiers:255},consent),transaction=device.sends.slice(start),firstSet=transaction.findIndex(frame=>frame[1]===52),lastSet=transaction.findLastIndex(frame=>frame[1]===52);
  assert.ok(transaction.slice(0,firstSet).filter(frame=>frame[1]===51).length>=12);assert.ok(transaction.slice(lastSet+1).filter(frame=>frame[1]===51).length>=12);
  assert.deepEqual(device.writePackets.map(frame=>frame[3]),[1,2,3,4,6,0]);assert.equal(publications,2);
  const expected=structuredClone(before);expected[0][42]=7;expected[1][10]=115;expected[1][11]=7;expected[1][21]=255;
  assert.deepEqual(device.activePages,expected);assert.equal(fingerprint(device.profiles[0]),inactive);assert.match(updated.buttonActions.buttons.find(row=>row.id===3).current,/^raw-/);
  assert.deepEqual(updated.buttonActions.buttons.find(row=>row.id===4).keyboard,{usage:115,modifiers:255});
  const writes=device.writes;await s.setKeyboardBinding(4,{usage:115,modifiers:255},consent);assert.equal(device.writes,writes);
 }finally{await s.disconnect();}
});
test('expanded-key readback mismatch stops success publication and invalidates session',async()=>{
 const device=new Device(),s=createEndgameProfileSession(device,{confirmRead:true,timeoutMs:200});let publications=0;s.addEventListener('statechange',()=>publications++);
 try{await s.connect();device.afterWrite=packet=>{if(packet[3]===0)device.activePages[1][11]=8;};await assert.rejects(s.setKeyboardBinding(4,{usage:115,modifiers:255},consent),/partially.*readback/);assert.equal(publications,1);assert.equal(device.writes,6);await assert.rejects(s.read());}finally{await s.disconnect();}
});
