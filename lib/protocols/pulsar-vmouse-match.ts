import type { HidCollection, HidDevice, HidReport } from '../hid';

export const PULSAR_DEVICES:Readonly<Record<number, 'wired' | 'receiver'>> = {0x9604:'wired', 0x5602:'receiver'};

export interface PulsarVAdapterMatch {
  adapterId: 'pulsar-vmouse-config';
  model: string;
  vendorId: number;
  productId: number;
  connection: 'wired' | 'receiver';
  expectedMousePid: number;
  writeMode: 'experimental-device';
  hardwareVerified: false;
  evidence: string[];
}

export const SOURCES = [
  'https://bbb.pulsar.gg/vMouse/assets/index--Ohq-9Y9.js',
  'https://bbb.pulsar.gg/cfg.json',
];

export function reportBits(report: HidReport): number {
  if (!Array.isArray(report.items) || !report.items.length || report.items.length > 64) {
    return -1;
  }
  let bits = 0;
  for (const item of report.items) {
    if (!item || !Number.isInteger(item.reportCount) || !Number.isInteger(item.reportSize) || item.reportSize < 1 || item.reportSize > 32 || item.reportCount < 1 || item.reportCount > 1024) {
      return -1;
    }
    bits += item.reportCount * item.reportSize;
  }
  return bits;
}

export function matchPulsarVAdapter(device: HidDevice): PulsarVAdapterMatch | null {
  if (!device || device.vendorId !== 0x3710 || !Number.isInteger(device.productId) || !Object.prototype.hasOwnProperty.call(PULSAR_DEVICES, device.productId) || !Array.isArray(device.collections) || device.collections.length > 64) {
    return null;
  }
  const pending: {
    collection: HidCollection;
    depth: number;
    protectedParent: boolean;
  }[] = device.collections.map(collection => ({ collection, depth: 0, protectedParent: false }));
  let count = 0;
  let channels = 0;
  let valid = 0;
  while (pending.length) {
    const { collection, depth, protectedParent } = pending.shift()!;
    if (++count > 64 || depth > 8 || !collection || !Array.isArray(collection.featureReports) || !Array.isArray(collection.children)) {
      return null;
    }
    if (!Number.isInteger(collection.usagePage) || collection.usagePage < 0 || collection.usagePage > 65535 || !Number.isInteger(collection.usage) || collection.usage < 0 || collection.usage > 65535) {
      return null;
    }
    const protectedCollection = protectedParent || collection.usagePage < 0xff00;
    for (const report of collection.featureReports) {
      if (!report) {
        return null;
      }
      if (report.reportId !== 14) {
        continue;
      }
      channels++;
      if (!protectedCollection && collection.usagePage === 0xff05 && collection.usage === 1 && reportBits(report) === 504) {
        valid++;
      }
    }
    pending.push(...collection.children.map(child => ({ collection: child, depth: depth + 1, protectedParent: protectedCollection })));
  }
  if (channels !== 1 || valid !== 1) {
    return null;
  }
  return {
    adapterId: 'pulsar-vmouse-config',
    model: 'Pulsar eS Xlite',
    vendorId: device.vendorId,
    productId: device.productId,
    connection: PULSAR_DEVICES[device.productId],
    expectedMousePid: 0x9604,
    writeMode: 'experimental-device',
    hardwareVerified: false,
    evidence: [...SOURCES],
  };
}
