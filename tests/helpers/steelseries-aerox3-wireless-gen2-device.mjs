import assert from 'node:assert/strict';
// Own272111762 source-derived literal peer. No production codec imports or vendor execution.
// 1d0c4 strips native reportID0; normal81afc8 clears64 before copying each logical body.
const report=n=>({reportId:0,items:[{reportSize:8,reportCount:n}]});
export const aerox3Gen2Channel=()=>({usagePage:0xffc0,usage:1,children:[],inputReports:[report(64)],outputReports:[report(64)],featureReports:[report(512)]});
export const aerox3Gen2Frame=(...prefix)=>{const b=new Uint8Array(64);b.set(prefix);return b;};
export const AEROX3_GEN2_REQUESTS=Object.freeze([[144,0],[144,1],[171],[173],[172,0],[172,1],[172,2],[172,3],[172,4],[174],[146],[144,0],[144,1]]);
export const aerox3Gen2Kind=q=>q[0]===144?(q[1]===0?'version':'build'):q[0]===171?'polling':q[0]===173?'table':q[0]===174?'active':q[0]===146?'battery':`slot${q[1]}`;
export const put16=(b,n,v)=>{b[n]=v&255;b[n+1]=(v>>>8)&255;};
export class Aerox3Gen2Device extends EventTarget {
 vendorId=0x1038;productId=0x1892;productName='Synthetic ordinary Aerox3 Wireless Gen2';collections=[aerox3Gen2Channel()];opened=false;opens=0;closes=0;featureCalls=0;sends=[];frames=[];nativeReceived=[];
 state={count:3,active:1,rows:[{x:400,y:500,extra:1},{x:800,y:1200,extra:2},{x:1600,y:1600,extra:0},{x:3200,y:6400,extra:255},{x:26000,y:50,extra:99}],wireless:1,wired:3,status:0,percent:50};
 version='1.1.6';build='3447cdbab726948e0a8a071ad722b6981ce52374';
 async open(){this.opens++;await this.onOpen?.();this.opened=true;}
 async close(){this.closes++;await this.onClose?.();this.opened=false;}
 async sendFeatureReport(){this.featureCalls++;throw Error('Feature I/O excluded');}
 async receiveFeatureReport(){this.featureCalls++;throw Error('Feature I/O excluded');}
 emit(bytes,reportId=0,device=this){const storage=new Uint8Array(bytes.length+11);storage.set(bytes,7);this.dispatchEvent(Object.assign(new Event('inputreport'),{device,reportId,data:new DataView(storage.buffer,7,bytes.length)}));}
 response(q){const b=new Uint8Array(64),s=this.state;b[0]=q[0];
  if(q[0]===144){b.set(new TextEncoder().encode((q[1]===0?this.version:this.build)+'\0'),1);if(q[1]===0)b[31]=q[31];else{b[62]=0;b[63]=q[63];}}
  else if(q[0]===171){b[1]=s.wireless;b[2]=s.wired;}
  else if(q[0]===173){b[1]=s.count;b[2]=s.active;for(let i=0;i<5;i++){put16(b,3+5*i,s.rows[i].x);put16(b,5+5*i,s.rows[i].y);b[7+5*i]=s.rows[i].extra;}}
  else if(q[0]===172){const row=s.rows[q[1]];b[1]=Number(s.count>q[1]);put16(b,2,row.x);put16(b,4,row.y);b[6]=row.extra;}
  else if(q[0]===174)b[1]=s.active;
  else if(q[0]===146){b[1]=s.status;b[2]=s.percent;}
  else throw Error('Unreviewed literal reply');return b;
 }
 async sendReport(id,value){const q=Uint8Array.from(value);assert.equal(this.opened,true);assert.equal(id,0);assert.equal(q.length,64);assert.ok([144,171,173,172,174,146].includes(q[0]));if(q[0]===144)assert.ok(q[1]===0||q[1]===1);if(q[0]===172)assert.ok(q[1]<5);assert.ok(q.subarray(q[0]===144||q[0]===172?2:1).every(v=>v===0));this.sends.push(q);if(await this.onSend?.(q)===false)return;
  const native=Uint8Array.of(id,...q);this.nativeReceived.push(native);const r=this.response(native.slice(1));this.frames.push(r.slice());if(await this.onReply?.(r,q)===false)return;this.emit(r);
 }
}
// Accelerates only the two explicit source-policy pacing delays in this test worker.
// I/O timeouts use other values. This makes no physical timing or firmware claim.
export function fastAerox3Gen2Pacing(){const original=globalThis.setTimeout;globalThis.setTimeout=(fn,ms,...args)=>original(fn,ms===80||ms===1000?0:ms,...args);return()=>{globalThis.setTimeout=original;};}
