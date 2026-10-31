/** Ordinary Aerox 5 1038:1850 only: own GG118 firmware SHA6b18118a0f47067d05c8d46c07d2b486da6a294f6c9791ccc957230410386b97.
 * Native VA=file+3800; table824c, GET90/5d04, AD/5a00, AC/59d0, AE/5a30, AB/58ec.
 * Full reported firmware has literal +local, which does not authenticate an image hash.
 */
export const AEROX5 = Object.freeze({vendorId:0x1038,productId:0x1850,model:'SteelSeries Aerox 5',firmware:'1.0.1 +local',source:'https://engine.steelseriescdn.com/SteelSeriesGG118.0.0Setup.exe'});
const READ=Object.freeze({firmware:0x90,table:0xad,slot:0xac,active:0xae,polling:0xab});
export type Aerox5ReadKind=keyof typeof READ;
export type Aerox5Bytes=Uint8Array|DataView;
export class Aerox5CodecError extends Error {}
export interface Aerox5Table {count:number;active:number;codes:number[]}
export interface Aerox5Snapshot {
  firmware:string;table:Aerox5Table;pollingSelector:number;
  frames:{firmware:[Uint8Array,Uint8Array];table:Uint8Array;slots:Uint8Array[];active:Uint8Array;polling:Uint8Array};
}
// Original own model80317 binds original converter8249. Each index is100*(index+1) nominal CPI.
// This is a dictionary of180 exact original pairs, not an arithmetic transform of raw.
const CPI_CODES:readonly number[]=Object.freeze([0,2,3,4,5,6,7,9,10,11,12,13,14,16,17,18,19,20,22,23,24,25,26,27,29,30,31,32,33,35,37,38,39,40,41,42,44,45,46,47,48,50,51,52,53,54,56,57,58,59,60,62,63,64,65,66,68,69,70,71,72,74,75,76,77,78,80,81,82,83,84,86,87,88,89,90,92,93,94,95,96,98,99,100,101,102,104,105,106,107,108,110,111,112,113,114,116,117,118,119,120,122,123,124,125,126,128,129,130,131,132,134,135,136,137,138,140,141,142,143,144,146,147,148,149,150,152,153,154,155,156,158,159,160,161,162,164,165,166,167,168,170,171,172,173,174,176,177,178,179,180,181,182,183,184,185,186,187,188,189,191,192,194,195,196,197,198,199,201,202,203,204,205,207,208,209,210,211,213,214]);
export function aerox5NominalDpi(raw:number):number|null {
  if(!Number.isInteger(raw))return null;
  const index=CPI_CODES.indexOf(raw);return index<0?null:100*(index+1);
}
export function aerox5NominalPollingRate(selector:number):1000|500|250|125|null {
  switch(selector){case 1:return 1000;case 2:return 500;case 3:return 250;case 4:return 125;default:return null;}
}
export function copyAerox5Bytes(data:Aerox5Bytes):Uint8Array<ArrayBuffer> {
  if(!(data instanceof Uint8Array)&&!(data instanceof DataView))throw new Aerox5CodecError('Expected an Aerox 5 byte view.');
  return new Uint8Array(data.buffer,data.byteOffset,data.byteLength).slice();
}
function reply(data:Aerox5Bytes,opcode:number,payloadBytes:number):Uint8Array<ArrayBuffer> {
  const bytes=copyAerox5Bytes(data);
  if(bytes.length!==64||bytes[0]!==opcode||bytes.subarray(payloadBytes+1).some(Boolean))throw new Aerox5CodecError('Invalid Aerox 5 reply length, echoed opcode or padding.');
  return bytes;
}
export function aerox5Read(kind:Aerox5ReadKind,index?:number):Uint8Array<ArrayBuffer> {
  if(!Object.hasOwn(READ,kind))throw new Aerox5CodecError('Unsupported Aerox 5 GET.');
  if(kind==='slot'?(!Number.isInteger(index)||index!<0||index!>4):index!==undefined)throw new Aerox5CodecError('Only the slot GET accepts a zero-based index0..4.');
  const bytes=new Uint8Array(64);bytes[0]=READ[kind];
  if(kind==='firmware')bytes[1]=1; // Own handler: selector0 returns only1.0.1; selector1 returns full +local.
  if(kind==='slot')bytes[1]=index!;
  return bytes;
}
export function aerox5DecodeFirmware(data:Aerox5Bytes):{frame:Uint8Array;version:string} {
  const expected=new TextEncoder().encode(AEROX5.firmware),bytes=reply(data,0x90,expected.length);
  if(expected.some((value,index)=>bytes[index+1]!==value))throw new Aerox5CodecError('Unreviewed Aerox 5 firmware. Only the full reported string1.0.1 +local is reviewed; it does not authenticate the image.');
  return{frame:bytes,version:AEROX5.firmware};
}
export function aerox5DecodeTable(data:Aerox5Bytes):{frame:Uint8Array;table:Aerox5Table} {
  const bytes=reply(data,0xad,7),table={count:bytes[1],active:bytes[2],codes:Array.from(bytes.slice(3,8))};
  if(table.count<1||table.count>5||table.active>=table.count)throw new Aerox5CodecError('Invalid Aerox 5 stage count or active index.');
  return{frame:bytes,table};
}
export function aerox5DecodeSlot(data:Aerox5Bytes):{frame:Uint8Array;enabled:boolean;code:number} {
  const bytes=reply(data,0xac,2);
  if(bytes[1]!==0&&bytes[1]!==1)throw new Aerox5CodecError('Invalid Aerox 5 independent stage enable flag.');
  return{frame:bytes,enabled:bytes[1]===1,code:bytes[2]};
}
export function aerox5DecodeActive(data:Aerox5Bytes):{frame:Uint8Array;active:number} {
  const bytes=reply(data,0xae,1);
  if(bytes[1]>4)throw new Aerox5CodecError('Invalid Aerox 5 independent active index.');
  return{frame:bytes,active:bytes[1]};
}
export function aerox5DecodePolling(data:Aerox5Bytes):{frame:Uint8Array;selector:number} {
  const bytes=reply(data,0xab,1);return{frame:bytes,selector:bytes[1]};
}
export function aerox5SameSettings(a:Aerox5Snapshot,b:Aerox5Snapshot):boolean {
  return a.firmware===b.firmware&&a.table.count===b.table.count&&a.table.active===b.table.active&&a.table.codes.length===5&&b.table.codes.length===5&&a.table.codes.every((code,index)=>code===b.table.codes[index])&&a.pollingSelector===b.pollingSelector;
}
