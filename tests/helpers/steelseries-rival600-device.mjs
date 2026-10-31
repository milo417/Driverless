import assert from 'node:assert/strict';
// Own source-derived literal protocol peer, not hardware; no production codec import.
// GG118 272111396 SHA d282628874d709b6148b62ae4e3bbf7bf764616f7566a3954edcb1c38be4e80d.
// Native GET10 f794, GET16 f6ce, GET14 f506, base0800a000. No high-bit dispatch/echo.
const report=n=>({reportId:0,items:[{reportSize:8,reportCount:n}]});
export const rival600Channel=()=>({usagePage:0xffc0,usage:1,children:[],inputReports:[report(32)],outputReports:[report(32)],featureReports:[report(578)]});
export const rival600Frame=(...prefix)=>{const b=new Uint8Array(32);b.set(prefix);return b};
export class Rival600Device extends EventTarget {
  vendorId=0x1038;productId=0x1724;productName='Synthetic ordinary Rival600';collections=[rival600Channel()];opened=false;opens=0;closes=0;sends=[];featureCalls=0;
  firmware=rival600Frame(0x34,2);active=rival600Frame(1);polling=rival600Frame(2);
  async open(){this.opens++;await this.onOpen?.();this.opened=true}
  async close(){this.closes++;await this.onClose?.();this.opened=false}
  async sendFeatureReport(){this.featureCalls++;throw new Error('No Rival600 Feature I/O allowed')}
  async receiveFeatureReport(){this.featureCalls++;throw new Error('No Rival600 Feature I/O allowed')}
  emit(bytes,reportId=0,device=this){const storage=new Uint8Array(bytes.length+11);storage.set(bytes,7);this.dispatchEvent(Object.assign(new Event('inputreport'),{device,reportId,data:new DataView(storage.buffer,7,bytes.length)}))}
  async sendReport(id,value){
    const q=Uint8Array.from(value);assert.equal(this.opened,true);assert.equal(id,0);assert.equal(q.length,32);assert.ok([0x10,0x16,0x14].includes(q[0]),'GET12/13/60/1b/SET/SAVE/setup/Feature forbidden');assert.ok(q.subarray(1).every(v=>v===0),'all selectors/padding zero');
    this.sends.push(q);if(await this.onSend?.(q)===false)return;
    const r=Uint8Array.from(q[0]===0x10?this.firmware:q[0]===0x16?this.active:this.polling);if(await this.onReply?.(r,q)===false)return;this.emit(r);
  }
}
