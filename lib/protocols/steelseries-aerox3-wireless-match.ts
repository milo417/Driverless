import type { HidDevice, HidReport } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { AEROX3_WIRELESS } from './steelseries-aerox3-wireless-codec';

export function exactReport(reports:HidReport[],bytes:number):boolean {
  if(!Array.isArray(reports)||reports.length!==1)return false;
  const r=reports[0];
  return !!r&&r.reportId===0&&Array.isArray(r.items)&&r.items.length===1&&!!r.items[0]&&r.items[0].reportSize===8&&r.items[0].reportCount===bytes;
}

/** Complete own firmware interface3 layout; not a live descriptor capture. */
export function matchSteelSeriesAerox3WirelessAdapter(device:HidDevice):RuntimeAdapterMatch|null {
  if(!device||device.vendorId!==AEROX3_WIRELESS.vendorId||device.productId!==AEROX3_WIRELESS.productId||!Array.isArray(device.collections)||device.collections.length!==1)return null;
  const c=device.collections[0];
  if(!c||c.usagePage!==AEROX3_WIRELESS.usagePage||c.usage!==AEROX3_WIRELESS.usage||!Array.isArray(c.children)||c.children.length||!exactReport(c.inputReports,64)||!exactReport(c.outputReports,64)||!exactReport(c.featureReports,512))return null;
  return{adapterId:'steelseries-aerox3-wireless',model:AEROX3_WIRELESS.model,vendorId:AEROX3_WIRELESS.vendorId,productId:AEROX3_WIRELESS.productId,connection:'wired',hardwareVerified:false,writeMode:'read-only',evidence:[AEROX3_WIRELESS.source]};
}
