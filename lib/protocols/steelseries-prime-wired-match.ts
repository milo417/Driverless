import type { HidDevice, HidReport } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { PRIME_WIRED } from './steelseries-prime-wired-codec';

export function exactReport(reports: HidReport[], bytes: number): boolean {
  return Array.isArray(reports) && reports.length === 1 && reports[0]?.reportId === 0 &&
    Array.isArray(reports[0].items) && reports[0].items.length === 1 && reports[0].items[0]?.reportSize === 8 && reports[0].items[0]?.reportCount === bytes;
}

export function matchSteelSeriesPrimeWiredAdapter(device: HidDevice): RuntimeAdapterMatch | null {
  if (!device || device.vendorId !== PRIME_WIRED.vendorId || device.productId !== PRIME_WIRED.productId || !Array.isArray(device.collections) || device.collections.length !== 1) return null;
  const channel = device.collections[0];
  if (!channel || channel.usagePage !== 0xffc0 || channel.usage !== 1 || !Array.isArray(channel.children) || channel.children.length ||
    !exactReport(channel.inputReports, 64) || !exactReport(channel.outputReports, 64) || !exactReport(channel.featureReports, 642)) return null;
  return { adapterId: 'steelseries-prime-wired', model: PRIME_WIRED.model, vendorId: PRIME_WIRED.vendorId, productId: PRIME_WIRED.productId,
    connection: 'wired', hardwareVerified: false, writeMode: 'experimental-device', evidence: [PRIME_WIRED.source] };
}
