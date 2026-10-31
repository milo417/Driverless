import type {AsusCandidate} from './asus-candidates';

// Independently implemented from the wire fields in the pinned sources.
// WebHID report 0 carries all 64 protocol bytes; the Windows leading 0 is not data.
export const ASUS_POLLING_RATES=Object.freeze([125,250,500,1000]);
export const ASUS_DEBOUNCE_MS=Object.freeze([12,16,20,24,28,32]);
export type AsusRead='profile'|'settings';
export interface AsusProfile {profile:number;activeStage:number|null;primary:[number,number,number];secondary:[number,number,number]}
export interface AsusSettings {raw:Uint8Array<ArrayBuffer>;stages:number[];rate:number;angleSnapping?:boolean;debounceMs?:number}
export class AsusReplyError extends Error {}

export function asusReadPacket(kind:AsusRead):Uint8Array<ArrayBuffer>{const packet=new Uint8Array(64);packet.set([0x12,kind==='profile'?0:4,0]);return packet;}
export function asusSavePacket():Uint8Array<ArrayBuffer>{const packet=new Uint8Array(64);packet.set([0x50,3]);return packet;}
export function asusReply(data:DataView,request:Uint8Array):Uint8Array<ArrayBuffer>{
  if(!(data instanceof DataView)||data.byteLength!==64||request.length!==64)throw new AsusReplyError('Invalid ASUS report length.');
  const bytes=new Uint8Array(data.buffer,data.byteOffset,data.byteLength);
  if(bytes[0]===0xff&&bytes[1]===0xaa)throw new AsusReplyError('ASUS rejected the command or is unavailable.');
  if(bytes[0]!==request[0]||bytes[1]!==request[1]||(request[0]===0x12&&bytes[2]!==request[2]))throw new AsusReplyError('ASUS reply belongs to another command.');
  return Uint8Array.from(bytes);
}
export function decodeAsusProfile(raw:Uint8Array,candidate:AsusCandidate):AsusProfile {
  if(raw.length!==64||raw[0]!==0x12||raw[1]!==0||raw[2]!==0)throw new Error('Invalid ASUS profile reply.');
  // Both families use the normal profile byte at raw offset 10. Zero active DPI
  // means unavailable; do not silently substitute the first preset.
  if(raw[10]>2||raw[11]>candidate.dpiCount)throw new Error('Unsupported ASUS profile or active DPI stage.');
  return {profile:raw[10],activeStage:raw[11]||null,primary:[raw[15],raw[14],raw[13]],secondary:[raw[6],raw[5],raw[4]]};
}
export function validAsusDpi(value:number,candidate:AsusCandidate):boolean{return Number.isInteger(value)&&value>=100&&value<=candidate.dpiMax&&value%100===0;}
export function decodeAsusSettings(raw:Uint8Array,candidate:AsusCandidate):AsusSettings {
  if(raw.length!==64||raw[0]!==0x12||raw[1]!==4||raw[2]!==0)throw new Error('Invalid ASUS settings reply.');
  const view=new DataView(raw.buffer,raw.byteOffset,raw.byteLength),stages=Array.from({length:candidate.dpiCount},(_,index)=>(view.getUint16(4+index*2,true)+1)*100);
  const rateIndex=view.getUint16(4+candidate.dpiCount*2,true);
  if(!stages.every(value=>validAsusDpi(value,candidate))||rateIndex>=ASUS_POLLING_RATES.length)throw new Error('ASUS returned unsupported DPI or polling fields.');
  const snapping=view.getUint16(8+candidate.dpiCount*2,true);
  const response=view.getUint16(6+candidate.dpiCount*2,true);
  return {raw:Uint8Array.from(raw),stages,rate:ASUS_POLLING_RATES[rateIndex],...(snapping<=1?{angleSnapping:snapping===1}:{}),
    ...(response>=2&&response<=7?{debounceMs:ASUS_DEBOUNCE_MS[response-2]}:{})};
}
/** Write one reviewed field. No whole-report defaults or unrelated values are sent. */
function setting(field:number,value:number):Uint8Array<ArrayBuffer>{const packet=new Uint8Array(64);packet.set([0x51,0x31,field,0,value&255,value>>>8]);return packet;}
export function asusDpiPacket(stage:number,value:number,candidate:AsusCandidate):Uint8Array<ArrayBuffer>{
  if(!Number.isInteger(stage)||stage<1||stage>candidate.dpiCount||!validAsusDpi(value,candidate))throw new Error('Unsupported ASUS DPI stage or value.');
  return setting(stage-1,value/100-1);
}
/** Fixed-size linked table: no count, activation or SETTINGS_V2 inference. */
export function asusDpiTablePackets(stages:{x:number;y:number}[],candidate:AsusCandidate):Uint8Array<ArrayBuffer>[] {
  if(!Array.isArray(stages)||stages.length!==candidate.dpiCount)throw new Error(`ASUS requires exactly ${candidate.dpiCount} DPI stages.`);
  const captured=Array.from(stages);
  if(captured.length!==candidate.dpiCount)throw new Error(`ASUS requires exactly ${candidate.dpiCount} DPI stages.`);
  const packets:Uint8Array<ArrayBuffer>[]=[];
  for(let index=0;index<captured.length;index++){
    const stage=captured[index];
    if(!stage)throw new Error('ASUS fixed DPI tables require linked X/Y values.');
    const {x,y}=stage;
    if(x!==y)throw new Error('ASUS fixed DPI tables require linked X/Y values.');
    packets.push(asusDpiPacket(index+1,x,candidate));
  }
  return packets;
}
export function asusRatePacket(value:number,candidate:AsusCandidate):Uint8Array<ArrayBuffer>{
  const code=ASUS_POLLING_RATES.indexOf(value);if(code<0)throw new Error('Unsupported ASUS polling rate.');return setting(candidate.dpiCount,code);
}
export function asusAngleSnappingPacket(enabled:boolean,candidate:AsusCandidate):Uint8Array<ArrayBuffer>{
  if(typeof enabled!=='boolean')throw new Error('Invalid ASUS angle snapping value.');
  return setting(candidate.dpiCount+2,Number(enabled));
}
export function asusDebouncePacket(milliseconds:number,candidate:AsusCandidate):Uint8Array<ArrayBuffer>{
  const index=ASUS_DEBOUNCE_MS.indexOf(milliseconds);
  if(index<0)throw new Error('Unsupported ASUS debounce time.');
  return setting(candidate.dpiCount+1,index+2);
}
export function asusActiveStagePacket(stage:number,candidate:AsusCandidate):Uint8Array<ArrayBuffer>{
  if(!candidate.canSelectStage||!Number.isInteger(stage)||stage<1||stage>candidate.dpiCount)throw new Error('ASUS active-stage switching is unavailable.');
  return setting(9,stage);
}
