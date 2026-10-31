import type { HidDevice, HidReport } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { RIVAL3_GEN2 } from './steelseries-rival3-gen2-codec';

export function exactReport(reports: HidReport[], bytes: number): boolean {
  return Array.isArray(reports) && reports.length === 1 && reports[0]?.reportId === 0 &&
    Array.isArray(reports[0].items) && reports[0].items.length === 1 && reports[0].items[0]?.reportSize === 8 && reports[0].items[0]?.reportCount === bytes;
}

export function matchSteelSeriesRival3Gen2Adapter(device: HidDevice): RuntimeAdapterMatch | null {
  if (!device || device.vendorId !== RIVAL3_GEN2.vendorId || device.productId !== RIVAL3_GEN2.productId || !Array.isArray(device.collections) || device.collections.length !== 1) return null;
  const channel = device.collections[0];
  if (!channel || channel.usagePage !== 0xffc0 || channel.usage !== 1 || !Array.isArray(channel.children) || channel.children.length ||
    !exactReport(channel.inputReports, 64) || !exactReport(channel.outputReports, 64) || !exactReport(channel.featureReports, 514)) return null;
  return { adapterId: 'steelseries-rival3-gen2', model: RIVAL3_GEN2.model, vendorId: RIVAL3_GEN2.vendorId, productId: RIVAL3_GEN2.productId,
    connection: 'wired', hardwareVerified: false, writeMode: 'experimental-device', evidence: [RIVAL3_GEN2.source] };
}
