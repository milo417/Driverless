export type NapeConnection = 'wired' | 'receiver';

export interface NapeCandidate {
  vendorId: 0x3434;
  productId: number;
  model: string;
  connection: NapeConnection;
}

export const NAPE_PRODUCT_SOURCE =
  'https://www.keychron.com/products/keychron-nape-pro-wireless-trackball-mouse';
export const NAPE_LAUNCHER_SOURCE = 'https://launcher.keychron.com/main.66f2309431d82464.js';
export const NAPE_DEFINITION_SOURCE = 'https://launcher.keychron.com/static/device/875824192/json/v3.json';
export const NAPE_PRODUCT_API_SOURCE = 'https://launcher.keychron.com/vapi/v2/product/875824192';
export const NAPE_RECEIVER_API_SOURCE = 'https://launcher.keychron.com/vapi/v2/product/875876390';

/** Exact current official product identities. The receiver still needs B2 subdevice authentication. */
export const NAPE_CANDIDATES: readonly NapeCandidate[] = [
  { vendorId: 0x3434, productId: 0x0440, model: 'Keychron Nape Pro', connection: 'wired' },
  {
    vendorId: 0x3434,
    productId: 0xd026,
    model: 'Keychron Nape Pro receiver candidate',
    connection: 'receiver'
  }
];

export function napeCandidate(productId: number): NapeCandidate | null {
  return NAPE_CANDIDATES.find(candidate => candidate.productId === productId) ?? null;
}
