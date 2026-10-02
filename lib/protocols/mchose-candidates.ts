/** Model/link facts from the official M HUB km table; wire behavior is checked
 * independently by GET06/GET67. No firmware-version allowlist is used. */
export const MCHOSE_MODEL_SOURCE = 'https://www.mchose.com.cn/assets/purify.es-DfJclCKp.js';
export const MCHOSE_PROTOCOL_SOURCE =
  'https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/docs/mchose-protocol.md';
export interface MchoseModel {
  model: string;
  mouseProductIds: readonly number[];
  dpiMax: number;
  wiredMaxRate: number;
  links: readonly { vendorId: number; productId: number; maxRate: number }[];
  lod: readonly number[];
}
export const MCHOSE_VENDOR_IDS = [0x3837, 0x5253] as const;
const commonLinks = [
  { vendorId: 0x5253, productId: 0x1021, maxRate: 1000 },
  { vendorId: 0x5253, productId: 0x1020, maxRate: 8000 }
];
const v2Links = [
  { vendorId: 0x3837, productId: 0x100a, maxRate: 1000 },
  { vendorId: 0x3837, productId: 0x100b, maxRate: 8000 },
  { vendorId: 0x5253, productId: 0x1020, maxRate: 8000 }
];
function model(
  name: string,
  ids: number[],
  dpiMax: number,
  wiredMaxRate = 8000,
  links = commonLinks
): MchoseModel {
  return {
    model: `MCHOSE ${name}`,
    mouseProductIds: ids,
    dpiMax,
    wiredMaxRate,
    links,
    lod: dpiMax === 42000 ? [0.7, 1, 2] : [1, 2]
  };
}
export const MCHOSE_MODELS: readonly MchoseModel[] = [
  model('M7', [0x20], 26000, 1000),
  model('M7 Pro', [0x30], 26000),
  model('M7 Ultra', [0x31], 42000),
  model('L7', [0xc0], 26000, 1000),
  model('L7 Pro', [0xb0], 26000),
  model('L7 Pro+', [0x4015], 26000),
  model('L7 Ultra', [0xb1], 42000),
  model('L7 Ultra+', [0x4016], 42000),
  model('A7', [0x70], 26000, 1000),
  model('A7 Pro', [0x10], 26000),
  model('A7 Ultra', [0x11], 42000),
  model('A7 V2 Pro', [0x4018], 26000, 8000, v2Links),
  model('A7 V2 Pro+', [0x4023], 26000, 8000, v2Links),
  model('A7 V2 Ultra', [0x4019], 42000, 8000, v2Links),
  model('A7 V2 Ultra+', [0x4021], 42000, 8000, v2Links),
  model('A7X Ultra', [0x4011], 42000, 8000, [
    { vendorId: 0x3837, productId: 0x100a, maxRate: 1000 },
    { vendorId: 0x3837, productId: 0x1009, maxRate: 8000 }
  ]),
  model('A7 Ultra(RE)', [0x4110], 42000),
  model('K7 Ultra', [0x4150], 42000, 8000, [
    { vendorId: 0x3837, productId: 0x1001, maxRate: 8000 },
    ...commonLinks
  ]),
  model('AX5 V2', [0x4010, 0xa1], 42000)
];
export const MCHOSE_CANDIDATES = [
  // The original model IDs below 0x0100 enumerate under 5253; later 40xx
  // models use 3837. The vendor picker explicitly includes both USB VIDs.
  ...MCHOSE_MODELS.flatMap(row =>
    row.mouseProductIds.map(productId => ({
      vendorId: productId < 0x100 ? 0x5253 : 0x3837,
      productId,
      model: row.model,
      connection: 'wired' as const
    }))
  ),
  ...[
    ...new Map(
      MCHOSE_MODELS.flatMap(row =>
        row.links.map(
          ({ vendorId, productId }) => [`${vendorId}:${productId}`, { vendorId, productId }] as const
        )
      )
    ).values()
  ].map(link => ({ ...link, model: 'MCHOSE M HUB receiver', connection: 'unknown' as const }))
];
export function findMchoseModel(mouseProductId: number): MchoseModel | undefined {
  return MCHOSE_MODELS.find(row => row.mouseProductIds.includes(mouseProductId));
}
export function mchosePollingRates(
  model: MchoseModel,
  hostProductId: number,
  wired: boolean,
  hostVendorId?: number
): number[] {
  const max = wired
    ? model.wiredMaxRate
    : model.links.find(
        link =>
          link.productId === hostProductId && (hostVendorId === undefined || hostVendorId === link.vendorId)
      )?.maxRate;
  return max ? [125, 500, 1000, 2000, 4000, 8000].filter(value => value <= max) : [];
}
