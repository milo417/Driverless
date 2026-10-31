import assert from 'node:assert/strict';
// Independent original web protocol fixture: A0/00 header, 18-byte PID/VID/fw/profile/SKU.
// These bytes are synthetic examples, never a vendor function or a hardware capture.
const report=()=>({reportId:0,items:[{reportSize:8,reportCount:64}]});
export const inzoneInfoChannel=()=>({usagePage:0xff00,usage:0x1234,inputReports:[report()],outputReports:[report()],featureReports:[],children:[]});
export class InzoneInfoDevice extends EventTarget {
  vendorId=0x054c;productId=0x0fae;productName='Synthetic Sony';collections=[inzoneInfoChannel()];opened=false;opens=0;closes=0;sends=[];
  enableMask=15;settings=Uint8Array.of(1,0,1,15,0,1,73,0x12,0x34,0x56);
  info=Uint8Array.of(0xae,0x0f,0x4c,0x05,1,2,3,4,5,6,7,8,9,10,11,12,2,0);
  async open(){this.opens++;await this.onOpen?.();this.opened=true;}
  async close(){this.closes++;await this.onClose?.();this.opened=false;}
  emit(bytes,reportId=0,device=this){const storage=new Uint8Array(bytes.length+8);storage.set(bytes,4);this.dispatchEvent(Object.assign(new Event('inputreport'),{device,reportId,data:new DataView(storage.buffer,4,bytes.length)}));}
  reply(q=Uint8Array.of(0xa0,0,0,0)){const r=new Uint8Array(64),body=q[1]===0?this.info:q[1]===1?Uint8Array.of(this.enableMask):this.settings;r.set([0xa0,q[1],q[2],body.length]);r.set(body,4);return r;}
  async sendReport(id,data){
    assert.equal(this.opened,true);assert.equal(id,0);const q=Uint8Array.from(data);this.sends.push(q);assert.equal(q.length,64);assert.equal(q[0],0xa0);assert.ok([0,1,5].includes(q[1]));assert.equal(q[3],0);if(q[1]===5){assert.equal(q[2]&15,0);assert.ok([1,2,3,4].includes(q[2]>>>4));}else assert.equal(q[2],0);assert.ok(q.slice(4).every(byte=>byte===0),'Only GET identity/enable/profile settings may be sent; no setting, mode, keepalive, save or update commands');
    if(await this.onSend?.(q)===false)return;const r=this.reply(q);if(await this.onReply?.(r,q)===false)return;this.emit(r);
  }
}
