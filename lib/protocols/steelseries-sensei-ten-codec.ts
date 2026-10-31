/** Ordinary Sensei Ten own GG118 SCM + native 0.11 image; no other model's framing. */
export const SENSEI_TEN=Object.freeze({vendorId:0x1038,productId:0x1832,model:'SteelSeries Sensei Ten',firmware:'0.11',usagePage:0xffc0,usage:1,payloadBytes:64,featureBytes:262,spacingMs:30,source:'docs/reverse-engineering/steelseries-sensei-ten-20261021.md'});
export type SenseiTenReadKind='firmware'|'dpi'|'polling';
export interface SenseiTenSnapshot {firmware:Uint8Array;firmwareTail:Uint8Array;dpi:Uint8Array;polling:Uint8Array;enableMask:number;activeStage:number;dpiFactors:number[];pollingCode:number}
export function copySenseiTenBytes(value:Uint8Array|DataView):Uint8Array {
  if(!(value instanceof Uint8Array)&&!(value instanceof DataView))throw new Error('Invalid Sensei Ten bytes.');
  return new Uint8Array(value.buffer,value.byteOffset,value.byteLength).slice();
}
export function senseiTenRead(kind:SenseiTenReadKind):Uint8Array {
  const opcodes={firmware:0x90,dpi:0xd5,polling:0xd4};
  if(!Object.prototype.hasOwnProperty.call(opcodes,kind))throw new Error('Unreviewed Sensei Ten command.');
  const frame=new Uint8Array(64);frame[0]=opcodes[kind];return frame;
}
export function senseiTenDecode(kind:SenseiTenReadKind,value:Uint8Array|DataView):Uint8Array {
  const bytes=copySenseiTenBytes(value),lengths={firmware:2,dpi:12,polling:1};
  if(!Object.prototype.hasOwnProperty.call(lengths,kind)||bytes.length!==64)throw new Error('Invalid Sensei Ten response length or kind.');
  if(bytes[0]===0xaa&&bytes[1]===0x55)throw new Error('Unsolicited Sensei Ten notification. Reconnect before retrying.');
  if(bytes.subarray(lengths[kind]).some(byte=>byte!==0))throw new Error('Unexpected Sensei Ten response padding or query shape.');
  if(kind==='firmware'&&(bytes[0]!==11||bytes[1]!==0))throw new Error('Unreviewed Sensei Ten firmware; only nominal 0.11 is reviewed.');
  if(kind==='dpi'&&(bytes[1]<1||bytes[1]>5))throw new Error('Invalid Sensei Ten active stage.');
  return bytes;
}
export function senseiTenDpiFactor(frame:Uint8Array,slot:number):number {return frame[2+slot*2]|frame[3+slot*2]<<8;}
export function senseiTenNominalDpi(factor:number):number|null {return Number.isInteger(factor)&&factor>=1&&factor<=360?factor*50:null;}
export function senseiTenNominalPolling(code:number):number|null {return Number.isInteger(code)&&code>=1&&code<=4?1000/(1<<(code-1)):null;}
export function senseiTenSameSnapshot(a:SenseiTenSnapshot,b:SenseiTenSnapshot):boolean {
  return (['firmware','firmwareTail','dpi','polling'] as const).every(key=>a[key].length===b[key].length&&a[key].every((value,index)=>value===b[key][index]));
}
