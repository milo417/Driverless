import type { HidDevice, HidReport } from '../hid';
import { STEELSERIES_CANDIDATE as C } from './steelseries-candidates';

export interface SteelSeriesAdapterMatch {
  adapterId:'steelseries-rival3'; model:string; vendorId:number; productId:number;
  connection:'wired'; hardwareVerified:false; writeMode:'experimental-device'; evidence:string[];
}

export function exactReport(list:HidReport[],size:number):boolean {
  return Array.isArray(list) && list.length === 1 && list[0]?.reportId === 0 && Array.isArray(list[0].items) && list[0].items.length === 1 && list[0].items[0]?.reportSize === 8 && list[0].items[0]?.reportCount === size;
}

export function matchSteelSeriesAdapter(device:HidDevice):SteelSeriesAdapterMatch|null {
  if (!device || device.vendorId !== C.vendorId || device.productId !== C.productId || !Array.isArray(device.collections) || device.collections.length !== 1) return null;
  const c = device.collections[0];
  // Descriptor recovered from the exact official firmware. Reject mouse/keyboard,
  // sync interface FF00, duplicate channels, children and alternate report shapes.
  if (!c || c.usagePage !== 0xffc0 || c.usage !== 1 || !Array.isArray(c.children) || c.children.length || !exactReport(c.inputReports,32) || !exactReport(c.outputReports,32) || !exactReport(c.featureReports,514)) return null;
  return {adapterId:'steelseries-rival3',model:C.model,vendorId:C.vendorId,productId:C.productId,connection:'wired',hardwareVerified:false,writeMode:'experimental-device',evidence:[C.sourceUrl]};
}
