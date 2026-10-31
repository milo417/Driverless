import type { HidDevice, HidReport } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { RIVAL5_DESTINY2 } from './steelseries-rival5-destiny2-codec';

export function exactReport(reports:HidReport[],bytes:number):boolean {
  if(!Array.isArray(reports)||reports.length!==1)return false;
  const r=reports[0];
  return !!r&&r.reportId===0&&Array.isArray(r.items)&&r.items.length===1&&!!r.items[0]&&r.items[0].reportSize===8&&r.items[0].reportCount===bytes;
}

/** Complete own firmware interface0 layout; not a live descriptor capture. */
export function matchSteelSeriesRival5Destiny2Adapter(device:HidDevice):RuntimeAdapterMatch|null {
  if(!device||device.vendorId!==RIVAL5_DESTINY2.vendorId||device.productId!==RIVAL5_DESTINY2.productId||!Array.isArray(device.collections)||device.collections.length!==1)return null;
  const c=device.collections[0];
  if(!c||c.usagePage!==RIVAL5_DESTINY2.usagePage||c.usage!==RIVAL5_DESTINY2.usage||!Array.isArray(c.children)||c.children.length||!exactReport(c.inputReports,64)||!exactReport(c.outputReports,64)||!exactReport(c.featureReports,512))return null;
  return{adapterId:'steelseries-rival5-destiny2',model:RIVAL5_DESTINY2.model,vendorId:RIVAL5_DESTINY2.vendorId,productId:RIVAL5_DESTINY2.productId,connection:'wired',hardwareVerified:false,writeMode:'read-only',evidence:[RIVAL5_DESTINY2.source]};
}
