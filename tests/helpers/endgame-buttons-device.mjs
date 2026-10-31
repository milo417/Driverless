import assert from 'node:assert/strict';

// Literal original A0/A1 layout. No production codec imports or generated expectations.
export function endgameButtonsBody() {
  const bytes=Uint8Array.from({length:1024},(_,i)=>(i*37+19)%256);
  bytes[5]=8;bytes[9]=1;bytes[11]=0;bytes[12]=0;bytes[14]=3;bytes[111]=0;bytes[113]=0;
  const view=new DataView(bytes.buffer);
  for(let i=0;i<4;i++){bytes[35+5*i]=Number(i===1);view.setUint16(36+5*i,400*(i+1),true);view.setUint16(38+5*i,400*(i+1)+(i===1?50:0),true);}
  for(const [i,mask]of [1,2,4,16,8].entries())bytes.set([0,mask,0,0,0,0,0xf0+i],55+7*i);
  // Unknown auxiliary plus noncanonical wheel records must survive every edit unchanged.
  bytes.set([0x81,1,0x34,0x12,0xcd,0xab,0x69, 2,1,0,0,0,0,0x9a, 6,1,1,2,3,4,0xfe],90);
  return bytes;
}
export class EndgameButtonsDevice extends EventTarget {
  vendorId=0x3367;productId;opened=false;opens=0;closes=0;sends=[];reads=[];bytes=endgameButtonsBody();prefix=false;
  collections=[{usagePage:0xff01,usage:2,children:[],inputReports:[],outputReports:[],featureReports:[{reportId:0xa0,items:[{reportSize:8,reportCount:1040}]},{reportId:0xa1,items:[{reportSize:8,reportCount:63}]}]}];
  constructor(pid=0x1964){super();this.productId=pid;}
  async open(){this.opens++;await this.onOpen?.();this.opened=true;}
  async close(){this.opened=false;this.closes++;await this.onClose?.();}
  async sendFeatureReport(id,data){
    assert.equal(this.opened,true);const bytes=Uint8Array.from(new Uint8Array(data.buffer??data,data.byteOffset??0,data.byteLength??data.length));
    assert.ok(id===0xa0||id===0xa1);assert.equal(bytes.length,id===0xa0?1040:63);
    assert.equal(bytes[0],id===0xa0?0x11:0x12);
    if(id===0xa1)assert.ok(bytes.slice(1).every(byte=>byte===0));
    else {assert.ok(bytes.slice(1,15).every(byte=>byte===0));assert.equal(bytes[1039],0);this.bytes=bytes.slice(15,1039);}
    this.sends.push({id,bytes:bytes.slice()});await this.onSend?.(id,bytes);
  }
  async receiveFeatureReport(id){
    assert.equal(this.opened,true);this.reads.push(id);const custom=await this.onRead?.(id);if(custom)return custom;
    const length=id===0xa0?1040:63,offset=3,prefix=Number(this.prefix),bytes=new Uint8Array(length+prefix+7);
    if(prefix)bytes[offset]=id;bytes[offset+prefix]=1;
    if(id===0xa0)bytes.set(this.bytes,offset+prefix+15);
    return new DataView(bytes.buffer,offset,length+prefix);
  }
  get writes(){return this.sends.filter(row=>row.id===0xa0);}
}
