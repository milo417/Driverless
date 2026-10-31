// Controlled peer for the source-derived native identity contract, not a capture.
export const dellMs3220InfoChannel=()=>({usagePage:0xff01,usage:1,children:[],inputReports:[],outputReports:[],featureReports:[{reportId:8,items:[{reportSize:8,reportCount:31}]}]});
export class DellMs3220InfoDevice extends EventTarget {
  vendorId=0x413c;productId=0x250e;productName='Synthetic Dell MS3220';collections=[dellMs3220InfoChannel()];opened=false;
  opens=0;closes=0;sends=[];gets=[];lastSendCompleted=0;
  identity=Uint8Array.from([8,1,0x34,0x12,0xa5,0x3f,0x52,0xc5,0x86,0xb7,0xb8,...Array.from({length:21},(_,i)=>0x80+i)]);
  async open(){this.opens++;await this.onOpen?.();this.opened=true;}
  async close(){this.closes++;await this.onClose?.();this.opened=false;}
  async sendFeatureReport(id,data){
    if(!this.opened)throw new Error('Synthetic closed send');
    const row={id,bytes:Uint8Array.from(new Uint8Array(data.buffer??data,data.byteOffset??0,data.byteLength))};this.sends.push(row);await this.onSend?.(row);this.lastSendCompleted=performance.now();
  }
  async receiveFeatureReport(id){
    if(!this.opened)throw new Error('Synthetic closed receive');
    this.gets.push({id,delay:performance.now()-this.lastSendCompleted});
    const bytes=this.identity.slice(),override=await this.onReceive?.(bytes);if(override!==undefined)return override;
    // A nonzero offset detects accidental parsing of the backing buffer.
    const backing=new Uint8Array(40).fill(0xee);backing.set(bytes,4);return new DataView(backing.buffer,4,bytes.length);
  }
}
