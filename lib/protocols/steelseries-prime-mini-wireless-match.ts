import type { HidDevice, HidReport } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { PRIME_MINI_WIRELESS } from './steelseries-prime-mini-wireless-codec';

export function exactReport(reports:HidReport[],bytes:number):boolean {
  if(!Array.isArray(reports)||reports.length!==1)return false;
  const r=reports[0];
  return !!r&&r.reportId===0&&Array.isArray(r.items)&&r.items.length===1&&!!r.items[0]&&r.items[0].reportSize===8&&r.items[0].reportCount===bytes;
}

/** Complete own firmware interface3 layout; not a live descriptor capture. */
export function matchSteelSeriesPrimeMiniWirelessAdapter(device:HidDevice):RuntimeAdapterMatch|null {
  if(!device||device.vendorId!==PRIME_MINI_WIRELESS.vendorId||device.productId!==PRIME_MINI_WIRELESS.productId||!Array.isArray(device.collections)||device.collections.length!==1)return null;
  const c=device.collections[0];
  if(!c||c.usagePage!==PRIME_MINI_WIRELESS.usagePage||c.usage!==PRIME_MINI_WIRELESS.usage||!Array.isArray(c.children)||c.children.length||!exactReport(c.inputReports,64)||!exactReport(c.outputReports,64)||!exactReport(c.featureReports,512))return null;
  return{adapterId:'steelseries-prime-mini-wireless',model:PRIME_MINI_WIRELESS.model,vendorId:PRIME_MINI_WIRELESS.vendorId,productId:PRIME_MINI_WIRELESS.productId,connection:'wired',hardwareVerified:false,writeMode:'read-only',evidence:[PRIME_MINI_WIRELESS.source]};
}
