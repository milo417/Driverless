import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';

const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,
  appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false}});
after(()=>vite.close());
const codec=await vite.ssrLoadModule('/lib/protocols/pulsar-vmouse-codec.ts');
const {createPulsarVSession}=await vite.ssrLoadModule('/lib/protocols/pulsar-vmouse-session.ts');
const yes={confirm:true};
const copy=value=>structuredClone(value);
function reply(q,payload,status=0){
  const raw=new Uint8Array(77);raw.set([165,q[1],status,payload.length,...payload],7);
  return new DataView(raw.buffer,7,63);
}
// Literal synthetic frames. No production encoder constructs a reply.
class Mouse extends EventTarget {
  vendorId=0x3710;productId=0x5602;opened=false;opens=0;closes=0;sends=[];receives=[];
  mouse=[1,7];dongle=1;profile=1;rate=4;battery=17;charging=0;pid=0x9604;
  firmware=[18,2];sensor=[1,0];colors=[[1,255,0,0],[2,0,255,0]];
  stages=[[1,1,144,1,144,1],[2,0,64,6,32,3]];
  collections=[{usagePage:0xff05,usage:1,children:[],inputReports:[],outputReports:[],
    featureReports:[{reportId:14,items:[{reportSize:8,reportCount:63}]}]}];
  async open(){this.opens++;await this.onOpen?.();this.opened=true;}
  async close(){this.closes++;this.opened=false;}
  async sendFeatureReport(id,data){
    assert.equal(id,14);assert.equal(data.length,63);assert.equal(this.opened,true);
    const q=[...data];this.sends.push(q);
    if(q[2]===2){
      assert.ok([3,30,31].includes(q[1]));
      if(!this.ignoreWrite){
        if(q[1]===31)this.mouse=q.slice(4,6);
        if(q[1]===30)this.dongle=q[4];
        if(q[1]===3)this.colors[q[4]-1]=q.slice(4,8);
      }
    }
    await this.onSend?.(q);
  }
  async receiveFeatureReport(id){
    assert.equal(id,14);const q=this.sends.at(-1);this.receives.push(q);
    assert.equal(q[2],1,'Readback needs an independent GET');
    if(this.onRead)return this.onRead(q);
    return this.response(q);
  }
  response(q){
    if(q[1]===30||q[1]===31){
      const value=q[1]===30?(this.dongle===undefined?undefined:[this.dongle]):this.mouse;
      return reply(q,value??[],value===undefined?4:0);
    }
    const p={10:[this.pid&255,this.pid>>>8],15:[1],20:[this.profile],1:this.firmware,
      2:[2,2],3:this.colors[q[4]-1],4:this.stages[q[4]-1],7:[this.rate],8:this.sensor,
      9:[2],28:[0],24:[0,0],11:[this.battery],16:[this.charging]}[q[1]];
    assert.ok(p,`Unsupported fixture command ${q[1]}`);return reply(q,p);
  }
  get writes(){return this.sends.filter(q=>q[2]===2);}
}
const create=(d,options={})=>createPulsarVSession(d,{confirmRead:true,timeoutMs:100,commandIntervalMs:0,...options});
const apply=(s,id='mouseLed')=>s.setSettingGroup(id,id==='mouseLed'?{enabled:0,brightness:3}:{enabled:0},yes);
const groups=s=>s.settingGroups?.map(g=>g.id)??[];

 test('Pulsar LED literal vectors, strict inputs and tolerant values have no defaults',()=>{
  for(const [name,command,length] of [['mouse-led',31,2],['dongle-led',30,1]]){
    const expected=new Uint8Array(63);expected.set([165,command,1,length]);
    assert.deepEqual(codec.encodePulsarVRead({operation:name}),expected);
    assert.throws(()=>codec.encodePulsarVRead({operation:name,stage:1}));
    const payload=command===31?[0,7]:[0],view=reply([0,command],payload);
    assert.deepEqual([...codec.decodePulsarVReply(view,{operation:name}).payload],payload);
    const prefixed=new Uint8Array(81);prefixed[9]=14;prefixed.set(new Uint8Array(view.buffer,view.byteOffset,view.byteLength),10);
    assert.deepEqual([...codec.decodePulsarVReply(new DataView(prefixed.buffer,9,64),{operation:name}).payload],payload);
  }
  for(const enabled of [false,true])for(const brightness of [1,10]){
    const expected=new Uint8Array(63);expected.set([165,31,2,2,Number(enabled),brightness]);
    assert.deepEqual(codec.encodePulsarVMouseLedWrite(enabled,brightness),expected);
    assert.deepEqual(codec.decodePulsarVMouseLed(Uint8Array.of(Number(enabled),brightness)),{enabled,brightness});
  }
  for(const payload of [[],[1],[1,7,0],[2,7],[1,0],[0,11]])assert.equal(codec.decodePulsarVMouseLed(Uint8Array.from(payload)),undefined);
  for(const payload of [[],[2],[0,0]])assert.equal(codec.decodePulsarVDongleLed(Uint8Array.from(payload)),undefined);
  assert.equal(codec.decodePulsarVDongleLed(Uint8Array.of(0)),false);
  assert.equal(codec.decodePulsarVDongleLed(Uint8Array.of(1)),true);
  for(const value of [undefined,null,0,11,1.5,NaN,Infinity,'5'])assert.throws(()=>codec.encodePulsarVMouseLedWrite(true,value));
});

for(const connection of ['wired','receiver'])test(`Pulsar LED ${connection} enable and brightness preserve the paired field`,async()=>{
  const d=new Mouse();if(connection==='wired')d.productId=0x9604;const s=create(d);
  try{
    await s.connect();const other=copy([d.dongle,d.stages,d.sensor,d.colors,d.profile]);
    for(const target of [[0,7],[0,3],[1,3]]){
      const at=d.sends.length,n=d.writes.length;
      const next=await s.setSettingGroup('mouseLed',{enabled:target[0],brightness:target[1]},yes);
      assert.deepEqual(next.telemetry.mouseLed,target);assert.deepEqual(d.mouse,target);
      assert.equal(d.writes.length,n+1);assert.deepEqual([d.dongle,d.stages,d.sensor,d.colors,d.profile],other);
      const traffic=d.sends.slice(at),last=traffic.findIndex(q=>q[2]===2);
      assert.ok(traffic.slice(last+1).filter(q=>q[1]===31&&q[2]===1).length>=2);
    }
    if(connection==='wired'){
      const count=d.sends.length;await assert.rejects(apply(s,'dongleLed'),/unavailable/);
      assert.equal(d.sends.length,count);assert.equal(d.sends.some(q=>q[1]===30),false);
    }
  }finally{await s.disconnect();}
});

for(const id of ['mouseLed','dongleLed'])for(const [field,value] of [['rate',9],['battery',30],['charging',2]])test(`Pulsar LED ${id} displayed ${field} readonly is zero I/O`,async()=>{
  const d=new Mouse();d[field]=value;const s=create(d);
  try{assert.equal((await s.connect()).writeMode,'read-only');const n=d.sends.length;
    await assert.rejects(apply(s,id),/read-only/);assert.equal(d.sends.length,n);assert.equal(d.opened,true);
  }finally{await s.disconnect();}
});
for(const id of ['mouseLed','dongleLed'])for(const [field,value] of [['battery',30],['charging',2]])test(`Pulsar LED ${id} fresh ${field} readonly blocks SET`,async()=>{
  const d=new Mouse(),s=create(d);
  try{await s.connect();d[field]=value;let states=0;s.addEventListener('statechange',()=>states++);
    await assert.rejects(apply(s,id),/read-only/);assert.equal(d.writes.length,0);assert.equal(states,0);
  }finally{await s.disconnect();}
});

for(const value of [[2,5],[1,0],[0,11],undefined])test(`Pulsar unknown mouse LED ${JSON.stringify(value)} hides only its group`,async()=>{
  const d=new Mouse();d.mouse=value;const s=create(d);
  try{const state=await s.connect();assert.equal(groups(state).includes('mouseLed'),false);assert.ok(groups(state).includes('dongleLed'));
    assert.equal(state.writeMode,'experimental-device');assert.deepEqual(state.telemetry.mouseLed,value);
    const n=d.sends.length;await assert.rejects(apply(s),/unavailable/);assert.equal(d.sends.length,n);
    await apply(s,'dongleLed');assert.deepEqual(d.mouse,value);assert.equal(d.writes.length,1);
  }finally{await s.disconnect();}
});
for(const value of [2,255,undefined])test(`Pulsar unknown dongle LED ${value} hides only its group`,async()=>{
  const d=new Mouse();d.dongle=value;const s=create(d);
  try{const state=await s.connect();assert.equal(groups(state).includes('dongleLed'),false);assert.ok(groups(state).includes('mouseLed'));
    assert.equal(state.telemetry.dongleLed,value);await apply(s);assert.equal(d.dongle,value);assert.equal(d.writes.length,1);
  }finally{await s.disconnect();}
});

for(const command of [30,31])for(const fault of ['send-hang','receive-hang','send-error','receive-error'])test(`Pulsar optional LED ${command} ${fault} remains terminal`,{timeout:3000},async()=>{
  const d=new Mouse(),s=create(d,{timeoutMs:30});
  const failure=()=>fault.endsWith('hang')?new Promise(()=>{}):Promise.reject(new Error('Native transport failed'));
  if(fault.startsWith('send'))d.onSend=q=>q[1]===command?failure():undefined;
  else d.onRead=q=>q[1]===command?failure():d.response(q);
  try{await assert.rejects(s.connect(),/timed out|Native transport failed/);assert.equal(d.sends.at(-1)[1],command);assert.equal(d.writes.length,0);
    const count=d.sends.length;await assert.rejects(s.read());assert.equal(d.sends.length,count);
  }finally{await s.disconnect();}
});
test('Pulsar dongle pending polls five times per GET without payload 5 or retransmission',async()=>{
  const d=new Mouse(),s=create(d);d.onRead=q=>q[1]===30?reply(q,[],3):d.response(q);
  try{const state=await s.connect();assert.equal(groups(state).includes('dongleLed'),false);assert.ok(groups(state).includes('mouseLed'));
    const requests=d.sends.filter(q=>q[1]===30);assert.equal(requests.length,2);
    assert.equal(d.receives.filter(q=>q[1]===30).length,10);assert.ok(requests.every(q=>q.slice(4).every(v=>v===0)));
  }finally{await s.disconnect();}
});
for(const fault of ['changed-value','lost-support','unknown-raw-drift'])test(`Pulsar repeated LED snapshot rejects ${fault}`,async()=>{
  const d=new Mouse(),s=create(d);let n=0;
  if(fault==='unknown-raw-drift')d.mouse=[2,7];
  d.onRead=q=>{if(q[1]===31&&++n===2){if(fault==='lost-support')d.mouse=undefined;else d.mouse=[fault==='unknown-raw-drift'?3:1,6];}return d.response(q);};
  try{await assert.rejects(s.connect(),/lighting changed/);assert.equal(d.writes.length,0);}finally{await s.disconnect();}
});

const mutate={sensor:d=>d.sensor[1]=1,dpi:d=>d.stages[0][2]=145,rate:d=>d.rate=3,
  firmware:d=>d.firmware[0]++,profile:d=>d.profile=2,color:d=>d.colors[1][1]++,otherLight:d=>d.dongle=0};
for(const phase of ['preflight','readback'])for(const [field,change] of Object.entries(mutate))test(`Pulsar late LED ${phase} read detects ${field} drift`,async()=>{
  const d=new Mouse(),s=create(d);
  try{
    await s.connect();let reads=0,armed=phase==='preflight',triggered=false,published=0;
    s.addEventListener('statechange',()=>published++);
    d.onSend=q=>{if(q[2]===2)armed=true;};
    d.onRead=q=>{const response=d.response(q);if(armed&&q[1]===31&&++reads===2){change(d);triggered=true;}return response;};
    await assert.rejects(apply(s),/changed|readback/);assert.equal(triggered,true);assert.equal(published,0);
    assert.equal(d.writes.length,phase==='preflight'?0:1);
  }finally{await s.disconnect();}
});
for(const id of ['mouseLed','dongleLed'])test(`Pulsar ${id} readback degradation cannot report success`,async()=>{
  const d=new Mouse(),s=create(d);
  try{await s.connect();let published=0;s.addEventListener('statechange',()=>published++);
    d.onSend=q=>{if(q[2]===2)d.battery=30;};await assert.rejects(apply(s,id),/readback/);
    assert.equal(published,0);assert.equal(d.writes.length,1);
  }finally{await s.disconnect();}
});

test('Pulsar cancelled late LED response and old disconnect never affect a replacement session',async()=>{
  const d=new Mouse(),old=create(d);await old.connect();let release,started;
  const received=new Promise(resolve=>started=resolve);let published=0;old.addEventListener('statechange',()=>published++);
  d.onRead=q=>{if(q[1]!==31)return d.response(q);started();return new Promise(resolve=>release=()=>resolve(d.response(q)));};
  const outcomes=Promise.allSettled([apply(old),apply(old,'dongleLed')]);
  await received;old.cancel();assert.deepEqual((await outcomes).map(r=>r.status),['rejected','rejected']);await old.disconnect();
  delete d.onRead;const fresh=create(d);
  try{await fresh.connect();release();await Promise.resolve();await old.disconnect();assert.equal(d.opened,true);assert.equal(published,0);
    assert.equal(d.writes.length,0);await apply(fresh);assert.equal(d.writes.length,1);
  }finally{await fresh.disconnect();}
});
test('Pulsar cancelled late open retains ownership until cleanup and cannot close the next session',async()=>{
  const d=new Mouse();let opened,release;const started=new Promise(resolve=>opened=resolve);
  d.onOpen=()=>{opened();return new Promise(resolve=>release=resolve);};const old=create(d,{timeoutMs:300});
  const pending=old.connect().then(()=>assert.fail('Cancelled open succeeded'),error=>assert.match(error.message,/cancelled/));
  await started;old.cancel();await pending;const competing=create(d);
  await assert.rejects(competing.connect(),/already open|opening/);await competing.disconnect();
  release();await old.disconnect();delete d.onOpen;const fresh=create(d);
  try{await fresh.connect();await old.disconnect();assert.equal(d.opened,true);await apply(fresh);}finally{await fresh.disconnect();}
});

// Repeat the seven color contracts with a fixture that answers optional LED GETs.
const color=s=>s.setDpiColor(1,{r:1,g:2,b:3},yes);
test('Pulsar LED-aware color fixture confirms one SET and independent GET',async()=>{
  const d=new Mouse(),s=create(d);try{await s.connect();const result=await color(s);assert.deepEqual(result.dpiColors.colors[0],{r:1,g:2,b:3});
    assert.deepEqual(d.mouse,[1,7]);assert.equal(d.dongle,1);assert.equal(d.writes.length,1);
  }finally{await s.disconnect();}
});
for(const [field,value] of [['rate',9],['battery',30],['charging',2]])test(`Pulsar LED-aware color displayed ${field} gate`,async()=>{
  const d=new Mouse();d[field]=value;const s=create(d);try{await s.connect();const n=d.sends.length;
    await assert.rejects(color(s),/read-only/);assert.equal(d.sends.length,n);assert.equal(d.opened,true);
  }finally{await s.disconnect();}
});
for(const [field,value] of [['battery',30],['charging',2]])test(`Pulsar LED-aware color fresh ${field} gate`,async()=>{
  const d=new Mouse(),s=create(d);try{await s.connect();d[field]=value;await assert.rejects(color(s),/read-only/);assert.equal(d.writes.length,0);}finally{await s.disconnect();}
});
test('Pulsar LED-aware color cancel refuses queued writes and late publication',async()=>{
  const d=new Mouse(),s=create(d);try{await s.connect();let states=0;s.addEventListener('statechange',()=>states++);
    d.onSend=q=>{if(q[1]===10)s.cancel();};const outcomes=await Promise.allSettled([color(s),color(s)]);
    assert.deepEqual(outcomes.map(r=>r.status),['rejected','rejected']);assert.equal(d.writes.length,0);assert.equal(states,0);
  }finally{await s.disconnect();}
});
