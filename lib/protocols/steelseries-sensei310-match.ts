import type { HidDevice, HidReport } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { SENSEI310 } from './steelseries-sensei310-codec';

export function exactReport(reports:HidReport[],bytes:number):boolean {
  return Array.isArray(reports)&&reports.length===1&&reports[0]?.reportId===0&&Array.isArray(reports[0].items)&&reports[0].items.length===1&&reports[0].items[0]?.reportSize===8&&reports[0].items[0]?.reportCount===bytes;
}

export function matchSteelSeriesSensei310Adapter(device:HidDevice):RuntimeAdapterMatch|null {
  if(!device||device.vendorId!==SENSEI310.vendorId||device.productId!==SENSEI310.productId||!Array.isArray(device.collections)||device.collections.length!==1)return null;
  const c=device.collections[0];
  if(!c||c.usagePage!==0xffc0||c.usage!==1||!Array.isArray(c.children)||c.children.length||!exactReport(c.inputReports,64)||!exactReport(c.outputReports,64)||!exactReport(c.featureReports,262))return null;
  return{adapterId:'steelseries-sensei310',model:SENSEI310.model,vendorId:SENSEI310.vendorId,productId:SENSEI310.productId,connection:'wired',hardwareVerified:false,writeMode:'read-only',evidence:[SENSEI310.source]};
}
