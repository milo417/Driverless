import assert from 'node:assert/strict';
// Independent oracle: original ordinary 272111666 firmware 0.11 bytes + own SCM.
// No production packet codec import, vendor execution, or hardware capture.
const report=(bytes)=>({reportId:0,items:[{reportSize:8,reportCount:bytes}]});
export const senseiTenChannel=()=>({usagePage:0xffc0,usage:1,inputReports:[report(64)],outputReports:[report(64)],featureReports:[report(262)],children:[]});
export const senseiTenFirmware=()=>{const b=new Uint8Array(64);b[0]=11;return b;};
export const senseiTenDpi=(mask=31,active=3,factors=[8,16,24,48,64])=>{const b=new Uint8Array(64);b[0]=mask;b[1]=active;factors.forEach((v,i)=>{b[2+i*2]=v&255;b[3+i*2]=v>>>8;});return b;};
export const senseiTenPolling=(code=2)=>{const b=new Uint8Array(64);b[0]=code;return b;};
export class SenseiTenDevice extends EventTarget {
  vendorId=0x1038;productId=0x1832;productName='Synthetic ordinary Sensei Ten';collections=[senseiTenChannel()];opened=false;opens=0;closes=0;sends=[];times=[];
  firmware=senseiTenFirmware();dpi=senseiTenDpi();polling=senseiTenPolling();
  async open(){this.opens++;await this.onOpen?.();this.opened=true;}
  async close(){this.closes++;await this.onClose?.();this.opened=false;}
  emit(bytes,reportId=0,device=this){const storage=new Uint8Array(bytes.length+8);storage.set(bytes,4);this.dispatchEvent(Object.assign(new Event('inputreport'),{device,reportId,data:new DataView(storage.buffer,4,bytes.length)}));}
  async sendReport(id,data){
    assert.equal(this.opened,true);assert.equal(id,0);const q=Uint8Array.from(data);assert.equal(q.length,64);assert.ok([0x90,0xd5,0xd4].includes(q[0]),'No FF/SET/SAVE/reset/sensor upload or setup allowed');assert.ok(q.subarray(1).every(v=>v===0));
    this.sends.push(q);this.times.push(performance.now());if(await this.onSend?.(q)===false)return;
    const r=Uint8Array.from(q[0]===0x90?this.firmware:q[0]===0xd5?this.dpi:this.polling);
    if(await this.onReply?.(r,q)===false)return;this.emit(r);
  }
}
