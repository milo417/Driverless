import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {KeychronButtonsDevice as Device,keychronButtonFrame as frame,keychronButtonIndices as indices} from './helpers/keychron-buttons-device.mjs';
const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,envDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});
after(()=>vite.close());
const codec=await vite.ssrLoadModule('/lib/protocols/keychron-codec.ts');
const {createKeychronSession}=await vite.ssrLoadModule('/lib/protocols/keychron-session.ts');
const {canApplyHardwareCommand,performHardwareCommand}=await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
// Finite original enum44210/basic61507/caller intersection, independent of production constants.
const APPROVED=[4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,51,52,53,54,55,56,57,58,59,60,61,62,63,64,65,66,67,68,69,70,71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86,87,88,89,90,91,92,93,94,95,96,97,98,99,104,105,106,107,108,109,110,111,112,113,114,115];
const yes={confirm:true},binding=usage=>({usage,modifiers:0});
const make=d=>createKeychronSession(d,{confirmRead:true,timeoutMs:40});
const snapshot=d=>({...codec.decodeKeychronStatus(new DataView(d.status.buffer)),buttons:indices.map(index=>({index,raw:d.buttons.get(index).slice()}))});
test('107 own single keys encode literal63 bytes; selected header and all peers stay unchanged',()=>{
  assert.equal(APPROVED.length,107);assert.deepEqual(codec.KEYCHRON_M6_KEYBOARD_USAGES.map(row=>row.usage),APPROVED);
  const d=new Device();d.buttons.get(3)[2]=0x5a;d.buttons.set(9,frame(0x62,9,0,2,5,4,5));const before=snapshot(d),saved=structuredClone(before);
  for(const usage of APPROVED){const {packet,expected}=codec.encodeKeychronKeyboardWrite(before,4,binding(usage));
    assert.deepEqual(packet,frame(0x52,3,0,2,0,usage));assert.equal(expected.buttons.find(row=>row.index===3).raw[2],0x5a);
    assert.deepEqual(codec.keychronButtonKeyboard(expected.buttons.find(row=>row.index===3)),binding(usage));
    for(const row of expected.buttons)if(row.index!==3)assert.deepEqual(row.raw,d.buttons.get(row.index));
    assert.deepEqual(expected.raw,d.status);assert.deepEqual(before,saved);
  }
});
test('all excluded byte usages and noncanonical keyboard shapes stay opaque',()=>{
  for(let usage=0;usage<256;usage++)if(!APPROVED.includes(usage)){
    const r={index:3,raw:frame(0x62,3,0,2,0,usage)};assert.equal(codec.keychronButtonKeyboard(r),undefined);assert.equal(codec.keychronButtonAction(r),'opaque:3');
  }
  for(const [offset,value]of [[3,3],[4,1],[4,15],[4,16],[4,255],[5,0],[6,4],[6,5],[7,1],[62,1]]){
    const raw=frame(0x62,3,0,2,0,4);raw[offset]=value;assert.equal(codec.keychronButtonKeyboard({index:3,raw}),undefined);
  }
  assert.equal(codec.keychronButtonKeyboard({index:3,raw:frame(0x62,3,0,2,0,0,4)}),undefined);
});
for(const pid of [0xd060,0xd029])test(`own ${pid.toString(16)} session single-key path reads full11 peers before/after and supports no-op/basic transition`,async()=>{
  const d=new Device();d.productId=pid;d.buttons.get(3)[2]=0xa7;d.buttons.set(9,frame(0x62,9,0,2,0x10,4,5));const s=make(d);
  try{let state=await s.connect();assert.equal(state.buttonActions.keyboard.modifierMask,0);assert.equal(state.buttonActions.keyboard.usages.length,107);
    assert.equal(state.buttonActions.buttons.find(row=>row.id===10).options.includes('keyboard.key'),false);
    assert.equal(state.buttonActions.buttons.find(row=>row.id===1).options.includes('keyboard.key'),false);
    const command={kind:'keyboardBinding',button:4,binding:binding(115)};assert.equal(canApplyHardwareCommand(state,command),true);
    assert.equal(canApplyHardwareCommand(state,{...command,binding:{usage:115,modifiers:1}}),false);
    const start=d.sent.length,before=d.status.slice(),peer=d.buttons.get(9).slice();state=await performHardwareCommand(s,command);
    assert.deepEqual(d.writes()[0],{id:0xb3,q:frame(0x52,3,0,2,0,115)});assert.deepEqual(d.status,before);assert.deepEqual(d.buttons.get(9),peer);
    assert.deepEqual(state.buttonActions.buttons.find(row=>row.id===4).keyboard,binding(115));assert.equal(state.buttonActions.buttons.find(row=>row.id===4).current,'keyboard.key');
    const rows=d.sent.slice(start),at=rows.findIndex(({q})=>q[0]===0x52);assert.equal(rows.slice(0,at).filter(({q})=>q[0]===0x62).length,22);assert.equal(rows.slice(at+1).filter(({q})=>q[0]===0x62).length,22);
    await s.setKeyboardBinding(4,binding(115),yes);assert.equal(d.writes().length,1);await s.setButtonAction(4,'mouse.back',yes);assert.deepEqual(d.buttons.get(3),frame(0x62,3,0xa7,1,8,0,0));
    state.buttonActions.keyboard.usages[0].usage=200;assert.equal((await s.read()).buttonActions.keyboard.usages[0].usage,4);
  }finally{await s.disconnect();}
});
test('invalid inputs, consent and unqualified current assignment reject before I/O',async()=>{
  const d=new Device();d.buttons.set(9,frame(0x62,9,0,2,0,4,5));const s=make(d);
  try{await s.connect();const start=d.sent.length;
    for(const b of [0,6,15.5,'4',true,NaN])await assert.rejects(s.setKeyboardBinding(b,binding(4),yes));
    for(const b of [null,[],{},binding(50),binding(100),binding(224),{usage:4,modifiers:1},{usage:4,modifiers:16},{usage:4,modifiers:'0'},{usage:'4',modifiers:0},{usage:4,modifiers:0,extra:1}])await assert.rejects(s.setKeyboardBinding(4,b,yes));
    await assert.rejects(s.setKeyboardBinding(4,binding(4)));await assert.rejects(s.setButtonAction(4,'keyboard.key',yes));await assert.rejects(s.setKeyboardBinding(10,binding(4),yes));assert.equal(d.sent.length,start);
  }finally{await s.disconnect();}
});
test('binding and consent accessors captured once before queue; queued second edit cannot change baseline',async()=>{
  const d=new Device(),s=make(d);try{await s.connect();let usage=4,ur=0,mr=0,cr=0;
    const p=s.setKeyboardBinding(4,{get usage(){ur++;return usage;},get modifiers(){mr++;return 0;}},{get confirm(){cr++;return true;}});usage=5;
    const q=s.setKeyboardBinding(5,binding(6),yes);const rejected=assert.rejects(q,/changed/);await p;await rejected;
    assert.deepEqual([ur,mr,cr],[1,1,1]);assert.deepEqual(d.writes().map(row=>row.q),[frame(0x52,3,0,2,0,4)]);
  }finally{await s.disconnect();}
});
test('last-left guard and no-left recovery withhold parameterized keyboard edits',async()=>{
  const d=new Device(),s=make(d);try{await s.connect();const start=d.sent.length;await assert.rejects(s.setKeyboardBinding(1,binding(4),yes),/left-click/);assert.equal(d.sent.length,start);
    await s.setButtonAction(4,'mouse.left',yes);await s.setKeyboardBinding(1,binding(4),yes);await assert.rejects(s.setKeyboardBinding(4,binding(5),yes),/left-click/);
    d.buttons.set(3,frame(0x62,3,0,1,2,0,0));const state=await s.read();const row=state.buttonActions.buttons.find(row=>row.id===1);assert.deepEqual(row.keyboard,binding(4));assert.equal(row.options.includes('keyboard.key'),false);
    assert.equal(canApplyHardwareCommand(state,{kind:'keyboardBinding',button:1,binding:binding(5)}),false);
    await assert.rejects(s.setKeyboardBinding(1,binding(5),yes),/left-click/);await s.setButtonAction(4,'mouse.left',yes);
  }finally{await s.disconnect();}
});
for(const fault of ['ignored','peer','status','post-missing','bad-ack','cancel'])test(`${fault} keyboard transaction never publishes optimistic success or repeats SET`,async()=>{
  const d=new Device(),s=make(d);let states=0;s.addEventListener('statechange',()=>states++);
  try{await s.connect();d.ignore=fault==='ignored';let sent=false;
    d.onSend=(_id,q)=>{if(sent&&fault==='post-missing'&&q[0]===0x62)return false;};
    d.onReply=(r,q)=>{if(q[0]===0x52){sent=true;if(fault==='peer')d.buttons.get(9)[42]=7;if(fault==='status')d.status[17]^=1;if(fault==='bad-ack')r[1]=1;if(fault==='cancel'){s.cancel();return false;}}};
    await assert.rejects(s.setKeyboardBinding(4,binding(4),yes));assert.equal(states,1);assert.equal(d.writes().length,1);const count=d.sent.length;await assert.rejects(s.setKeyboardBinding(5,binding(5),yes));assert.equal(d.sent.length,count);
  }finally{await s.disconnect();}
});
