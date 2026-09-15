import type {ValkyrieCandidate} from './valkyrie-candidates';

// Independent wire codec. Original source is recorded in valkyrie-candidates.
export const VALKYRIE_RATES=Object.freeze([125,250,500,1000,2000,4000,8000]);
const RATE_CODES=[8,4,2,1,132,130,129];
export interface ValkyrieIdentity {id:number;firmware:number}
export interface ValkyrieDpi {raw:Uint8Array<ArrayBuffer>;active:number;stages:{x:number;y:number;rgb:number}[]}
export function valkyriePacket(command:number,args:readonly number[]=[]):Uint8Array<ArrayBuffer> {
  if(!Number.isInteger(command)||command<0||command>255||args.length>6||args.some(value=>!Number.isInteger(value)||value<0||value>255))throw new Error('Invalid Valkyrie command.');
  const packet=new Uint8Array(64);packet.set([command,...args]);packet[7]=255-(packet.slice(0,7).reduce((sum,value)=>sum+value,0)&255);return packet;
}
/** Report zero has no prefix. Respect the DataView bounds, not its backing buffer. */
export function valkyrieReply(view:DataView,command:number):Uint8Array<ArrayBuffer>|null {
  if(!(view instanceof DataView)||view.byteLength!==64||view.getUint8(0)!==command)return null;
  return Uint8Array.from(new Uint8Array(view.buffer,view.byteOffset,view.byteLength));
}
export function decodeValkyrieIdentity(raw:Uint8Array,candidate:ValkyrieCandidate):ValkyrieIdentity {
  if(raw.length!==64||raw[0]!==0x8f)throw new Error('Invalid Valkyrie identity reply.');
  const view=new DataView(raw.buffer,raw.byteOffset,raw.byteLength),id=view.getUint32(1,true);
  if(!candidate.modelIds.includes(id))throw new Error('Valkyrie runtime model does not match the selected USB device.');
  return {id,firmware:view.getUint16(5,true)};
}
export function decodeValkyrieDpi(raw:Uint8Array):ValkyrieDpi {
  if(raw.length!==64||raw[0]!==0x90||raw[2]>7)throw new Error('Invalid Valkyrie DPI reply.'); // value: the active-stage bound is a value, mixed here with length and header
  const view=new DataView(raw.buffer,raw.byteOffset,raw.byteLength),stages=Array.from({length:8},(_,index)=>({x:view.getUint16(8+index*2,true),y:view.getUint16(24+index*2,true),rgb:(raw[40+index*3]<<16)|(raw[41+index*3]<<8)|raw[42+index*3]}));
  if(stages.every(stage=>stage.x===0))throw new Error('Valkyrie did not return any enabled DPI stage.'); // value: an all-zero stage table is a value, not a missing answer
  return {raw:Uint8Array.from(raw),active:raw[2],stages};
}
export function valkyrieDpiKey(dpi:ValkyrieDpi):string{return `${dpi.active}:${Array.from(dpi.raw.slice(8)).join(',')}`;}
export function validValkyrieDpi(value:number,candidate:ValkyrieCandidate):boolean{return Number.isInteger(value)&&value>=50&&value<=candidate.dpiMax&&value%50===0;}
/** The official UI writes a six-slot count. Never collapse live slots 7 or 8. */
export function valkyrieDpiWritable(dpi:ValkyrieDpi,candidate:ValkyrieCandidate):boolean {
  return dpi.active<6&&validValkyrieDpi(dpi.stages[dpi.active].x,candidate)&&dpi.stages.slice(6).every(stage=>stage.x===0&&stage.y===0)&&dpi.stages.slice(0,6).some(stage=>stage.rgb!==0);
}
export function valkyrieDpiPacket(dpi:ValkyrieDpi,profile:number,candidate:ValkyrieCandidate):Uint8Array<ArrayBuffer>{
  if(!Number.isInteger(profile)||profile<0||profile>7||!valkyrieDpiWritable(dpi,candidate))throw new Error('Valkyrie DPI table is outside the confirmed six-stage write scope.');
  const packet=valkyriePacket(0x10,[profile,dpi.active,6]);packet.set(dpi.raw.slice(8),8);return packet;
}
export function patchValkyrieDpi(dpi:ValkyrieDpi,stage:number,value:number,candidate:ValkyrieCandidate):ValkyrieDpi {
  if(!valkyrieDpiWritable(dpi,candidate)||!Number.isInteger(stage)||stage<0||stage>5||!validValkyrieDpi(value,candidate)||!validValkyrieDpi(dpi.stages[stage].x,candidate))throw new Error('Unsupported or disabled Valkyrie DPI stage.');
  const raw=Uint8Array.from(dpi.raw),view=new DataView(raw.buffer);view.setUint16(8+stage*2,value,true);
  if(dpi.stages[stage].x===dpi.stages[stage].y)view.setUint16(24+stage*2,value,true);
  return decodeValkyrieDpi(raw);
}
export function decodeValkyrieRate(code:number):number|undefined {const index=RATE_CODES.indexOf(code);return index<0?undefined:VALKYRIE_RATES[index];}
export function valkyrieRatePacket(rate:number,candidate:ValkyrieCandidate):Uint8Array<ArrayBuffer>{
  const index=VALKYRIE_RATES.indexOf(rate);if(index<0||rate>candidate.pollingMax)throw new Error('Unsupported Valkyrie USB polling rate.');return valkyriePacket(8,[RATE_CODES[index]]);
}
