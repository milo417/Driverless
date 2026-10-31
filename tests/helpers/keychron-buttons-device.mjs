// Independent literal M6 transport fixture, extracted from existing button tests.
export const keychronButtonIndices=[0,2,1,4,3,9,8,10,11,14,13];
export const keychronButtonFrame=(...prefix)=>{const b=new Uint8Array(63);b.set(prefix);return b;};
const report=(reportId,reportCount)=>({reportId,items:[{reportSize:8,reportCount}]});
export class KeychronButtonsDevice extends EventTarget {
  vendorId=0x3434;productId=0xd060;opened=false;closes=0;sent=[];ignore=false;
  collections=[{usagePage:0xffc1,usage:1,children:[],featureReports:[],inputReports:[report(0xb4,63),report(0xb6,20)],outputReports:[report(0xb3,63),report(0xb5,20)]}];
  status=(()=>{const b=keychronButtonFrame(6,0,0x10);b[3]=0x10;b[16]=5;b[42]=50;b[15]=0x55;b[18]=10;b[19]=75;b.set([0,1,2],43);b[49]=3;b[52]=1;[400,800,1600,3200,5000].forEach((v,i)=>new DataView(b.buffer).setUint16(5+2*i,v,true));return b;})();
  buttons=new Map(keychronButtonIndices.map(index=>[index,keychronButtonFrame(0x62,index)]));
  receiver=Uint8Array.of(3,1,0x34,0x34,0x60,0xd0,1,...Array(13).fill(0));
  async open(){this.opened=true;}
  async close(){this.closes++;this.opened=false;}
  emit(id,bytes){const storage=new Uint8Array(bytes.length+8);storage.set(bytes,4);this.dispatchEvent(Object.assign(new Event('inputreport'),{device:this,reportId:id,data:new DataView(storage.buffer,4,bytes.length)}));}
  async sendReport(id,data){
    const q=Uint8Array.from(data);this.sent.push({id,q});if(await this.onSend?.(id,q)===false)return;
    let reply;
    if(id===0xb3&&q[0]===6)reply=this.status.slice();
    else if(id===0xb3&&q[0]===0x62)reply=this.buttons.get(q[1]).slice();
    else if(id===0xb3&&q[0]===0x52){if(!this.ignore){const r=q.slice();r[0]=0x62;r[2]=this.buttons.get(q[1])[2];this.buttons.set(q[1],r);}reply=keychronButtonFrame(0xe4,0,0x52);}
    else if(id===0xb5&&q[0]===2){reply=new Uint8Array(20);reply.set([2,5,0,0x34,0x34,0x60,0xd0]);reply[9]=q[1];}
    else if(id===0xb5&&q[0]===3)reply=this.receiver.slice();
    else if(id===0xb5&&q[0]===10){reply=new Uint8Array(20);reply.set([10,2,this.status[18]]);}
    else if(id===0xb5&&q[0]===0x40){for(let i=2;i<=4;i++)this.status[i]=(this.status[i]&0xf0)|q[i-1];this.status.set(q.slice(4,14),5);reply=new Uint8Array(20);reply[0]=0x40;}
    else throw new Error('Unexpected fixture request.');
    if(await this.onReply?.(reply,q)===false)return;this.emit(id===0xb3?0xb4:0xb6,reply);
  }
  writes(){return this.sent.filter(({q})=>q[0]===0x52);}
}
