import type { HidDevice, HidReport } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';

export const SOURCE='https://incott.net/mouse/update/g23g24/incott-app(1.4.0.3).zip';

export const WEB='https://incott.net/mouse/js/chunk-v1013.js';

export function reportBytes(report:HidReport):number {
  if(!Array.isArray(report?.items)||!report.items.length||report.items.length>64)return -1;
  let bits=0;
  for(const item of report.items){
    if(!item||!Number.isInteger(item.reportSize)||!Number.isInteger(item.reportCount)||item.reportSize<1||item.reportSize>32||item.reportCount<1||item.reportCount>4096)return -1;
    bits+=item.reportSize*item.reportCount;
  }
  return bits%8?-1:bits/8;
}

export function matchIncottAdapter(device:HidDevice):RuntimeAdapterMatch|null {
  if(!device||device.vendorId!==0x093a||![0x622c,0x522c].includes(device.productId)||!Array.isArray(device.collections)||!device.collections.length||device.collections.length>32)return null;
  let candidates=0,reports=0;
  for(const collection of device.collections){
    if(!collection||!Array.isArray(collection.featureReports)||!Array.isArray(collection.children))return null;
    const found=collection.featureReports.filter(report=>report?.reportId===9);reports+=found.length;
    if(collection.usagePage===0xff05&&collection.usage===1&&found.length===1&&reportBytes(found[0])===8)candidates++;
  }
  if(candidates!==1||reports!==1)return null;
  return {adapterId:'incott-gseries-config',model:'Incott configuration endpoint',vendorId:device.vendorId,productId:device.productId,
    connection:device.productId===0x522c?'receiver':'wired',discovery:'protocol-handshake',hardwareVerified:false,writeMode:'read-only',evidence:[SOURCE,WEB]};
}
