import type { HidDevice, HidReport } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { ENDGAME_PROFILE_SOURCE, endgameProfileCandidate } from './endgame-profile-candidates';

export function reportBytes(report:HidReport):number {
  if (!report || !Array.isArray(report.items) || !report.items.length || report.items.length > 64) return -1;
  let bits = 0;
  for (const item of report.items) {
    if (!item || !Number.isInteger(item.reportSize) || !Number.isInteger(item.reportCount) || item.reportSize < 1 || item.reportSize > 32 || item.reportCount < 1 || item.reportCount > 512) return -1;
    bits += item.reportSize*item.reportCount;
  }
  return bits/8;
}

export function matchEndgameProfileAdapter(device:HidDevice):RuntimeAdapterMatch | null {
  if (!device || device.vendorId !== 0x3367 || !Array.isArray(device.collections) || !device.collections.length || device.collections.length > 32) return null;
  const candidate = endgameProfileCandidate(device.productId);
  if (!candidate) return null;
  let reports = 0, channels = 0;
  for (const collection of device.collections) {
    if (!collection || !Array.isArray(collection.featureReports)) return null;
    const matching = collection.featureReports.filter(report => report?.reportId === 0);
    reports += matching.length;
    if (collection.usagePage === 0xffa1 && collection.usage === 0xa5 && matching.length === 1 && reportBytes(matching[0]) === 64) channels++;
  }
  return reports === 1 && channels === 1 ? {adapterId:'endgame-profile-config',vendorId:device.vendorId,productId:device.productId,model:candidate.model,connection:'wired',hardwareVerified:false,writeMode:'experimental-device',evidence:[ENDGAME_PROFILE_SOURCE]} : null;
}
