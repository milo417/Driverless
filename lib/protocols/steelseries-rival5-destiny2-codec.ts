/** Own1038:183E Rival 5 Destiny 2 normal64 reader, firmware272111678.
 * Original SHA256 8a2469893dcc8e782fa90df814950d853191d0c6ae3f59e635e0da6aa8d153b0.
 * Own selected pure getters90/AB/AD/AC/AE return echoed, zero-padded64.
 * Full reported label is a gate, not image authentication or physical freshness.
 */
export const RIVAL5_DESTINY2=Object.freeze({vendorId:0x1038,productId:0x183e,model:'SteelSeries Rival 5 Destiny 2',firmware:'1.0.16 +344d4866',usagePage:0xffc0,usage:1,payloadBytes:64,featureBytes:512,initialSettleMs:500,spacingMs:10,source:'https://engine.steelseriescdn.com/SteelSeriesGG118.0.0Setup.exe'});
export type Rival5Destiny2ReadKind='version'|'polling'|'table'|'slot0'|'slot1'|'slot2'|'slot3'|'slot4'|'active';
export const RIVAL5_DESTINY2_SEQUENCE:readonly Rival5Destiny2ReadKind[]=Object.freeze(['version','polling','table','slot0','slot1','slot2','slot3','slot4','active','version']);
const READ=Object.freeze({version:[0x90],polling:[0xab],table:[0xad],slot0:[0xac,0],slot1:[0xac,1],slot2:[0xac,2],slot3:[0xac,3],slot4:[0xac,4],active:[0xae]});
const BODY=Object.freeze({version:17,polling:2,table:8,slot0:3,slot1:3,slot2:3,slot3:3,slot4:3,active:2});
const CPI_CODES:readonly number[]=Object.freeze([0,2,3,4,5,6,7,9,10,11,12,13,14,16,17,18,19,20,22,23,24,25,26,27,29,30,31,32,33,35,37,38,39,40,41,42,44,45,46,47,48,50,51,52,53,54,56,57,58,59,60,62,63,64,65,66,68,69,70,71,72,74,75,76,77,78,80,81,82,83,84,86,87,88,89,90,92,93,94,95,96,98,99,100,101,102,104,105,106,107,108,110,111,112,113,114,116,117,118,119,120,122,123,124,125,126,128,129,130,131,132,134,135,136,137,138,140,141,142,143,144,146,147,148,149,150,152,153,154,155,156,158,159,160,161,162,164,165,166,167,168,170,171,172,173,174,176,177,178,179,180,181,182,183,184,185,186,187,188,189,191,192,194,195,196,197,198,199,201,202,203,204,205,207,208,209,210,211,213,214]);
export interface Rival5Destiny2Snapshot {frames:Uint8Array[];countRaw:number;activeRaw:number;stageRaw:number[];pollingRaw:number}
export function copyRival5Destiny2Bytes(value:Uint8Array|DataView):Uint8Array {
  if(!(value instanceof Uint8Array)&&!(value instanceof DataView))throw new Error('Invalid Rival 5 Destiny 2 byte view.');
  return new Uint8Array(value.buffer,value.byteOffset,value.byteLength).slice();
}
export function rival5Destiny2Read(kind:Rival5Destiny2ReadKind):Uint8Array {
  if(!Object.hasOwn(READ,kind))throw new Error('Unreviewed Rival 5 Destiny 2 command.');
  const frame=new Uint8Array(64);frame.set(READ[kind]);return frame;
}
export function rival5Destiny2BodyLength(kind:Rival5Destiny2ReadKind):number {
  if(!Object.hasOwn(BODY,kind))throw new Error('Unreviewed Rival 5 Destiny 2 response kind.');return BODY[kind];
}
export function rival5Destiny2Decode(kind:Rival5Destiny2ReadKind,value:Uint8Array|DataView):Uint8Array {
  const bytes=copyRival5Destiny2Bytes(value),length=rival5Destiny2BodyLength(kind);
  if(bytes.length!==64)throw new Error('Invalid Rival 5 Destiny 2 response length.');
  if(bytes[0]!==READ[kind][0])throw new Error('Unexpected Rival 5 Destiny 2 echoed opcode.');
  if(kind==='version'){
    const expected=new TextEncoder().encode(RIVAL5_DESTINY2.firmware);
    if(expected.some((v,i)=>bytes[i+1]!==v))throw new Error('Unreviewed Rival 5 Destiny 2 reported firmware label.');
  }
  if(bytes.subarray(length).some(v=>v!==0))throw new Error('Nonzero Rival 5 Destiny 2 response padding.');
  return bytes;
}
export function rival5Destiny2Snapshot(values:readonly Uint8Array[]):Rival5Destiny2Snapshot {
  if(values.length!==10)throw new Error('Incomplete Rival 5 Destiny 2 read round.');
  const frames=RIVAL5_DESTINY2_SEQUENCE.map((kind,index)=>rival5Destiny2Decode(kind,values[index]));
  const table=frames[2],countRaw=table[1],activeRaw=table[2],stageRaw=Array.from(table.slice(3,8));
  if(countRaw<1||countRaw>5||activeRaw>=countRaw)throw new Error('Invalid Rival 5 Destiny 2 stage count or active slot.');
  for(let i=0;i<5;i++)if(frames[i+3][1]!==Number(i<countRaw)||frames[i+3][2]!==stageRaw[i])throw new Error('Rival 5 Destiny 2 independent slot readback disagrees with the full table.');
  if(frames[8][1]!==activeRaw)throw new Error('Rival 5 Destiny 2 independent active slot disagrees with the full table.');
  return{frames,countRaw,activeRaw,stageRaw,pollingRaw:frames[1][1]};
}
export function rival5Destiny2SameSnapshot(a:Rival5Destiny2Snapshot,b:Rival5Destiny2Snapshot):boolean {
  return a.frames.length===10&&b.frames.length===10&&RIVAL5_DESTINY2_SEQUENCE.every((_,n)=>a.frames[n].length===64&&b.frames[n].length===64&&a.frames[n].every((v,i)=>v===b.frames[n][i]));
}
export function rival5Destiny2NominalDpi(raw:number):number|null {
  if(!Number.isInteger(raw))return null;const i=CPI_CODES.indexOf(raw);return i<0?null:100*(i+1);
}
export function rival5Destiny2NominalPolling(raw:number):1000|500|250|125|null {
  switch(raw){case 1:return 1000;case 2:return 500;case 3:return 250;case 4:return 125;default:return null;}
}
