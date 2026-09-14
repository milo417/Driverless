import type { RapooCandidate } from './rapoo-candidates';

export const RAPOO_OUTPUT_REPORT_ID = 6;
export const RAPOO_FEATURE_REPORT_ID = 8;
export const RAPOO_PROFILE_ADDRESS = 0x010c;
export const RAPOO_PROFILE_BASES = Object.freeze([0x600,0xa00,0xe00,0x1200,0x1600,0x1a00,0x1e00,0x2200]);
export const RAPOO_POLLING_CODES = Object.freeze({125:8,250:4,500:2,1000:1,2000:132,4000:130,8000:129});
export const RAPOO_POLLING_RATES = Object.freeze(Object.keys(RAPOO_POLLING_CODES).map(Number));

function integer(value:number,min:number,max:number,label:string):void {
  if (!Number.isInteger(value)||value<min||value>max) throw new Error(`Invalid Rapoo ${label}.`);
}
export function rapooProfileBase(profile:number):number {
  integer(profile,0,7,'profile');return RAPOO_PROFILE_BASES[profile];
}
export function encodeRapooRead(address:number,length:number):Uint8Array {
  integer(address,0,0xffff,'read address');integer(length,1,24,'read length');
  if (address+length>0x10000) throw new Error('Rapoo read crosses the EEPROM address range.');
  return Uint8Array.of(0xff,0xa4,length,address&255,address>>>8);
}
export function encodeRapooWrite(address:number,data:Uint8Array):Uint8Array {
  integer(address,0,0xffff,'write address');
  if (!(data instanceof Uint8Array)) throw new Error('Invalid Rapoo write data.');
  const allowed=RAPOO_PROFILE_BASES.some(base=>{
    const offset=address-base;
    return data.length===1&&(offset===640||offset===664||offset===662&&data[0]<=6)
      ||data.length===2&&[648,712].some(start=>offset>=start&&offset<start+14&&(offset-start)%2===0);
  });
  if (!allowed) throw new Error('Rapoo write is outside the implemented DPI table/polling fields.');
  // Reads use LE16 addresses; the official writer explicitly pads to LE32.
  return Uint8Array.of(0xff,0xa5,data.length,address&255,address>>>8,0,0,...data);
}
export function rapooReplyStatus(reply:DataView):number {
  if (!(reply instanceof DataView)||reply.byteLength<1||reply.byteLength>4096) throw new Error('Malformed Rapoo feature reply.');
  return reply.getUint8(0);
}
export function decodeRapooAck(reply:DataView):void {
  if (rapooReplyStatus(reply)!==1) throw new Error('Rapoo rejected the EEPROM request.');
}
export function decodeRapooRead(reply:DataView,length:number):Uint8Array {
  integer(length,1,24,'read length');decodeRapooAck(reply);
  if (reply.byteLength<4+length) throw new Error('Truncated Rapoo EEPROM reply.');
  // receiveFeatureReport() is returned unchanged by the official wrapper:
  // byte 0 is status, bytes 1..3 are not interpreted, data starts at byte 4.
  return new Uint8Array(reply.buffer,reply.byteOffset+4,length).slice();
}
export function validateRapooDpi(value:number,candidate:RapooCandidate):void {
  integer(value,candidate.dpiMin,candidate.dpiMax,'DPI');
  if (value%candidate.dpiStep) throw new Error('Rapoo DPI must use the declared 50-DPI step.');
}
export function encodeRapooDpi(value:number,candidate:RapooCandidate):Uint8Array {
  validateRapooDpi(value,candidate);return Uint8Array.of(value&255,value>>>8);
}
export function encodeRapooPolling(value:number):number {
  if (!RAPOO_POLLING_RATES.includes(value)) throw new Error('Unsupported Rapoo polling rate.');
  return RAPOO_POLLING_CODES[value as keyof typeof RAPOO_POLLING_CODES];
}
export interface RapooSnapshot {
  profile:number;
  profileBytes:Uint8Array;
  /** Profile-relative bytes 640..664, including preserved neighboring fields. */
  settings:Uint8Array;
  /** All seven Y values, including disabled stages. */
  y:Uint8Array;
}
export interface RapooSettings {profile:number;activeStage:number;stageCount:number;pollingRate:number;stages:{x:number;y:number}[]}
export function decodeRapooSettings(snapshot:RapooSnapshot,candidate:RapooCandidate):RapooSettings {
  rapooProfileBase(snapshot.profile);
  if (snapshot.profileBytes.length!==4||snapshot.profileBytes[0]!==snapshot.profile||snapshot.settings.length!==25||snapshot.y.length!==14) throw new Error('Invalid Rapoo configuration snapshot.');
  const stageCount=snapshot.settings[22]+1,activeStage=snapshot.settings[24];
  integer(stageCount,1,7,'enabled DPI stage count');integer(activeStage,0,stageCount-1,'active DPI stage');
  const pollingRate=RAPOO_POLLING_RATES.find(rate=>encodeRapooPolling(rate)===snapshot.settings[0]);
  if (pollingRate===undefined) throw new Error('Unknown Rapoo polling code.');
  const xView=new DataView(snapshot.settings.buffer,snapshot.settings.byteOffset+8,14);
  const yView=new DataView(snapshot.y.buffer,snapshot.y.byteOffset,14);
  const stages=Array.from({length:7},(_,index)=>({x:xView.getUint16(index*2,true),y:yView.getUint16(index*2,true)}));
  for (const stage of stages.slice(0,stageCount)) {validateRapooDpi(stage.x,candidate);validateRapooDpi(stage.y,candidate);}
  return {profile:snapshot.profile,activeStage,stageCount,pollingRate,stages};
}
export function sameRapooSnapshot(left:RapooSnapshot,right:RapooSnapshot):boolean {
  return left.profile===right.profile&&(['profileBytes','settings','y'] as const).every(key=>
    left[key].length===right[key].length&&left[key].every((value,index)=>value===right[key][index]));
}
export type RapooChange = {kind:'dpi';value:number;stage?:number}|{kind:'polling';value:number}|{kind:'stage';value:number}|{kind:'table';stages:{x:number;y:number}[]};
export interface RapooPatch {address:number;data:Uint8Array}
export function planRapooChange(snapshot:RapooSnapshot,candidate:RapooCandidate,change:RapooChange):RapooPatch[] {
  const config=decodeRapooSettings(snapshot,candidate),base=rapooProfileBase(snapshot.profile);
  if (change.kind==='table') {
    if (!Array.isArray(change.stages)||change.stages.length<1||change.stages.length>7) throw new Error('Rapoo requires one to seven DPI stages.');
    if (change.stages.length<=config.activeStage) throw new Error('Select a retained Rapoo stage before removing the active stage.');
    for (const stage of change.stages) {
      if (!stage||Object.getPrototypeOf(stage)!==Object.prototype||Object.keys(stage).length!==2||!Object.hasOwn(stage,'x')||!Object.hasOwn(stage,'y')) throw new Error('Invalid Rapoo DPI stage.');
      validateRapooDpi(stage.x,candidate);validateRapooDpi(stage.y,candidate);
    }
    const patches:RapooPatch[]=[];
    // Initialize both axes before enabling new slots; retain unused slot bytes.
    for (const axis of ['x','y'] as const) change.stages.forEach((stage,index)=>{
      if (stage[axis]!==config.stages[index][axis]) patches.push({address:base+(axis==='x'?648:712)+index*2,data:encodeRapooDpi(stage[axis],candidate)});
    });
    if (change.stages.length!==config.stageCount) patches.push({address:base+662,data:Uint8Array.of(change.stages.length-1)});
    return patches;
  }
  if (change.kind==='polling') {
    const code=encodeRapooPolling(change.value);
    return code===snapshot.settings[0]?[]:[{address:base+640,data:Uint8Array.of(code)}];
  }
  if (change.kind==='stage') {
    integer(change.value,1,config.stageCount,'DPI stage');
    return change.value===config.activeStage+1?[]:[{address:base+664,data:Uint8Array.of(change.value-1)}];
  }
  validateRapooDpi(change.value,candidate);
  const stage=change.stage??config.activeStage+1;
  integer(stage,1,config.stageCount,'DPI stage');
  const index=stage-1,existing=config.stages[index],patches:RapooPatch[]=[];
  if (existing.x!==change.value) patches.push({address:base+648+index*2,data:encodeRapooDpi(change.value,candidate)});
  if (existing.x===existing.y&&existing.y!==change.value) patches.push({address:base+712+index*2,data:encodeRapooDpi(change.value,candidate)});
  return patches;
}
export function applyRapooPatch(snapshot:RapooSnapshot,patch:RapooPatch):RapooSnapshot {
  encodeRapooWrite(patch.address,patch.data);
  const next=structuredClone(snapshot),offset=patch.address-rapooProfileBase(snapshot.profile);
  if (offset>=640&&offset+patch.data.length<=665) next.settings.set(patch.data,offset-640);
  else if (offset>=712&&offset+patch.data.length<=726) next.y.set(patch.data,offset-712);
  else throw new Error('Rapoo patch targets a different profile.');
  return next;
}
