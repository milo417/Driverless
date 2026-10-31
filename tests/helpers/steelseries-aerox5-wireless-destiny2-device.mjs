import assert from 'node:assert/strict';
// Own272111710 GET leaves and configuration49126→84929→47578 exact pairs.
// Literal complete report-ID stripping witness, not USB/firmware emulation.
// Own819148 copies logical prefixes into persistent64B scratch; cache0 is unknown.
const report=n=>({reportId:0,items:[{reportSize:8,reportCount:n}]});
export const aerox5WirelessDestiny2Channel=()=>({usagePage:0xffc0,usage:1,children:[],inputReports:[report(64)],outputReports:[report(64)],featureReports:[report(512)]});
export const AEROX5_WIRELESS_DESTINY2_PAIRS=Object.freeze([[0,100],[2,200],[3,300],[4,400],[5,500],[6,600],[7,700],[9,800],[10,900],[11,1000],[12,1100],[13,1200],[14,1300],[16,1400],[17,1500],[18,1600],[19,1700],[20,1800],[22,1900],[23,2000],[24,2100],[25,2200],[26,2300],[27,2400],[29,2500],[30,2600],[31,2700],[32,2800],[33,2900],[35,3000],[37,3100],[38,3200],[39,3300],[40,3400],[41,3500],[42,3600],[44,3700],[45,3800],[46,3900],[47,4000],[48,4100],[50,4200],[51,4300],[52,4400],[53,4500],[54,4600],[56,4700],[57,4800],[58,4900],[59,5000],[60,5100],[62,5200],[63,5300],[64,5400],[65,5500],[66,5600],[68,5700],[69,5800],[70,5900],[71,6000],[72,6100],[74,6200],[75,6300],[76,6400],[77,6500],[78,6600],[80,6700],[81,6800],[82,6900],[83,7000],[84,7100],[86,7200],[87,7300],[88,7400],[89,7500],[90,7600],[92,7700],[93,7800],[94,7900],[95,8000],[96,8100],[98,8200],[99,8300],[100,8400],[101,8500],[102,8600],[104,8700],[105,8800],[106,8900],[107,9000],[108,9100],[110,9200],[111,9300],[112,9400],[113,9500],[114,9600],[116,9700],[117,9800],[118,9900],[119,10000],[120,10100],[122,10200],[123,10300],[124,10400],[125,10500],[126,10600],[128,10700],[129,10800],[130,10900],[131,11000],[132,11100],[134,11200],[135,11300],[136,11400],[137,11500],[138,11600],[140,11700],[141,11800],[142,11900],[143,12000],[144,12100],[146,12200],[147,12300],[148,12400],[149,12500],[150,12600],[152,12700],[153,12800],[154,12900],[155,13000],[156,13100],[158,13200],[159,13300],[160,13400],[161,13500],[162,13600],[164,13700],[165,13800],[166,13900],[167,14000],[168,14100],[170,14200],[171,14300],[172,14400],[173,14500],[174,14600],[176,14700],[177,14800],[178,14900],[179,15000],[180,15100],[181,15200],[182,15300],[183,15400],[184,15500],[185,15600],[186,15700],[187,15800],[188,15900],[189,16000],[191,16100],[192,16200],[194,16300],[195,16400],[196,16500],[197,16600],[198,16700],[199,16800],[201,16900],[202,17000],[203,17100],[204,17200],[205,17300],[207,17400],[208,17500],[209,17600],[210,17700],[211,17800],[213,17900],[214,18000]]);
export const aerox5WirelessDestiny2Frame=(...prefix)=>{const b=new Uint8Array(64);b.set(prefix);return b};
export const aerox5WirelessDestiny2Kind=q=>q[0]===0x90?(q[1]===0?'version':'build'):q[0]===0xab?'polling':q[0]===0xad?'table':q[0]===0xae?'active':q[0]===0x92?'battery':`slot${q[1]}`;
export class Aerox5WirelessDestiny2Device extends EventTarget {
  vendorId=0x1038;productId=0x185e;productName='Synthetic Aerox 5 Wireless Destiny 2 mouse viaUSB';collections=[aerox5WirelessDestiny2Channel()];opened=false;opens=0;closes=0;sends=[];featureCalls=0;
  state={count:3,active:1,stages:[0,2,119,180,214],polling:2,battery:11};version='1.11.4';build='47659821e519b8a32ec220d3d9e882142dfa0668';
  nativeReceived=[];
  scratch=Uint8Array.from({length:64},(_,i)=>(0xa7+37*i)&255);frames=[];
  async open(){this.opens++;await this.onOpen?.();this.opened=true}
  async close(){this.closes++;await this.onClose?.();this.opened=false}
  async sendFeatureReport(){this.featureCalls++;throw new Error('No Aerox 5 Wireless Destiny 2 Feature I/O allowed')}
  async receiveFeatureReport(){this.featureCalls++;throw new Error('No Aerox 5 Wireless Destiny 2 Feature I/O allowed')}
  emit(bytes,reportId=0,device=this){const storage=new Uint8Array(bytes.length+11);storage.set(bytes,7);this.dispatchEvent(Object.assign(new Event('inputreport'),{device,reportId,data:new DataView(storage.buffer,7,bytes.length)}))}
  response(q){
    const s=this.state;for(const v of [s.count,s.active,s.polling,s.battery,...s.stages])assert.ok(Number.isInteger(v)&&v>=0&&v<=255,'literal peer requires explicit byte fields, no coercion/defaults');assert.equal(s.stages.length,5);let body;
    if(q[0]===0x90){assert.ok(q[1]===0||q[1]===1);body=new TextEncoder().encode((q[1]===0?this.version:this.build)+'\0');}
    else if(q[0]===0xab)body=Uint8Array.of(0xab,s.polling);
    else if(q[0]===0xad)body=Uint8Array.of(0xad,s.count,s.active,...s.stages);
    else if(q[0]===0xae)body=Uint8Array.of(0xae,s.active);
    else if(q[0]===0x92)body=Uint8Array.of(0x92,s.battery);
    else {assert.equal(q[0],0xac);assert.ok(q[1]>=0&&q[1]<=4);body=Uint8Array.of(0xac,Number(s.count>q[1]),s.stages[q[1]]);}
    this.scratch.set(body);return this.scratch.slice();
  }
  async sendReport(id,value){
    const q=Uint8Array.from(value);assert.equal(this.opened,true);assert.equal(id,0);assert.equal(q.length,64);assert.ok([0x90,0xab,0xad,0xac,0xae,0x92].includes(q[0]),'only reviewed pureGET allowlist');
    if(q[0]===0x90)assert.ok(q[1]===0||q[1]===1);else if(q[0]===0xac)assert.ok(q[1]<=4);
    assert.ok(q.subarray(q[0]===0x90||q[0]===0xac?2:1).every(v=>v===0),'unused payloadbytes zero');
    this.sends.push(q);if(await this.onSend?.(q)===false)return;
    // Literal own USB callback1c7b8 receives static65: [reportId,...64-body], strips ID; dispatcher directly reads request RAM (no snapshot-copy prologue claimed).
    // This models only complete valid framing, not an actual-count or hardware-fault guarantee.
    const native=Uint8Array.of(id,...q);this.nativeReceived.push(native);
    const r=this.response(native.slice(1));this.frames.push(r.slice());if(await this.onReply?.(r,q)===false)return;this.emit(r);
  }
}

// Accelerate only the explicitly requested software pacing; timeout timers stay real.
export function fastAerox5WirelessDestiny2Pacing(){const original=globalThis.setTimeout;globalThis.setTimeout=(fn,ms,...args)=>original(fn,ms===1000?0:ms,...args);return()=>{globalThis.setTimeout=original}}
