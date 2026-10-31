import assert from 'node:assert/strict';
// Independent original framing/initializer oracle. No production codec or vendor code imports.
const report=()=>({reportId:0,items:[{reportSize:8,reportCount:64}]});
export const bequietInfoChannel=()=>({usagePage:0xff00,usage:1,inputReports:[report()],outputReports:[report()],featureReports:[],children:[]});
export function fixtureCrc(bytes){let crc=65535;for(const octet of bytes){crc^=octet;for(let bit=0;bit<8;bit++)crc=crc&1?(crc>>>1)^40961:crc>>>1;}return crc;}
export function sealFixture(bytes){const crc=fixtureCrc(bytes.subarray(0,62));bytes[62]=crc&255;bytes[63]=crc>>>8;return bytes;}
export function infoReply(request,identity){const reply=new Uint8Array(64);reply.set([14,0,0,0,request[4],3,1]);reply.set(identity,7);return sealFixture(reply);}
export function batteryReply(request,level,charging,tail){const reply=new Uint8Array(64);reply.set([8,0,0,0,request[4],9,1,level,charging]);if(tail)reply.set(tail,9);return sealFixture(reply);}
export class BequietInfoDevice extends EventTarget {
  vendorId=0x373f;productId=3;productName='Synthetic be quiet';collections=[bequietInfoChannel()];opened=false;opens=0;closes=0;sends=[];
  identity=Uint8Array.of(3,0,2,1,0,0,0x34,1);level=78;charging=1;batteryTail=new Uint8Array(53);
  constructor(pid=3){super();this.productId=pid;this.identity[0]=pid;}
  async open(){this.opens++;await this.onOpen?.();this.opened=true;}
  async close(){this.closes++;await this.onClose?.();this.opened=false;}
  emit(bytes,reportId=0,device=this){const storage=new Uint8Array(bytes.length+8);storage.set(bytes,4);this.dispatchEvent(Object.assign(new Event('inputreport'),{device,reportId,data:new DataView(storage.buffer,4,bytes.length)}));}
  async sendReport(id,data){
    assert.equal(this.opened,true);assert.equal(id,0);assert.equal(data.length,64);const q=Uint8Array.from(data);this.sends.push(q);
    assert.deepEqual([...q.slice(0,4)],[6,0,0,0]);assert.ok(q[4]>0);assert.ok(q[5]===3||q[5]===9,'Only DEVICE_INFO or BATTERY GET');assert.equal(q[6],1);assert.ok(q.slice(7,62).every(byte=>byte===0));assert.equal(fixtureCrc(q.subarray(0,62)),q[62]|q[63]<<8,'CRC must match independent fixture');
    if(await this.onSend?.(q)===false)return;
    const r=q[5]===3?infoReply(q,this.identity):batteryReply(q,this.level,this.charging,this.batteryTail);if(await this.onReply?.(r,q)===false)return;this.emit(r);
  }
}
