import type { HidDevice, HidReport } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { AEROX5_WIRELESS_DIABLO4 } from './steelseries-aerox5-wireless-diablo4-codec';

export function exactReport(reports:HidReport[],bytes:number):boolean {
  if(!Array.isArray(reports)||reports.length!==1)return false;
  const r=reports[0];
  return !!r&&r.reportId===0&&Array.isArray(r.items)&&r.items.length===1&&!!r.items[0]&&r.items[0].reportSize===8&&r.items[0].reportCount===bytes;
}

/** Complete own firmware interface3 layout; not a live descriptor capture. */
export function matchSteelSeriesAerox5WirelessDiablo4Adapter(device:HidDevice):RuntimeAdapterMatch|null {
  if(!device||device.vendorId!==AEROX5_WIRELESS_DIABLO4.vendorId||device.productId!==AEROX5_WIRELESS_DIABLO4.productId||!Array.isArray(device.collections)||device.collections.length!==1)return null;
  const c=device.collections[0];
  if(!c||c.usagePage!==AEROX5_WIRELESS_DIABLO4.usagePage||c.usage!==AEROX5_WIRELESS_DIABLO4.usage||!Array.isArray(c.children)||c.children.length||!exactReport(c.inputReports,64)||!exactReport(c.outputReports,64)||!exactReport(c.featureReports,512))return null;
  return{adapterId:'steelseries-aerox5-wireless-diablo4',model:AEROX5_WIRELESS_DIABLO4.model,vendorId:AEROX5_WIRELESS_DIABLO4.vendorId,productId:AEROX5_WIRELESS_DIABLO4.productId,connection:'wired',hardwareVerified:false,writeMode:'read-only',evidence:[AEROX5_WIRELESS_DIABLO4.source]};
}
