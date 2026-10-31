/** Own original ordinary Aerox 3 Wireless mouse1038:183A, image272111674 v1.11.4.
 * SHA256 17022faba8b60397f7902dfca13c6f3ae895a503d6b874a550b2bc6d393ac917.
 * Own GET90/AB/AC/AD/AE/92 and original183A configuration4020→47578/explicit
 * truemove-air include establish these bodies/units. Builder8190ec copies only the
 * logical prefix into persistent64B scratch; normal transport is source-qualified.
 */
export const AEROX3_WIRELESS=Object.freeze({vendorId:0x1038,productId:0x183a,model:'SteelSeries Aerox 3 Wireless',firmware:'1.11.4',build:'47659821e519b8a32ec220d3d9e882142dfa0668',usagePage:0xffc0,usage:1,payloadBytes:64,featureBytes:512,initialSettleMs:1000,spacingMs:1,source:'https://engine.steelseriescdn.com/SteelSeriesGG118.0.0Setup.exe'});
export type Aerox3WirelessReadKind='version'|'build'|'polling'|'table'|'slot0'|'slot1'|'slot2'|'slot3'|'slot4'|'active'|'battery';
// GET 0x92 reads the firmware's cached status. Keep it inside the version/build bookends.
export const AEROX3_WIRELESS_SEQUENCE:readonly Aerox3WirelessReadKind[]=Object.freeze(['version','build','polling','table','slot0','slot1','slot2','slot3','slot4','active','battery','version','build']);
const READ=Object.freeze({version:[0x90,0],build:[0x90,1],polling:[0xab],table:[0xad],slot0:[0xac,0],slot1:[0xac,1],slot2:[0xac,2],slot3:[0xac,3],slot4:[0xac,4],active:[0xae],battery:[0x92]});
const BODY=Object.freeze({version:7,build:41,polling:2,table:8,slot0:3,slot1:3,slot2:3,slot3:3,slot4:3,active:2,battery:2});
const CPI_CODES:readonly number[]=Object.freeze([0,2,3,4,5,6,7,9,10,11,12,13,14,16,17,18,19,20,22,23,24,25,26,27,29,30,31,32,33,35,37,38,39,40,41,42,44,45,46,47,48,50,51,52,53,54,56,57,58,59,60,62,63,64,65,66,68,69,70,71,72,74,75,76,77,78,80,81,82,83,84,86,87,88,89,90,92,93,94,95,96,98,99,100,101,102,104,105,106,107,108,110,111,112,113,114,116,117,118,119,120,122,123,124,125,126,128,129,130,131,132,134,135,136,137,138,140,141,142,143,144,146,147,148,149,150,152,153,154,155,156,158,159,160,161,162,164,165,166,167,168,170,171,172,173,174,176,177,178,179,180,181,182,183,184,185,186,187,188,189,191,192,194,195,196,197,198,199,201,202,203,204,205,207,208,209,210,211,213,214]);
export interface Aerox3WirelessSnapshot {frames:Uint8Array[];countRaw:number;activeRaw:number;stageRaw:number[];pollingRaw:number;batteryRaw:number}
/** The low seven bits are a source-derived cache code, not a measured percentage. */
export function aerox3WirelessCachedBattery(raw:number):{levelRaw:number;charging:boolean;percent:number|null} {
  if(!Number.isInteger(raw)||raw<0||raw>255)throw new Error('Invalid Aerox 3 Wireless cached battery byte.');
  const levelRaw=raw&0x7f;
  return {levelRaw,charging:(raw&0x80)!==0,percent:levelRaw>=1&&levelRaw<=21?5*(levelRaw-1):null};
}
export function copyAerox3WirelessBytes(value:Uint8Array|DataView):Uint8Array {
  if(!(value instanceof Uint8Array)&&!(value instanceof DataView))throw new Error('Invalid Aerox 3 Wireless byte view.');
  return new Uint8Array(value.buffer,value.byteOffset,value.byteLength).slice();
}
export function aerox3WirelessRead(kind:Aerox3WirelessReadKind):Uint8Array {
  if(!Object.hasOwn(READ,kind))throw new Error('Unreviewed Aerox 3 Wireless command.');
  const frame=new Uint8Array(64);frame.set(READ[kind]);return frame;
}
export function aerox3WirelessBodyLength(kind:Aerox3WirelessReadKind):number {
  if(!Object.hasOwn(BODY,kind))throw new Error('Unreviewed Aerox 3 Wireless response kind.');return BODY[kind];
}
export function aerox3WirelessDecode(kind:Aerox3WirelessReadKind,value:Uint8Array|DataView):Uint8Array {
  const bytes=copyAerox3WirelessBytes(value);aerox3WirelessBodyLength(kind);
  if(bytes.length!==64)throw new Error('Invalid Aerox 3 Wireless response length.');
  if(kind==='version'||kind==='build'){
    const expected=new TextEncoder().encode((kind==='version'?AEROX3_WIRELESS.firmware:AEROX3_WIRELESS.build)+'\0');
    if(expected.some((v,i)=>bytes[i]!==v))throw new Error('Unreviewed Aerox 3 Wireless reported firmware or build label.');
  }else if(bytes[0]!==READ[kind][0])throw new Error('Unexpected Aerox 3 Wireless echoed opcode.');
  // Bytes after the exact logical body remain unqualified persistent transport history.
  return bytes;
}
export function aerox3WirelessSnapshot(values:readonly Uint8Array[]):Aerox3WirelessSnapshot {
  if(values.length!==13)throw new Error('Incomplete Aerox 3 Wireless read round.');
  const frames=AEROX3_WIRELESS_SEQUENCE.map((kind,index)=>aerox3WirelessDecode(kind,values[index]));
  const table=frames[3],countRaw=table[1],activeRaw=table[2],stageRaw=Array.from(table.slice(3,8));
  for(let i=0;i<5;i++)if(frames[i+4][1]!==Number(countRaw>i)||frames[i+4][2]!==stageRaw[i])throw new Error('Aerox 3 Wireless independent slot readback disagrees with the full table.');
  if(frames[9][1]!==activeRaw)throw new Error('Aerox 3 Wireless independent active slot disagrees with the full table.');
  return{frames,countRaw,activeRaw,stageRaw,pollingRaw:frames[2][1],batteryRaw:frames[10][1]};
}
export function aerox3WirelessSameSnapshot(a:Aerox3WirelessSnapshot,b:Aerox3WirelessSnapshot):boolean {
  return a.frames.length===13&&b.frames.length===13&&AEROX3_WIRELESS_SEQUENCE.every((kind,n)=>{
    const length=aerox3WirelessBodyLength(kind);
    if(a.frames[n].length!==64||b.frames[n].length!==64)return false;
    // Cached power can change naturally between otherwise identical settings rounds.
    if(kind==='battery')return a.frames[n][0]===0x92&&b.frames[n][0]===0x92;
    return a.frames[n].subarray(0,length).every((v,i)=>v===b.frames[n][i]);
  });
}
export function aerox3WirelessNominalDpi(raw:number):number|null {
  if(!Number.isInteger(raw))return null;const i=CPI_CODES.indexOf(raw);return i<0?null:100*(i+1);
}
export function aerox3WirelessNominalPolling(raw:number):1000|500|250|125|null {
  switch(raw){case 0:return 1000;case 1:return 500;case 2:return 250;case 3:return 125;default:return null;}
}
