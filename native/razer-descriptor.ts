import type { HidCollection } from '../lib/hid';
import { getRazerFeatureAccess } from '../lib/protocols/razer-access';
import { getRazerCandidate } from '../lib/protocols/razer-candidates';
import { parseNativeDescriptor, protectedCollection } from './hid-descriptor';

const refuse = (): never => {
  throw new Error('Native Razer descriptor is unsupported or malformed.');
};

/** Preserve the original top-level 720-bit Feature0 policy, including actual Main flags. */
export function parseNativeRazerDescriptor(bytes: Uint8Array): HidCollection[] {
  const parsed = parseNativeDescriptor(bytes);
  const features = parsed.mainItems.filter(
    item => item.direction === 'featureReports' && item.reportId === 0
  );
  const owner = features[0]?.owner;
  if (
    !owner ||
    features.reduce((sum, item) => sum + item.bits, 0) !== 720 ||
    features.some(
      item =>
        item.owner !== owner ||
        item.ancestors.length !== 1 ||
        item.ancestors.some(protectedCollection) ||
        item.size > 720 ||
        item.count > 720
    ) ||
    !(
      (owner.usagePage === 1 && owner.usage === 2) ||
      (owner.usagePage === 12 && owner.usage === 1) ||
      owner.usagePage >= 0xff00
    )
  )
    refuse();
  return parsed.collections;
}

/** Native admission deliberately requires declared-feature, never the browser probe fallback. */
export function admitNativeRazerDescriptor(
  vendorId: number,
  productId: number,
  bytes: Uint8Array
): HidCollection[] {
  if (!getRazerCandidate(vendorId, productId)?.nativeAccess) refuse();
  const collections = parseNativeRazerDescriptor(bytes);
  if (
    getRazerFeatureAccess({ vendorId, productId, productName: '', collections })?.mode !== 'declared-feature'
  )
    refuse();
  return collections;
}
