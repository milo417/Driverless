// Independent Sensei original-native oracle: SHA78a8b9a844b05a8ac3cffbe234679104905a01651864bc50ed46d9a411c7d91d.
// Own GET92 at08003522, D3 at08002b70 reads RAM20000845/846, D6 at08002b38 reads20000844.
// No production codec import or physical capture.
export const fixtureKind='GG118 original Sensei 310 native-derived synthetic fixture; not a hardware capture';
const report=count=>({reportId:0,items:[{reportSize:8,reportCount:count}]});
export const sensei310Channel=()=>({usagePage:0xffc0,usage:1,children:[],inputReports:[report(64)],outputReports:[report(64)],featureReports:[report(262)]});
const frame=(...prefix)=>{const bytes=new Uint8Array(64);bytes.set(prefix);return bytes;};
export class Sensei310Device extends EventTarget {
  vendorId=0x1038;productId=0x1722;productName='Synthetic ordinary wired Sensei 310';collections=[sensei310Channel()];
  opened=false;openCalls=0;closeCalls=0;sent=[];
  firmware=[0x24,0x01];active=2;units=[7,15];poll=3;mode=1;rgbTick=0;
  async open(){this.openCalls++;await this.onOpen?.();this.opened=true;}
  async close(){this.closeCalls++;await this.onClose?.();this.opened=false;}
  emitReply(bytes,reportId=0,device=this){
    const storage=new Uint8Array(bytes.length+12);storage.set(bytes,5);
    this.dispatchEvent(Object.assign(new Event('inputreport'),{device,reportId,data:new DataView(storage.buffer,5,bytes.length)}));
  }
  async sendReport(id,data){
    if(!this.opened||id!==0||data.length!==64)throw new Error('Fixture requires open report 0 and exactly 64 payload bytes');
    const request=Uint8Array.from(data),command=request[0];
    if(![0x90,0x92,0xd3,0xd4,0xd6,0xfd].includes(command))throw new Error('Fixture refuses all SET/SAVE/memory/reset/update commands');
    if(request[1]!==0||request.subarray(command===0xd3?3:2).some(byte=>byte!==0))throw new Error('Fixture rejects nonzero selector or padding');
    if(command===0xd3&&request[2]!==1&&request[2]!==2)throw new Error('Fixture requires one-based stage at request[2]');
    this.sent.push(request);if(await this.onSend?.(request)===false)return;
    let reply;
    switch(command){
      case 0x90:reply=frame(...this.firmware);break;
      case 0x92:
        // Native bytes[0] is the literal one, not this.poll. RGB changes independently.
        reply=frame(1,this.active,this.units[0],0,this.units[1],0);
        this.rgbTick++;for(let i=6;i<12;i++)reply[i]=(this.rgbTick+i*11)&255;
        break;
      case 0xd3:reply=frame(this.units[request[2]-1]);break;
      case 0xd4:reply=frame(this.poll);break;
      case 0xd6:reply=frame(this.active);break;
      case 0xfd:reply=frame(this.mode);break;
    }
    if(await this.onReply?.(reply,request)===false)return;
    this.emitReply(reply);
  }
}
