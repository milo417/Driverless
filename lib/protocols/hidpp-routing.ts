import type { HidDevice } from '../hid';

export const HIDPP_ROUTING_SOURCE =
  'https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/src/drivers/logitech/hidpp.ts';
export const HIDPP_RECEIVER_SOURCE =
  'https://github.com/pwr-Solaar/Solaar/blob/e7304c4c451cc9bb4f206a914844525e67856a28/lib/logitech_receiver/base_usb.py';
// These identify USB transports, not the mouse currently paired to them.
export const HIDPP_RECEIVER_CANDIDATES = Object.freeze(
  [
    {
      vendorId: 0x046d,
      productId: 0xc539,
      model: 'Logitech LIGHTSPEED receiver',
      connection: 'receiver' as const
    },
    {
      vendorId: 0x046d,
      productId: 0xc53a,
      model: 'Logitech POWERPLAY receiver',
      connection: 'receiver' as const
    },
    {
      vendorId: 0x046d,
      productId: 0xc53f,
      model: 'Logitech G304 / G305 receiver',
      connection: 'receiver' as const
    },
    {
      vendorId: 0x046d,
      productId: 0xc543,
      model: 'Logitech G304 / G305 receiver',
      connection: 'receiver' as const
    },
    {
      vendorId: 0x046d,
      productId: 0xc547,
      model: 'Logitech LIGHTSPEED receiver',
      connection: 'receiver' as const
    },
    { vendorId: 0x046d, productId: 0xc548, model: 'Logitech Bolt receiver', connection: 'receiver' as const },
    {
      vendorId: 0x046d,
      productId: 0xc54d,
      model: 'Logitech LIGHTSPEED receiver',
      connection: 'receiver' as const
    }
  ].map(row => Object.freeze(row))
);
// Official G HUB device definitions and upstream cable/admin-endpoint routing.
export const HIDPP_USB_ROUTING_CANDIDATES = Object.freeze(
  [
    { vendorId: 0x046d, productId: 0xc088, model: 'Logitech PRO Wireless', connection: 'wired' as const },
    { vendorId: 0x046d, productId: 0xc094, model: 'Logitech PRO X SUPERLIGHT', connection: 'wired' as const },
    {
      vendorId: 0x046d,
      productId: 0xc09b,
      model: 'Logitech PRO X SUPERLIGHT 2',
      connection: 'wired' as const
    },
    {
      vendorId: 0x046d,
      productId: 0xc09f,
      model: 'Logitech PRO X SUPERLIGHT 2c',
      connection: 'wired' as const
    },
    {
      vendorId: 0x046d,
      productId: 0xc0a0,
      model: 'Logitech PRO X SUPERLIGHT 2 DEX',
      connection: 'wired' as const
    },
    {
      vendorId: 0x046d,
      productId: 0xc0a8,
      model: 'Logitech PRO X 2 SUPERSTRIKE',
      connection: 'wired' as const
    }
  ].map(row => Object.freeze(row))
);
/** Names assist identification; feature negotiation still decides each control.
 * Read only when the paired mouse answers no HID++ device-name feature. */
export const HIDPP_PAIRED_MODELS: Readonly<Record<string, string>> = Object.freeze({
  '4053': 'Logitech G900 Chaos Spectrum',
  '405D': 'Logitech G403 Prodigy Wireless',
  '4067': 'Logitech G903 LIGHTSPEED',
  '406C': 'Logitech G603 LIGHTSPEED',
  '4070': 'Logitech G703 LIGHTSPEED',
  '4085': 'Logitech G604 LIGHTSPEED',
  '4074': 'Logitech G304 / G305',
  '4079': 'Logitech PRO Wireless',
  '4093': 'Logitech PRO X SUPERLIGHT',
  '407F': 'Logitech G502 LIGHTSPEED',
  '4086': 'Logitech G703 HERO',
  '4087': 'Logitech G903 HERO',
  '409D': 'Logitech G705',
  '409E': 'Logitech G303 Shroud Edition',
  '40A8': 'Logitech PRO 2',
  '40A9': 'Logitech PRO X SUPERLIGHT 2',
  '40B7': 'Logitech PRO X SUPERLIGHT 2c',
  '40B8': 'Logitech PRO X SUPERLIGHT 2 DEX',
  '40B2': 'Logitech G502 X PLUS MILLENNIUM FALCON',
  '40BB': 'Logitech G305 X SUPERLIGHT',
  '40BC': 'Logitech G304 X LIGHTSPEED',
  '40BD': 'Logitech PRO X2 SUPERSTRIKE',
  '4099': 'Logitech G502 X PLUS',
  '409F': 'Logitech G502 X LIGHTSPEED',
  '40B1': 'Logitech G309 LIGHTSPEED'
});
/**
 * Cable/direct identities the vendor's own device definitions name, for mice
 * this driver reaches by descriptor rather than through any table above. Those
 * sessions are not routed, so the name feature index is never resolved and the
 * device-name read cannot run; without this table every one of them showed the
 * same placeholder string.
 *
 * A label only. `isHidppDiscoveryIdentity` still decides what matches, the
 * descriptor gate still applies, `connection` stays unknown and the mouse's own
 * feature table still decides every control. A name here is not a support claim
 * and nothing in it is hardware verified.
 *
 * Deliberately absent:
 *  - the vendor's `aaxx`/`abxx` interfaces. They carry the same model names but
 *    address an admin endpoint rather than the mouse, and nothing establishes
 *    that this driver should speak to one.
 *  - `40xx`, which are identities a paired mouse reports over the wire rather
 *    than USB product ids; those belong in HIDPP_PAIRED_MODELS above.
 *  - `c5xx`, excluded as receiver transports. One real consequence: the vendor
 *    lists `046d:c537` as the G602's own interface, so that mouse matches
 *    nothing at all today. Admitting it means adding a receiver row, and
 *    whether its dongle answers the paired-slot negotiation this driver
 *    performs is not established by the device definitions alone.
 */
export const HIDPP_DIRECT_MODELS: Readonly<Record<number, string>> = Object.freeze({
  0xc07d: 'Logitech G502 Proteus Core',
  0xc07e: 'Logitech G402 Hyperion Fury',
  0xc07f: 'Logitech G302 Daedalus Prime',
  0xc080: 'Logitech G303 Daedalus Apex',
  0xc081: 'Logitech G900 Chaos Spectrum',
  0xc082: 'Logitech G403 Prodigy Wireless',
  0xc083: 'Logitech G403 Prodigy',
  0xc085: 'Logitech PRO',
  0xc086: 'Logitech G903 LIGHTSPEED',
  0xc087: 'Logitech G703 LIGHTSPEED',
  0xc08b: 'Logitech G502 HERO',
  0xc08c: 'Logitech PRO HERO',
  0xc08d: 'Logitech G502 LIGHTSPEED',
  0xc08e: 'Logitech MX518',
  0xc08f: 'Logitech G403 HERO',
  0xc090: 'Logitech G703 HERO',
  0xc091: 'Logitech G903 HERO',
  0xc095: 'Logitech G502 X PLUS',
  0xc096: 'Logitech G705',
  0xc097: 'Logitech G303 Shroud Edition',
  0xc098: 'Logitech G502 X LIGHTSPEED',
  0xc099: 'Logitech G502 X',
  0xc09a: 'Logitech PRO 2',
  0xc09e: 'Logitech G502 X PLUS MILLENNIUM FALCON',
  0xc0a4: 'Logitech G305 X SUPERLIGHT',
  0xc0a7: 'Logitech G304 X LIGHTSPEED Wireless',
  0xc332: 'Logitech G502 Proteus Spectrum'
});
export function hidppReceiverCandidate(device: HidDevice) {
  return HIDPP_RECEIVER_CANDIDATES.find(
    row => row.vendorId === device.vendorId && row.productId === device.productId
  );
}
export function hidppUsbRoutingCandidate(device: HidDevice) {
  return HIDPP_USB_ROUTING_CANDIDATES.find(
    row => row.vendorId === device.vendorId && row.productId === device.productId
  );
}
export function hidppHasBluetoothEvidence(device: HidDevice): boolean {
  // Called only after the bounded descriptor validator has accepted the tree.
  const pending = [...device.collections];
  while (pending.length) {
    const row = pending.shift()!;
    if (row.usagePage === 0xff43) return true;
    pending.push(...(row.children ?? []));
  }
  return false;
}
export interface HidppIdentity {
  key: string;
  wirelessId?: string;
  usbId?: string;
}
export function decodeHidppIdentity(bytes: Uint8Array): HidppIdentity {
  if (bytes.length < 13) throw new Error('Incomplete HID++ device identity.');
  const hex = (raw: Uint8Array) =>
    [...raw]
      .map(byte => byte.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
  let offset = 7,
    wirelessId: string | undefined,
    usbId: string | undefined;
  for (const bit of [1, 2, 4, 8])
    if (bytes[6] & bit) {
      if (offset + 2 > 13) throw new Error('Invalid HID++ transport identity.');
      const id = hex(bytes.slice(offset, offset + 2));
      offset += 2;
      if (bit === 4) wirelessId = id;
      if (bit === 8) usbId = id;
    }
  if (offset === 7 || hex(bytes.slice(7, offset)).replace(/0/g, '') === '')
    throw new Error('Missing HID++ transport identity.');
  return { key: `${hex(bytes.slice(1, 5))}:${hex(bytes.slice(6, 13))}`, wirelessId, usbId };
}
export const HIDPP_EXTENDED_RATES = Object.freeze([125, 250, 500, 1000, 2000, 4000, 8000]);
export function decodeHidppExtendedRates(bytes: Uint8Array): number[] {
  if (bytes.length < 2) throw new Error('Incomplete HID++ report-rate list.');
  const bits = (bytes[0] << 8) | bytes[1],
    options = HIDPP_EXTENDED_RATES.filter((_, index) => bits & (1 << index));
  if (!options.length) throw new Error('No supported HID++ report rates.');
  return options;
}
export function decodeHidppExtendedRate(bytes: Uint8Array, options: readonly number[]): number {
  const rate = HIDPP_EXTENDED_RATES[bytes[0]];
  if (!rate || !options.includes(rate)) throw new Error('HID++ report rate is outside the device list.');
  return rate;
}
