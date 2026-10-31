import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {EndgameButtonsDevice} from './helpers/endgame-buttons-device.mjs';

const root=fileURLToPath(new URL('..',import.meta.url)).replace(/\/$/,'');
const vite=await createServer({root,configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false}});
after(()=>vite.close());
const codec=await vite.ssrLoadModule('/lib/protocols/endgame-codec.ts');
const {createEndgameSession}=await vite.ssrLoadModule('/lib/protocols/endgame-session.ts');
const {ENDGAME_CANDIDATES}=await vite.ssrLoadModule('/lib/protocols/endgame-candidates.ts');
const candidate=pid=>ENDGAME_CANDIDATES.find(row=>row.productId===pid);
const parsed=(bytes,pid)=>{const payload=new Uint8Array(1040);payload[0]=1;payload.set(bytes,15);return codec.decodeEndgameConfig(payload,candidate(pid));};
const switched=(before,offset,value)=>{const expected=before.slice();expected[offset]=value;return expected;};
const peer=pid=>{const d=new EndgameButtonsDevice(pid);d.bytes[6]=0;d.bytes[10]=0;d.bytes[11]=0;d.bytes[61]=8;d.bytes[68]=9;d.bytes[114]=1;return d;};
const session=d=>createEndgameSession(d,{confirmRead:true,timeoutMs:60});
const group=(state,id)=>state.settingGroups?.find(row=>row.id===id);

test('OP1 and XM2 publish only native-backed sensor switches',async()=>{
  for(const pid of [0x1964,0x1980,0x1966,0x1978,0x1976]){
    const d=peer(pid),s=session(d);
    try{const state=await s.connect();
      for(const id of ['angleSnapping','motionJitterFilter','rippleControl']){
        const present=pid===0x1964 || (pid===0x1980 && id!=='rippleControl');
        assert.equal(Boolean(group(state,id)),present,`${pid.toString(16)} ${id}`);
        if(present){assert.equal(group(state,id).section,'performance');assert.deepEqual(group(state,id).fields.map(field=>[field.key,field.kind,field.current]),[['enabled','boolean',0]]);}
      }
    }finally{await s.disconnect();}
  }
});

test('all 256 observed body6 bytes follow the original host-specific preservation rule',()=>{
  for(const pid of [0x1964,0x1980])for(let raw=0;raw<256;raw++){
    const d=peer(pid);d.bytes[6]=raw;const config=parsed(d.bytes,pid),known=pid===0x1980 || [0,1,16,17].includes(raw);
    assert.equal(codec.decodeEndgameSensorSwitches(config,candidate(pid)).motionJitterFilter!==undefined,known);
    for(const enabled of [false,true]){
      if(!known){assert.throws(()=>codec.encodeEndgameSensorSwitch(config,candidate(pid),'motionJitterFilter',enabled));continue;}
      const before=config.bytes.slice(),result=codec.encodeEndgameSensorSwitch(config,candidate(pid),'motionJitterFilter',enabled);
      assert.deepEqual(result.expected,switched(before,6,(raw&0xef)|(enabled?0x10:0)));
      assert.deepEqual(result.frame.slice(15,1039),result.expected);
      assert.deepEqual(config.bytes,before);
    }
  }
});

test('angle and OP1 ripple require canonical booleans independently',()=>{
  for(const pid of [0x1964,0x1980])for(const offset of [10,11])for(let raw=0;raw<256;raw++){
    const d=peer(pid);d.bytes[offset]=raw;const config=parsed(d.bytes,pid),kind=offset===10?'angleSnapping':'rippleControl',known=(offset===10 || pid===0x1964) && raw<=1;
    assert.equal(codec.decodeEndgameSensorSwitches(config,candidate(pid))[kind]!==undefined,known);
    if(known)for(const enabled of [false,true])assert.deepEqual(codec.encodeEndgameSensorSwitch(config,candidate(pid),kind,enabled).expected,switched(config.bytes,offset,Number(enabled)));
    else assert.throws(()=>codec.encodeEndgameSensorSwitch(config,candidate(pid),kind,true));
  }
});

test('real session writes one sensor field at a time and coexists with Slamclick',async()=>{
  for(const pid of [0x1964,0x1980]){
    const d=peer(pid);d.bytes[6]=1;d.bytes[10]=0;d.bytes[11]=0;const s=session(d);
    try{await s.connect();
      let before=d.bytes.slice();await s.setSettingGroup('angleSnapping',{enabled:1},{confirm:true});assert.deepEqual(d.bytes,switched(before,10,1));
      before=d.bytes.slice();await s.setSettingGroup('motionJitterFilter',{enabled:1},{confirm:true});assert.deepEqual(d.bytes,switched(before,6,17));
      before=d.bytes.slice();await s.setSettingGroup('endgame-slamclick',{enabled:0},{confirm:true});assert.deepEqual(d.bytes,switched(before,6,16));
      if(pid===0x1964){before=d.bytes.slice();await s.setSettingGroup('rippleControl',{enabled:1},{confirm:true});assert.deepEqual(d.bytes,switched(before,11,1));}
      else {const io=d.sends.length;await assert.rejects(s.setSettingGroup('rippleControl',{enabled:1},{confirm:true}));assert.equal(d.sends.length,io);}
      const writes=d.writes.length;await s.setSettingGroup('motionJitterFilter',{enabled:1},{confirm:true});assert.equal(d.writes.length,writes);
    }finally{await s.disconnect();}
  }
});

test('XM2 arbitrary flags and unknown ack/Glass preserve unrelated bytes',async()=>{
  const d=peer(0x1980);d.bytes[6]=0xee;d.bytes[114]=0;d.bytes[111]=1;const s=session(d);
  try{const state=await s.connect();assert.ok(group(state,'motionJitterFilter'));
    let before=d.bytes.slice();await s.setSettingGroup('motionJitterFilter',{enabled:1},{confirm:true});assert.deepEqual(d.bytes,switched(before,6,0xfe));
    before=d.bytes.slice();await s.setSettingGroup('endgame-slamclick',{enabled:1},{confirm:true});assert.deepEqual(d.bytes,switched(before,6,0xff));
    before=d.bytes.slice();await s.setSettingGroup('motionJitterFilter',{enabled:0},{confirm:true});assert.deepEqual(d.bytes,switched(before,6,0xef));
    assert.equal(d.bytes[114],0);assert.equal(d.bytes[111],1);
  }finally{await s.disconnect();}
});

test('unknown current and invalid values reject before any new I/O',async()=>{
  const d=peer(0x1964);d.bytes[6]=0x80;d.bytes[10]=2;d.bytes[11]=255;const s=session(d);
  try{const state=await s.connect();for(const id of ['angleSnapping','motionJitterFilter','rippleControl'])assert.equal(group(state,id),undefined);
    const io=d.sends.length;
    for(const id of ['angleSnapping','motionJitterFilter','rippleControl'])await assert.rejects(s.setSettingGroup(id,{enabled:1},{confirm:true}));
    for(const value of [-1,2,0.5,true,'1',null,NaN])await assert.rejects(s.setSettingGroup('angleSnapping',{enabled:value},{confirm:true}));
    assert.equal(d.sends.length,io);
  }finally{await s.disconnect();}
  const normal=peer(0x1964),live=session(normal);
  try{await live.connect();const io=normal.sends.length;
    for(const value of [-1,2,0.5,true,'1',null,NaN])await assert.rejects(live.setSettingGroup('angleSnapping',{enabled:value},{confirm:true}));
    for(const values of [null,[],{},Object.create({enabled:1}),{enabled:1,other:0},{mode:1}])await assert.rejects(live.setSettingGroup('angleSnapping',values,{confirm:true}));
    await assert.rejects(live.setSettingGroup('angleSnapping',{enabled:1}));
    assert.equal(normal.sends.length,io);
  }finally{await live.disconnect();}
});
