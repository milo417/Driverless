/** Historical CORE 2.1.21 research inventory. Its flags describe that earlier
 * inspection; current descriptor admission is defined separately below.
 */
export const GLORIOUS_ETERNAL_RESEARCH_CANDIDATE = {
  model: 'Glorious Model O Eternal',
  vendorId: 0x3794,
  productId: 0xa000,
  runtimeEligible: false,
  hardwareVerified: false,
  sourceUrl: 'https://gloriouscore.nyc3.digitaloceanspaces.com/CORE2/app/GloriousCORE_2.1.21_Setup.zip',
  endpoints: {
    profileData: { usagePage: 0xff01, usage: 1, reportId: 4, nativeBytes: 520 },
    profileQuery: { usagePage: 0xff00, usage: 1, reportId: 5, nativeBytes: 6 },
    notifications: { usagePage: 0xff02, usage: 1 }
  },
  blockers: [
    'The official selector takes its profile number from local app state; active hardware profile GET is unknown.',
    'Distinct HID endpoints require verified physical association before paired operations.',
    'Native report-ID normalization and complete response-header/record preservation require descriptor/capture validation.'
  ]
} as const;

import type { HidDevice, HidReport } from '../hid';

export const GLORIOUS_ETERNAL_CANDIDATE = {
  model: GLORIOUS_ETERNAL_RESEARCH_CANDIDATE.model,
  vendorId: 0x3794,
  productId: 0xa000,
  connection: 'wired',
  sourceUrl: GLORIOUS_ETERNAL_RESEARCH_CANDIDATE.sourceUrl
} as const;

function bytes(report: HidReport): number {
  if (!report || !Array.isArray(report.items) || !report.items.length || report.items.length > 64) return -1;
  let bits = 0;
  for (const item of report.items) {
    if (
      !item ||
      !Number.isInteger(item.reportSize) ||
      !Number.isInteger(item.reportCount) ||
      item.reportSize < 1 ||
      item.reportSize > 32 ||
      item.reportCount < 1 ||
      item.reportCount > 4096
    )
      return -1;
    bits += item.reportSize * item.reportCount;
  }
  return bits % 8 ? -1 : bits / 8;
}

/** Both channels must belong to this one browser HIDDevice. Never combine
 * separately enumerated interfaces by VID/PID, product name, or array order.
 */
export function gloriousRuntimeEligible(descriptor: unknown): boolean {
  const device = descriptor as HidDevice | null;
  if (
    !device ||
    device.vendorId !== 0x3794 ||
    device.productId !== 0xa000 ||
    !Array.isArray(device.collections) ||
    !device.collections.length ||
    device.collections.length > 32
  )
    return false;
  let data = 0,
    query = 0;
  for (const collection of device.collections) {
    if (!collection || !Array.isArray(collection.children) || !Array.isArray(collection.featureReports))
      return false;
    for (const report of collection.featureReports) {
      if (report?.reportId === 4) {
        if (collection.usagePage !== 0xff01 || collection.usage !== 1 || bytes(report) !== 519) return false;
        data++;
      } else if (report?.reportId === 5) {
        if (collection.usagePage !== 0xff00 || collection.usage !== 1 || bytes(report) !== 5) return false;
        query++;
      }
    }
    const queue = collection.children.map(child => ({ child, depth: 1 }));
    let count = 0;
    while (queue.length) {
      const { child, depth } = queue.shift()!;
      if (++count > 64 || depth > 8 || !child || !Array.isArray(child.children)) return false;
      queue.push(...child.children.map(next => ({ child: next, depth: depth + 1 })));
    }
  }
  return data === 1 && query === 1;
}
