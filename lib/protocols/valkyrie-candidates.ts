import type { HidCollection, HidDevice, HidReport } from '../hid';

export const VALKYRIE_MODEL_SOURCE = 'https://vkhub.valkyrie.com.cn/js/index.a72343d0.js';
export const VALKYRIE_PROTOCOL_SOURCE = 'https://vkhub.valkyrie.com.cn/js/54f33508.js';
export const VALKYRIE_DPI_UI_SOURCE = 'https://vkhub.valkyrie.com.cn/js/66507183.js';
export interface ValkyrieCandidate {
  readonly vendorId: 0x374a;
  readonly productId: number;
  readonly model: string;
  readonly connection: 'wired';
  readonly modelIds: readonly number[];
  readonly dpiMax: number;
  readonly pollingMax: number;
  readonly lod: readonly number[];
}
// Official USB chooser + runtime ID declarations, not receiver or Bluetooth IDs.
export const VALKYRIE_CANDIDATES: readonly ValkyrieCandidate[] = Object.freeze(
  [
    {
      vendorId: 0x374a,
      productId: 0xa321,
      model: 'Valkyrie VK M5',
      connection: 'wired',
      modelIds: Object.freeze([2914]),
      dpiMax: 26000,
      pollingMax: 8000,
      lod: Object.freeze([1, 2])
    },
    {
      vendorId: 0x374a,
      productId: 0xa318,
      model: 'Valkyrie VK M5 Lite',
      connection: 'wired',
      modelIds: Object.freeze([3090]),
      dpiMax: 24000,
      pollingMax: 1000,
      lod: Object.freeze([])
    },
    {
      vendorId: 0x374a,
      productId: 0xa328,
      model: 'Valkyrie VK M5 Pro',
      connection: 'wired',
      modelIds: Object.freeze([3395, 3572]),
      dpiMax: 42000,
      pollingMax: 8000,
      lod: Object.freeze([0.7, 1, 2])
    }
  ].map(row => Object.freeze(row as ValkyrieCandidate))
);
function reportBytes(report: HidReport): number {
  if (!report || !Array.isArray(report.items) || !report.items.length || report.items.length > 64) return -1;
  let bits = 0;
  for (const item of report.items) {
    if (
      !item ||
      !Number.isInteger(item.reportSize) ||
      !Number.isInteger(item.reportCount) ||
      item.reportSize < 1 ||
      item.reportSize > 32 ||
      item.reportCount < 1 ||
      item.reportCount > 1024
    )
      return -1;
    bits += item.reportSize * item.reportCount;
  }
  return bits % 8 ? -1 : bits / 8;
}
export function valkyrieCandidate(device: HidDevice): ValkyrieCandidate | null {
  const candidate =
    device &&
    VALKYRIE_CANDIDATES.find(row => device.vendorId === row.vendorId && device.productId === row.productId);
  if (
    !candidate ||
    !Array.isArray(device.collections) ||
    !device.collections.length ||
    device.collections.length > 64
  )
    return null;
  const queue: { node: HidCollection; depth: number }[] = device.collections.map(node => ({
      node,
      depth: 0
    })),
    seen = new Set<HidCollection>();
  let channels = 0;
  while (queue.length) {
    const { node, depth } = queue.shift()!;
    if (
      !node ||
      seen.has(node) ||
      seen.size >= 64 ||
      depth > 8 ||
      !Array.isArray(node.children) ||
      !Array.isArray(node.featureReports)
    )
      return null;
    seen.add(node);
    if (node.usagePage === 0xffff && node.usage === 2) {
      const features = node.featureReports.filter(report => report?.reportId === 0);
      if (features.length !== 1 || reportBytes(features[0]) !== 64) return null;
      channels++;
    }
    queue.push(...node.children.map(node => ({ node, depth: depth + 1 })));
  }
  return channels === 1 ? candidate : null;
}
