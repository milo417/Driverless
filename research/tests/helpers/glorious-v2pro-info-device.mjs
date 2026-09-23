import assert from 'node:assert/strict';

export const GLORIOUS_INFO_MODEL_PIDS=[0x2011,0x2012,0x2013,0x2015,0x2017,0x2018,0x2019,0x201a,0x201b,0x201c,0x201d];
// Hand-written query/response fixture from fixed CORE functions.
export class GloriousInfoDevice extends EventTarget {
  vendorId=0x258a;productId=0x2011;productName='Synthetic Glorious';opened=false;opens=0;closes=0;sends=[];receives=0;kind='firmware';prefix=false;
  battery=0;charge=1;status=0xa1;firmware=[1,2,3,4];onSend;onReceive;onOpen;onClose;
  collections=[{usagePage:0xffff,usage:0,featureReports:[{reportId:0,items:[{reportSize:8,reportCount:64}]}],inputReports:[],outputReports:[],children:[]}];
  async open(){this.opens++;if(this.onOpen)await this.onOpen();this.opened=true;}
  async close(){this.closes++;if(this.onClose)await this.onClose();this.opened=false;}
  async sendFeatureReport(id,source){
    assert.equal(this.opened,true);assert.equal(id,0);const data=Uint8Array.from(source);this.sends.push(data);
    assert.equal(data.length,6);assert.deepEqual([...data.slice(0,3)],[0,0,2]);assert.equal(data[4],0);
    assert.ok(data[3]===3&&data[5]===0x81||data[3]===2&&data[5]===0x83,'Only information GET requests are allowed');
    this.kind=data[5]===0x81?'firmware':'battery';if(this.onSend)return this.onSend(data);
  }
  async receiveFeatureReport(id){
    assert.equal(this.opened,true);assert.equal(id,0);this.receives++;
    const data=new Uint8Array(64);data[0]=this.status;data[5]=this.kind==='firmware'?0x81:0x83;
    if(this.kind==='firmware')data.set(this.firmware,6);else{data[6]=this.charge;data[7]=this.battery;}
    if(this.onReceive){const result=await this.onReceive(data,this.kind);if(result)return result;}
    const payload=this.prefix?Uint8Array.of(0,...data):data,back=new Uint8Array(payload.length+9);back.fill(0x99);back.set(payload,4);
    return new DataView(back.buffer,4,payload.length);
  }
}
