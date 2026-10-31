import assert from 'node:assert/strict';
// Own image272111678: dispatcher08007824 zero64+echo; getter90 at0800779c,
// own literal0800d320, AB0721c, AD07344, AC07310, AE0737c.
// This is a literal complete normal64 peer, not firmware/USB execution or emulation.
const report=n=>({reportId:0,items:[{reportSize:8,reportCount:n}]});
export const rival5Destiny2Channel=()=>({usagePage:0xffc0,usage:1,children:[],inputReports:[report(64)],outputReports:[report(64)],featureReports:[report(512)]});
export const RIVAL5_DESTINY2_PAIRS=Object.freeze([[0,100],[2,200],[3,300],[4,400],[5,500],[6,600],[7,700],[9,800],[10,900],[11,1000],[12,1100],[13,1200],[14,1300],[16,1400],[17,1500],[18,1600],[19,1700],[20,1800],[22,1900],[23,2000],[24,2100],[25,2200],[26,2300],[27,2400],[29,2500],[30,2600],[31,2700],[32,2800],[33,2900],[35,3000],[37,3100],[38,3200],[39,3300],[40,3400],[41,3500],[42,3600],[44,3700],[45,3800],[46,3900],[47,4000],[48,4100],[50,4200],[51,4300],[52,4400],[53,4500],[54,4600],[56,4700],[57,4800],[58,4900],[59,5000],[60,5100],[62,5200],[63,5300],[64,5400],[65,5500],[66,5600],[68,5700],[69,5800],[70,5900],[71,6000],[72,6100],[74,6200],[75,6300],[76,6400],[77,6500],[78,6600],[80,6700],[81,6800],[82,6900],[83,7000],[84,7100],[86,7200],[87,7300],[88,7400],[89,7500],[90,7600],[92,7700],[93,7800],[94,7900],[95,8000],[96,8100],[98,8200],[99,8300],[100,8400],[101,8500],[102,8600],[104,8700],[105,8800],[106,8900],[107,9000],[108,9100],[110,9200],[111,9300],[112,9400],[113,9500],[114,9600],[116,9700],[117,9800],[118,9900],[119,10000],[120,10100],[122,10200],[123,10300],[124,10400],[125,10500],[126,10600],[128,10700],[129,10800],[130,10900],[131,11000],[132,11100],[134,11200],[135,11300],[136,11400],[137,11500],[138,11600],[140,11700],[141,11800],[142,11900],[143,12000],[144,12100],[146,12200],[147,12300],[148,12400],[149,12500],[150,12600],[152,12700],[153,12800],[154,12900],[155,13000],[156,13100],[158,13200],[159,13300],[160,13400],[161,13500],[162,13600],[164,13700],[165,13800],[166,13900],[167,14000],[168,14100],[170,14200],[171,14300],[172,14400],[173,14500],[174,14600],[176,14700],[177,14800],[178,14900],[179,15000],[180,15100],[181,15200],[182,15300],[183,15400],[184,15500],[185,15600],[186,15700],[187,15800],[188,15900],[189,16000],[191,16100],[192,16200],[194,16300],[195,16400],[196,16500],[197,16600],[198,16700],[199,16800],[201,16900],[202,17000],[203,17100],[204,17200],[205,17300],[207,17400],[208,17500],[209,17600],[210,17700],[211,17800],[213,17900],[214,18000]]);
export const rival5Destiny2Frame=(...prefix)=>{const b=new Uint8Array(64);b.set(prefix);return b};
export const rival5Destiny2Kind=q=>q[0]===0x90?'version':q[0]===0xab?'polling':q[0]===0xad?'table':q[0]===0xae?'active':`slot${q[1]}`;
export class Rival5Destiny2Device extends EventTarget {
 vendorId=0x1038;productId=0x183e;productName='Synthetic Rival 5 Destiny 2';collections=[rival5Destiny2Channel()];opened=false;opens=0;closes=0;sends=[];featureCalls=0;frames=[];
 state={count:3,active:1,stages:[0,2,119,180,214],polling:3};version='1.0.16 +344d4866';
 async open(){this.opens++;await this.onOpen?.();this.opened=true}
 async close(){this.closes++;await this.onClose?.();this.opened=false}
 async sendFeatureReport(){this.featureCalls++;throw new Error('No Rival 5 Destiny 2 Feature I/O allowed')}
 async receiveFeatureReport(){this.featureCalls++;throw new Error('No Rival 5 Destiny 2 Feature I/O allowed')}
 emit(bytes,reportId=0,device=this){const storage=new Uint8Array(bytes.length+11);storage.set(bytes,7);this.dispatchEvent(Object.assign(new Event('inputreport'),{device,reportId,data:new DataView(storage.buffer,7,bytes.length)}))}
 response(q){
  const s=this.state;for(const v of [s.count,s.active,s.polling,...s.stages])assert.ok(Number.isInteger(v)&&v>=0&&v<=255,'explicit literal byte fields only');assert.equal(s.stages.length,5);
  if(q[0]===0x90)return rival5Destiny2Frame(0x90,...new TextEncoder().encode(this.version));
  if(q[0]===0xab)return rival5Destiny2Frame(0xab,s.polling);
  if(q[0]===0xad)return rival5Destiny2Frame(0xad,s.count,s.active,...s.stages);
  if(q[0]===0xae)return rival5Destiny2Frame(0xae,s.active);
  assert.equal(q[0],0xac);assert.ok(q[1]>=0&&q[1]<=4);return rival5Destiny2Frame(0xac,Number(q[1]<s.count),s.stages[q[1]]);
 }
 async sendReport(id,value){
  const q=Uint8Array.from(value);assert.equal(this.opened,true);assert.equal(id,0);assert.equal(q.length,64);assert.ok([0x90,0xab,0xad,0xac,0xae].includes(q[0]),'only own reviewed pureGETs');
  if(q[0]===0xac)assert.ok(q[1]<=4);assert.ok(q.subarray(q[0]===0xac?2:1).every(v=>v===0),'unused payload bytes zero');
  this.sends.push(q);if(await this.onSend?.(q)===false)return;
  const r=this.response(q);this.frames.push(r.slice());if(await this.onReply?.(r,q)===false)return;this.emit(r);
 }
}
// Accelerate only own requested500ms settle and10ms pacing, preserving real timeouts.
export function fastRival5Destiny2Pacing(){const original=globalThis.setTimeout;globalThis.setTimeout=(fn,ms,...args)=>original(fn,ms===500||ms===10?0:ms,...args);return()=>{globalThis.setTimeout=original}}
