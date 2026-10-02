import type { HidCollection, HidDevice, HidReport } from '../hid';

export const ASUS_LIBRATBAG_SOURCE =
  'https://github.com/libratbag/libratbag/blob/b8d4d3ca1f4d6b23c664ffee2888b8eb669bee21/src/asus.c';
export const ASUS_GHELPER_SOURCE =
  'https://github.com/seerge/g-helper/blob/57f1303953f08c9d21a545f0f28083ad085658ee/app/Peripherals/Mouse/AsusMouse.cs';
export const ASUS_KERIS_INTERFACE_SOURCE = 'https://github.com/seerge/g-helper/issues/2517';
export interface AsusCandidate {
  readonly vendorId: 0x0b05;
  readonly productId: number;
  readonly model: string;
  readonly connection: 'wired';
  readonly dpiCount: 2 | 4;
  readonly dpiMax: number;
  readonly canSelectStage: boolean;
}
// Both pinned implementations agree on these models' scalar (wire + 1) * 100 DPI.
// No receiver, separate-axis, SETTINGS_V2 or ambiguous 50/100-DPI family is implied.
export const ASUS_WIRED_CANDIDATES: readonly AsusCandidate[] = Object.freeze(
  [
    {
      vendorId: 0x0b05,
      productId: 0x195c,
      model: 'ASUS ROG Keris',
      connection: 'wired',
      dpiCount: 4,
      dpiMax: 16000,
      canSelectStage: false
    },
    {
      vendorId: 0x0b05,
      productId: 0x1877,
      model: 'ASUS ROG Gladius II Origin',
      connection: 'wired',
      dpiCount: 2,
      dpiMax: 12000,
      canSelectStage: true
    },
    {
      vendorId: 0x0b05,
      productId: 0x18cd,
      model: 'ASUS ROG Gladius II Origin PNK LTD',
      connection: 'wired',
      dpiCount: 2,
      dpiMax: 12000,
      canSelectStage: true
    }
  ].map(row => Object.freeze(row as AsusCandidate))
);

function bytes(report: HidReport): number {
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
/** Runtime descriptors, not a product name, must expose one vendor 64-byte channel. */
export function asusWiredCandidate(device: HidDevice): AsusCandidate | null {
  const candidate =
    device &&
    ASUS_WIRED_CANDIDATES.find(row => row.vendorId === device.vendorId && row.productId === device.productId);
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
      !Array.isArray(node.inputReports) ||
      !Array.isArray(node.outputReports)
    )
      return null;
    seen.add(node);
    const inputs = node.inputReports.filter(report => report?.reportId === 0),
      outputs = node.outputReports.filter(report => report?.reportId === 0);
    if (inputs.length && outputs.length) {
      if (
        !Number.isInteger(node.usagePage) ||
        node.usagePage < 0xff00 ||
        node.usagePage > 0xffff ||
        inputs.length !== 1 ||
        outputs.length !== 1 ||
        bytes(inputs[0]) !== 64 ||
        bytes(outputs[0]) !== 64
      )
        return null;
      // Keris's published interface is FF01/1. The Gladius source identifies
      // MI_02; accept its actual vendor usage instead of inventing a page value.
      if (candidate.productId === 0x195c && (node.usagePage !== 0xff01 || node.usage !== 1)) return null;
      channels++;
    }
    queue.push(...node.children.map(node => ({ node, depth: depth + 1 })));
  }
  return channels === 1 ? candidate : null;
}
