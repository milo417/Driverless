import type { HidCollection, HidReport } from '../../hid';

/** Byte capacity of a bounded report descriptor, or -1 for invalid metadata. */
export function reportBytes(report: HidReport): number {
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

/**
 * Byte capacity of a family-shaped report, with reportCount bounded to 4096 per item.
 * Callers retain their own report/items shape and length checks. Item fields stay live reads.
 */
export function reportItemBytes(report: HidReport): number {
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

/** Checks usage fields without caching their live descriptor reads. */
export function hasValidCollectionUsage(collection: HidCollection): boolean {
  return !(
    !Number.isInteger(collection.usagePage) ||
    collection.usagePage < 0 ||
    collection.usagePage > 65535 ||
    !Number.isInteger(collection.usage) ||
    collection.usage < 0 ||
    collection.usage > 65535
  );
}
