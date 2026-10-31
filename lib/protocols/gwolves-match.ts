import type { HidDevice, HidReport } from '../hid';
import { GWOLVES_CANDIDATES, GWOLVES_SOURCE } from './gwolves-candidates';

export interface GwolvesAdapterMatch {
  adapterId:'gwolves-htx-config'; model:string; vendorId:number; productId:number;
  connection:'wired'; hardwareVerified:false; writeMode:'experimental-device'; evidence:string[];
}

export function reportBytes(report:HidReport):number {
  if (!report || !Array.isArray(report.items) || !report.items.length || report.items.length > 64) return -1;
  let bits = 0;
  for (const item of report.items) {
    if (!item || !Number.isInteger(item.reportSize) || !Number.isInteger(item.reportCount) || item.reportSize < 1 || item.reportSize > 32 || item.reportCount < 1 || item.reportCount > 1024) return -1;
    bits += item.reportSize * item.reportCount;
  }
  return bits % 8 ? -1 : bits / 8;
}

export function matchGwolvesAdapter(device:HidDevice):GwolvesAdapterMatch | null {
  if (!device || device.vendorId !== 0x33e4 || device.productId !== 0x5618 || !Array.isArray(device.collections) || !device.collections.length || device.collections.length > 32) return null;
  let channels = 0; let inputs = 0; let outputs = 0;
  for (const top of device.collections) {
    if (!top || !Array.isArray(top.inputReports) || !Array.isArray(top.outputReports) || !Array.isArray(top.children) || !Number.isInteger(top.usagePage) || top.usagePage < 0 || top.usagePage > 65535 || !Number.isInteger(top.usage) || top.usage < 0 || top.usage > 65535) return null;
    const ins = top.inputReports.filter(report => report?.reportId === 8);
    const outs = top.outputReports.filter(report => report?.reportId === 8);
    inputs += ins.length; outputs += outs.length;
    if (top.usagePage === 0xff02 && top.usage >= 0 && top.usage <= 65535 && ins.length === 1 && outs.length === 1 && reportBytes(ins[0]) === 16 && reportBytes(outs[0]) === 16) channels++;
    // Reviewed descriptor shape has no nested control collections. Reject
    // children until their protected usages and report flattening are reviewed.
    if (top.children.length) return null;
  }
  if (channels !== 1 || inputs !== 1 || outputs !== 1) return null;
  return {adapterId:'gwolves-htx-config',model:GWOLVES_CANDIDATES[0].model,vendorId:device.vendorId,productId:device.productId,connection:'wired',hardwareVerified:false,writeMode:'experimental-device',evidence:[GWOLVES_SOURCE,'https://github.com/OpenMouse-Project/mouse-protocol/pull/31']};
}
