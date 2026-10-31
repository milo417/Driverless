import assert from 'node:assert/strict';
import {GloriousProfileDevice} from './glorious-profile-device.mjs';

// Independent source-derived synthetic fixtures, not hardware captures.
// Rapoo behavior retains the existing hid-rapoo fixture's literal memory protocol.
const report=(reportId,count)=>({reportId,items:[{reportSize:8,reportCount:count}]});
const channel=()=>({usagePage:0xff00,usage:0x0e,outputReports:[report(6,32)],featureReports:[report(8,32)],inputReports:[],children:[]});
const view=bytes=>{const backing=new Uint8Array(bytes.length+11);backing.fill(0x99);backing.set(bytes,5);return new DataView(backing.buffer,5,bytes.length);};

// Synthetic device behavior is authored from source facts, independently of
// the production encoder/decoder. This is not a hardware capture.
export class PublicationRapooDevice extends EventTarget {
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

// Add the existing original-source full-profile SET behavior to the selector fixture.
export class PublicationGloriousDevice extends GloriousProfileDevice {
  async sendFeatureReport(id, source) {
    if (id !== 4) return super.sendFeatureReport(id, source);
    const data = Uint8Array.from(new Uint8Array(source.buffer, source.byteOffset, source.byteLength));
    assert.equal(this.opened, true); assert.equal(data.length, 519);
    assert.equal(data[0], this.selected * 16 + 1); assert.equal(data[2], 123);
    assert.deepEqual([...data.slice(3, 7)], [0, 0, 0, 0]); assert.ok(data.slice(130).every(value => value === 0));
    this.sends.push({id, data}); this.profiles[this.selected - 1].set(data.slice(7, 130), 7);
  }
}
