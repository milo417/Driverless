import type { HidDevice, HidReport } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { AEROX9_WIRELESS_WE } from './steelseries-aerox9-wireless-we-codec';

export function exactReport(reports:HidReport[],bytes:number):boolean {
  if(!Array.isArray(reports)||reports.length!==1)return false;
  const r=reports[0];
  return !!r&&r.reportId===0&&Array.isArray(r.items)&&r.items.length===1&&!!r.items[0]&&r.items[0].reportSize===8&&r.items[0].reportCount===bytes;
}

/** Complete own firmware interface3 layout; not a live descriptor capture. */
export function matchSteelSeriesAerox9WirelessWeAdapter(device:HidDevice):RuntimeAdapterMatch|null {
  if(!device||device.vendorId!==AEROX9_WIRELESS_WE.vendorId||device.productId!==AEROX9_WIRELESS_WE.productId||!Array.isArray(device.collections)||device.collections.length!==1)return null;
  const c=device.collections[0];
  if(!c||c.usagePage!==AEROX9_WIRELESS_WE.usagePage||c.usage!==AEROX9_WIRELESS_WE.usage||!Array.isArray(c.children)||c.children.length||!exactReport(c.inputReports,64)||!exactReport(c.outputReports,64)||!exactReport(c.featureReports,512))return null;
  return{adapterId:'steelseries-aerox9-wireless-we',model:AEROX9_WIRELESS_WE.model,vendorId:AEROX9_WIRELESS_WE.vendorId,productId:AEROX9_WIRELESS_WE.productId,connection:'wired',hardwareVerified:false,writeMode:'read-only',evidence:[AEROX9_WIRELESS_WE.source]};
}
