export const KSNAKE_PANEL_SOURCE =
  'https://x1a11.yjx2012.com/_next/static/chunks/app/page-8b304dfc1e30859a.js';
export const KSNAKE_MODEL_SOURCE = 'https://x1a11.yjx2012.com/_next/static/chunks/968.d6459d3fc8827d54.js';
export const KSNAKE_HARDWARE_SOURCE = 'https://github.com/OpenMouse-Project/mouse-protocol/pull/67';
export const KSNAKE_CANDIDATES = Object.freeze([
  Object.freeze({
    vendorId: 0xa8a4,
    productId: 0x2255,
    model: 'K-snake X11',
    connection: 'wired' as const,
    pollingRates: Object.freeze([1000])
  }),
  Object.freeze({
    vendorId: 0xa8a5,
    productId: 0x2255,
    model: 'K-snake X11',
    connection: 'receiver' as const,
    pollingRates: Object.freeze([125, 250, 500, 1000])
  })
]);
