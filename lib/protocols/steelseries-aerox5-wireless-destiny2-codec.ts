/** Own Aerox 5 Wireless Destiny 2 mouse1038:185E, image272111710 v1.11.4.
 * SHA256 da74d5866853b65ca5c0e5ab7c04716190d05ebf9f2a17ffabab94f7a5097bd1.
 * Own GET90/AB/AC/AD/AE/92 and configuration49126→84929→47578/explicit
 * include qualify these bodies/units. Builder819148 retains opaque64B tails.
 * Own normal host requests1000ms settle/1ms spacing; reported labels are gates.
 */
export const AEROX5_WIRELESS_DESTINY2=Object.freeze({vendorId:0x1038,productId:0x185e,model:'SteelSeries Aerox 5 Wireless Destiny 2',firmware:'1.11.4',build:'47659821e519b8a32ec220d3d9e882142dfa0668',usagePage:0xffc0,usage:1,payloadBytes:64,featureBytes:512,initialSettleMs:1000,spacingMs:1,source:'https://engine.steelseriescdn.com/SteelSeriesGG118.0.0Setup.exe'});
export type Aerox5WirelessDestiny2ReadKind='version'|'build'|'polling'|'table'|'slot0'|'slot1'|'slot2'|'slot3'|'slot4'|'active'|'battery';
// GET 0x92 reads the firmware's cached status. Keep it inside the version/build bookends.
export const AEROX5_WIRELESS_DESTINY2_SEQUENCE:readonly Aerox5WirelessDestiny2ReadKind[]=Object.freeze(['version','build','polling','table','slot0','slot1','slot2','slot3','slot4','active','battery','version','build']);
const READ=Object.freeze({version:[0x90,0],build:[0x90,1],polling:[0xab],table:[0xad],slot0:[0xac,0],slot1:[0xac,1],slot2:[0xac,2],slot3:[0xac,3],slot4:[0xac,4],active:[0xae],battery:[0x92]});
const BODY=Object.freeze({version:7,build:41,polling:2,table:8,slot0:3,slot1:3,slot2:3,slot3:3,slot4:3,active:2,battery:2});
const CPI_CODES:readonly number[]=Object.freeze([0,2,3,4,5,6,7,9,10,11,12,13,14,16,17,18,19,20,22,23,24,25,26,27,29,30,31,32,33,35,37,38,39,40,41,42,44,45,46,47,48,50,51,52,53,54,56,57,58,59,60,62,63,64,65,66,68,69,70,71,72,74,75,76,77,78,80,81,82,83,84,86,87,88,89,90,92,93,94,95,96,98,99,100,101,102,104,105,106,107,108,110,111,112,113,114,116,117,118,119,120,122,123,124,125,126,128,129,130,131,132,134,135,136,137,138,140,141,142,143,144,146,147,148,149,150,152,153,154,155,156,158,159,160,161,162,164,165,166,167,168,170,171,172,173,174,176,177,178,179,180,181,182,183,184,185,186,187,188,189,191,192,194,195,196,197,198,199,201,202,203,204,205,207,208,209,210,211,213,214]);
export interface Aerox5WirelessDestiny2Snapshot {frames:Uint8Array[];countRaw:number;activeRaw:number;stageRaw:number[];pollingRaw:number;batteryRaw:number}
/** The low seven bits are a source-derived cache code, not a measured percentage. */
export function aerox5WirelessDestiny2CachedBattery(raw:number):{levelRaw:number;charging:boolean;percent:number|null} {
  if(!Number.isInteger(raw)||raw<0||raw>255)throw new Error('Invalid Aerox 5 Wireless Destiny 2 cached battery byte.');
  const levelRaw=raw&0x7f;
  return {levelRaw,charging:(raw&0x80)!==0,percent:levelRaw>=1&&levelRaw<=21?5*(levelRaw-1):null};
}
export function copyAerox5WirelessDestiny2Bytes(value:Uint8Array|DataView):Uint8Array {
  if(!(value instanceof Uint8Array)&&!(value instanceof DataView))throw new Error('Invalid Aerox 5 Wireless Destiny 2 byte view.');
  return new Uint8Array(value.buffer,value.byteOffset,value.byteLength).slice();
}
export function aerox5WirelessDestiny2Read(kind:Aerox5WirelessDestiny2ReadKind):Uint8Array {
  if(!Object.hasOwn(READ,kind))throw new Error('Unreviewed Aerox 5 Wireless Destiny 2 command.');
  const frame=new Uint8Array(64);frame.set(READ[kind]);return frame;
}
export function aerox5WirelessDestiny2BodyLength(kind:Aerox5WirelessDestiny2ReadKind):number {
  if(!Object.hasOwn(BODY,kind))throw new Error('Unreviewed Aerox 5 Wireless Destiny 2 response kind.');return BODY[kind];
}
export function aerox5WirelessDestiny2Decode(kind:Aerox5WirelessDestiny2ReadKind,value:Uint8Array|DataView):Uint8Array {
  const bytes=copyAerox5WirelessDestiny2Bytes(value);aerox5WirelessDestiny2BodyLength(kind);
  if(bytes.length!==64)throw new Error('Invalid Aerox 5 Wireless Destiny 2 response length.');
  if(kind==='version'||kind==='build'){
    const expected=new TextEncoder().encode((kind==='version'?AEROX5_WIRELESS_DESTINY2.firmware:AEROX5_WIRELESS_DESTINY2.build)+'\0');
    if(expected.some((v,i)=>bytes[i]!==v))throw new Error('Unreviewed Aerox 5 Wireless Destiny 2 reported firmware or build label.');
  }else if(bytes[0]!==READ[kind][0])throw new Error('Unexpected Aerox 5 Wireless Destiny 2 echoed opcode.');
  // Bytes after the exact logical body remain unqualified persistent transport history.
  return bytes;
}
export function aerox5WirelessDestiny2Snapshot(values:readonly Uint8Array[]):Aerox5WirelessDestiny2Snapshot {
  if(values.length!==13)throw new Error('Incomplete Aerox 5 Wireless Destiny 2 read round.');
  const frames=AEROX5_WIRELESS_DESTINY2_SEQUENCE.map((kind,index)=>aerox5WirelessDestiny2Decode(kind,values[index]));
  const table=frames[3],countRaw=table[1],activeRaw=table[2],stageRaw=Array.from(table.slice(3,8));
  for(let i=0;i<5;i++)if(frames[i+4][1]!==Number(countRaw>i)||frames[i+4][2]!==stageRaw[i])throw new Error('Aerox 5 Wireless Destiny 2 independent slot readback disagrees with the full table.');
  if(frames[9][1]!==activeRaw)throw new Error('Aerox 5 Wireless Destiny 2 independent active slot disagrees with the full table.');
  return{frames,countRaw,activeRaw,stageRaw,pollingRaw:frames[2][1],batteryRaw:frames[10][1]};
}
export function aerox5WirelessDestiny2SameSnapshot(a:Aerox5WirelessDestiny2Snapshot,b:Aerox5WirelessDestiny2Snapshot):boolean {
  return a.frames.length===13&&b.frames.length===13&&AEROX5_WIRELESS_DESTINY2_SEQUENCE.every((kind,n)=>{
    const length=aerox5WirelessDestiny2BodyLength(kind);
    if(a.frames[n].length!==64||b.frames[n].length!==64)return false;
    // Cached power can change naturally between otherwise identical settings rounds.
    if(kind==='battery')return a.frames[n][0]===0x92&&b.frames[n][0]===0x92;
    return a.frames[n].subarray(0,length).every((v,i)=>v===b.frames[n][i]);
  });
}
export function aerox5WirelessDestiny2NominalDpi(raw:number):number|null {
  if(!Number.isInteger(raw))return null;const i=CPI_CODES.indexOf(raw);return i<0?null:100*(i+1);
}
export function aerox5WirelessDestiny2NominalPolling(raw:number):1000|500|250|125|null {
  switch(raw){case 0:return 1000;case 1:return 500;case 2:return 250;case 3:return 125;default:return null;}
}
