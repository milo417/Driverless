import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {EndgameButtonsDevice,endgameButtonsBody} from './helpers/endgame-buttons-device.mjs';

const root=fileURLToPath(new URL('..',import.meta.url)).replace(/\/$/,'');
const vite=await createServer({root,configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false}});
after(()=>vite.close());
const codec=await vite.ssrLoadModule('/lib/protocols/endgame-codec.ts');
const {createEndgameSession}=await vite.ssrLoadModule('/lib/protocols/endgame-session.ts');
const {ENDGAME_CANDIDATES}=await vite.ssrLoadModule('/lib/protocols/endgame-candidates.ts');
const {canApplyHardwareCommand,canDispatchHardwareCommand,performHardwareCommand}=await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const candidate=pid=>ENDGAME_CANDIDATES.find(row=>row.productId===pid);
const make=d=>createEndgameSession(d,{confirmRead:true,timeoutMs:60});
const fixture=(body,pid)=>{const payload=new Uint8Array(1040);payload[0]=1;payload.set(body,15);return codec.decodeEndgameConfig(payload,candidate(pid));};
const binding=(usage=0x28,modifiers=3)=>({usage,modifiers});
const changed=(body,button,bytes)=>{const expected=body.slice();expected.set(bytes,55+7*(button-1));return expected;};
// Independently decoded from both original converter switch tables and direct
// arithmetic ranges; see the static endgame-keyboard-keymap release.
const APPROVED=[
  0x04,0x05,0x06,0x07,0x08,0x09,0x0a,0x0b,0x0c,0x0d,0x0e,0x0f,0x10,0x11,0x12,0x13,
  0x14,0x15,0x16,0x17,0x18,0x19,0x1a,0x1b,0x1c,0x1d,0x1e,0x1f,0x20,0x21,0x22,0x23,
  0x24,0x25,0x26,0x27,0x28,0x29,0x2a,0x2b,0x2c,0x2d,0x2e,0x2f,0x30,0x31,0x33,0x34,
  0x35,0x36,0x37,0x38,0x39,0x3a,0x3b,0x3c,0x3d,0x3e,0x3f,0x40,0x41,0x42,0x43,0x44,
  0x45,0x46,0x47,0x48,0x49,0x4a,0x4b,0x4c,0x4d,0x4e,0x4f,0x50,0x51,0x52,0x53,0x54,
  0x55,0x56,0x57,0x59,0x5a,0x5b,0x5c,0x5d,0x5e,0x5f,0x60,0x61,0x62,0x63,
];

test('exact source-derived 94-key/16-modifier codec matrix on both admitted PIDs',()=>{
  assert.deepEqual(codec.ENDGAME_KEYBOARD_USAGES.map(key=>key.usage).sort((a,b)=>a-b),APPROVED);
  assert.equal(new Set(APPROVED).size,94);
  const cases=[0x1964,0x1980];
  for(const pid of cases){
    const body=endgameButtonsBody(),config=fixture(body,pid);
    for(const usage of APPROVED)for(let modifiers=0;modifiers<=15;modifiers++){
      const encoded=codec.encodeEndgameKeyboardBinding(config,candidate(pid),3,{usage,modifiers});
      const expected=changed(body,3,[2,modifiers,usage&255,usage>>8,0,0]);
      assert.deepEqual(encoded.expected,expected);
      assert.deepEqual(encoded.frame.slice(15,1039),expected);
      assert.equal(encoded.frame[0],0x11);
      const row=codec.decodeEndgameButtonRecords(fixture(expected,pid),candidate(pid))[2];
      assert.equal(row.action,codec.ENDGAME_KEYBOARD_ACTION_ID);
      assert.deepEqual(row.keyboard,{usage,modifiers});
      assert.equal(row.bytes[6],body[55+7*2+6]);
    }
    assert.deepEqual(config.bytes,body);
  }
});

test('pure keyboard encoder reads binding accessors once',()=>{
  const body=endgameButtonsBody(),config=fixture(body,0x1964);
  let usageReads=0,modifierReads=0;
  const supplied={get usage(){usageReads++;return 0x2b;},get modifiers(){modifierReads++;return 5;}};
  const encoded=codec.encodeEndgameKeyboardBinding(config,candidate(0x1964),3,supplied);
  assert.equal(usageReads,1);assert.equal(modifierReads,1);
  assert.deepEqual(encoded.expected,changed(body,3,[2,5,0x2b,0,0,0]));
});

for(const pid of [0x1964,0x1980])test(`PID ${pid.toString(16)} session uses typed keyboard route and preserves complete config`,async()=>{
  const d=new EndgameButtonsDevice(pid);d.prefix=pid===0x1980;const s=make(d);
  try{
    let state=await s.connect();
    assert.equal(state.buttonActions.keyboard.actionId,codec.ENDGAME_KEYBOARD_ACTION_ID);
    assert.equal(state.buttonActions.keyboard.usages.length,94);
    assert.deepEqual(state.buttonActions.keyboard.modifierLabels[1],{zh:'Ctrl',en:'Ctrl'});
    assert.equal(state.buttonActions.buttons[0].options.includes(codec.ENDGAME_KEYBOARD_ACTION_ID),false);
    assert.equal(state.buttonActions.buttons[2].options.includes(codec.ENDGAME_KEYBOARD_ACTION_ID),true);
    const cmd={kind:'keyboardBinding',button:3,binding:binding(0x50,15)};
    assert.equal(canApplyHardwareCommand(state,cmd),true);
    assert.equal(canDispatchHardwareCommand(state,s,cmd),true);
    const before=d.bytes.slice();state=await performHardwareCommand(s,cmd);
    assert.deepEqual(d.bytes,changed(before,3,[2,15,0x50,0,0,0]));
    assert.equal(state.buttonActions.buttons[2].current,codec.ENDGAME_KEYBOARD_ACTION_ID);
    assert.deepEqual(state.buttonActions.buttons[2].keyboard,binding(0x50,15));
    assert.equal(state.featureIssues,undefined);
    assert.deepEqual(d.writes[0].bytes.slice(15,1039),d.bytes);
    const one=d.writes.length;await s.setKeyboardBinding(3,binding(0x50,15),{confirm:true});assert.equal(d.writes.length,one);
    const after=d.bytes.slice();state=await s.setKeyboardBinding(3,binding(0x28,3),{confirm:true});
    assert.deepEqual(d.bytes,changed(after,3,[2,3,0x28,0,0,0]));
    const keyboardBody=d.bytes.slice();state=await s.setButtonAction(3,'middle-click',{confirm:true});
    assert.deepEqual(d.bytes,changed(keyboardBody,3,[0,4,0,0,0,0]));
    assert.equal(state.buttonActions.buttons[2].current,'middle-click');
    assert.equal(state.buttonActions.buttons[2].keyboard,undefined);
  }finally{await s.disconnect();}
});

test('unknown keyboard records and unadmitted PIDs stay opaque and never write',async()=>{
  for(const [field,value] of [[1,16],[2,0],[2,0x32],[3,1],[4,1],[5,1]]){
    const d=new EndgameButtonsDevice();d.bytes.set([2,0,0x28,0,0,0],69);d.bytes[69+field]=value;
    const s=make(d);try{const state=await s.connect();const row=state.buttonActions.buttons[2];
      assert.match(row.current,/^raw:/);assert.deepEqual(row.options,[]);assert.equal(row.keyboard,undefined);
      const sends=d.sends.length;await assert.rejects(s.setKeyboardBinding(3,binding(),{confirm:true}));
      await assert.rejects(s.setButtonAction(3,'left-click',{confirm:true}));assert.equal(d.sends.length,sends);
    }finally{await s.disconnect();}
  }
  for(const pid of [0x1966,0x1978,0x1976]){
    const d=new EndgameButtonsDevice(pid),s=make(d);try{const state=await s.connect();assert.equal(state.buttonActions,undefined);
      const sends=d.sends.length;await assert.rejects(s.setKeyboardBinding(3,binding(),{confirm:true}));assert.equal(d.sends.length,sends);
    }finally{await s.disconnect();}
  }
});

test('last known Left guard spans basic and keyboard modes; exact noop and Left repair remain possible',async()=>{
  const d=new EndgameButtonsDevice();d.bytes.set([0,2,0,0,0,0],55);d.bytes.set([2,0,0x28,0,0,0],69);
  const s=make(d);try{let state=await s.connect();const row=state.buttonActions.buttons[2];
    assert.equal(row.current,codec.ENDGAME_KEYBOARD_ACTION_ID);
    assert.deepEqual(row.options,['left-click']);
    assert.equal(canApplyHardwareCommand(state,{kind:'keyboardBinding',button:3,binding:binding()}),false);
    const writes=d.writes.length;await s.setKeyboardBinding(3,binding(0x28,0),{confirm:true});assert.equal(d.writes.length,writes);
    await assert.rejects(s.setKeyboardBinding(3,binding(0x29,0),{confirm:true}),/primary/);
    assert.equal(d.writes.length,writes);
    state=await s.setButtonAction(3,'left-click',{confirm:true});assert.equal(state.buttonActions.buttons[2].current,'left-click');
    assert.equal(d.writes.length,writes+1);
    const noLeft=d.bytes.slice();await assert.rejects(s.setKeyboardBinding(3,binding(),{confirm:true}),/primary/);assert.deepEqual(d.bytes,noLeft);
    state=await s.setButtonAction(1,'left-click',{confirm:true});
    state=await s.setKeyboardBinding(3,binding(),{confirm:true});assert.equal(state.buttonActions.buttons[2].current,codec.ENDGAME_KEYBOARD_ACTION_ID);
  }finally{await s.disconnect();}
});

test('invalid input, accessor capture and consent reject before I/O',async()=>{
  const d=new EndgameButtonsDevice(),s=make(d);try{await s.connect();const sends=d.sends.length;
    for(const button of [0,6,1.5,NaN,'3',true])await assert.rejects(s.setKeyboardBinding(button,binding(),{confirm:true}));
    for(const invalid of [{usage:0x32,modifiers:0},{usage:0xe0,modifiers:0},{usage:0,modifiers:0},{usage:0x28,modifiers:16},{usage:0x28,modifiers:-1},{usage:0x28,modifiers:1.5},{usage:'0x28',modifiers:0},{usage:0x28,modifiers:0,extra:1},null])
      await assert.rejects(s.setKeyboardBinding(3,invalid,{confirm:true}));
    await assert.rejects(s.setKeyboardBinding(3,binding()));await assert.rejects(s.setKeyboardBinding(3,binding(),{confirm:false}));
    assert.equal(d.sends.length,sends);
    let confirmations=0;const consent={get confirm(){confirmations++;return true;}};
    let usage=0x28,modifiers=3,usageReads=0,modifierReads=0;
    const input={get usage(){usageReads++;return usage;},get modifiers(){modifierReads++;return modifiers;}};
    const pending=s.setKeyboardBinding(3,input,consent);usage=0x29;modifiers=15;
    assert.equal(confirmations,1);assert.equal(usageReads,1);assert.equal(modifierReads,1);
    const state=await pending;assert.deepEqual(state.buttonActions.buttons[2].keyboard,binding(0x28,3));
    assert.deepEqual(d.bytes.slice(69,75),Uint8Array.from([2,3,0x28,0,0,0]));
    assert.equal(d.sends.length>sends,true);
  }finally{await s.disconnect();}
});

test('keyboard preflight, queue, cancellation and full readback failure obey existing terminal policy',async()=>{
  const stale=new EndgameButtonsDevice(),ss=make(stale);try{await ss.connect();stale.bytes[1023]^=1;
    await assert.rejects(ss.setKeyboardBinding(3,binding(),{confirm:true}),/changed/);assert.equal(stale.writes.length,0);
  }finally{await ss.disconnect();}
  const queued=new EndgameButtonsDevice(),sq=make(queued);try{await sq.connect();
    const first=sq.setKeyboardBinding(3,binding(0x28,1),{confirm:true});
    const second=sq.setKeyboardBinding(4,binding(0x29,2),{confirm:true});
    const rejected=assert.rejects(second,/changed since this edit/);await first;await rejected;assert.equal(queued.writes.length,1);
  }finally{await sq.disconnect();}
  const cancelled=new EndgameButtonsDevice(),sc=make(cancelled);try{await sc.connect();cancelled.onRead=()=>sc.cancel();
    await assert.rejects(sc.setKeyboardBinding(3,binding(),{confirm:true}),/cancelled/);assert.equal(cancelled.writes.length,0);
  }finally{await sc.disconnect();}
  const corrupt=new EndgameButtonsDevice(),sr=make(corrupt);try{await sr.connect();corrupt.onSend=id=>{if(id===0xa0)corrupt.bytes[1023]^=1;};
    await assert.rejects(sr.setKeyboardBinding(3,binding(),{confirm:true}),/readback mismatch/);assert.equal(corrupt.writes.length,1);
    const sends=corrupt.sends.length;await assert.rejects(sr.setKeyboardBinding(4,binding(),{confirm:true}));assert.equal(corrupt.sends.length,sends);
  }finally{await sr.disconnect();}
});
