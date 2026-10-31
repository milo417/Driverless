import type { HidCollection, HidDevice, HidReport } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { ROCCAT_CANDIDATES, ROCCAT_FEATURE_BYTES, ROCCAT_NATIVE_SOURCE, ROCCAT_NATIVE_EVIDENCE } from './roccat-candidates';

export function reportBytes(report: HidReport): number {
  if (!Array.isArray(report.items) || !report.items.length || report.items.length > 64) return -1;
  let bits = 0;
  for (const item of report.items) {
    if (!item || !Number.isInteger(item.reportSize) || !Number.isInteger(item.reportCount)
      || item.reportSize < 1 || item.reportSize > 32 || item.reportCount < 1 || item.reportCount > 8200) return -1;
    bits += item.reportSize * item.reportCount;
    if (bits > 8200) return -1;
  }
  return bits / 8;
}

export function matchRoccatAdapter(device: HidDevice): RuntimeAdapterMatch | null {
  const candidate = device && ROCCAT_CANDIDATES.find(row => row.vendorId === device.vendorId && row.productId === device.productId);
  if (!candidate || !Array.isArray(device.collections) || device.collections.length > 64) return null;
  const seen = new Set<HidCollection>(), found = new Set<number>();
  let featureRoot: HidCollection | undefined;
  const queue = device.collections.map(collection => ({collection, depth: 0}));
  while (queue.length) {
    const {collection, depth} = queue.shift()!;
    if (!collection || seen.has(collection) || seen.size >= 64 || depth > 8 || !Array.isArray(collection.children)
      || !Array.isArray(collection.featureReports) || !Array.isArray(collection.inputReports) || !Array.isArray(collection.outputReports)
      || collection.children.length > 64 || collection.featureReports.length > 64 || collection.inputReports.length > 64 || collection.outputReports.length > 64
      || !Number.isInteger(collection.usagePage) || collection.usagePage < 0 || collection.usagePage > 65535
      || !Number.isInteger(collection.usage) || collection.usage < 0 || collection.usage > 65535) return null;
    seen.add(collection);
    // Original interface-0 root. Protected mouse/keyboard siblings may be
    // removed by the browser; they do not authorize another Feature channel.
    const sourceRoot = depth === 0 && collection.usagePage === 0x000b && collection.usage === 0;
    if (sourceRoot) {
      if (featureRoot || collection.children.length || collection.inputReports.length || collection.outputReports.length) return null;
      featureRoot = collection;
    }
    for (const report of collection.featureReports) {
      if (!sourceRoot || !report || !Number.isInteger(report.reportId) || !Object.hasOwn(ROCCAT_FEATURE_BYTES, report.reportId)
        || found.has(report.reportId) || reportBytes(report) !== ROCCAT_FEATURE_BYTES[report.reportId]) return null;
      found.add(report.reportId);
    }
    queue.push(...collection.children.map(child => ({collection: child, depth: depth + 1})));
  }
  return featureRoot && found.size === Object.keys(ROCCAT_FEATURE_BYTES).length
    ? {adapterId: 'roccat-kone-emp-config', ...candidate, writeMode: 'experimental-device',
      hardwareVerified: false, evidence: [ROCCAT_NATIVE_SOURCE, ROCCAT_NATIVE_EVIDENCE]} : null;
}
