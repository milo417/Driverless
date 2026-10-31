import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,envDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});
after(()=>vite.close());
const {createRapooSession}=await vite.ssrLoadModule('/lib/protocols/rapoo-session.ts');
const yes={confirm:true};
const report=(reportId,count)=>({reportId,items:[{reportSize:8,reportCount:count}]});
const channel=()=>({usagePage:0xff00,usage:0x0e,outputReports:[report(6,32)],featureReports:[report(8,32)],inputReports:[],children:[]});
const view=bytes=>{const backing=new Uint8Array(bytes.length+11);backing.fill(0x99);backing.set(bytes,5);return new DataView(backing.buffer,5,bytes.length);};
// Independent literal peer retained from the existing source-derived Rapoo tests.
// It never imports production encoders or decoders, and models immediate EEPROM writes.
class Device extends EventTarget {
  vendorId=0x24ae;productId=0x4610;productName='Synthetic Rapoo VT0';collections=[channel()];
  opened=false;opens=0;closes=0;sends=[];gets=0;busy=0;memory=new Uint8Array(0x10000);
  constructor() {
    super();this.memory.set([2,2,0,0],0x010c);
    for (let profile=0;profile<8;profile++) {
      const base=0x600+profile*0x400;
      this.memory.fill(0x55,base+640,base+665);
      this.memory[base+640]=1;this.memory[base+662]=2;this.memory[base+663]=0xa7;this.memory[base+664]=1;
      const data=new DataView(this.memory.buffer);
      [400,800,1600,0,0,0,0].forEach((dpi,index)=>data.setUint16(base+648+index*2,dpi,true));
      [400,1600,1600,0,0,0,0].forEach((dpi,index)=>data.setUint16(base+712+index*2,dpi,true));
    }
  }
  async open(){this.opens++;if(this.onOpen)return this.onOpen();this.opened=true;}
  async close(){this.closes++;if(this.onClose)return this.onClose();this.opened=false;}
  async sendReport(id,data) {
    assert.equal(id,6);assert.equal(this.opened,true);
    const request=Uint8Array.from(data);this.sends.push(request);this.pending=request;
    assert.equal(request[0],0xff,'wired envelope');
    if(this.onSend&&await this.onSend(request)===false)return;
    if(request[1]===0xa4)assert.equal(request.length,5,'read address is only two bytes');
    else {
      assert.equal(request[1],0xa5);assert.equal(request.length,7+request[2]);assert.deepEqual([...request.slice(5,7)],[0,0]);
      if(!this.ignoreWrite)this.memory.set(request.slice(7),request[3]+request[4]*256);
      this.afterWrite?.(request);
    }
  }
  async receiveFeatureReport(id) {
    assert.equal(id,8);assert.equal(this.opened,true);this.gets++;
    if(this.onGet){const result=await this.onGet(this.pending);if(result!==undefined)return result;}
    if(this.busy>0){this.busy--;return view(Uint8Array.of(2));}
    if(this.pending[1]===0xa5)return view(Uint8Array.of(this.writeStatus??1));
    const request=this.pending,address=request[3]+request[4]*256;
    // The official code does not interpret bytes 1..3 as report/address echoes.
    const reply=Uint8Array.of(1,0xe1,0xe2,0xe3,...this.memory.slice(address,address+request[2]));
    return view(this.transform?this.transform(reply,request):reply);
  }
  writes(){return this.sends.filter(request=>request[1]===0xa5);}
}

const base=0x0e00;
const address=request=>request[3]+request[4]*256;
const rows=()=>[{x:400,y:400},{x:800,y:1600},{x:1600,y:1600}];
const grown=()=>[...rows(),{x:3200,y:6400}];
const readWindow=[0x010c,base+640,base+664,base+712,0x010c,0x010c,base+640,base+664,base+712,0x010c];
async function setup(run,pid=0x4610){
 const d=new Device();d.productId=pid;
 // Disabled values are deliberately outside editable DPI semantics.
 const bytes=new DataView(d.memory.buffer);
 [0,65535,123,456].forEach((value,i)=>bytes.setUint16(base+648+(i+3)*2,value,true));
 [17,65535,231,654].forEach((value,i)=>bytes.setUint16(base+712+(i+3)*2,value,true));
 const s=createRapooSession(d,{confirmRead:true,timeoutMs:30,hidApi:new EventTarget()});
 try{const state=await s.connect();await run(d,s,state);}finally{await s.disconnect();}
}
for(const pid of [0x4610,0x4611,0x4612])test(`Rapoo ${pid.toString(16)}: growth initializes X/Y before count with complete verification between each SET`,async()=>setup(async(d,s)=>{
 const before=d.memory.slice(),start=d.sends.length;let events=0;s.addEventListener('statechange',()=>events++);
 const next=await s.setDpiTable(grown(),yes);
 assert.deepEqual(d.writes().map(q=>[address(q),...q.slice(7)]),[[base+654,128,12],[base+718,0,25],[base+662,3]]);
 const sequence=d.sends.slice(start);assert.deepEqual(sequence.slice(0,10).map(address),readWindow);
 for(let offset=10;offset<sequence.length;offset+=11){assert.equal(sequence[offset][1],0xa5);assert.deepEqual(sequence.slice(offset+1,offset+11).map(address),readWindow);}
 before.set([128,12],base+654);before.set([0,25],base+718);before[base+662]=3;
 assert.deepEqual(d.memory,before);assert.deepEqual(next.telemetry.dpiStages,grown());assert.equal(next.activeDpiStage.current,2);assert.equal(events,1);
},pid));
test('Rapoo table shrink changes only count and retains retired and disabled slot bytes',async()=>setup(async(d,s)=>{
 const before=d.memory.slice();const next=await s.setDpiTable(rows().slice(0,2),yes);before[base+662]=1;
 assert.deepEqual(d.memory,before);assert.deepEqual(d.writes().map(q=>[address(q),...q.slice(7)]),[[base+662,1]]);assert.equal(next.dpiTable.maxStages,7);assert.equal(next.telemetry.dpiStages.length,2);
}));
test('Rapoo table rejects removed active stage, sparse input and invalid axes before any traffic',async()=>setup(async(d,s)=>{
 const start=d.sends.length;
 for(const table of [[],rows().slice(0,1),Array(3),[{x:401,y:400},...rows().slice(1)],Array(8).fill({x:400,y:400}),[{x:400,y:NaN},...rows().slice(1)]])await assert.rejects(s.setDpiTable(table,yes));
 await assert.rejects(s.setDpiTable(grown()));assert.equal(d.sends.length,start);
 await s.setDpiTable(rows(),yes);assert.equal(d.writes().length,0);
}));
test('Rapoo captures nested table input at invocation and rejects stale queued edits',async()=>setup(async(d,s)=>{
 const table=grown(),first=s.setDpiTable(table,yes),second=s.setDpiTable([...rows(),{x:4000,y:8000}],yes);
 table[3].x=50;table[3].y=50;table.splice(1);
 const result=await Promise.allSettled([first,second]);assert.deepEqual(result.map(row=>row.status),['fulfilled','rejected']);assert.deepEqual(result[0].value.telemetry.dpiStages,grown());assert.equal(d.writes().length,3);
}));
for(const failIndex of [0,1,2])test(`Rapoo ignored table SET ${failIndex+1} stops later writes and preserves partial-state uncertainty`,async()=>setup(async(d,s)=>{
 let writes=0,published=0;s.addEventListener('statechange',()=>published++);
 d.onSend=q=>{if(q[1]===0xa5){d.ignoreWrite=writes++===failIndex;}};
 await assert.rejects(s.setDpiTable(grown(),yes),/readback mismatch/);
 assert.equal(d.writes().length,failIndex+1);assert.equal(d.memory[base+662],2);assert.equal(published,0);assert.equal(d.opened,false);
 const sent=d.sends.length;await assert.rejects(s.read());assert.equal(d.sends.length,sent);
}));
for(const fault of ['neighbor','profile','cancel','lost-ack','failed-status'])test(`Rapoo table ${fault} after first SET cannot enable the new slot or continue`,async()=>setup(async(d,s)=>{
 let published=0;s.addEventListener('statechange',()=>published++);
 d.afterWrite=()=>{if(fault==='neighbor')d.memory[base+663]^=1;if(fault==='profile')d.memory[0x10c]=3;if(fault==='cancel')s.cancel();};
 if(fault==='lost-ack')d.onGet=q=>q[1]===0xa5?new Promise(()=>{}):undefined;
 if(fault==='failed-status')d.writeStatus=0;
 await assert.rejects(s.setDpiTable(grown(),yes));assert.equal(d.writes().length,1);assert.equal(d.memory[base+662],2);assert.equal(published,0);assert.equal(d.opened,false);
 assert.deepEqual([...d.memory.slice(base+654,base+656)],[128,12]);
}));
