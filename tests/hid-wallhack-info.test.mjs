import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {WallhackInfoDevice,wallhackInfoChannel} from './helpers/wallhack-info-device.mjs';
const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,envDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});
after(()=>vite.close());
const {matchWallhackInfoAdapter,createWallhackInfoSession,WALLHACK_INFO_CANDIDATE}=await vite.ssrLoadModule('/lib/protocols/wallhack-info-session.ts');
const client=(device,options={})=>createWallhackInfoSession(device,{confirmRead:true,timeoutMs:30,...options});
const turn=()=>new Promise(resolve=>setImmediate(resolve));
const onlyReads=device=>{for(const q of device.sends){assert.equal(q.length,63);assert.ok([0xa3,0xbc].includes(q[2]));assert.ok(q.subarray(3).every(byte=>byte===0));}};
test('WALLHACK exact original selector and unambiguous report4 Input/Output gate perform no I/O',()=>{
  const d=new WallhackInfoDevice(),match=matchWallhackInfoAdapter(d);assert.equal(match.adapterId,'wallhack-info');assert.equal(match.connection,'unknown');assert.equal(match.writeMode,'read-only');assert.equal(d.opens,0);assert.equal(d.sends.length,0);assert.ok(Object.isFrozen(WALLHACK_INFO_CANDIDATE.firmware));
  for(const mutate of [d=>d.vendorId++,d=>d.productId=0x0806,d=>d.productId=0x0807,d=>d.productId=0x1111,d=>d.productId='4368',d=>d.collections[0].usage=0x91,d=>d.collections[0].usagePage=0xff1d,
    d=>d.collections=[],d=>d.collections.push(wallhackInfoChannel()),d=>d.collections[0].inputReports[0].items[0].reportCount=64,d=>d.collections[0].outputReports[0].items[0].reportCount=62,
    d=>d.collections[0].featureReports=[{reportId:4,items:[{reportSize:8,reportCount:63}]}],d=>d.collections[0].outputReports[0].reportId=0,
    d=>d.collections[0].inputReports.push(structuredClone(d.collections[0].inputReports[0])),d=>d.collections[0].children=[null],d=>d.collections[0].inputReports=[null],d=>d.collections[0].inputReports[0].items=[null],d=>d.collections[0].usagePage=NaN]){
    const d=new WallhackInfoDevice();mutate(d);assert.doesNotThrow(()=>assert.equal(matchWallhackInfoAdapter(d),null));assert.throws(()=>client(d));assert.equal(d.opens,0);assert.equal(d.sends.length,0);
  }
});
test('WALLHACK protected ancestors reject the control child while valid split report items remain admissible',()=>{
  for(const usagePage of [1,7,13]){const d=new WallhackInfoDevice(),child=d.collections[0];d.collections=[{usagePage,usage:1,children:[child],inputReports:[],outputReports:[],featureReports:[]}];assert.equal(matchWallhackInfoAdapter(d),null);}
  const d=new WallhackInfoDevice();d.collections[0].inputReports[0].items=[{reportSize:8,reportCount:31},{reportSize:8,reportCount:32}];assert.ok(matchWallhackInfoAdapter(d));
});
test('WALLHACK factory requires actual Output APIs and explicit consent before opening',async()=>{
  for(const name of ['open','close','sendReport','addEventListener','removeEventListener']){const d=new WallhackInfoDevice();d[name]=undefined;assert.ok(matchWallhackInfoAdapter(d));assert.throws(()=>client(d));assert.equal(d.opens,0);}
  const d=new WallhackInfoDevice(),s=createWallhackInfoSession(d);try{await assert.rejects(s.connect(),/confirmation/);assert.equal(d.opens,0);assert.equal(d.sends.length,0);}finally{await s.disconnect();assert.equal(d.closes,0);}
});
test('WALLHACK live A3/BC double snapshot reports full actual chip tuple and no invented current controls',async()=>{
  const d=new WallhackInfoDevice(),s=client(d);try{const state=await s.connect();assert.equal(state.telemetry.firmware,'mouse=57; receiver=40; NXP=53');assert.equal(state.model,'WALLHACK M-001');assert.equal(state.connection,'unknown');assert.equal(state.writeMode,'read-only');assert.equal(state.hardwareVerified,false);assert.equal(state.identityVerified,undefined);assert.equal(state.evidenceLevel,undefined);
    assert.deepEqual(d.sends.map(q=>q[2]),[0xa3,0xbc,0xa3,0xbc]);for(const field of ['dpi','dpiTable','dpiStageControls','pollingRate','activeDpiStage','buttonActions','macros','settingGroups'])assert.equal(state[field],undefined);
    for(const field of ['dpiX','dpiY','activeProfile','pollingRateHz','batteryPercent','charging'])assert.equal(state.telemetry[field],undefined);
    const sent=d.sends.length;await assert.rejects(s.setDpi(800,{confirm:true}),/read-only/);await assert.rejects(s.setPollingRate(1000,{confirm:true}),/read-only/);assert.equal(d.sends.length,sent);onlyReads(d);
  }finally{await s.disconnect();assert.equal(d.opened,false);}
});
for(const fault of ['signature','vid','pid','matrix','mouse-version','receiver-version','nxp-version'])test(`WALLHACK actual ${fault} fails admission before publication`,async()=>{
  const d=new WallhackInfoDevice(),s=client(d);let published=0;s.addEventListener('statechange',()=>published++);
  if(fault==='signature')d.basic[0]=0;if(fault==='vid')d.basic[21]^=1;if(fault==='pid')d.basic[23]^=1;if(fault==='matrix')d.basic[5]=7;
  if(fault==='mouse-version')d.version[1]=55;if(fault==='receiver-version')d.version[3]=39;if(fault==='nxp-version')d.version[5]=52;
  try{await assert.rejects(s.connect(),/identity|matrix|firmware/);assert.equal(published,0);assert.equal(d.sends.length,2);onlyReads(d);}finally{await s.disconnect();}
});
for(const fault of ['identity-tail','sequence','version'])test(`WALLHACK repeated ${fault} drift cannot publish an optimistic identity`,async()=>{
  const d=new WallhackInfoDevice(),s=client(d);let published=0;s.addEventListener('statechange',()=>published++);
  d.onSend=()=>{if(d.sends.length===3){if(fault==='identity-tail')d.basic[29]^=1;if(fault==='sequence')d.basic[2]^=1;if(fault==='version')d.version[5]=52;}};
  try{await assert.rejects(s.connect(),/changed|firmware/);assert.equal(published,0);assert.equal(d.sends.length,4);onlyReads(d);}finally{await s.disconnect();}
});
for(const fault of ['short','prefix','command','status','timeout','send-reject','hanging-send','cancel'])test(`WALLHACK ${fault} terminates the transaction and queued reads without retry`,async()=>{
  const d=new WallhackInfoDevice(),s=client(d);let published=0;s.addEventListener('statechange',()=>published++);
  d.onSend=()=>{if(fault==='send-reject')throw new Error('Synthetic send rejected');if(fault==='hanging-send')return new Promise(()=>{});if(fault==='cancel'){s.cancel();return false;}if(fault==='timeout')return false;};
  d.onReply=r=>{if(fault==='short'){d.emit(r.slice(0,37));return false;}if(fault==='prefix'){d.emit(Uint8Array.of(4,...r));return false;}if(fault==='command')r[2]=0xa4;if(fault==='status')r[6]=3;};
  try{const connecting=s.connect(),queued=s.read();await assert.rejects(connecting);await assert.rejects(queued);assert.equal(published,0);assert.equal(d.sends.length,1);onlyReads(d);const sent=d.sends.length;await assert.rejects(s.read());assert.equal(d.sends.length,sent);}finally{await s.disconnect();assert.equal(d.opened,false);assert.equal(d.closes,1);}
});
test('WALLHACK synchronous reply still requires successful send completion',async()=>{
  const d=new WallhackInfoDevice(),s=client(d);d.onSend=q=>{const r=new Uint8Array(63);r[2]=q[2];r.set(d.basic,7);d.emit(r);return new Promise(()=>{});};
  try{await assert.rejects(s.connect(),/timed out/);assert.equal(d.sends.length,1);}finally{await s.disconnect();}
});
test('WALLHACK source report3 streams and foreign events cannot satisfy report4 reads',async()=>{
  const d=new WallhackInfoDevice(),s=client(d);d.onReply=r=>{d.emit(Uint8Array.of(7,7),3);d.emit(r,4,new WallhackInfoDevice());};
  try{await s.connect();assert.equal(d.sends.length,4);onlyReads(d);}finally{await s.disconnect();}
});
test('WALLHACK unsolicited report4 invalidates the live session',async()=>{
  const d=new WallhackInfoDevice(),s=client(d);try{await s.connect();d.emit(new Uint8Array(63));const sent=d.sends.length;await assert.rejects(s.read());assert.equal(d.sends.length,sent);}finally{await s.disconnect();}
});
test('WALLHACK concurrent ownership cannot let a losing session close the owner handle',async()=>{
  const d=new WallhackInfoDevice(),a=client(d),b=client(d);try{const result=await Promise.allSettled([a.connect(),b.connect()]);assert.deepEqual(result.map(row=>row.status),['fulfilled','rejected']);await b.disconnect();assert.equal(d.closes,0);await a.read();onlyReads(d);}finally{await a.disconnect();await b.disconnect();}
});
test('WALLHACK rejected open releases ownership without device traffic',async()=>{
  const d=new WallhackInfoDevice();d.onOpen=()=>{throw new Error('Open rejected');};const a=client(d);try{await assert.rejects(a.connect(),/Open rejected/);await a.disconnect();assert.equal(d.closes,0);assert.equal(d.sends.length,0);d.onOpen=undefined;const b=client(d);try{await b.connect();assert.equal(d.opens,2);}finally{await b.disconnect();}}finally{await a.disconnect();}
});
test('WALLHACK cancellation during delayed open retains reservation until the late handle closes',async()=>{
  const d=new WallhackInfoDevice();let release;d.onOpen=()=>new Promise(resolve=>{release=resolve;});const a=client(d),opening=a.connect();void opening.catch(()=>undefined);await turn();a.cancel();const b=client(d);
  try{await assert.rejects(b.connect(),/open|opening/);await b.disconnect();assert.equal(d.opens,1);assert.equal(d.closes,0);release();await assert.rejects(opening,/cancelled/);await a.disconnect();assert.equal(d.closes,1);assert.equal(d.opened,false);assert.equal(d.sends.length,0);}finally{release?.();await a.disconnect();await b.disconnect();}
});
test('WALLHACK failed close stays owned and can be retried by the same session',async()=>{
  const d=new WallhackInfoDevice(),a=client(d);await a.connect();d.onClose=()=>{throw new Error('Close rejected');};try{await assert.rejects(a.disconnect(),/Close rejected/);const b=client(d);try{await assert.rejects(b.connect(),/open|opening/);await b.disconnect();assert.equal(d.opens,1);assert.equal(d.closes,1);}finally{await b.disconnect();}d.onClose=undefined;await a.disconnect();assert.equal(d.closes,2);assert.equal(d.opened,false);}finally{d.onClose=undefined;await a.disconnect();}
});
test('WALLHACK pending close remains reserved after timeout without a duplicate close',async()=>{
  const d=new WallhackInfoDevice(),a=client(d);await a.connect();let release;d.onClose=()=>new Promise(resolve=>{release=resolve;});try{await assert.rejects(a.disconnect(),/close timed out/);const b=client(d);try{await assert.rejects(b.connect(),/open|opening/);await b.disconnect();assert.equal(d.closes,1);}finally{await b.disconnect();}release();await a.disconnect();assert.equal(d.closes,1);assert.equal(d.opened,false);}finally{release?.();d.onClose=undefined;await a.disconnect();}
});
test('WALLHACK matching unplug and descriptor drift stop all later traffic',async()=>{
  for(const fault of ['unplug','descriptor']){const d=new WallhackInfoDevice(),hidApi=new EventTarget(),s=client(d,{hidApi});try{await s.connect();hidApi.dispatchEvent(Object.assign(new Event('disconnect'),{device:new WallhackInfoDevice()}));await s.read();
    if(fault==='unplug')hidApi.dispatchEvent(Object.assign(new Event('disconnect'),{device:d}));else d.collections[0].inputReports[0].items[0].logicalMinimum=0;
    const sent=d.sends.length;await assert.rejects(s.read());assert.equal(d.sends.length,sent);onlyReads(d);}finally{await s.disconnect();}}
});
