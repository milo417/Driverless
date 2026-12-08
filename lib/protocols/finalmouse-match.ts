import type { HidCollection, HidDevice, HidReport } from '../hid';
import { type FinalmouseFamily } from './finalmouse-codec';

export const FINALMOUSE_DEVICES:Record<number, readonly [string, 'wired' | 'receiver', FinalmouseFamily]> = {
  0x0100:['Finalmouse ULX receiver protocol candidate', 'receiver', 'ulx'],
  0x0300:['Finalmouse SLX receiver protocol candidate', 'receiver', 'slx'],
  0x0301:['Finalmouse SLX receiver protocol candidate', 'receiver', 'slx'],
  0x0310:['Finalmouse SLX wired mouse protocol candidate', 'wired', 'slx'],
  0x0311:['Finalmouse SLX wired mouse protocol candidate', 'wired', 'slx'],
};

export interface FinalmouseAdapterMatch {
  adapterId:'finalmouse-xpanel-config'; model:string; vendorId:number; productId:number;
  connection:'wired' | 'receiver'; family:FinalmouseFamily; outputReportId:number; inputReportId:number;
  hardwareVerified:false; writeMode:'experimental-device'; evidence:string[];
}

export const SOURCE = 'https://xpanel.finalmouse.com/_app/immutable/chunks/';

export function reportBytes(report:HidReport):number {
  if (!Array.isArray(report.items) || !report.items.length || report.items.length > 64) return -1;
  let bits = 0;
  for (const item of report.items) {
    if (!item || !Number.isInteger(item.reportSize) || !Number.isInteger(item.reportCount) || item.reportSize < 1 || item.reportSize > 32 || item.reportCount < 1 || item.reportCount > 1024) return -1;
    bits += item.reportSize * item.reportCount;
  }
  return bits % 8 ? -1 : bits / 8;
}

export function matchFinalmouseAdapter(device:HidDevice):FinalmouseAdapterMatch | null {
  if (!device || device.vendorId !== 0x361d || !Number.isInteger(device.productId) || !Array.isArray(device.collections)) return null;
  const model = FINALMOUSE_DEVICES[device.productId];
  if (!model) return null;
  const outputReportId = model[2] === 'slx' ? 1 : 4;
  const inputReportId = model[2] === 'slx' ? 2 : 5;
  const pending:{collection:HidCollection; depth:number; protectedParent:boolean}[] = device.collections.map(collection => ({collection, depth:0, protectedParent:collection?.usagePage < 0xff00}));
  let visited = 0; let matches = 0; let inputs = 0; let outputs = 0;
  while (pending.length) {
    const {collection, depth, protectedParent} = pending.shift()!;
    if (++visited > 64 || depth > 8 || !collection || !Array.isArray(collection.inputReports) || !Array.isArray(collection.outputReports) || !Array.isArray(collection.children)) return null;
    if (!Number.isInteger(collection.usagePage) || collection.usagePage < 0 || collection.usagePage > 65535 || !Number.isInteger(collection.usage) || collection.usage < 0 || collection.usage > 65535) return null;
    const inReports = collection.inputReports.filter(report => report?.reportId === inputReportId);
    const outReports = collection.outputReports.filter(report => report?.reportId === outputReportId);
    inputs += inReports.length; outputs += outReports.length;
    const vendor = model[2] === 'slx' ? collection.usagePage === 0xff00 : collection.usagePage >= 0xff00;
    if (!protectedParent && vendor && inReports.length === 1 && outReports.length === 1 && reportBytes(inReports[0]) === 63 && reportBytes(outReports[0]) === 63) matches++;
    pending.push(...collection.children.map(child => ({collection:child, depth:depth + 1, protectedParent:protectedParent || collection.usagePage < 0xff00})));
  }
  if (matches !== 1 || inputs !== 1 || outputs !== 1) return null;
  return {adapterId:'finalmouse-xpanel-config', model:model[0], connection:model[1], family:model[2], vendorId:device.vendorId, productId:device.productId,
    outputReportId, inputReportId, hardwareVerified:false, writeMode:'experimental-device', evidence:[`${SOURCE}ZBMmZATE.js`, `${SOURCE}B8wiu7R1.js`, `${SOURCE}Do-R1UTi.js`]};
}
