import type { HidCollection, HidDevice, HidReport } from '../hid';

// Protocol facts only; these sources do not establish hardware verification.
export const HIDPP_DISCOVERY_SOURCE =
  'https://github.com/pwr-Solaar/Solaar/blob/e7304c4c451cc9bb4f206a914844525e67856a28/lib/logitech_receiver/base.py';

/** Descriptor-first candidates are not assumed to be wired or receiverless.
 * Solaar routes parsed HID++ descriptors before its USB PID-range fallback.
 * Exclude explicit receiver/BT evidence; absence of it does not prove transport.
 */
export function isHidppDiscoveryIdentity(device: HidDevice): boolean {
  if (
    device.vendorId !== 0x046d ||
    !Number.isInteger(device.productId) ||
    device.productId < 0 ||
    device.productId > 0xffff
  )
    return false;
  const pid = device.productId;
  if ((pid >= 0xc500 && pid <= 0xc5ff) || pid === 0xc0a8) return false;
  if ((pid >= 0xb012 && pid <= 0xb0ff) || (pid >= 0xb317 && pid <= 0xb3ff)) return false;
  const collections = collectionsOf(device);
  return !!collections && !collections.some(collection => collection.usagePage === 0xff43);
}

function reportBytes(report: HidReport): number {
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
      item.reportCount > 1024
    )
      return -1;
    bits += item.reportSize * item.reportCount;
  }
  return bits % 8 ? -1 : bits / 8;
}

function collectionsOf(device: HidDevice): HidCollection[] | null {
  if (!Array.isArray(device.collections) || device.collections.length > 64) return null;
  const pending = device.collections.map(collection => ({ collection, depth: 0 }));
  const result: HidCollection[] = [];
  while (pending.length) {
    const { collection, depth } = pending.shift()!;
    if (result.length >= 64 || depth > 8 || !collection) return null;
    for (const reports of [collection.inputReports, collection.outputReports]) {
      if (
        !Array.isArray(reports) ||
        reports.length > 256 ||
        reports.some(report => !report || !Number.isInteger(report.reportId))
      )
        return null;
    }
    if (collection.children !== undefined && !Array.isArray(collection.children)) return null;
    if (collection.children && collection.children.length + pending.length + result.length > 64) return null;
    result.push(collection);
    pending.push(...(collection.children ?? []).map(child => ({ collection: child, depth: depth + 1 })));
  }
  return result;
}

export function hasLongChannel(device: HidDevice): boolean {
  const collections = collectionsOf(device);
  if (!collections) return false;
  let matches = 0;
  let inputs = 0;
  let outputs = 0;
  for (const collection of collections) {
    const expected = (reports: HidReport[]) =>
      reports.filter(report => report.reportId === 0x11).length === 1 &&
      reports.some(report => report.reportId === 0x11 && reportBytes(report) === 19);
    inputs += collection.inputReports.filter(report => report.reportId === 0x11).length;
    outputs += collection.outputReports.filter(report => report.reportId === 0x11).length;
    if (
      collection.usagePage === 0xff00 &&
      collection.usage === 0x02 &&
      expected(collection.inputReports) &&
      expected(collection.outputReports)
    )
      matches++;
  }
  return matches === 1 && inputs === 1 && outputs === 1;
}

export function hasShortChannel(device: HidDevice, direction: 'inputReports' | 'outputReports'): boolean {
  const collections = collectionsOf(device);
  if (!collections) return false;
  let matches = 0;
  let reports = 0;
  for (const collection of collections) {
    const short = collection[direction].filter(report => report.reportId === 0x10);
    reports += short.length;
    if (
      collection.usagePage === 0xff00 &&
      collection.usage === 1 &&
      short.length === 1 &&
      reportBytes(short[0]) === 6
    )
      matches++;
  }
  return matches === 1 && reports === 1;
}
