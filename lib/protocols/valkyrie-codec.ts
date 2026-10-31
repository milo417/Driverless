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
  if(raw.length!==64||raw[0]!==0x90||raw[2]>7)throw new Error('Invalid Valkyrie DPI reply.');
  const view=new DataView(raw.buffer,raw.byteOffset,raw.byteLength),stages=Array.from({length:8},(_,index)=>({x:view.getUint16(8+index*2,true),y:view.getUint16(24+index*2,true),rgb:(raw[40+index*3]<<16)|(raw[41+index*3]<<8)|raw[42+index*3]}));
  if(stages.every(stage=>stage.x===0))throw new Error('Valkyrie did not return any enabled DPI stage.');
  return {raw:Uint8Array.from(raw),active:raw[2],stages};
}
export function valkyrieDpiKey(dpi:ValkyrieDpi):string{return `${dpi.active}:${Array.from(dpi.raw.slice(8)).join(',')}`;}
export function validValkyrieDpi(value:number,candidate:ValkyrieCandidate):boolean{return Number.isInteger(value)&&value>=50&&value<=candidate.dpiMax&&value%50===0;}
/** The official UI writes a six-slot count. Never collapse live slots 7 or 8. */
export function valkyrieDpiWritable(dpi:ValkyrieDpi,candidate:ValkyrieCandidate):boolean {
  return dpi.active<6&&validValkyrieDpi(dpi.stages[dpi.active].x,candidate)&&dpi.stages.slice(6).every(stage=>stage.x===0&&stage.y===0&&stage.rgb===0)&&dpi.stages.slice(0,6).some(stage=>stage.rgb!==0);
}
/** Complete tables are limited to the original zero-tail six-record packet shape. */
export function valkyrieDpiTableWritable(dpi:ValkyrieDpi,candidate:ValkyrieCandidate):boolean {
  return dpi.raw.length===64&&dpi.stages.length===8&&Number.isInteger(dpi.active)&&dpi.active>=0&&dpi.active<6
    &&dpi.stages.slice(0,6).every(stage=>validValkyrieDpi(stage.x,candidate)&&validValkyrieDpi(stage.y,candidate)&&(candidate.independentAxes||stage.x===stage.y))
    &&dpi.stages.slice(0,6).some(stage=>stage.rgb!==0)
    &&[20,21,22,23,36,37,38,39,58,59,60,61,62,63].every(offset=>dpi.raw[offset]===0);
}
/** Capture the outer row list before reading any caller axis accessors. */
export function copyValkyrieDpiTable(stages:unknown,candidate:ValkyrieCandidate):{x:number;y:number}[] {
  if(!Array.isArray(stages)||stages.length!==6||Reflect.ownKeys(stages).length!==7||Array.from({length:6},(_,index)=>index).some(index=>!Object.hasOwn(stages,index)))throw new Error('Valkyrie requires exactly six DPI rows.');
  const rows=Array.from({length:6},(_,index)=>stages[index]) as unknown[];
  return rows.map(row=>{
    if(!row||typeof row!=='object'||Reflect.ownKeys(row).length!==2||!Object.hasOwn(row,'x')||!Object.hasOwn(row,'y'))throw new Error('Unsupported Valkyrie DPI row.');
    const {x,y}=row as {x:number;y:number};
    if(!validValkyrieDpi(x,candidate)||!validValkyrieDpi(y,candidate)||!candidate.independentAxes&&x!==y)throw new Error('Unsupported Valkyrie DPI table values.');
    return {x,y};
  });
}
export function patchValkyrieDpiTable(dpi:ValkyrieDpi,stages:readonly {x:number;y:number}[],candidate:ValkyrieCandidate):ValkyrieDpi {
  const copied=copyValkyrieDpiTable(stages,candidate);
  if(!valkyrieDpiTableWritable(dpi,candidate))throw new Error('Valkyrie complete DPI table is outside the confirmed write scope.');
  const raw=Uint8Array.from(dpi.raw),view=new DataView(raw.buffer);
  for(const [index,stage] of copied.entries()){view.setUint16(8+index*2,stage.x,true);view.setUint16(24+index*2,stage.y,true);}
  const patched=decodeValkyrieDpi(raw);
  if(!valkyrieDpiTableWritable(patched,candidate))throw new Error('Unsupported Valkyrie complete DPI table.');
  return patched;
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
