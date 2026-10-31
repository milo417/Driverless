/** Ordinary Aerox 3 Wireless Gen2 mouse1892, own272111762 image SHA-256
 * 4d619406e45419d722e4e3a8a8586edfebd7518a25f058a56523c9a235c51852.
 * Own native GET leaves, exact zeroed normal64-byte replies and own Gen2 host units.
 * Reported labels constrain revision; they do not authenticate an image or cache freshness.
 */
export const AEROX3_WIRELESS_GEN2=Object.freeze({vendorId:0x1038,productId:0x1892,model:'SteelSeries Aerox 3 Wireless Gen 2',firmware:'1.1.6',build:'3447cdbab726948e0a8a071ad722b6981ce52374',usagePage:0xffc0,usage:1,payloadBytes:64,featureBytes:512,initialSettleMs:1000,spacingMs:80,source:'https://engine.steelseriescdn.com/SteelSeriesGG118.0.0Setup.exe'});
export type Aerox3WirelessGen2ReadKind='version'|'build'|'polling'|'table'|'slot0'|'slot1'|'slot2'|'slot3'|'slot4'|'active'|'battery';
export const AEROX3_WIRELESS_GEN2_SEQUENCE:readonly Aerox3WirelessGen2ReadKind[]=Object.freeze(['version','build','polling','table','slot0','slot1','slot2','slot3','slot4','active','battery','version','build']);
const READ=Object.freeze({version:[0x90,0],build:[0x90,1],polling:[0xab],table:[0xad],slot0:[0xac,0],slot1:[0xac,1],slot2:[0xac,2],slot3:[0xac,3],slot4:[0xac,4],active:[0xae],battery:[0x92]});
const BODY=Object.freeze({version:32,build:64,polling:3,table:28,slot0:7,slot1:7,slot2:7,slot3:7,slot4:7,active:2,battery:3});
export interface Aerox3WirelessGen2StageRaw {x:number;y:number;extra:number}
export interface Aerox3WirelessGen2Snapshot {frames:Uint8Array[];countRaw:number;activeRaw:number;stageRaw:Aerox3WirelessGen2StageRaw[];wirelessPollingRaw:number;wiredPollingRaw:number;batteryStatusRaw:number;batteryValueRaw:number}
export function copyAerox3WirelessGen2Bytes(value:Uint8Array|DataView):Uint8Array {
 if(!(value instanceof Uint8Array)&&!(value instanceof DataView))throw new Error('Invalid Aerox 3 Gen2 byte view.');
 return new Uint8Array(value.buffer,value.byteOffset,value.byteLength).slice();
}
export function aerox3WirelessGen2Read(kind:Aerox3WirelessGen2ReadKind):Uint8Array {
 if(!Object.hasOwn(READ,kind))throw new Error('Unreviewed Aerox 3 Gen2 command.');
 const frame=new Uint8Array(64);frame.set(READ[kind]);return frame;
}
export function aerox3WirelessGen2BodyLength(kind:Aerox3WirelessGen2ReadKind):number {
 if(!Object.hasOwn(BODY,kind))throw new Error('Unreviewed Aerox 3 Gen2 response kind.');return BODY[kind];
}
export function aerox3WirelessGen2Decode(kind:Aerox3WirelessGen2ReadKind,value:Uint8Array|DataView):Uint8Array {
 const bytes=copyAerox3WirelessGen2Bytes(value),length=aerox3WirelessGen2BodyLength(kind);
 if(bytes.length!==64)throw new Error('Invalid Aerox 3 Gen2 response length.');
 if(bytes[0]!==READ[kind][0])throw new Error('Unexpected Aerox 3 Gen2 echoed opcode.');
 if(kind==='version'||kind==='build'){
  const expected=new Uint8Array(64);expected[0]=0x90;expected.set(new TextEncoder().encode((kind==='version'?AEROX3_WIRELESS_GEN2.firmware:AEROX3_WIRELESS_GEN2.build)+'\0'),1);
  // Own native copies request31/63 into these positions. Requests keep them zero.
  if(expected.some((v,i)=>bytes[i]!==v))throw new Error('Unreviewed Aerox 3 Gen2 firmware, build or identity framing.');
 }else if(bytes.subarray(length).some(v=>v!==0))throw new Error('Invalid Aerox 3 Gen2 reserved response bytes.');
 return bytes;
}
const u16=(bytes:Uint8Array,offset:number)=>bytes[offset]|(bytes[offset+1]<<8);
export function aerox3WirelessGen2Snapshot(values:readonly Uint8Array[]):Aerox3WirelessGen2Snapshot {
 if(values.length!==13)throw new Error('Incomplete Aerox 3 Gen2 read round.');
 const frames=AEROX3_WIRELESS_GEN2_SEQUENCE.map((kind,i)=>aerox3WirelessGen2Decode(kind,values[i])),table=frames[3];
 const countRaw=table[1],activeRaw=table[2],stageRaw=Array.from({length:5},(_,i)=>({x:u16(table,3+5*i),y:u16(table,5+5*i),extra:table[7+5*i]}));
 for(let i=0;i<5;i++){const slot=frames[4+i],row=stageRaw[i];if(slot[1]!==Number(countRaw>i)||u16(slot,2)!==row.x||u16(slot,4)!==row.y||slot[6]!==row.extra)throw new Error('Aerox 3 Gen2 independent slot readback disagrees with the full table.');}
 if(frames[9][1]!==activeRaw)throw new Error('Aerox 3 Gen2 independent active slot disagrees with the full table.');
 return {frames,countRaw,activeRaw,stageRaw,wirelessPollingRaw:frames[2][1],wiredPollingRaw:frames[2][2],batteryStatusRaw:frames[10][1],batteryValueRaw:frames[10][2]};
}
export function aerox3WirelessGen2SameSnapshot(a:Aerox3WirelessGen2Snapshot,b:Aerox3WirelessGen2Snapshot):boolean {
 if(a.frames.length!==13||b.frames.length!==13)return false;
 return AEROX3_WIRELESS_GEN2_SEQUENCE.every((kind,n)=>{
  try{const aa=aerox3WirelessGen2Decode(kind,a.frames[n]),bb=aerox3WirelessGen2Decode(kind,b.frames[n]);return kind==='battery'||aa.every((v,i)=>v===bb[i]);}catch{return false;}
 });
}
export function aerox3WirelessGen2NominalDpi(raw:number):number|null {return Number.isInteger(raw)&&raw>=50&&raw<=26000&&raw%50===0?raw:null;}
export function aerox3WirelessGen2NominalWiredPolling(raw:number):1000|500|250|125|null {switch(raw){case 2:return 1000;case 3:return 500;case 4:return 250;case 5:return 125;default:return null;}}
/** Host-label projection only: status1 is "charging", status0/2 are other known labels. */
export function aerox3WirelessGen2CachedBattery(status:number,value:number):{percent:number;charging:boolean}|null {
 if(!Number.isInteger(status)||!Number.isInteger(value)||status<0||status>255||value<0||value>255)throw new Error('Invalid Aerox 3 Gen2 cached battery bytes.');
 return status<=2&&value<=100?{percent:value,charging:status===1}:null;
}
