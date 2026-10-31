import assert from 'node:assert/strict';
// Independent expected A3/BC bytes from original Terminal9e35366b... static source.
// No vendor code, production codec or hardware capture.
const report=(reportId,reportCount)=>({reportId,items:[{reportSize:8,reportCount}]});
export const wallhackInfoChannel=()=>({usagePage:0xff1c,usage:0x92,inputReports:[report(4,63),report(3,2)],outputReports:[report(4,63)],featureReports:[],children:[]});
export class WallhackInfoDevice extends EventTarget {
  vendorId=0x3879;productId=0x1110;productName='Synthetic WALLHACK';collections=[wallhackInfoChannel()];opened=false;opens=0;closes=0;sends=[];
  basic=(()=>{const b=new Uint8Array(30);b.set([0xaa,0x55,0x23,0x01]);b[5]=8;b[6]=8;b[8]=0x99;b[9]=0x50;b[10]=0x39;b.set([0x79,0x38,0x10,0x11],21);return b;})();
  version=Uint8Array.of(0,57,0,40,0,53);
  async open(){this.opens++;await this.onOpen?.();this.opened=true;}
  async close(){this.closes++;await this.onClose?.();this.opened=false;}
  emit(bytes,reportId=4,device=this){const storage=new Uint8Array(bytes.length+8);storage.set(bytes,4);this.dispatchEvent(Object.assign(new Event('inputreport'),{device,reportId,data:new DataView(storage.buffer,4,bytes.length)}));}
  async sendReport(id,data){
    assert.equal(this.opened,true);assert.equal(id,4);assert.equal(data.length,63);const q=Uint8Array.from(data);this.sends.push(q);
    assert.equal(q[0],0);assert.equal(q[1],0);assert.ok([0xa3,0xbc].includes(q[2]),'Information runtime may never send fast mode, config, macro, reset or pairing commands');assert.ok(q.subarray(3).every(byte=>byte===0));
    if(await this.onSend?.(q)===false)return;
    const r=new Uint8Array(63);r[2]=q[2];r[3]=q[2]===0xa3?30:6;r.set(q[2]===0xa3?this.basic:this.version,7);
    if(await this.onReply?.(r,q)===false)return;this.emit(r);
  }
}
