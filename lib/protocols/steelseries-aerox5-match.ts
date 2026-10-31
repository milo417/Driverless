import type { HidDevice, HidReport } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { AEROX5 } from './steelseries-aerox5-codec';

export function exactReport(reports:HidReport[],bytes:number):boolean {
  return Array.isArray(reports)&&reports.length===1&&reports[0]?.reportId===0&&Array.isArray(reports[0].items)&&reports[0].items.length===1&&reports[0].items[0]?.reportSize===8&&reports[0].items[0]?.reportCount===bytes;
}

/** Own complete normal descriptor only; FF00 sync, bootloader and wireless are excluded. */
export function matchSteelSeriesAerox5Adapter(device:HidDevice):RuntimeAdapterMatch|null {
  if(!device||device.vendorId!==AEROX5.vendorId||device.productId!==AEROX5.productId||!Array.isArray(device.collections)||device.collections.length!==1)return null;
  const c=device.collections[0];
  if(!c||c.usagePage!==0xffc0||c.usage!==1||!Array.isArray(c.children)||c.children.length||!exactReport(c.inputReports,64)||!exactReport(c.outputReports,64)||!exactReport(c.featureReports,514))return null;
  return{adapterId:'steelseries-aerox5',model:AEROX5.model,vendorId:AEROX5.vendorId,productId:AEROX5.productId,connection:'wired',hardwareVerified:false,writeMode:'read-only',evidence:[AEROX5.source]};
}
