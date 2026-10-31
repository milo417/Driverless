import type { HidDevice } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { matchCompxAdapter } from './compx-match';

// Writes: 373e:006a wired / 006b receiver, model marker 006a, profile 1.
// Hardware evidence was recorded on FW 1.7.1.14; the version is not gated.
// Live evidence: koone-live-write-verified-20260908.json and
// koone-wired-write-verified-20260908.json under research/artifacts/.
// 373e:006a wired reads target 2 (koone-wired-read-20260908.json), not the
// target-0 candidate from old metadata.
// The historical profile-0 capture remains read-only with its recorded indexing.
export const ID = 'koone-receiver-config';

export const WIRED_ID = 'koone-wired-config';

export interface KooneAdapterMatch extends RuntimeAdapterMatch { target:0 | 2 }

export function matchKooneAdapter(device:HidDevice):KooneAdapterMatch | null {
  const match = matchCompxAdapter(device);
  if (!match || device.vendorId !== 0x373e || ![0x006a,0x006b].includes(device.productId)) return null;
  // matchCompxAdapter already bounds traversal and rejects ambiguous/protected
  // reports. Both KO-ONE modes additionally require the observed vendor usage.
  const pending = [...device.collections];
  while (pending.length) {
    const collection = pending.shift()!;
    if (collection.featureReports.some(report => report.reportId === 0) && (collection.usagePage !== 0xffff || collection.usage !== 0)) return null;
    if (Array.isArray(collection.children)) pending.push(...collection.children);
  }
  const receiver = device.productId === 0x006b;
  return {...match, target:2, adapterId:receiver ? ID : WIRED_ID, writeMode:'experimental-device',
    evidence:['/docs/compatibility#docs-ko-one', 'https://panel.crdrako.com/']};
}
