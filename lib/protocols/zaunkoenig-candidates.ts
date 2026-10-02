import type { HidCollection, HidDevice, HidReport } from '../hid';

export const ZAUNKOENIG_SOURCE = 'https://zaunkoenig.co/zaunkoenfigurator';
export interface ZaunkoenigCandidate {
  readonly vendorId: 0x0483;
  readonly productId: number;
  readonly model: string;
  readonly connection: 'wired';
  readonly dpiStep: number;
  readonly dpiMax: number;
  readonly lod: Readonly<Record<number, number>>;
}
export const ZAUNKOENIG_CANDIDATES: readonly ZaunkoenigCandidate[] = Object.freeze([
  Object.freeze({
    vendorId: 0x0483,
    productId: 0xa3cf,
    model: 'Zaunkoenig M2K',
    connection: 'wired',
    dpiStep: 100,
    dpiMax: 12000,
    lod: Object.freeze({ 2: 2, 3: 3 })
  }),
  Object.freeze({
    vendorId: 0x0483,
    productId: 0xa462,
    model: 'Zaunkoenig M3K',
    connection: 'wired',
    dpiStep: 50,
    dpiMax: 20000,
    lod: Object.freeze({ 0: 1, 1: 2, 2: 3 })
  })
]);
export function getZaunkoenigCandidate(vendorId: number, productId: number): ZaunkoenigCandidate | undefined {
  return ZAUNKOENIG_CANDIDATES.find(
    candidate => candidate.vendorId === vendorId && candidate.productId === productId
  );
}

// No fixed descriptor size is inferred from the page's four-byte SET payload.
// Where a browser supplies item sizes, require valid byte-aligned metadata and
// enough room for the actual GET fields. Empty item metadata is checked by GET.
function reportBytes(report: HidReport): number | null | false {
  if (!report || !Array.isArray(report.items) || report.items.length > 128) return false;
  if (!report.items.length) return null;
  let bits = 0;
  for (const item of report.items) {
    if (
      !item ||
      !Number.isInteger(item.reportSize) ||
      !Number.isInteger(item.reportCount) ||
      item.reportSize < 1 ||
      item.reportCount < 1 ||
      item.reportSize > 8192 ||
      item.reportCount > 8192
    )
      return false;
    bits += item.reportSize * item.reportCount;
    if (bits > 8192) return false;
  }
  return bits % 8 ? false : bits / 8;
}
export interface ZaunkoenigTransport {
  versionReportBytes: number | null;
  configReportBytes: number | null;
}
export function getZaunkoenigTransport(device: HidDevice): ZaunkoenigTransport | null {
  if (
    !device ||
    !getZaunkoenigCandidate(device.vendorId, device.productId) ||
    !Array.isArray(device.collections) ||
    !device.collections.length ||
    device.collections.length > 64
  )
    return null;
  const roles = new Map<number, number | null>();
  const seen = new Set<HidCollection>();
  const inspect = (collection: HidCollection, depth: number, top: boolean): boolean => {
    if (
      !collection ||
      depth > 8 ||
      seen.size >= 64 ||
      seen.has(collection) ||
      !Array.isArray(collection.featureReports) ||
      !Array.isArray(collection.children)
    )
      return false;
    seen.add(collection);
    for (const report of collection.featureReports) {
      if (report?.reportId !== 2 && report?.reportId !== 3) continue;
      if (collection.usagePage !== 0xff00) return false;
      const size = reportBytes(report);
      if (size === false || (size !== null && size < (report.reportId === 3 ? 2 : 1))) return false;
      // Chromium includes child reports in their top-level report list. Inspect
      // children for conflicts without counting the same report a second time.
      if (top) {
        if (roles.has(report.reportId)) return false;
        roles.set(report.reportId, size);
      }
    }
    return collection.children.every(child => inspect(child, depth + 1, false));
  };
  if (!device.collections.every(collection => inspect(collection, 0, true)) || !roles.has(2) || !roles.has(3))
    return null;
  return { versionReportBytes: roles.get(2)!, configReportBytes: roles.get(3)! };
}
