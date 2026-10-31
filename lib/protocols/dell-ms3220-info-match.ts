import type { HidDevice, HidReport } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';

export const DELL_MS3220_INFO_SOURCE='https://www.dell.com/support/home/en-us/drivers/driversdetails?driverid=dn6v3';

export const DELL_MS3220_INFO_CANDIDATE=Object.freeze({vendorId:0x413c,productId:0x250e,model:'Dell MS3220'});

export function reportBytes(report:HidReport):number {
  if(!Array.isArray(report.items)||report.items.length===0||report.items.length>64)return -1;
  let bits=0;
  for(const item of report.items){
    if(!item||!Number.isInteger(item.reportSize)||item.reportSize<1||item.reportSize>32||!Number.isInteger(item.reportCount)||item.reportCount<1||item.reportCount>8192)return -1;
    bits+=item.reportSize*item.reportCount;
  }
  return bits%8?-1:bits/8;
}

/** Native dynamic selector plus a conservative actual browser report-size gate.
 * This is not an embedded or captured MS3220 HID descriptor. */
export function matchDellMs3220InfoAdapter(device:HidDevice):RuntimeAdapterMatch|null {
  const candidate=DELL_MS3220_INFO_CANDIDATE;
  if(!device||device.vendorId!==candidate.vendorId||device.productId!==candidate.productId||!Array.isArray(device.collections)||device.collections.length>64)return null;
  const queue=device.collections.map(collection=>({collection,depth:0}));let visited=0,channels=0;
  while(queue.length){
    const {collection,depth}=queue.shift()!;
    if(++visited>64||depth>8||!collection||!Array.isArray(collection.children)||!Array.isArray(collection.inputReports)||!Array.isArray(collection.outputReports)||!Array.isArray(collection.featureReports)
      ||!Number.isInteger(collection.usagePage)||collection.usagePage<0||collection.usagePage>65535||!Number.isInteger(collection.usage)||collection.usage<0||collection.usage>65535)return null;
    for(const reports of [collection.inputReports,collection.outputReports,collection.featureReports]){
      if(reports.length>64||reports.some(report=>!report||!Number.isInteger(report.reportId)||report.reportId<0||report.reportId>255))return null;
    }
    if(collection.inputReports.some(report=>report.reportId===8)||collection.outputReports.some(report=>report.reportId===8))return null;
    const features=collection.featureReports.filter(report=>report.reportId===8);
    if(features.length){
      if(depth!==0||collection.usagePage!==0xff01||collection.usage!==1||features.length!==1||reportBytes(features[0])!==31)return null;
      channels++;
    }
    queue.push(...collection.children.map(child=>({collection:child,depth:depth+1})));
  }
  return channels===1?{...candidate,adapterId:'dell-ms3220-info',connection:'wired',hardwareVerified:false,writeMode:'read-only',discovery:'protocol-handshake',evidence:[DELL_MS3220_INFO_SOURCE]}:null;
}
