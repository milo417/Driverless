import type { HidCollection, HidDevice, HidReport } from '../hid';
import { endgameCandidate } from './endgame-candidates';
import { ENDGAME_REPORT } from './endgame-codec';

export interface EndgameAdapterMatch {
  adapterId:'endgame-op1-config'; model:string; vendorId:number; productId:number;
  connection:'wired'; hardwareVerified:false; writeMode:'experimental-device'; evidence:string[];
}

export function reportBytes(report:HidReport):number {
  if (!report || !Array.isArray(report.items) || report.items.length < 1 || report.items.length > 64) return -1;
  let bits = 0;
  for (const item of report.items) {
    if (!item || !Number.isInteger(item.reportSize) || !Number.isInteger(item.reportCount) || item.reportSize < 1 || item.reportSize > 32 || item.reportCount < 1 || item.reportCount > 4096) return -1;
    bits += item.reportSize * item.reportCount;
  }
  return bits % 8 ? -1 : bits / 8;
}

export function matchEndgameAdapter(device:HidDevice):EndgameAdapterMatch | null {
  if (!device || device.vendorId !== 0x3367 || !Number.isInteger(device.productId) || !Array.isArray(device.collections) || !device.collections.length || device.collections.length > 32) return null;
  const candidate = endgameCandidate(device.productId);
  if (!candidate) return null;
  let channelCount = 0; let configCount = 0; let commandCount = 0;
  for (const collection of device.collections) {
    if (!collection || !Array.isArray(collection.featureReports) || !Array.isArray(collection.children) || !Number.isInteger(collection.usagePage) || !Number.isInteger(collection.usage)) return null;
    // WebHID top-level report lists already flatten their nested collections.
    const config = collection.featureReports.filter(report => report?.reportId === ENDGAME_REPORT.config);
    const command = collection.featureReports.filter(report => report?.reportId === ENDGAME_REPORT.command);
    configCount += config.length; commandCount += command.length;
    if (collection.usagePage === 0xff01 && collection.usage === 2 && config.length === 1 && command.length === 1 && reportBytes(config[0]) === 1040 && reportBytes(command[0]) === 63) channelCount++;
    const queue:{collection:HidCollection; depth:number}[] = collection.children.map(child => ({collection:child, depth:1}));
    let count = 0;
    while (queue.length) {
      const item = queue.shift()!;
      if (++count > 64 || item.depth > 8 || !item.collection || !Array.isArray(item.collection.children)) return null;
      queue.push(...item.collection.children.map(child => ({collection:child, depth:item.depth + 1})));
    }
  }
  if (channelCount !== 1 || configCount !== 1 || commandCount !== 1) return null;
  return {adapterId:'endgame-op1-config', model:candidate.model, vendorId:device.vendorId, productId:device.productId,
    connection:'wired', hardwareVerified:false, writeMode:'experimental-device', evidence:[candidate.sourceUrl]};
}
