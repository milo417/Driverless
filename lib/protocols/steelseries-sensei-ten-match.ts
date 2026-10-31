import type { HidDevice, HidReport } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { SENSEI_TEN } from './steelseries-sensei-ten-codec';

export function exactReport(reports:HidReport[],bytes:number):boolean {
  if(!Array.isArray(reports)||reports.length!==1)return false;
  const r=reports[0];
  return !!r&&r.reportId===0&&Array.isArray(r.items)&&r.items.length===1&&!!r.items[0]&&r.items[0].reportSize===8&&r.items[0].reportCount===bytes;
}

/** Complete own firmware interface0 layout; not a live descriptor capture. */
export function matchSteelSeriesSenseiTenAdapter(device:HidDevice):RuntimeAdapterMatch|null {
  if(!device||device.vendorId!==SENSEI_TEN.vendorId||device.productId!==SENSEI_TEN.productId||!Array.isArray(device.collections)||device.collections.length!==1)return null;
  const c=device.collections[0];
  if(!c||c.usagePage!==SENSEI_TEN.usagePage||c.usage!==SENSEI_TEN.usage||!Array.isArray(c.children)||c.children.length||!exactReport(c.inputReports,64)||!exactReport(c.outputReports,64)||!exactReport(c.featureReports,262))return null;
  return{adapterId:'steelseries-sensei-ten',model:SENSEI_TEN.model,vendorId:SENSEI_TEN.vendorId,productId:SENSEI_TEN.productId,connection:'wired',hardwareVerified:false,writeMode:'read-only',evidence:[SENSEI_TEN.source]};
}
