import type {AsusCandidate} from './asus-candidates';

// Independently implemented from the wire fields in the pinned sources.
// WebHID report 0 carries all 64 protocol bytes; the Windows leading 0 is not data.
export const ASUS_POLLING_RATES=Object.freeze([125,250,500,1000]);
export const ASUS_DEBOUNCE_MS=Object.freeze([12,16,20,24,28,32]);
export type AsusRead='profile'|'settings';
export interface AsusProfile {profile:number;activeStage:number|null;primary:[number,number,number];secondary:[number,number,number]}
export interface AsusSettings {raw:Uint8Array<ArrayBuffer>;stages:number[];rate:number;angleSnapping?:boolean;debounceMs?:number}
/** A value in an already-framed ASUS reply that this build cannot express. */
export interface AsusReadIssue {field:'profile' | 'active-stage' | 'dpi' | 'polling-rate'; offset:number; raw:number[]; reason:string}
export interface AsusProfileReading extends AsusProfile {issues:AsusReadIssue[]}
export interface AsusSettingsReading {
  raw:Uint8Array<ArrayBuffer>;
  /** null when any stage is unreadable: the table is withheld whole, never shortened. */
  stages:number[] | null;
  rate:number | undefined;
  angleSnapping?:boolean; debounceMs?:number; issues:AsusReadIssue[];
}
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
/**
 * Tolerant read of the 0x12/0x00 reply.
 *
 * Length and the command echo stay fatal: with `asusReply`'s echo check they are what say
 * this reply is the profile. The two value conditions are collected instead, on ASUS's own
 * read path. Gear Link's `getMouseDeviceInfo` issues the same request and its whole
 * validation is one length test:
 *
 *   const t=await this.sendCommandWithResponse(18,0,0,new Uint8Array(16),{commandAlias:"getMouseDeviceInfo"});
 *   if(!t||t.length<19) return ...,null;
 *   ... const o=t[10]+1, r=t[11], ...
 *
 * `t[10]` is taken and incremented for display, `t[11]` taken raw; neither is bounded.
 * So the 0..2 and 1..dpiCount limits are this build's, not the device's.
 * Evidence: audits/asus/AUDIT.json (gearlink.asus.com builds 6802 and 6934, both agree).
 *
 * `activeStage` degrades to null rather than keeping its number, because asus-session.ts
 * indexes `stages[active-1]` with it. `profile` keeps its raw value: nothing indexes it.
 */
export function readAsusProfile(raw:Uint8Array,candidate:AsusCandidate):AsusProfileReading {
  if(raw.length!==64||raw[0]!==0x12||raw[1]!==0||raw[2]!==0)throw new Error('Invalid ASUS profile reply.');
  const issues:AsusReadIssue[]=[];
  if(raw[10]>2)issues.push({field:'profile',offset:10,raw:[raw[10]],
    reason:`profile byte ${raw[10]} is outside the three banks this build reads; the raw byte is preserved and no bank is assumed`});
  // Zero active DPI means unavailable; do not silently substitute the first preset.
  const stage=raw[11];
  if(stage>candidate.dpiCount)issues.push({field:'active-stage',offset:11,raw:[stage],
    reason:`active DPI stage ${stage} is outside the ${candidate.dpiCount} stages this model declares; the raw byte is preserved and is not used as an index`});
  return {profile:raw[10],activeStage:stage>candidate.dpiCount?null:stage||null,
    primary:[raw[15],raw[14],raw[13]],secondary:[raw[6],raw[5],raw[4]],issues};
}
/** Strict contract for the write path, expressed on the tolerant reader. Message unchanged. */
export function decodeAsusProfile(raw:Uint8Array,candidate:AsusCandidate):AsusProfile {
  const reading=readAsusProfile(raw,candidate);
  if(reading.issues.length)throw new Error('Unsupported ASUS profile or active DPI stage.');
  return {profile:reading.profile,activeStage:reading.activeStage,primary:reading.primary,secondary:reading.secondary};
}
export function validAsusDpi(value:number,candidate:AsusCandidate):boolean{return Number.isInteger(value)&&value>=100&&value<=candidate.dpiMax&&value%100===0;}
/**
 * Tolerant read of the 0x12/0x04 reply.
 *
 * Length and the command echo stay fatal. The DPI table and the polling code are collected
 * instead, because ASUS's own read path applies neither bound. Gear Link's
 * `getPerformanceInfo` issues the same request and, again, tests only the length:
 *
 *   const[s]=await Promise.all([this.sendCommandWithResponse(18,4,0,new Uint8Array(16),…)]);
 *   if(s&&s.length>=19){const i=(F(s,4)+1)*t,n=(F(s,6)+1)*t,a=(F(s,8)+1)*t,o=(F(s,10)+1)*t,
 *     r=F(s,12),l=(r&240)>>4,c=(r&61440)>>12,p=r&15,h=r,…;return{dpi1:i,…,pollingRate:h,…}}
 *
 * with `function F(e,t){return e[t]|e[t+1]<<8}`. Four DPI words handed on as `(u16+1)*base`
 * with no range and no 100-step test; the rate word handed on whole with no table lookup.
 * Neither can move a later field either: the stage count comes from the candidate table,
 * not from the reply, so every offset here is a constant. Evidence: audits/asus/AUDIT.json.
 *
 * A single unreadable stage withholds the table whole rather than shortening it: a
 * three-row table under a four-stage model would renumber the stages the device reported.
 */
export function readAsusSettings(raw:Uint8Array,candidate:AsusCandidate):AsusSettingsReading {
  if(raw.length!==64||raw[0]!==0x12||raw[1]!==4||raw[2]!==0)throw new Error('Invalid ASUS settings reply.');
  const view=new DataView(raw.buffer,raw.byteOffset,raw.byteLength),stages=Array.from({length:candidate.dpiCount},(_,index)=>(view.getUint16(4+index*2,true)+1)*100);
  const rateIndex=view.getUint16(4+candidate.dpiCount*2,true);
  const issues:AsusReadIssue[]=[];
  const unreadable=stages.filter(value=>!validAsusDpi(value,candidate));
  if(unreadable.length)issues.push({field:'dpi',offset:4,raw:Array.from(raw.subarray(4,4+candidate.dpiCount*2)),
    // (u16+1)*100 is always a whole step >= 100, so the ceiling is the only condition this can reject on.
    reason:`stage values ${unreadable.join(', ')} are above the ${candidate.dpiMax} DPI ceiling this build reads for the model; the raw record is preserved and the table is withheld whole`});
  if(rateIndex>=ASUS_POLLING_RATES.length)issues.push({field:'polling-rate',offset:4+candidate.dpiCount*2,raw:Array.from(raw.subarray(4+candidate.dpiCount*2,6+candidate.dpiCount*2)),
    reason:`polling code ${rateIndex} is not one of the four this build reads; the raw code is preserved and no rate is assumed`});
  const snapping=view.getUint16(8+candidate.dpiCount*2,true);
  const response=view.getUint16(6+candidate.dpiCount*2,true);
  return {raw:Uint8Array.from(raw),stages:unreadable.length?null:stages,rate:ASUS_POLLING_RATES[rateIndex],
    ...(snapping<=1?{angleSnapping:snapping===1}:{}),
    ...(response>=2&&response<=7?{debounceMs:ASUS_DEBOUNCE_MS[response-2]}:{}),issues};
}
/** Strict contract for the write path, expressed on the tolerant reader. Message unchanged. */
export function decodeAsusSettings(raw:Uint8Array,candidate:AsusCandidate):AsusSettings {
  const reading=readAsusSettings(raw,candidate);
  if(reading.issues.length)throw new Error('ASUS returned unsupported DPI or polling fields.');
  return {raw:reading.raw,stages:reading.stages as number[],rate:reading.rate as number,
    ...(reading.angleSnapping===undefined?{}:{angleSnapping:reading.angleSnapping}),
    ...(reading.debounceMs===undefined?{}:{debounceMs:reading.debounceMs})};
}
/** Write one reviewed field. No whole-report defaults or unrelated values are sent. */
function setting(field:number,value:number):Uint8Array<ArrayBuffer>{const packet=new Uint8Array(64);packet.set([0x51,0x31,field,0,value&255,value>>>8]);return packet;}
export function asusDpiPacket(stage:number,value:number,candidate:AsusCandidate):Uint8Array<ArrayBuffer>{
  if(!Number.isInteger(stage)||stage<1||stage>candidate.dpiCount||!validAsusDpi(value,candidate))throw new Error('Unsupported ASUS DPI stage or value.');
  return setting(stage-1,value/100-1);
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
