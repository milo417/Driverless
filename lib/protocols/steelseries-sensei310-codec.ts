/** Original GG118 Sensei 310 1038:1722 reported revision 1.36 only.
 * Unnumbered report 0: 64-byte output/input, 262-byte feature payload.
 * Native source SHA-256: 78a8b9a844b05a8ac3cffbe234679104905a01651864bc50ed46d9a411c7d91d.
 * Own GET table 08006c70; GET92 handler 08003522 and response path 080043f8.
 * No native response echo. Only the independently verified normal GETs are exposed.
 */
export const SENSEI310 = Object.freeze({vendorId:0x1038,productId:0x1722,model:'SteelSeries Sensei 310',firmware:'1.36',packageVersion:'1.36.0.0',source:'https://engine.steelseriescdn.com/SteelSeriesGG118.0.0Setup.exe'});
const READ = Object.freeze({firmware:0x90,status:0x92,slot:0xd3,polling:0xd4,active:0xd6,mode:0xfd});
export type Sensei310ReadKind=keyof typeof READ;
export type Sensei310Bytes=Uint8Array|DataView;
export class Sensei310CodecError extends Error {}
export interface Sensei310Snapshot {
  firmware:string;activeStage:1|2;dpiUnits:[number,number];pollingSelector:number;mode:number;
  frames:{firmware:Uint8Array;status:Uint8Array;slots:[Uint8Array,Uint8Array];active:Uint8Array;polling:Uint8Array;mode:Uint8Array};
}
export function copySensei310Bytes(data:Sensei310Bytes):Uint8Array {
  if(!(data instanceof Uint8Array)&&!(data instanceof DataView))throw new Sensei310CodecError('Expected a byte view');
  return new Uint8Array(data.buffer,data.byteOffset,data.byteLength).slice();
}
function frame(data:Sensei310Bytes,used:number):Uint8Array {
  const bytes=copySensei310Bytes(data);
  if(bytes.length!==64)throw new Sensei310CodecError('Sensei 310 requires exactly 64 payload bytes, excluding report ID');
  if(bytes.subarray(used).some(value=>value!==0))throw new Sensei310CodecError('Unexpected Sensei 310 reply padding');
  return bytes;
}
export function sensei310Read(kind:Sensei310ReadKind,stage?:number):Uint8Array {
  if(!Object.hasOwn(READ,kind))throw new Sensei310CodecError('Unsupported Sensei 310 GET');
  if(kind==='slot'?(stage!==1&&stage!==2):stage!==undefined)throw new Sensei310CodecError('Only slot GET accepts a stage, in 1..2');
  const bytes=new Uint8Array(64);bytes[0]=READ[kind];
  // Dispatcher passes request+1; native slot handler reads arg[1].
  if(kind==='slot')bytes[2]=stage!;
  return bytes;
}
export function sensei310DecodeFirmware(data:Sensei310Bytes):{frame:Uint8Array;version:string} {
  const bytes=frame(data,2);return{frame:bytes,version:`${bytes[1]}.${bytes[0]}`};
}
export function sensei310DecodeActive(data:Sensei310Bytes):{frame:Uint8Array;activeStage:1|2} {
  const bytes=frame(data,1);
  if(bytes[0]!==1&&bytes[0]!==2)throw new Sensei310CodecError('Invalid Sensei 310 active stage');
  return{frame:bytes,activeStage:bytes[0]};
}
export function sensei310DecodeStatus(data:Sensei310Bytes):{frame:Uint8Array;activeStage:1|2;dpiUnits:[number,number]} {
  const bytes=frame(data,12);
  if(bytes[0]!==1||bytes[3]!==0||bytes[5]!==0||(bytes[1]!==1&&bytes[1]!==2))throw new Sensei310CodecError('Invalid Sensei 310 native status fields');
  // Bytes 6..11 are computed RGB at the current animation time, not stored configuration.
  return{frame:bytes,activeStage:bytes[1],dpiUnits:[bytes[2],bytes[4]]};
}
export function sensei310DecodeScalar(data:Sensei310Bytes):{frame:Uint8Array;value:number} {
  const bytes=frame(data,1);return{frame:bytes,value:bytes[0]};
}
export function sensei310SameSettings(a:Sensei310Snapshot,b:Sensei310Snapshot):boolean {
  return a.firmware===b.firmware&&a.activeStage===b.activeStage&&a.dpiUnits.every((value,index)=>value===b.dpiUnits[index])&&a.pollingSelector===b.pollingSelector&&a.mode===b.mode;
}

/** Original GG118 model bindings and CPI widget establish nominal settings only.
 * See docs/reverse-engineering/steelseries-310-units-20261021.md.
 * Never extrapolate unknown register bytes or apply the original UI polling fallback.
 */
export function sensei310NominalDpi(raw:number):number|null {
  return Number.isInteger(raw)&&raw>=0&&raw<=119?100+100*raw:null;
}
export function sensei310NominalPollingRate(selector:number):1000|500|250|125|null {
  switch(selector){case 1:return 1000;case 2:return 500;case 3:return 250;case 4:return 125;default:return null;}
}
