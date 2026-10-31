/** Ordinary Rival 600 own GG118 image d2826288…e80d; native VA=file+0800a000.
 * GET13/12 can materialize configuration records and are deliberately unavailable.
 */
export const RIVAL600=Object.freeze({vendorId:0x1038,productId:0x1724,model:'SteelSeries Rival 600',firmware:'2.52',usagePage:0xffc0,usage:1,payloadBytes:32,featureBytes:578,spacingMs:10,source:'https://engine.steelseriescdn.com/SteelSeriesGG118.0.0Setup.exe'});
export type Rival600ReadKind='firmware'|'active'|'polling';
export interface Rival600Snapshot {firmware:Uint8Array;firmwareTail:Uint8Array;active:Uint8Array;polling:Uint8Array;activeRaw:number;pollingRaw:number}
export function copyRival600Bytes(value:Uint8Array|DataView):Uint8Array {
  if(!(value instanceof Uint8Array)&&!(value instanceof DataView))throw new Error('Invalid Rival 600 bytes.');
  return new Uint8Array(value.buffer,value.byteOffset,value.byteLength).slice();
}
export function rival600Read(kind:Rival600ReadKind):Uint8Array {
  const opcodes={firmware:0x10,active:0x16,polling:0x14};
  if(!Object.hasOwn(opcodes,kind))throw new Error('Unreviewed Rival 600 command.');
  // Native GET10 checks byte2; GET14 selects live profile with byte1=0.
  const frame=new Uint8Array(32);frame[0]=opcodes[kind];return frame;
}
export function rival600Decode(kind:Rival600ReadKind,value:Uint8Array|DataView):Uint8Array {
  const bytes=copyRival600Bytes(value),used={firmware:2,active:1,polling:1};
  if(!Object.hasOwn(used,kind)||bytes.length!==32)throw new Error('Invalid Rival 600 response length or kind.');
  if(bytes.subarray(used[kind]).some(Boolean))throw new Error('Unexpected Rival 600 response padding or query shape.');
  if(kind==='firmware'&&(bytes[0]!==0x34||bytes[1]!==2))throw new Error('Unreviewed Rival 600 firmware; only reported 2.52 is reviewed.');
  // Active and polling have no echo and share the same one-byte native shape.
  return bytes;
}
export function rival600NominalPolling(code:number):1000|500|250|125|null {
  switch(code){case 1:return 1000;case 2:return 500;case 3:return 250;case 4:return 125;default:return null;}
}
export function rival600SameSnapshot(a:Rival600Snapshot,b:Rival600Snapshot):boolean {
  return (['firmware','firmwareTail','active','polling'] as const).every(key=>a[key].length===b[key].length&&a[key].every((value,index)=>value===b[key][index]));
}
