import type { HidCollection, HidDevice, HidReport } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { type NinjutsoV2Format } from './ninjutso-codec';

export const MICE = [0xae11,0xae12,0xae13,0xae14,0xae15,0xae16];

export const RECEIVERS = [0xae1c,0xae8c,0xae8a];

export const SOURCE = 'https://www.ninjaforce.co/_nuxt/BiYPX5p0.js';

export interface NinjutsoAdapterMatch extends RuntimeAdapterMatch { format:NinjutsoV2Format }

export function reportBits(report:HidReport):number {
  if(!Array.isArray(report.items)||!report.items.length||report.items.length>64)return -1;
  let bits=0;
  for(const item of report.items) {
    if(!Number.isInteger(item.reportSize)||item.reportSize<1||item.reportSize>32||!Number.isInteger(item.reportCount)||item.reportCount<1||item.reportCount>8192)return -1;
    bits+=item.reportSize*item.reportCount;
  }
  return bits;
}

/** Exact source PID candidates plus one unambiguous, unprotected vendor channel. */
export function matchNinjutsoAdapter(device:HidDevice):NinjutsoAdapterMatch|null {
  if(!device||device.vendorId!==0x1915||![...MICE,...RECEIVERS].includes(device.productId)||!Array.isArray(device.collections)||device.collections.length>64)return null;
  const pending:{collection:HidCollection;depth:number;protectedParent:boolean}[]=device.collections.map(collection=>({collection,depth:0,protectedParent:false}));
  let visited=0,controlCount=0,configCount=0,controlCollection:HidCollection|undefined,configCollection:HidCollection|undefined;
  let format:NinjutsoV2Format|undefined;
  while(pending.length) {
    const {collection,depth,protectedParent}=pending.shift()!;
    if(++visited>64||depth>8||!collection||!Array.isArray(collection.children)||!Array.isArray(collection.featureReports)
      ||!Number.isInteger(collection.usagePage)||collection.usagePage<0||collection.usagePage>65535||!Number.isInteger(collection.usage)||collection.usage<0||collection.usage>65535)return null;
    const protectedCollection=protectedParent||collection.usagePage<0xff00;
    for(const report of collection.featureReports) {
      if(!report)return null;
      if(report.reportId!==4&&report.reportId!==5)continue;
      if(protectedCollection)return null;
      const bits=reportBits(report);
      if(report.reportId===5){controlCount++;if(bits!==31*8)return null;controlCollection=collection;}
      else {configCount++;if(bits!==73*8&&bits!==703*8)return null;format=bits===73*8?'short-73':'long-703';configCollection=collection;}
    }
    pending.push(...collection.children.map(collection=>({collection,depth:depth+1,protectedParent:protectedCollection})));
  }
  if(controlCount!==1||configCount!==1||controlCollection!==configCollection||!format)return null;
  return {adapterId:'ninjutso-sora-v2',model:'Ninjutso Sora V2',vendorId:device.vendorId,productId:device.productId,
    connection:RECEIVERS.includes(device.productId)?'receiver':'wired',format,hardwareVerified:false,writeMode:'experimental-device',
    evidence:[SOURCE,'https://www.ninjaforce.co/_nuxt/C1GOt8qE.js','https://www.ninjaforce.co/_nuxt/DnKJfvde.js']};
}
