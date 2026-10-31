import type { HidDevice, HidReport } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { RIVAL5 } from './steelseries-rival5-codec';

export function exactReport(reports: HidReport[], bytes: number): boolean {
  return Array.isArray(reports) && reports.length === 1 && reports[0]?.reportId === 0 &&
    Array.isArray(reports[0].items) && reports[0].items.length === 1 && reports[0].items[0]?.reportSize === 8 && reports[0].items[0]?.reportCount === bytes;
}

export function matchSteelSeriesRival5Adapter(device: HidDevice): RuntimeAdapterMatch | null {
  if (!device || device.vendorId !== RIVAL5.vendorId || device.productId !== RIVAL5.productId || !Array.isArray(device.collections) || device.collections.length !== 1) return null;
  const channel = device.collections[0];
  if (!channel || channel.usagePage !== 0xffc0 || channel.usage !== 1 || !Array.isArray(channel.children) || channel.children.length ||
    !exactReport(channel.inputReports, 64) || !exactReport(channel.outputReports, 64) || !exactReport(channel.featureReports, 512)) return null;
  return { adapterId: 'steelseries-rival5', model: RIVAL5.model, vendorId: RIVAL5.vendorId, productId: RIVAL5.productId,
    connection: 'wired', hardwareVerified: false, writeMode: 'experimental-device', evidence: [RIVAL5.source] };
}
