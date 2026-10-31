import type { HidDevice, HidReport } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { AEROX3 } from './steelseries-aerox-codec';

export function exactReport(reports: HidReport[], bytes: number): boolean {
  return Array.isArray(reports) && reports.length === 1 && reports[0]?.reportId === 0 &&
    Array.isArray(reports[0].items) && reports[0].items.length === 1 && reports[0].items[0]?.reportSize === 8 && reports[0].items[0]?.reportCount === bytes;
}

export function matchSteelSeriesAerox3Adapter(device: HidDevice): RuntimeAdapterMatch | null {
  if (!device || device.vendorId !== AEROX3.vendorId || device.productId !== AEROX3.productId || !Array.isArray(device.collections) || device.collections.length !== 1) return null;
  const channel = device.collections[0];
  if (!channel || channel.usagePage !== 0xffc0 || channel.usage !== 1 || !Array.isArray(channel.children) || channel.children.length ||
    !exactReport(channel.inputReports, 64) || !exactReport(channel.outputReports, 64) || !exactReport(channel.featureReports, 514)) return null;
  return { adapterId: 'steelseries-aerox3', model: AEROX3.model, vendorId: AEROX3.vendorId, productId: AEROX3.productId,
    connection: 'wired', hardwareVerified: false, writeMode: 'experimental-device', evidence: [AEROX3.source] };
}
