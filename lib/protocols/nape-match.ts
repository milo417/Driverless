import type { HidCollection, HidDevice, HidReport } from '../hid';
import { NAPE_DEFINITION_SOURCE, NAPE_LAUNCHER_SOURCE, NAPE_PRODUCT_API_SOURCE, NAPE_PRODUCT_SOURCE, NAPE_RECEIVER_API_SOURCE, napeCandidate, type NapeConnection } from './nape-candidates';
import { NAPE_REPORT_BYTES } from './nape-codec';

export interface NapeAdapterMatch {
  adapterId:'keychron-nape-pro'; model:string; vendorId:0x3434; productId:number;
  connection:NapeConnection; hardwareVerified:false; writeMode:'experimental-device'; evidence:string[];
}

export function reportBytes(report:HidReport):number {
  if (!report || !Number.isInteger(report.reportId) || report.reportId < 0 || report.reportId > 0xff || !Array.isArray(report.items) || !report.items.length || report.items.length > 64) return -1;
  let bits = 0;
  for (const item of report.items) {
    if (!item || !Number.isInteger(item.reportSize) || !Number.isInteger(item.reportCount) || item.reportSize < 1 || item.reportSize > 32 || item.reportCount < 1 || item.reportCount > 1024) return -1;
    bits += item.reportSize * item.reportCount;
  }
  return bits % 8 ? -1 : bits / 8;
}

export function matchNapeAdapter(device:HidDevice):NapeAdapterMatch | null {
  if (!device || device.vendorId !== 0x3434 || !Number.isInteger(device.productId) || !Array.isArray(device.collections) || !device.collections.length || device.collections.length > 64) return null;
  const candidate = napeCandidate(device.productId);
  if (!candidate) return null;
  const queue:{collection:HidCollection; depth:number; protectedParent:boolean}[] = device.collections.map(collection => ({collection, depth:0, protectedParent:false}));
  let visited = 0; let channelCount = 0; let inputZeroCount = 0; let outputZeroCount = 0; let featureZeroCount = 0;
  while (queue.length) {
    const {collection, depth, protectedParent} = queue.shift()!;
    if (++visited > 64 || depth > 8 || !collection || !Number.isInteger(collection.usagePage) || collection.usagePage < 0 || collection.usagePage > 0xffff
      || !Number.isInteger(collection.usage) || collection.usage < 0 || collection.usage > 0xffff || !Array.isArray(collection.children)
      || !Array.isArray(collection.inputReports) || !Array.isArray(collection.outputReports) || !Array.isArray(collection.featureReports)) return null;
    const protectedNode = protectedParent || collection.usagePage < 0xff00;
    for (const report of collection.inputReports) {if (reportBytes(report) < 0) return null; if (report.reportId === 0) inputZeroCount++;}
    for (const report of collection.outputReports) {if (reportBytes(report) < 0) return null; if (report.reportId === 0) outputZeroCount++;}
    for (const report of collection.featureReports) {if (reportBytes(report) < 0) return null; if (report.reportId === 0) featureZeroCount++;}
    if (collection.usagePage === 0xff60 && collection.usage === 0x61) {
      if (protectedNode || collection.inputReports.length !== 1 || collection.outputReports.length !== 1 || collection.featureReports.length !== 0
        || collection.inputReports[0].reportId !== 0 || collection.outputReports[0].reportId !== 0
        || reportBytes(collection.inputReports[0]) !== NAPE_REPORT_BYTES || reportBytes(collection.outputReports[0]) !== NAPE_REPORT_BYTES) return null;
      channelCount++;
    }
    queue.push(...collection.children.map(child => ({collection:child, depth:depth + 1, protectedParent:protectedNode})));
  }
  if (channelCount !== 1 || inputZeroCount !== 1 || outputZeroCount !== 1 || featureZeroCount !== 0) return null;
  return {adapterId:'keychron-nape-pro', model:candidate.model, vendorId:0x3434, productId:candidate.productId,
    connection:candidate.connection, hardwareVerified:false, writeMode:'experimental-device',
    evidence:[NAPE_PRODUCT_SOURCE, NAPE_PRODUCT_API_SOURCE, NAPE_DEFINITION_SOURCE, NAPE_LAUNCHER_SOURCE, ...(candidate.connection === 'receiver' ? [NAPE_RECEIVER_API_SOURCE] : [])]};
}
