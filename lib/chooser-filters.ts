import type { HidDevice } from './hid';
import { ADAPTER_CANDIDATES } from './protocols/adapter-metadata';
import { MCHOSE_VENDOR_IDS } from './protocols/mchose-candidates';

/** One WebHID requestDevice() filter. Every field that is present must match. */
export interface HidChooserFilter {
  vendorId?: number;
  productId?: number;
  usagePage?: number;
  usage?: number;
}

/**
 * Drivers that accept a device by its descriptor instead of a listed product ID.
 * Each rule is the vendor and the top-level collection that driver's matcher
 * requires; tests/chooser-filters.test.mjs proves that every USB ID a driver
 * accepts is admitted by a product filter or by one of these rules.
 */
export const DESCRIPTOR_CHOOSER_RULES: readonly HidChooserFilter[] = Object.freeze(
  [
    // HID++ 2.0 discovery (protocols/hidpp-discovery.ts): any Logitech product with the FF00/0002 long channel.
    { vendorId: 0x046d, usagePage: 0xff00, usage: 0x0002 },
    // MCHOSE M HUB (protocols/mchose-session.ts): any product of its vendor IDs with the FF01/0001 channel.
    ...MCHOSE_VENDOR_IDS.map(vendorId => ({ vendorId, usagePage: 0xff01, usage: 0x0001 }))
  ].map(rule => Object.freeze(rule))
);

/**
 * The filters for the Connect mouse chooser: every USB product a registered
 * driver lists, plus the descriptor rules above. Built from the registry, so a
 * new driver candidate shows up in the chooser without editing this file.
 */
export const MOUSE_CHOOSER_FILTERS: readonly HidChooserFilter[] = Object.freeze([
  ...new Map(
    ADAPTER_CANDIDATES.map(({ vendorId, productId }) => [
      `${vendorId}:${productId}`,
      Object.freeze({ vendorId, productId })
    ])
  ).values(),
  ...DESCRIPTOR_CHOOSER_RULES
]);

/** Whether the browser would list `device` for `filter`: WebHID compares top-level collections only. */
export function chooserFilterAdmits(
  filter: HidChooserFilter,
  device: Pick<HidDevice, 'vendorId' | 'productId' | 'collections'>
): boolean {
  if (filter.vendorId !== undefined && filter.vendorId !== device.vendorId) return false;
  if (filter.productId !== undefined && filter.productId !== device.productId) return false;
  if (filter.usagePage === undefined) return true;
  return (device.collections ?? []).some(
    collection =>
      collection.usagePage === filter.usagePage &&
      (filter.usage === undefined || collection.usage === filter.usage)
  );
}
