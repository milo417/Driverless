import type { HidDevice, HidReport } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';

/** Original Terminal9e35366b...; direct A3/BC reads only. Research writers stay unregistered. */
export const WALLHACK_INFO_SOURCE='https://terminal.wallhack.com/assets/index-CoWlRbk1.js';

export const WALLHACK_INFO_CANDIDATE=Object.freeze({vendorId:0x3879,productId:0x1110,usagePage:0xff1c,usage:0x92,reportId:4,payloadBytes:63,model:'WALLHACK M-001',firmware:Object.freeze([57,40,53] as const)});

export function reportBytes(report:HidReport):number {
  if(!report||!Array.isArray(report.items)||!report.items.length||report.items.length>64)return -1;
  let bits=0;
  for(const item of report.items){
    if(!item||!Number.isInteger(item.reportSize)||item.reportSize<1||item.reportSize>32||!Number.isInteger(item.reportCount)||item.reportCount<1||item.reportCount>8192)return -1;
    bits+=item.reportSize*item.reportCount;
  }
  return bits%8?-1:bits/8;
}

/** The report shape is a conservative source-derived gate, not a captured HID descriptor. */
export function matchWallhackInfoAdapter(device:HidDevice):RuntimeAdapterMatch|null {
  const c=WALLHACK_INFO_CANDIDATE;
  if(!device||device.vendorId!==c.vendorId||device.productId!==c.productId||!Array.isArray(device.collections)||device.collections.length>64)return null;
  const queue=device.collections.map(collection=>({collection,depth:0,protectedParent:false}));let visited=0,inputs=0,outputs=0,channels=0;
  while(queue.length){
    const {collection,depth,protectedParent}=queue.shift()!;
    if(++visited>64||depth>8||!collection||!Array.isArray(collection.children)||!Array.isArray(collection.inputReports)||!Array.isArray(collection.outputReports)||!Array.isArray(collection.featureReports)
      ||!Number.isInteger(collection.usagePage)||collection.usagePage<0||collection.usagePage>65535||!Number.isInteger(collection.usage)||collection.usage<0||collection.usage>65535)return null;
    const protectedNode=protectedParent||collection.usagePage<0xff00;
    for(const reports of [collection.inputReports,collection.outputReports,collection.featureReports]){
      if(reports.length>64||reports.some(report=>!report||!Number.isInteger(report.reportId)||report.reportId<0||report.reportId>255))return null;
    }
    const incoming=collection.inputReports.filter(report=>report.reportId===4),outgoing=collection.outputReports.filter(report=>report.reportId===4);
    inputs+=incoming.length;outputs+=outgoing.length;
    if(collection.featureReports.some(report=>report.reportId===4))return null;
    if(incoming.length||outgoing.length){
      if(protectedNode||collection.usagePage!==c.usagePage||collection.usage!==c.usage||incoming.length!==1||outgoing.length!==1||reportBytes(incoming[0])!==63||reportBytes(outgoing[0])!==63)return null;
      channels++;
    }
    queue.push(...collection.children.map(child=>({collection:child,depth:depth+1,protectedParent:protectedNode})));
  }
  return channels===1&&inputs===1&&outputs===1?{adapterId:'wallhack-info',model:c.model,vendorId:c.vendorId,productId:c.productId,connection:'unknown',hardwareVerified:false,writeMode:'read-only',discovery:'protocol-handshake',evidence:[WALLHACK_INFO_SOURCE]}:null;
}
