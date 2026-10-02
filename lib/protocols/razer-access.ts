import type { HidCollection, HidDevice, HidReport } from '../hid';
import { getRazerCandidate } from './razer-candidates';

export interface RazerFeatureAccess {
  mode: 'declared-feature' | 'mouse-feature-probe';
  collectionIndex: number;
}

const isMouse = (collection: HidCollection): boolean => collection.usagePage === 1 && collection.usage === 2;
const isConfigurationCollection = (collection: HidCollection): boolean =>
  isMouse(collection) ||
  (collection.usagePage === 12 && collection.usage === 1) ||
  (Number.isInteger(collection.usagePage) &&
    collection.usagePage >= 0xff00 &&
    collection.usagePage <= 0xffff);

function isConfigurationReport(report: HidReport): boolean {
  if (!report || report.reportId !== 0 || !Array.isArray(report.items) || !report.items.length) return false;
  let bits = 0;
  for (const item of report.items) {
    if (
      !item ||
      !Number.isInteger(item.reportSize) ||
      item.reportSize <= 0 ||
      item.reportSize > 720 ||
      !Number.isInteger(item.reportCount) ||
      item.reportCount <= 0 ||
      item.reportCount > 720
    )
      return false;
    bits += item.reportSize * item.reportCount;
    if (bits > 720) return false;
  }
  return bits === 720;
}

/** A transport candidate; only successful protocol GET replies establish usable access. */
export function getRazerFeatureAccess(device: HidDevice): RazerFeatureAccess | null {
  if (
    !device ||
    !getRazerCandidate(device.vendorId, device.productId) ||
    !Array.isArray(device.collections) ||
    !device.collections.length ||
    device.collections.length > 64
  )
    return null;
  const seen = new Set<HidCollection>();
  let featureCount = 0;
  const inspect = (collection: HidCollection, depth: number): boolean => {
    if (
      !collection ||
      depth > 8 ||
      seen.has(collection) ||
      seen.size >= 64 ||
      !Array.isArray(collection.children) ||
      !Array.isArray(collection.featureReports)
    )
      return false;
    seen.add(collection);
    featureCount += collection.featureReports.length;
    for (const report of collection.featureReports) {
      if (
        !report ||
        !Array.isArray(report.items) ||
        !Number.isInteger(report.reportId) ||
        report.reportId < 0 ||
        report.reportId > 255
      )
        return false;
      // A report shared with a protected keyboard/system collection is unusable.
      if (
        report.reportId === 0 &&
        (!isConfigurationReport(report) ||
          collection.usagePage === 7 ||
          collection.usagePage === 0xf1d0 ||
          (collection.usagePage === 1 && collection.usage >= 0x80))
      )
        return false;
    }
    return collection.children.every(child => inspect(child, depth + 1));
  };
  if (!device.collections.every(collection => inspect(collection, 0))) return null;
  const matches = device.collections.flatMap((collection, collectionIndex) =>
    isConfigurationCollection(collection) && collection.featureReports.some(isConfigurationReport)
      ? [collectionIndex]
      : []
  );
  if (matches.length === 1) return { mode: 'declared-feature', collectionIndex: matches[0] };
  if (matches.length > 1) return null;
  // Some OS HID views omit Feature metadata. Keep this fallback to a sole known
  // Mouse interface; the session must complete its ordinary GET handshake.
  if (featureCount === 0 && device.collections.length === 1 && isMouse(device.collections[0])) {
    return { mode: 'mouse-feature-probe', collectionIndex: 0 };
  }
  return null;
}

const currentPlatform = (): string => (typeof navigator === 'undefined' ? '' : navigator.platform);

/** Whether a failed open is the macOS permission problem that the Input Monitoring steps fix. */
export function isRazerMacAccessError(error: unknown, platform: string = currentPlatform()): boolean {
  if (!/mac/i.test(platform)) return false;
  const message = error instanceof Error ? error.message : String(error);
  const accessError =
    error instanceof Error && ['NotAllowedError', 'SecurityError', 'NetworkError'].includes(error.name);
  return (
    accessError ||
    /permission|access denied|not permitted|failed to open|could not open|cannot open/i.test(message)
  );
}

export function getRazerAccessErrorMessage(error: unknown, platform: string = currentPlatform()): string {
  const message = error instanceof Error ? error.message : String(error);
  if (!isRazerMacAccessError(error, platform)) return message;
  return `${message} On macOS, check System Settings → Privacy & Security → Input Monitoring for this browser, then fully quit and reopen the browser. Close other mouse configuration apps and reconnect the mouse before trying again.`;
}
