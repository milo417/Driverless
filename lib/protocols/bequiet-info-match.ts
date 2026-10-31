import type { HidDevice, HidReport } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';

export const BEQUIET_INFO_SOURCE='https://iocenter.bequiet.com/';

export const BEQUIET_INFO_CANDIDATES=Object.freeze([
  Object.freeze({vendorId:0x373f,productId:3,model:'be quiet! Dark Perk Ergo'}),
  Object.freeze({vendorId:0x373f,productId:5,model:'be quiet! Dark Perk Sym'}),
]);

export function exactReport(report:HidReport):boolean {
  if(!report||report.reportId!==0||!Array.isArray(report.items)||report.items.length!==1)return false;
  const item=report.items[0];return !!item&&item.reportSize===8&&item.reportCount===64;
}

/** Exact embedded original descriptor shape; no captured live descriptor is claimed. */
export function matchBequietInfoAdapter(device:HidDevice):RuntimeAdapterMatch|null {
  if(!device)return null;
  const candidate=BEQUIET_INFO_CANDIDATES.find(row=>row.vendorId===device.vendorId&&row.productId===device.productId);
  if(!candidate||!Array.isArray(device.collections)||device.collections.length!==1)return null;
  const c=device.collections[0];
  if(!c||c.usagePage!==0xff00||c.usage!==1||!Array.isArray(c.children)||c.children.length!==0||!Array.isArray(c.featureReports)||c.featureReports.length!==0
    ||!Array.isArray(c.inputReports)||c.inputReports.length!==1||!Array.isArray(c.outputReports)||c.outputReports.length!==1||!exactReport(c.inputReports[0])||!exactReport(c.outputReports[0]))return null;
  return {...candidate,adapterId:'bequiet-info',connection:'wired',hardwareVerified:false,writeMode:'read-only',discovery:'protocol-handshake',evidence:[BEQUIET_INFO_SOURCE]};
}
