import type { HidCollection, HidDevice, HidReport } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { MCHOSE_MODEL_SOURCE, MCHOSE_PROTOCOL_SOURCE, MCHOSE_VENDOR_IDS, findMchoseModel } from './mchose-candidates';
import { MCHOSE_ADVANCED_SOURCE } from './mchose-codec';

export interface MchoseAdapterMatch extends RuntimeAdapterMatch {adapterId:'mchose-mhub-config';shortBytes:number;longBytes:64}

export function reportBytes(report:HidReport):number {
  if(!report||!Array.isArray(report.items)||!report.items.length||report.items.length>64)return -1;
  let bits=0;
  for(const item of report.items){if(!item||!Number.isInteger(item.reportSize)||!Number.isInteger(item.reportCount)||item.reportSize<1||item.reportSize>32||item.reportCount<1||item.reportCount>1024)return -1;bits+=item.reportSize*item.reportCount;}
  return bits%8?-1:bits/8;
}

/** Admit the real feature channel by capacity. The FF0B firmware interface and
 * FF00 MagDock are different protocols; neither is used for configuration. */
export function matchMchoseAdapter(device:HidDevice):MchoseAdapterMatch|null {
  if(!device||!MCHOSE_VENDOR_IDS.some(vid=>vid===device.vendorId)||device.vendorId===0x3837&&device.productId===0x1012||!Array.isArray(device.collections)||device.collections.length>64)return null;
  const queue:{node:HidCollection;depth:number}[]=device.collections.map(node=>({node,depth:0}));
  let count=0,channels=0,shortBytes=0;
  while(queue.length){
    const {node,depth}=queue.shift()!;
    if(++count>64||depth>8||!node||!Array.isArray(node.children)||!Array.isArray(node.featureReports))return null;
    if(node.usagePage===0xff01&&node.usage===1){
      const short=node.featureReports.filter(report=>report?.reportId===0x11),long=node.featureReports.filter(report=>report?.reportId===0x12);
      if(short.length===1&&long.length===1){const size=reportBytes(short[0]);if(size>=20&&size<=64&&reportBytes(long[0])===64){channels++;shortBytes=size;}}
    }
    queue.push(...node.children.map(child=>({node:child,depth:depth+1})));
  }
  if(channels!==1)return null;
  const known=findMchoseModel(device.productId);
  return {adapterId:'mchose-mhub-config',model:known?.model??'MCHOSE M HUB endpoint',vendorId:device.vendorId,productId:device.productId,connection:known?'wired':'unknown',hardwareVerified:false,writeMode:'read-only',discovery:'protocol-handshake',shortBytes,longBytes:64,evidence:[MCHOSE_MODEL_SOURCE,MCHOSE_PROTOCOL_SOURCE,MCHOSE_ADVANCED_SOURCE]};
}
