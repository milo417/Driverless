import type { HidDevice, HidReport } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { RIVAL600 } from './steelseries-rival600-codec';

export function exactReport(reports:HidReport[],bytes:number):boolean {
  if(!Array.isArray(reports)||reports.length!==1)return false;
  const r=reports[0];
  return !!r&&r.reportId===0&&Array.isArray(r.items)&&r.items.length===1&&!!r.items[0]&&r.items[0].reportSize===8&&r.items[0].reportCount===bytes;
}

/** Complete own firmware interface0 layout; not a live descriptor capture. */
export function matchSteelSeriesRival600Adapter(device:HidDevice):RuntimeAdapterMatch|null {
  if(!device||device.vendorId!==RIVAL600.vendorId||device.productId!==RIVAL600.productId||!Array.isArray(device.collections)||device.collections.length!==1)return null;
  const c=device.collections[0];
  if(!c||c.usagePage!==RIVAL600.usagePage||c.usage!==RIVAL600.usage||!Array.isArray(c.children)||c.children.length||!exactReport(c.inputReports,32)||!exactReport(c.outputReports,32)||!exactReport(c.featureReports,578))return null;
  return{adapterId:'steelseries-rival600',model:RIVAL600.model,vendorId:RIVAL600.vendorId,productId:RIVAL600.productId,connection:'wired',hardwareVerified:false,writeMode:'read-only',evidence:[RIVAL600.source]};
}
