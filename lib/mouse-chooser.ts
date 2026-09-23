import { ADAPTER_CANDIDATES } from './protocols/adapter-metadata';
import { MCHOSE_VENDOR_IDS } from './protocols/mchose-candidates';

/** One WebHID requestDevice() filter. Every field that is present must match. */
export type MouseChooserFilter = { vendorId: number; productId?: number; usagePage?: number; usage?: number };

/**
 * Drivers that accept product IDs outside the USB candidate list, as long as
 * the interface has their configuration channel. These widen the chooser only;
 * the driver's own matcher still decides whether settings can be read.
 */
export const DESCRIPTOR_CHOOSER_RULES: readonly MouseChooserFilter[] = Object.freeze([
  // Logitech HID++ 2.0 discovery: any 046d product with the long ff00:0002
  // channel (isHidppDiscoveryIdentity and hasLongChannel in hidpp-discovery.ts).
  { vendorId: 0x046d, usagePage: 0xff00, usage: 0x0002 },
  // MCHOSE M HUB: any product of its vendor IDs with the ff01:0001 channel
  // (matchMchoseAdapter in mchose-session.ts).
  ...MCHOSE_VENDOR_IDS.map(vendorId => ({ vendorId, usagePage: 0xff01, usage: 0x0001 })),
]);

/**
 * The filters for the Connect mouse chooser: every USB ID a registered driver
 * lists, plus the descriptor rules above. An ID filter keeps every interface
 * of the chosen device, so the page can still prefer the configuration one.
 */
export function mouseChooserFilters(): MouseChooserFilter[] {
  const byId = new Map<string, MouseChooserFilter>();
  for (const { vendorId, productId } of ADAPTER_CANDIDATES) byId.set(`${vendorId}:${productId}`, { vendorId, productId });
  return [...byId.values(), ...DESCRIPTOR_CHOOSER_RULES.map(rule => ({ ...rule }))];
}
