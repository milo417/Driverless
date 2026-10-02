// USB candidates only. The Link-KM PID is shared; FFC1/0001 and protocol
// validation are mandatory and do not prove the paired retail model.
export const KEYCHRON_CANDIDATES = [
  { vendorId: 0x3434, productId: 0xd060, model: 'Keychron M6', connection: 'wired' },
  {
    vendorId: 0x3434,
    productId: 0xd029,
    model: 'Keychron M6 / Link-KM receiver candidate',
    connection: 'receiver'
  }
] as const;
export const KEYCHRON_M6_SOURCE = 'https://github.com/OpenMouse-Project/mouse-protocol/pull/33';
