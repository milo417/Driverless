import type {HidDevice} from '../hid';

// CORE 2.1.21.4: explicit MouseV2ProDeviceHandler cable identities.
// 258A:2014 is ambiguous; Classic shares its bootloader PID. Both stay out.
export const GLORIOUS_V2PRO_INFO_SOURCE='https://gloriouscore.nyc3.digitaloceanspaces.com/CORE2/app/GloriousCORE_2.1.21_Setup.zip';
export const GLORIOUS_V2PRO_INFO_CANDIDATES=Object.freeze(([
  [0x2011,'Glorious Model O Wireless'],[0x2012,'Glorious Model D Wireless'],
  [0x2013,'Glorious Model O Minus Wireless'],[0x2015,'Glorious Model O Pro Wireless'],
  [0x2017,'Glorious Model D Pro Wireless'],[0x2018,'Glorious Series One Pro Wireless'],
  [0x2019,'Glorious Model O2 Pro Wireless'],[0x201a,'Glorious Model D2 Pro Wireless'],
  [0x201b,'Glorious Model O2 Pro 4k/8k Wireless'],[0x201c,'Glorious Model D2 Pro 4k/8k Wireless'],
  [0x201d,'Glorious Series 2 Pro Wireless'],
] as const).map(([productId,model])=>Object.freeze({vendorId:0x258a,productId,model,connection:'wired' as const})));
export type GloriousV2ProInfoCandidate=typeof GLORIOUS_V2PRO_INFO_CANDIDATES[number];

export function gloriousV2ProInfoCandidate(device:HidDevice):GloriousV2ProInfoCandidate|undefined {
  return device&&GLORIOUS_V2PRO_INFO_CANDIDATES.find(row=>row.vendorId===device.vendorId&&row.productId===device.productId);
}
export function gloriousV2ProInfoTransport(device:HidDevice):boolean {
  if(!gloriousV2ProInfoCandidate(device)||!Array.isArray(device.collections))return false;
  const queue=device.collections.map(collection=>({collection,depth:0,protectedParent:false}));let matches=0,visited=0;
  while(queue.length){
    const {collection,depth,protectedParent}=queue.shift()!;
    if(++visited>64||depth>8||!collection||!Number.isInteger(collection.usagePage)||collection.usagePage<0||collection.usagePage>0xffff
      ||!Number.isInteger(collection.usage)||collection.usage<0||collection.usage>0xffff||!Array.isArray(collection.children)||!Array.isArray(collection.featureReports))return false;
    for(const report of collection.featureReports){
      if(!report||!Number.isInteger(report.reportId)||report.reportId<0||report.reportId>255)return false;
      if(report.reportId!==0)continue;
      if(protectedParent||collection.usagePage!==0xffff||collection.usage!==0||!Array.isArray(report.items)||!report.items.length)return false;
      let bits=0;
      for(const item of report.items){
        if(!item||!Number.isInteger(item.reportSize)||!Number.isInteger(item.reportCount)||item.reportSize<1||item.reportSize>32||item.reportCount<1||item.reportCount>512)return false;
        bits+=item.reportSize*item.reportCount;
      }
      if(bits!==512)return false;matches++;
    }
    queue.push(...collection.children.map(child=>({collection:child,depth:depth+1,protectedParent:protectedParent||collection.usagePage<0xff00})));
  }
  return matches===1;
}
export function encodeGloriousV2ProInfo(kind:'firmware'|'battery'):Uint8Array<ArrayBuffer> {
  if(kind!=='firmware'&&kind!=='battery')throw new Error('Unknown Glorious information query.');
  // Native seven-byte buffer includes the report-zero prefix.
  return Uint8Array.of(0,0,2,kind==='firmware'?3:2,0,kind==='firmware'?0x81:0x83);
}
function payload(view:DataView):Uint8Array {
  if(!(view instanceof DataView))throw new Error('Invalid Glorious information response.');
  let bytes=new Uint8Array(view.buffer,view.byteOffset,view.byteLength);
  if(bytes.length===65&&bytes[0]===0)bytes=bytes.subarray(1);
  else if(bytes.length!==64)throw new Error('Invalid Glorious information response length.');
  if(bytes[0]!==0xa1)throw new Error('Glorious information response did not succeed.');
  return bytes;
}
export function decodeGloriousV2ProFirmware(view:DataView):string {
  const bytes=payload(view);
  // CORE's firmware parser establishes no response opcode echo. It does
  // establish 0x83 as a battery reply, which must never become a version.
  if(bytes[5]===0x83)throw new Error('Glorious battery response cannot identify firmware.');
  return Array.from(bytes.subarray(6,10)).join('.');
}
export function decodeGloriousV2ProBattery(view:DataView):{percent:number;charging?:boolean} {
  const bytes=payload(view);
  if(bytes[5]!==0x83||bytes[7]>100)throw new Error('Invalid Glorious battery response.');
  return {percent:bytes[7],...([0,1].includes(bytes[6])?{charging:bytes[6]===1}:{})};
}
