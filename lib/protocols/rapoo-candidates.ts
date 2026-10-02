import type { HidDevice, HidReport } from '../hid';

export const RAPOO_SOURCE = 'https://hub.rapoo.com/assets/index-BUVEkzlC.js';
export const RAPOO_DECLARATIONS_SOURCE = 'https://hub.rapoo.com/enc.data';
export const RAPOO_DPI_SOURCE = 'https://hub.rapoo.com/assets/useDPI-sKWMo2oA.js';
export const RAPOO_POLLING_SOURCE = 'https://hub.rapoo.com/assets/MousePerformanceUtil-DjjAGkM4.js';

export interface RapooCandidate {
  readonly vendorId: 0x24ae;
  readonly productId: number;
  readonly model: string;
  readonly connection: 'wired';
  readonly protocol: 'VT_nrf54L';
  readonly dpiMin: 50;
  readonly dpiMax: 26000;
  readonly dpiStep: 50;
}

// Exact wired declarations. Receiver PIDs and other protocol families are not
// inferred from product names or from the vendor ID.
export const RAPOO_CANDIDATES: readonly RapooCandidate[] = Object.freeze([
  Object.freeze({
    vendorId: 0x24ae,
    productId: 0x4610,
    model: 'Rapoo VT0',
    connection: 'wired',
    protocol: 'VT_nrf54L',
    dpiMin: 50,
    dpiMax: 26000,
    dpiStep: 50
  }),
  Object.freeze({
    vendorId: 0x24ae,
    productId: 0x4611,
    model: 'Rapoo VT3S',
    connection: 'wired',
    protocol: 'VT_nrf54L',
    dpiMin: 50,
    dpiMax: 26000,
    dpiStep: 50
  }),
  Object.freeze({
    vendorId: 0x24ae,
    productId: 0x4612,
    model: 'Rapoo VT3',
    connection: 'wired',
    protocol: 'VT_nrf54L',
    dpiMin: 50,
    dpiMax: 26000,
    dpiStep: 50
  })
]);

export function getRapooCandidate(vendorId: number, productId: number): RapooCandidate | undefined {
  return RAPOO_CANDIDATES.find(row => row.vendorId === vendorId && row.productId === productId);
}

function reportBytes(report: HidReport): number | null | false {
  if (!report || !Array.isArray(report.items) || report.items.length > 128) return false;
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
  return bits % 8 === 0 ? bits / 8 : false;
}

export interface RapooTransport {
  outputBytes: number | null;
  featureBytes: number | null;
}
export function getRapooTransport(device: HidDevice): RapooTransport | null {
  if (
    !device ||
    !getRapooCandidate(device.vendorId, device.productId) ||
    !Array.isArray(device.collections) ||
    device.collections.length > 64
  )
    return null;
  let transport: RapooTransport | null = null;
  for (const collection of device.collections) {
    if (!collection || collection.usagePage !== 0xff00 || collection.usage !== 0x0e) continue;
    if (!Array.isArray(collection.outputReports) || !Array.isArray(collection.featureReports)) return null;
    const outputs = collection.outputReports.filter(report => report?.reportId === 6);
    const features = collection.featureReports.filter(report => report?.reportId === 8);
    if (!outputs.length && !features.length) continue;
    if (transport || outputs.length !== 1 || features.length !== 1) return null;
    const outputBytes = reportBytes(outputs[0]),
      featureBytes = reportBytes(features[0]);
    // The vendor sends variable-size output payloads. Do not invent a fixed
    // 32/64-byte wire frame from the EEPROM's 24-byte operation limit.
    if (
      outputBytes === false ||
      featureBytes === false ||
      (outputBytes !== null && outputBytes < 9) ||
      (featureBytes !== null && featureBytes < 28)
    )
      return null;
    transport = { outputBytes, featureBytes };
  }
  return transport;
}
