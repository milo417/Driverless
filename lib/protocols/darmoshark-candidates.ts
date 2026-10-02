import type { HidDevice, HidReport } from '../hid';

export const DARMOSHARK_SOURCE = 'https://www.darmoshark.cc/main.c13d27c0c38ce98a.js';
export const DARMOSHARK_DPI_SOURCE = 'https://www.darmoshark.cc/475.99a4c1e9f092f747.js';
export const DARMOSHARK_SENSOR_SOURCE = 'https://www.darmoshark.cc/589.0581abc1e2cf1dd9.js';
export interface DarmosharkCandidate {
  readonly vendorId: 0x1915;
  readonly productId: number;
  readonly model: string;
  readonly connection: 'wired';
  readonly dpiMin: 50;
  readonly dpiMax: number;
  readonly dpiStep: 50;
  readonly wheelIndices: readonly [number, number];
  readonly hasLightDefinition: boolean;
  readonly productSource: string;
  readonly definitionSource: string;
}

// Intersection of the official WebHID filters, independently fetched product
// records (mouse category + www.darmoshark.cc brand), and their v3 definitions.
// The separate productFirmware.productID values are NOT USB admission IDs.
// PID, name, DPI limit, source-defined wheel up/down, declared light module.
const rows: readonly [number, string, number, readonly [number, number], boolean][] = [
  [0x072d, 'Darmoshark M3 Pro', 30000, [7, 8], false],
  [0x073c, 'Darmoshark M3XS Pro', 30000, [8, 7], true],
  [0x0736, 'Darmoshark M3XS', 30000, [8, 7], true],
  [0x073a, 'Darmoshark M3 Pro Max', 30000, [7, 8], true],
  [0x0740, 'Darmoshark M3S Max', 30000, [7, 8], true],
  [0x073e, 'Darmoshark M3 Micro Pro', 30000, [7, 8], true],
  [0x0733, 'Darmoshark M2', 30000, [7, 8], true],
  [0x073f, 'Darmoshark M2 Pro', 30000, [7, 8], true],
  [0x073d, 'Darmoshark M5 Pro', 30000, [7, 8], true],
  [0x0749, 'Darmoshark M5 Air', 30000, [6, 7], true],
  [0x0737, 'Darmoshark M5', 30000, [7, 8], true],
  [0x0722, 'Darmoshark M3S Pro', 30000, [7, 8], false],
  [0x0744, 'Darmoshark N7', 30000, [7, 8], true],
  [0x0745, 'Darmoshark N7 Max', 30000, [7, 8], true],
  [0x0735, 'Darmoshark N5', 30000, [7, 8], true],
  [0x0738, 'Darmoshark M3 Micro', 26000, [7, 8], true]
];
export const DARMOSHARK_CANDIDATES: readonly DarmosharkCandidate[] = Object.freeze(
  rows.map(([productId, model, dpiMax, wheelIndices, hasLightDefinition]) => {
    const id = 0x1915 * 65536 + productId;
    return Object.freeze({
      vendorId: 0x1915,
      productId,
      model,
      connection: 'wired',
      dpiMin: 50,
      dpiMax,
      dpiStep: 50,
      wheelIndices: Object.freeze(wheelIndices),
      hasLightDefinition,
      productSource: `https://launcher.keychron.com/vapi/v2/product/${id}`,
      definitionSource: `https://launcher.keychron.com/static/device/${id}/json/v3.json`
    });
  })
);
export function getDarmosharkCandidate(vendorId: number, productId: number): DarmosharkCandidate | undefined {
  return DARMOSHARK_CANDIDATES.find(row => row.vendorId === vendorId && row.productId === productId);
}
function reportSize(report: HidReport): number | null | false {
  if (!Array.isArray(report.items) || report.items.length > 128) return false;
  if (!report.items.length) return null;
  let bits = 0;
  for (const item of report.items) {
    if (
      !item ||
      !Number.isInteger(item.reportSize) ||
      !Number.isInteger(item.reportCount) ||
      item.reportSize < 1 ||
      item.reportCount < 1 ||
      item.reportSize > 8192 ||
      item.reportCount > 8192
    )
      return false;
    bits += item.reportSize * item.reportCount;
    if (bits > 32768) return false;
  }
  return bits === 512 ? 64 : false;
}
export function getDarmosharkTransport(
  device: HidDevice
): { inputBytes: number | null; outputBytes: number | null } | null {
  if (
    !device ||
    !getDarmosharkCandidate(device.vendorId, device.productId) ||
    !Array.isArray(device.collections) ||
    device.collections.length > 64
  )
    return null;
  let result: { inputBytes: number | null; outputBytes: number | null } | null = null;
  for (const collection of device.collections) {
    if (!collection || collection.usagePage !== 0xff0a || collection.usage !== 1) continue;
    if (!Array.isArray(collection.inputReports) || !Array.isArray(collection.outputReports)) return null;
    const inputs = collection.inputReports.filter(report => report?.reportId === 0),
      outputs = collection.outputReports.filter(report => report?.reportId === 0);
    if (!inputs.length && !outputs.length) continue;
    if (result || inputs.length !== 1 || outputs.length !== 1) return null;
    const inputBytes = reportSize(inputs[0]),
      outputBytes = reportSize(outputs[0]);
    if (inputBytes === false || outputBytes === false) return null;
    result = { inputBytes, outputBytes };
  }
  return result;
}
