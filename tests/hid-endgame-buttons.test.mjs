import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {EndgameButtonsDevice,endgameButtonsBody} from './helpers/endgame-buttons-device.mjs';
const root=fileURLToPath(new URL('..',import.meta.url)).replace(/\/$/,'');
const baseline=process.env.ENDGAME_BUTTONS_BASELINE==='1';
const vite=await createServer({root,configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},plugins:baseline?[{name:'endgame-before',async load(id){for(const name of ['endgame-codec.ts','endgame-session.ts'])if(id===`${root}/lib/protocols/${name}`)return readFile(`${root}/.mouselab-local/strengthen-goal-20261021/endgame-buttons-implementation/before/lib/protocols/${name}`,'utf8');}}]:[],server:{middlewareMode:true,hmr:false}});
after(()=>vite.close());
const codec=await vite.ssrLoadModule('/lib/protocols/endgame-codec.ts');
const {createEndgameSession}=await vite.ssrLoadModule('/lib/protocols/endgame-session.ts');
const {ENDGAME_CANDIDATES}=await vite.ssrLoadModule('/lib/protocols/endgame-candidates.ts');
const {canApplyHardwareCommand,canDispatchHardwareCommand,performHardwareCommand}=await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const make=(d,options={})=>createEndgameSession(d,{confirmRead:true,timeoutMs:60,...options});
const candidate=pid=>ENDGAME_CANDIDATES.find(row=>row.productId===pid);
function config(bytes,pid=0x1964){const payload=new Uint8Array(1040);payload[0]=1;payload.set(bytes,15);return codec.decodeEndgameConfig(payload,candidate(pid));}
const actions=[['left-click',1],['right-click',2],['middle-click',4],['forward',16],['back',8]];
const changed=(bytes,button,mask)=>{const out=bytes.slice();out[56+7*(button-1)]=mask;return out;};

test('own native masks, seven-byte records, labels and all1023 preservation bytes',()=>{
  assert.equal(typeof codec.encodeEndgameButtonAction,'function');
  assert.equal(Object.isFrozen(codec.ENDGAME_BUTTON_ACTIONS),true);assert.equal(Object.isFrozen(codec.ENDGAME_BUTTON_ACTIONS[0].label),true);assert.equal(Object.isFrozen(codec.ENDGAME_BUTTON_LABELS[0]),true);
  for(const pid of [0x1964,0x1980])for(let button=1;button<=5;button++)for(const [action,mask]of actions){
    const bytes=endgameButtonsBody();bytes[63]=1;const before=bytes.slice(),cfg=config(bytes,pid);
    const edited=codec.encodeEndgameButtonAction(cfg,candidate(pid),button,action);
    assert.deepEqual(edited.expected,changed(before,button,mask));assert.deepEqual(edited.frame.slice(15,1039),edited.expected);assert.equal(edited.frame[0],0x11);
    assert.deepEqual(cfg.bytes,before);assert.deepEqual(edited.expected.slice(90,111),before.slice(90,111));
    assert.equal(edited.expected[61+7*(button-1)],before[61+7*(button-1)]);
  }
});
for(const pid of [0x1964,0x1980])test(`PID${pid.toString(16)} actual session exposes physical Forward then Back and full verified transactions`,async()=>{
  const d=new EndgameButtonsDevice(pid),s=make(d);d.prefix=pid===0x1980;
  try{
    const state=await s.connect();assert.deepEqual(state.buttonActions.buttons.map(row=>row.label.en),['Left button','Right button','Middle button','Forward button','Back button']);
    assert.deepEqual(state.buttonActions.buttons.map(row=>row.current),actions.map(row=>row[0]));
    assert.equal(state.telemetry.buttonAssignments.length,8);assert.deepEqual(state.telemetry.buttonAssignments[5],{id:6,type:0x81,data:[1,0x34,0x12,0xcd,0xab,0x69]});
    const cmd={kind:'buttonAction',button:4,actionId:'back'};
    assert.equal(canApplyHardwareCommand(state,cmd),true);assert.equal(canDispatchHardwareCommand(state,s,cmd),true);
    const before=d.bytes.slice();const after=await performHardwareCommand(s,cmd);
    assert.equal(after.buttonActions.buttons[3].current,'back');assert.deepEqual(d.bytes,changed(before,4,8));
    assert.deepEqual(d.sends.map(row=>row.id),[0xa1,0xa1,0xa1,0xa1,0xa0,0xa1,0xa1]);assert.deepEqual(d.reads,[0xa0,0xa0,0xa0,0xa0,0xa1,0xa0,0xa0]);
    assert.deepEqual(d.writes[0].bytes.slice(15,1039),d.bytes);
    await s.setButtonAction(4,'back',{confirm:true});assert.equal(d.writes.length,1);
    await s.setButtonAction(5,'forward',{confirm:true});assert.equal(d.bytes[84],16);
    const snapshot=d.bytes.slice();await s.setSettingGroup('endgame-dpi-2-axes',{x:1600,y:3200},{confirm:true});
    assert.deepEqual(d.bytes.slice(55,111),snapshot.slice(55,111));
    const axes=d.bytes.slice(35,55);await s.setButtonAction(3,'right-click',{confirm:true});assert.deepEqual(d.bytes.slice(35,55),axes);
  }finally{await s.disconnect();}
});

test('unproved Endgame PIDs retain existing configuration controls but no button admission',async()=>{
  for(const pid of [0x1966,0x1978,0x1976]){
    const d=new EndgameButtonsDevice(pid),s=make(d);
    try{const state=await s.connect();assert.equal(state.buttonActions,undefined);const io=d.sends.length;
      await assert.rejects(s.setButtonAction(3,'left-click',{confirm:true}),/Unsupported/);assert.equal(d.sends.length,io);
      assert.throws(()=>codec.encodeEndgameButtonAction(config(d.bytes,pid),candidate(pid),3,'left-click'));
    }finally{await s.disconnect();}
  }
});

test('unknown type, masks or parameter words remain disabled and preserve raw records',async()=>{
  for(const [field,value]of [[0,1],[1,3],[1,0],[1,255],[2,1],[3,1],[4,1],[5,1]]){
    const d=new EndgameButtonsDevice();d.bytes[55+field]=value;const cfg=config(d.bytes);
    assert.equal(codec.decodeEndgameButtonRecords(cfg,candidate(d.productId))[0].action,undefined);
    assert.throws(()=>codec.encodeEndgameButtonAction(cfg,candidate(d.productId),1,'left-click'));
  }
  const d=new EndgameButtonsDevice();d.bytes[55]=9;const before=d.bytes.slice(),s=make(d);
  try{const state=await s.connect();assert.match(state.buttonActions.buttons[0].current,/^raw:/);assert.deepEqual(state.buttonActions.buttons[0].options,[]);assert.equal(state.featureIssues[0].feature,'buttons');
    const io=d.sends.length;await assert.rejects(s.setButtonAction(1,'left-click',{confirm:true}));assert.equal(d.sends.length,io);
    assert.equal(canApplyHardwareCommand(state,{kind:'buttonAction',button:1,actionId:'left-click'}),false);
    assert.deepEqual(state.buttonActions.buttons[1].options,['left-click','right-click']);
    await s.setButtonAction(2,'right-click',{confirm:true});assert.equal(d.writes.length,0);
    await s.setButtonAction(2,'left-click',{confirm:true});assert.deepEqual(d.bytes.slice(55,62),before.slice(55,62));
    await s.setButtonAction(3,'back',{confirm:true});assert.equal(d.bytes[70],8);
  }finally{await s.disconnect();}
});

test('last primary guard never relies on unknown or auxiliary/wheel records; known repair works',async()=>{
  const d=new EndgameButtonsDevice();for(let i=5;i<8;i++)d.bytes.set([0,1,0,0,0,0,0],55+7*i);
  const s=make(d);try{let state=await s.connect();assert.deepEqual(state.buttonActions.buttons[0].options,['left-click']);
    let io=d.sends.length;await assert.rejects(s.setButtonAction(1,'right-click',{confirm:true}),/primary/);assert.equal(d.sends.length,io);
    await s.setButtonAction(2,'left-click',{confirm:true});state=await s.setButtonAction(1,'right-click',{confirm:true});assert.equal(state.buttonActions.buttons[0].current,'right-click');
    io=d.sends.length;await assert.rejects(s.setButtonAction(2,'middle-click',{confirm:true}),/primary/);assert.equal(d.sends.length,io);
    await s.setButtonAction(2,'left-click',{confirm:true});assert.equal(d.writes.length,2);
  }finally{await s.disconnect();}
});

test('invalid input and consent getter failure reject asynchronously with zero new I/O',async()=>{
  const d=new EndgameButtonsDevice(),s=make(d);try{await s.connect();const io=d.sends.length;
    for(const button of [0,6,7,8,-1,1.5,NaN,Infinity,true,'1'])await assert.rejects(s.setButtonAction(button,'left-click',{confirm:true}));
    for(const action of ['1','Left click','macro','dpi-up','',1,true,null,{},new String('left-click')])await assert.rejects(s.setButtonAction(3,action,{confirm:true}));
    await assert.rejects(s.setButtonAction(3,'left-click'));await assert.rejects(s.setButtonAction(3,'left-click',{confirm:false}));
    const consent={get confirm(){throw new Error('consent getter');}};let promise;assert.doesNotThrow(()=>promise=s.setButtonAction(3,'left-click',consent));await assert.rejects(promise,/consent getter/);
    assert.equal(d.sends.length,io);
  }finally{await s.disconnect();}
});

test('request-time consent is read once, state/raw clones cannot rewrite the baseline',async()=>{
  const d=new EndgameButtonsDevice(),s=make(d);try{const state=await s.connect();state.buttonActions.actions[0].id='fake';state.buttonActions.buttons[2].current='fake';state.telemetry.buttonAssignments[0].data[0]=255;
    let reads=0;const consent={get confirm(){reads++;return true;}};const expected=changed(d.bytes,3,8),promise=s.setButtonAction(3,'back',consent);
    assert.equal(reads,1);await promise;assert.equal(reads,1);assert.deepEqual(d.bytes,expected);
  }finally{await s.disconnect();}
});

for(const offset of [38,61,90,110,1023])test(`full preflight stale byte${offset} prevents any button SET`,async()=>{
  const d=new EndgameButtonsDevice(),s=make(d);try{await s.connect();if(offset===38)d.bytes[offset]+=50;else d.bytes[offset]^=1;await assert.rejects(s.setButtonAction(3,'back',{confirm:true}),/changed/);assert.equal(d.writes.length,0);assert.equal(d.closes,1);}finally{await s.disconnect();}
});

test('queued edits cannot overwrite another accepted full configuration',async()=>{
  const d=new EndgameButtonsDevice(),s=make(d);try{await s.connect();const first=s.setButtonAction(3,'back',{confirm:true}),second=s.setButtonAction(4,'middle-click',{confirm:true});
    const pending=assert.rejects(second,/changed since this edit/);await first;await pending;assert.equal(d.writes.length,1);assert.equal(d.bytes[70],8);assert.equal(d.bytes[77],16);
  }finally{await s.disconnect();}
});

for(const corrupt of [false,true])test(`independent full readback detects ${corrupt?'unrelated-byte corruption':'ignored SET'} and becomes terminal`,async()=>{
  const d=new EndgameButtonsDevice(),s=make(d);try{await s.connect();const before=d.bytes.slice();d.onSend=id=>{if(id===0xa0){if(corrupt)d.bytes[1023]^=1;else d.bytes=before.slice();}};
    let states=0;s.addEventListener('statechange',()=>states++);await assert.rejects(s.setButtonAction(3,'back',{confirm:true}),/readback mismatch/);assert.equal(states,0);assert.equal(d.writes.length,1);
    const io=d.sends.length;await assert.rejects(s.setButtonAction(4,'back',{confirm:true}));assert.equal(d.sends.length,io);
  }finally{await s.disconnect();}
});

test('uncertain SET rejection is terminal and never retried',async()=>{
  const d=new EndgameButtonsDevice(),s=make(d);try{await s.connect();d.onSend=id=>{if(id===0xa0)throw new Error('uncertain SET');};await assert.rejects(s.setButtonAction(3,'back',{confirm:true}),/uncertain/);assert.equal(d.writes.length,1);
    await assert.rejects(s.read(),/uncertain/);assert.equal(d.writes.length,1);
  }finally{await s.disconnect();}
});

test('cancel during button preflight prevents SET and publication',async()=>{
  const d=new EndgameButtonsDevice(),s=make(d);try{await s.connect();let states=0;s.addEventListener('statechange',()=>states++);d.onRead=()=>s.cancel();await assert.rejects(s.setButtonAction(3,'back',{confirm:true}),/cancelled/);assert.equal(d.writes.length,0);assert.equal(states,0);}finally{await s.disconnect();}
});

test('final button publication cannot fulfill after synchronous close by observer',async()=>{
  const d=new EndgameButtonsDevice(),s=make(d);try{await s.connect();s.addEventListener('statechange',()=>{void d.close();});await assert.rejects(s.setButtonAction(3,'back',{confirm:true}),/Connect/);assert.equal(d.writes.length,1);}finally{await s.disconnect();}
});
