import type { HidDevice, HidReport } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';

/** Original Sony web08a7f4... and desktop77082a...; direct GET only. */
export const INZONE_INFO_SOURCE='https://inzone-hub-for-web.sony.net/static/js/main.b792e1a8.js';

export const INZONE_INFO_CANDIDATE=Object.freeze({vendorId:0x054c,productId:0x0fae,usagePage:0xff00,reportId:0,payloadBytes:64,model:'Sony INZONE Mouse-A'});

export function reportBytes(report:HidReport):number {
  if(!report||!Array.isArray(report.items)||!report.items.length||report.items.length>64)return -1;
  let bits=0;
  for(const item of report.items){
    if(!item||!Number.isInteger(item.reportSize)||item.reportSize<1||item.reportSize>32||!Number.isInteger(item.reportCount)||item.reportCount<1||item.reportCount>8192)return -1;
    bits+=item.reportSize*item.reportCount;
  }
  return bits%8?-1:bits/8;
}

/** Source-derived conservative gate; no captured descriptor or invented fixed collection usage. */
export function matchInzoneInfoAdapter(device:HidDevice):RuntimeAdapterMatch|null {
  const c=INZONE_INFO_CANDIDATE;
  if(!device||device.vendorId!==c.vendorId||device.productId!==c.productId||!Array.isArray(device.collections)||device.collections.length!==1)return null;
  const collection=device.collections[0];
  if(!collection||collection.usagePage!==c.usagePage||!Number.isInteger(collection.usage)||collection.usage<0||collection.usage>65535
    ||!Array.isArray(collection.children)||collection.children.length!==0||!Array.isArray(collection.inputReports)||collection.inputReports.length!==1
    ||!Array.isArray(collection.outputReports)||collection.outputReports.length!==1||!Array.isArray(collection.featureReports)||collection.featureReports.length!==0)return null;
  for(const report of [collection.inputReports[0],collection.outputReports[0]])if(!report||report.reportId!==0||reportBytes(report)!==64)return null;
  return {adapterId:'sony-inzone-info',model:c.model,vendorId:c.vendorId,productId:c.productId,connection:'wired',hardwareVerified:false,writeMode:'read-only',discovery:'protocol-handshake',evidence:[INZONE_INFO_SOURCE]};
}
