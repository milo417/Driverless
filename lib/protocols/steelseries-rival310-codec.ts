/** Original GG118 Rival 310 1038:1720 reported revision 1.36 only.
 * Unnumbered report 0: 64-byte output/input, 262-byte feature payload.
 * No native response echo. Only the independently verified normal GETs are exposed.
 */
export const RIVAL310 = Object.freeze({vendorId:0x1038,productId:0x1720,model:'SteelSeries Rival 310',firmware:'1.36',packageVersion:'1.36.0.0',source:'https://engine.steelseriescdn.com/SteelSeriesGG118.0.0Setup.exe'});
const READ = Object.freeze({firmware:0x90,status:0x92,slot:0xd3,polling:0xd4,active:0xd6,mode:0xfd});
export type Rival310ReadKind=keyof typeof READ;
export type Rival310Bytes=Uint8Array|DataView;
export class Rival310CodecError extends Error {}
export interface Rival310Snapshot {
  firmware:string;activeStage:1|2;dpiUnits:[number,number];pollingSelector:number;mode:number;
  frames:{firmware:Uint8Array;status:Uint8Array;slots:[Uint8Array,Uint8Array];active:Uint8Array;polling:Uint8Array;mode:Uint8Array};
}
export function copyRival310Bytes(data:Rival310Bytes):Uint8Array {
  if(!(data instanceof Uint8Array)&&!(data instanceof DataView))throw new Rival310CodecError('Expected a byte view');
  return new Uint8Array(data.buffer,data.byteOffset,data.byteLength).slice();
}
function frame(data:Rival310Bytes,used:number):Uint8Array {
  const bytes=copyRival310Bytes(data);
  if(bytes.length!==64)throw new Rival310CodecError('Rival 310 requires exactly 64 payload bytes, excluding report ID');
  if(bytes.subarray(used).some(value=>value!==0))throw new Rival310CodecError('Unexpected Rival 310 reply padding');
  return bytes;
}
export function rival310Read(kind:Rival310ReadKind,stage?:number):Uint8Array {
  if(!Object.hasOwn(READ,kind))throw new Rival310CodecError('Unsupported Rival 310 GET');
  if(kind==='slot'?(stage!==1&&stage!==2):stage!==undefined)throw new Rival310CodecError('Only slot GET accepts a stage, in 1..2');
  const bytes=new Uint8Array(64);bytes[0]=READ[kind];
  // Dispatcher passes request+1; native slot handler reads arg[1].
  if(kind==='slot')bytes[2]=stage!;
  return bytes;
}
export function rival310DecodeFirmware(data:Rival310Bytes):{frame:Uint8Array;version:string} {
  const bytes=frame(data,2);return{frame:bytes,version:`${bytes[1]}.${bytes[0]}`};
}
export function rival310DecodeActive(data:Rival310Bytes):{frame:Uint8Array;activeStage:1|2} {
  const bytes=frame(data,1);
  if(bytes[0]!==1&&bytes[0]!==2)throw new Rival310CodecError('Invalid Rival 310 active stage');
  return{frame:bytes,activeStage:bytes[0]};
}
export function rival310DecodeStatus(data:Rival310Bytes):{frame:Uint8Array;activeStage:1|2;dpiUnits:[number,number]} {
  const bytes=frame(data,12);
  if(bytes[0]!==1||bytes[3]!==0||bytes[5]!==0||(bytes[1]!==1&&bytes[1]!==2))throw new Rival310CodecError('Invalid Rival 310 native status fields');
  // Bytes 6..11 are computed RGB at the current animation time, not stored configuration.
  return{frame:bytes,activeStage:bytes[1],dpiUnits:[bytes[2],bytes[4]]};
}
export function rival310DecodeScalar(data:Rival310Bytes):{frame:Uint8Array;value:number} {
  const bytes=frame(data,1);return{frame:bytes,value:bytes[0]};
}
export function rival310SameSettings(a:Rival310Snapshot,b:Rival310Snapshot):boolean {
  return a.firmware===b.firmware&&a.activeStage===b.activeStage&&a.dpiUnits.every((value,index)=>value===b.dpiUnits[index])&&a.pollingSelector===b.pollingSelector&&a.mode===b.mode;
}

/** Original GG118 model bindings and CPI widget establish nominal settings only.
 * See docs/reverse-engineering/steelseries-310-units-20261021.md.
 * Never extrapolate unknown register bytes or apply the original UI polling fallback.
 */
export function rival310NominalDpi(raw:number):number|null {
  return Number.isInteger(raw)&&raw>=0&&raw<=119?100+100*raw:null;
}
export function rival310NominalPollingRate(selector:number):1000|500|250|125|null {
  switch(selector){case 1:return 1000;case 2:return 500;case 3:return 250;case 4:return 125;default:return null;}
}
