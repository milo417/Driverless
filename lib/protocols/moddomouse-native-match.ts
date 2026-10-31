import type { HidDevice } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';

// Original moddoHUB filters VID/usage; its udev file supplies these USB hints.
// PID does not establish mouse/receiver role. Full live product identity follows.
export const MODDO_NATIVE_CANDIDATES = Object.freeze([1, 2].map(productId => Object.freeze({
  vendorId: 0x2fe3, productId, model: 'moddoMOUSE USB configuration candidate', connection: 'unknown' as const,
})));

export const SOURCE = 'https://moddo.app/js/main.js';

export const SIZES = new Map([[2, 11], [3, 23], [10, 128], [13, 15]]);

export function matchModdoNativeAdapter(device: HidDevice): RuntimeAdapterMatch | null {
  const candidate = device && MODDO_NATIVE_CANDIDATES.find(row => row.vendorId === device.vendorId && row.productId === device.productId);
  if (!candidate || !Array.isArray(device.collections)) return null;
  const pending = device.collections.map(collection => ({ collection, depth: 0 }));
  const found = new Set<number>(); let owner: unknown; let visited = 0;
  while (pending.length) {
    const { collection, depth } = pending.shift()!;
    if (++visited > 64 || depth > 8 || !collection || !Number.isInteger(collection.usagePage) || collection.usagePage < 0 || collection.usagePage > 0xffff
      || !Number.isInteger(collection.usage) || collection.usage < 0 || collection.usage > 0xffff || !Array.isArray(collection.featureReports) || !Array.isArray(collection.children)) return null;
    for (const report of collection.featureReports) {
      if (!report || !Number.isInteger(report.reportId) || report.reportId < 0 || report.reportId > 255) return null;
      if (!SIZES.has(report.reportId)) continue;
      if (depth !== 0 || collection.usagePage !== 0xff || ![1, 2].includes(collection.usage)
        || found.has(report.reportId) || (owner && owner !== collection) || !Array.isArray(report.items) || !report.items.length) return null;
      let bits = 0;
      for (const item of report.items) {
        if (!item || !Number.isInteger(item.reportSize) || item.reportSize < 1 || item.reportSize > 32
          || !Number.isInteger(item.reportCount) || item.reportCount < 1 || item.reportCount > 2048) return null;
        bits += item.reportSize * item.reportCount;
      }
      if (bits !== SIZES.get(report.reportId)! * 8) return null;
      found.add(report.reportId); owner = collection;
    }
    pending.push(...collection.children.map(child => ({ collection: child, depth: depth + 1 })));
  }
  return found.size === SIZES.size ? { ...candidate, adapterId: 'moddomouse-config', discovery: 'protocol-handshake',
    writeMode: 'read-only', hardwareVerified: false, evidence: [SOURCE] } : null;
}
