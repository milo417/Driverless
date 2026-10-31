import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,envDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});
after(()=>vite.close());
const api=await vite.ssrLoadModule('/lib/protocols/keychron-session.ts');
const codec=await vite.ssrLoadModule('/lib/protocols/keychron-codec.ts');
// Independent source-derived synthetic transport; no hardware capture or production codec imports.
const indices=[0,2,1,4,3,9,8,10,11,14,13];
const frame=(...prefix)=>{const b=new Uint8Array(63);b.set(prefix);return b;};
const report=(reportId,reportCount)=>({reportId,items:[{reportSize:8,reportCount}]});
class Device extends EventTarget {
  vendorId=0x3434;productId=0xd060;opened=false;closes=0;sent=[];ignore=false;
  collections=[{usagePage:0xffc1,usage:1,children:[],featureReports:[],inputReports:[report(0xb4,63),report(0xb6,20)],outputReports:[report(0xb3,63),report(0xb5,20)]}];
  status=(()=>{const b=frame(6,0,0x10);b[3]=0x10;b[16]=5;b[42]=50;b[15]=0x55;b[18]=10;b[19]=75;b.set([0,1,2],43);b[49]=3;b[52]=1;[400,800,1600,3200,5000].forEach((v,i)=>new DataView(b.buffer).setUint16(5+2*i,v,true));return b;})();
  buttons=new Map(indices.map(index=>[index,frame(0x62,index)]));
  receiver=Uint8Array.of(3,1,0x34,0x34,0x60,0xd0,1,...Array(13).fill(0));
  async open(){this.opened=true;}
  async close(){this.closes++;this.opened=false;}
  emit(id,bytes){const storage=new Uint8Array(bytes.length+8);storage.set(bytes,4);this.dispatchEvent(Object.assign(new Event('inputreport'),{device:this,reportId:id,data:new DataView(storage.buffer,4,bytes.length)}));}
  async sendReport(id,data){
    const q=Uint8Array.from(data);this.sent.push({id,q});if(await this.onSend?.(id,q)===false)return;
    let reply;
    if(id===0xb3&&q[0]===6)reply=this.status.slice();
    else if(id===0xb3&&q[0]===0x62)reply=this.buttons.get(q[1]).slice();
    else if(id===0xb3&&q[0]===0x52){if(!this.ignore){const r=q.slice();r[0]=0x62;this.buttons.set(q[1],r);}reply=frame(0xe4,0,0x52);}
    else if(id===0xb5&&q[0]===2){reply=new Uint8Array(20);reply.set([2,5,0,0x34,0x34,0x60,0xd0]);reply[9]=q[1];}
    else if(id===0xb5&&q[0]===3)reply=this.receiver.slice();
    else if(id===0xb5&&q[0]===10){reply=new Uint8Array(20);reply.set([10,2,this.status[18]]);}
    else if(id===0xb5&&q[0]===0x40){for(let i=2;i<=4;i++)this.status[i]=(this.status[i]&0xf0)|q[i-1];this.status.set(q.slice(4,14),5);reply=new Uint8Array(20);reply[0]=0x40;}
    else throw new Error('Unexpected fixture request.');
    if(await this.onReply?.(reply,q)===false)return;this.emit(id===0xb3?0xb4:0xb6,reply);
  }
  writes(){return this.sent.filter(({q})=>q[0]===0x52);}
}
const yes={confirm:true};
const session=d=>api.createKeychronSession(d,{confirmRead:true,timeoutMs:25});
test('button codec requires exact M6 indices and echoes; preserves raw unknown records',()=>{
  const memory=new Uint8Array(75);memory.set(frame(0x62,9,0x5a,4,7,8,9),5);
  const r=codec.decodeKeychronButton(new DataView(memory.buffer,5,63),9);assert.equal(r.raw[2],0x5a);assert.equal(codec.keychronButtonAction(r),'opaque:9');r.raw[4]=99;assert.equal(memory[9],7);
  const status={...codec.decodeKeychronStatus(new DataView(new Device().status.buffer)),buttons:indices.map(index=>({index,raw:frame(0x62,index)}))}; status.buttons.find(row=>row.index===9).raw[2]=0x5a;
  const edit=codec.encodeKeychronButtonWrite(status,10,'mouse.right'); assert.equal(edit.expected.buttons.find(row=>row.index===9).raw[2],0x5a); assert.equal(edit.packet[2],0);
  assert.deepEqual(codec.encodeKeychronButtonRead(14),frame(0x62,14));
  for(const index of [-1,5,6,7,12,15,0.5])assert.throws(()=>codec.encodeKeychronButtonRead(index));
  for(const bytes of [frame(0x62,8),frame(0x61,9),new Uint8Array(62)])assert.throws(()=>codec.decodeKeychronButton(new DataView(bytes.buffer),9));
});
for(const pid of [0xd060,0xd029])test(`exact ${pid.toString(16)} reads all11 source indices twice and publishes device-default observations`,async()=>{
  const d=new Device();d.productId=pid;d.buttons.set(9,frame(0x62,9,0,4,0xbe,0xef));const s=session(d);
  try{const state=await s.connect();assert.deepEqual(d.sent.filter(({q})=>q[0]===0x62).map(({q})=>q[1]),[...indices,...indices]);assert.equal(state.buttonActions.buttons.length,11);assert.equal(state.buttonActions.buttons.find(row=>row.id===10).current,'opaque:9');assert.equal(state.buttonActions.buttons.find(row=>row.id===1).current,'device.default');assert.equal(state.macros,undefined);assert.equal(d.writes().length,0);assert.equal(state.hardwareVerified,false);
    if(pid===0xd029){const rows=d.sent.filter(({q})=>[3,6].includes(q[0]));assert.deepEqual(rows.map(({q})=>q[0]),[3,6,3,3,6,3]);}
  }finally{await s.disconnect();}
});
for(const [action,type,bytes] of [['mouse.right',1,[2,0,0]],['mouse.back',1,[8,0,0]],['scroll.down',1,[0,254,0]],['dpi.cycle',5,[1]],['dpi.next',5,[2]],['dpi.previous',5,[3]],['disabled',9,[]],['device.default',0,[]]])test(`targeted ${action} uses literal63-byte vector and preserves peers/status`,async()=>{
  const d=new Device();d.buttons.set(9,frame(0x62,9,0x7a,4,17,23,39));d.buttons.set(3,frame(0x62,3,0,1,4,0,0));const s=session(d);
  try{await s.connect();const before=d.status.slice(),peer=d.buttons.get(9).slice(),start=d.sent.length;const state=await s.setButtonAction(4,action,yes);
    assert.equal(state.buttonActions.buttons.find(row=>row.id===4).current,action);assert.deepEqual(d.writes()[0],{id:0xb3,q:frame(0x52,3,0,type,...bytes)});assert.deepEqual(d.status,before);assert.deepEqual(d.buttons.get(9),peer);
    const rows=d.sent.slice(start),at=rows.findIndex(({q})=>q[0]===0x52);assert.equal(rows.slice(0,at).filter(({q})=>q[0]===0x62).length,22);assert.equal(rows.slice(at+1).filter(({q})=>q[0]===0x62).length,22);
  }finally{await s.disconnect();}
});
test('default left and explicit left guards prevent loss of the last usable left click',async()=>{
  const d=new Device(),s=session(d);try{const state=await s.connect();assert.ok(!state.buttonActions.buttons.find(row=>row.id===1).options.includes('disabled'));const sent=d.sent.length;await assert.rejects(s.setButtonAction(1,'disabled',yes),/left-click/);assert.equal(d.sent.length,sent);
    await s.setButtonAction(4,'mouse.left',yes);await s.setButtonAction(1,'disabled',yes);assert.equal(d.buttons.get(0)[3],9);await assert.rejects(s.setButtonAction(4,'mouse.right',yes),/left-click/);
  }finally{await s.disconnect();}
});
test('invalid consent/action/index and no-op actions send no SET',async()=>{
  const d=new Device(),s=session(d);try{await s.connect();const sent=d.sent.length;for(const call of [()=>s.setButtonAction(4,'mouse.right'),()=>s.setButtonAction(4,'macro.binding',yes),()=>s.setButtonAction(6,'mouse.right',yes),()=>s.setButtonAction(4.5,'mouse.right',yes)])await assert.rejects(call());assert.equal(d.sent.length,sent);await s.setButtonAction(4,'device.default',yes);assert.equal(d.writes().length,0);}finally{await s.disconnect();}
});
test('queued writes retain display snapshots and external peer-record drift blocks SET',async()=>{
  const d=new Device(),s=session(d);try{await s.connect();const result=await Promise.allSettled([s.setButtonAction(4,'mouse.right',yes),s.setButtonAction(5,'dpi.cycle',yes)]);assert.deepEqual(result.map(r=>r.status),['fulfilled','rejected']);assert.equal(d.writes().length,1);await s.read();d.buttons.get(9)[44]=7;await assert.rejects(s.setButtonAction(4,'mouse.back',yes),/changed|display/);assert.equal(d.writes().length,1);await s.read();await s.setButtonAction(4,'mouse.back',yes);assert.equal(d.buttons.get(9)[44],7);}finally{await s.disconnect();}
});
for(const fault of ['ignored','peer','status'])test(`${fault} SET cannot pass independent readback or publish optimistic state`,async()=>{
  const d=new Device(),s=session(d);let states=0;s.addEventListener('statechange',()=>states++);
  try{await s.connect();d.ignore=fault==='ignored';d.onReply=(_reply,q)=>{if(q[0]===0x52){if(fault==='peer')d.buttons.get(9)[41]=1;if(fault==='status')d.status[17]^=1;}};await assert.rejects(s.setButtonAction(4,'mouse.right',yes),/readback/);assert.equal(states,1);assert.equal(d.writes().length,1);const sent=d.sent.length;await assert.rejects(s.setButtonAction(4,'mouse.back',yes));assert.equal(d.sent.length,sent);await s.read();}finally{await s.disconnect();}
});
for(const fault of ['bad-ack','wrong-ack','send-reject','cancel'])test(`${fault} button SET never publishes success or repeats`,async()=>{
  const d=new Device(),s=session(d);try{await s.connect();d.onSend=(_id,q)=>{if(q[0]===0x52){if(fault==='send-reject')throw new Error('Synthetic send rejected');if(fault==='cancel'){s.cancel();return false;}}};d.onReply=(reply,q)=>{if(q[0]===0x52){if(fault==='bad-ack')reply[1]=1;if(fault==='wrong-ack')reply[2]=0x43;}};await assert.rejects(s.setButtonAction(4,'mouse.right',yes));assert.equal(d.writes().length,1);const sent=d.sent.length;await assert.rejects(s.read());assert.equal(d.sent.length,sent);}finally{await s.disconnect();assert.equal(d.opened,false);}
});
test('optional missing button GET hides buttons alone; explicit refresh can retry',async()=>{
  const d=new Device(),s=session(d);d.onSend=(_id,q)=>q[0]===0x62?false:undefined;
  try{let state=await s.connect();assert.equal(state.buttonActions,undefined);assert.equal(state.dpi.current,400);assert.equal(state.pollingRate.current,500);assert.ok(state.featureIssues.some(row=>row.feature==='buttons'));const sent=d.sent.length;await assert.rejects(s.setButtonAction(4,'mouse.right',yes),/refresh/i);assert.equal(d.sent.length,sent);state=await s.setDpi(800,yes);assert.equal(state.dpi.current,800);d.onSend=undefined;assert.equal((await s.read()).buttonActions.buttons.length,11);}finally{await s.disconnect();}
});
test('receiver identity changes during a button GET cannot authorize SET',async()=>{
  const d=new Device();d.productId=0xd029;const s=session(d);try{await s.connect();d.onSend=(_id,q)=>{if(q[0]===0x62&&q[1]===9)d.receiver[9]^=1;};await assert.rejects(s.setButtonAction(4,'mouse.right',yes),/changed/);assert.equal(d.writes().length,0);}finally{await s.disconnect();}
});
