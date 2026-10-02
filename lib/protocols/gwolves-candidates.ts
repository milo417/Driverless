export const GWOLVES_SOURCE = 'https://www.mouse.fit/static/js/index-BvT4fMO1.js';
/** Shared receiver 3854 is intentionally excluded: official catalog maps it to
 * multiple sensors with incompatible four/six-byte DPI stage records. */
export const GWOLVES_CANDIDATES = [
  {
    vendorId: 0x33e4,
    productId: 0x5618,
    model: 'G-Wolves HTX Ultra wired',
    connection: 'wired' as const,
    dpiMin: 50,
    dpiMax: 26000,
    dpiStep: 50,
    pollingRates: [125, 250, 500, 1000, 2000, 4000, 8000],
    sourceUrl: GWOLVES_SOURCE
  }
] as const;
