/** Original IO Center927fe739... framing and both retained Dark Perk1.34 radio handlers. */
export const BEQUIET_INFO_BYTES=64;
export interface BequietInfoReply {identity:Uint8Array; comparable:Uint8Array}
function crc(bytes:Uint8Array):number {
  let value=0xffff;
  for(const byte of bytes){value^=byte;for(let bit=0;bit<8;bit++)value=value>>>1^(value&1?0xa001:0);}
  return value;
}
/** Anonymous empty DEVICE_INFO/1 GET. No lease or settings command. */
export function encodeBequietInfoGet(requestId:number):Uint8Array<ArrayBuffer> {
  if(!Number.isInteger(requestId)||requestId<1||requestId>255)throw new Error('Invalid be quiet information request ID.');
  const bytes=new Uint8Array(64);bytes[0]=6;bytes[4]=requestId;bytes[5]=3;bytes[6]=1;
  const sum=crc(bytes.subarray(0,62));bytes[62]=sum&255;bytes[63]=sum>>>8;return bytes;
}
export function decodeBequietInfoReply(bytes:Uint8Array,requestId:number,productId:number):BequietInfoReply {
  if(!(bytes instanceof Uint8Array)||bytes.length!==64)throw new Error('Unexpected be quiet information report length.');
  if(crc(bytes.subarray(0,62))!==(bytes[62]|bytes[63]<<8))throw new Error('be quiet information CRC mismatch.');
  if(bytes[1]!==0||bytes[2]!==0||bytes[3]!==0||bytes[4]!==requestId||bytes[5]!==3||bytes[6]!==1)throw new Error('be quiet information response correlation or status mismatch.');
  // Mode!=0 echoes the complete request with a valid CRC/header but zero body.
  if(bytes[0]!==14)throw new Error('be quiet information requires an exact eight-byte identity; an echo is not identity.');
  const identity=bytes.slice(7,15),expected=[productId,0,2,1,0,0,0x34,1];
  if(![3,5].includes(productId)||identity.some((value,index)=>value!==expected[index]))throw new Error('Unreviewed be quiet model, revision, MCU count or firmware; only direct Dark Perk1.34 is admitted.');
  // Unknown padding is retained and compared. Only each query's request ID and CRC differ.
  const comparable=bytes.slice();comparable[4]=0;comparable[62]=0;comparable[63]=0;
  return {identity,comparable};
}

export const BEQUIET_BATTERY_FEATURE=9;
export const BEQUIET_BATTERY_COMMAND=1;
export interface BequietBatteryReply {batteryReport:Uint8Array;levelRaw:number;chargingRaw:number;batteryPercent?:number}
/** The sole additional output: anonymous empty BATTERY/GetStatus GET. */
export function encodeBequietBatteryGet(requestId:number):Uint8Array<ArrayBuffer> {
  if(!Number.isInteger(requestId)||requestId<1||requestId>255)throw new Error('Invalid be quiet battery request ID.');
  const bytes=new Uint8Array(64);bytes[0]=6;bytes[4]=requestId;bytes[5]=BEQUIET_BATTERY_FEATURE;bytes[6]=BEQUIET_BATTERY_COMMAND;
  const sum=crc(bytes.subarray(0,62));bytes[62]=sum&255;bytes[63]=sum>>>8;return bytes;
}
export function decodeBequietBatteryReply(bytes:Uint8Array,requestId:number):BequietBatteryReply {
  if(!Number.isInteger(requestId)||requestId<1||requestId>255)throw new Error('Invalid be quiet battery request ID.');
  if(!(bytes instanceof Uint8Array)||bytes.length!==64)throw new Error('Unexpected be quiet battery report length.');
  if(crc(bytes.subarray(0,62))!==(bytes[62]|bytes[63]<<8))throw new Error('be quiet battery CRC mismatch.');
  if(bytes[1]!==0||bytes[2]!==0||bytes[3]!==0||bytes[4]!==requestId||bytes[5]!==BEQUIET_BATTERY_FEATURE||bytes[6]!==BEQUIET_BATTERY_COMMAND)throw new Error('be quiet battery response correlation or status mismatch.');
  if(bytes[0]!==8)throw new Error('be quiet battery requires an exact two-byte body; an echo is not battery status.');
  const levelRaw=bytes[7],chargingRaw=bytes[8];
  // The handler reads separate cached values; even level99/charging2 may be valid.
  // Unknown values and the dynamic opaque tail are evidence, never defaults or identity.
  return {batteryReport:bytes.slice(),levelRaw,chargingRaw,...(levelRaw<=100?{batteryPercent:levelRaw}:{})};
}
