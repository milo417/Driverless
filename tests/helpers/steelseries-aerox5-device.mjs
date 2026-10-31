// Independent original-native synthetic peer, NOT a hardware capture and never imports the production codec.
// Own image272111696 SHA6b18118a0f47067d05c8d46c07d2b486da6a294f6c9791ccc957230410386b97.
// VA=file+3800: firmware5d04/823c, AD5a00, AC59d0, AE5a30, AB58ec; normal EP84.
export const fixtureKind='GG118 Aerox 5 original-native-derived synthetic fixture; not a hardware capture';
const report=bytes=>({reportId:0,items:[{reportSize:8,reportCount:bytes}]});
export const aerox5Channel=()=>({usagePage:0xffc0,usage:1,children:[],inputReports:[report(64)],outputReports:[report(64)],featureReports:[report(514)]});
export const aerox5LiteralFrame=(...prefix)=>{const bytes=new Uint8Array(64);bytes.set(prefix);return bytes;};
// Literal full response: selector1 native bounded string copy, echo90 and zero padding. No TextEncoder/production helper.
export const aerox5FirmwareFrame=()=>aerox5LiteralFrame(0x90,0x31,0x2e,0x30,0x2e,0x31,0x20,0x2b,0x6c,0x6f,0x63,0x61,0x6c);
export const aerox5RoundRequests=()=>[
  aerox5LiteralFrame(0x90,1),aerox5LiteralFrame(0xad),
  aerox5LiteralFrame(0xac,0),aerox5LiteralFrame(0xac,1),aerox5LiteralFrame(0xac,2),aerox5LiteralFrame(0xac,3),aerox5LiteralFrame(0xac,4),
  aerox5LiteralFrame(0xae),aerox5LiteralFrame(0xab),aerox5LiteralFrame(0x90,1),
];
export class Aerox5Device extends EventTarget {
  vendorId=0x1038;productId=0x1850;productName='Synthetic ordinary wired Aerox 5';collections=[aerox5Channel()];
  opened=false;openCalls=0;closeCalls=0;sent=[];featureCalls=0;
  count=3;active=1;codes=[0,11,214,1,255];poll=2;firmware=aerox5FirmwareFrame();
  async open(){this.openCalls++;await this.onOpen?.();this.opened=true;}
  async close(){this.closeCalls++;await this.onClose?.();this.opened=false;}
  async sendFeatureReport(){this.featureCalls++;throw new Error('Fixture forbids Feature I/O.');}
  async receiveFeatureReport(){this.featureCalls++;throw new Error('Fixture forbids Feature I/O.');}
  emitReply(bytes,reportId=0,device=this){
    const storage=new Uint8Array(bytes.length+12);storage.set(bytes,5);
    this.dispatchEvent(Object.assign(new Event('inputreport'),{device,reportId,data:new DataView(storage.buffer,5,bytes.length)}));
  }
  async sendReport(id,data){
    if(!this.opened||id!==0||data.byteLength!==64)throw new Error('Fixture requires open ID0 64-byte normal payload.');
    const request=new Uint8Array(data.buffer,data.byteOffset,data.byteLength).slice(),opcode=request[0];
    if(![0x90,0xad,0xac,0xae,0xab].includes(opcode))throw new Error('Fixture forbids every SET/SAVE/init/memory/lighting/button/reset/upgrade operation.');
    if(request.subarray(2).some(Boolean))throw new Error('Fixture rejects nonzero request padding.');
    if(opcode===0x90?request[1]!==1:opcode===0xac?request[1]>4:request[1]!==0)throw new Error('Fixture rejects unreviewed GET selector.');
    this.sent.push(request);if(await this.onSend?.(request)===false)return;
    let reply;
    switch(opcode){
      case 0x90:reply=this.firmware.slice();break;
      case 0xad:reply=aerox5LiteralFrame(0xad,this.count,this.active,...this.codes);break;
      case 0xac:reply=aerox5LiteralFrame(0xac,Number(request[1]<this.count),this.codes[request[1]]);break;
      case 0xae:reply=aerox5LiteralFrame(0xae,this.active);break;
      case 0xab:reply=aerox5LiteralFrame(0xab,this.poll);break;
    }
    if(await this.onReply?.(reply,request)===false)return;
    this.emitReply(reply);
  }
}
