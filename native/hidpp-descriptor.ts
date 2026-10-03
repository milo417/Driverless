import type { HidCollection } from '../lib/hid';
import { HIDPP_MODELS } from '../lib/protocols/adapter-metadata';
import { parseNativeDescriptor, protectedCollection } from './hid-descriptor';

export const NATIVE_HIDPP_CANDIDATE = {
  vendorId: 0x046d,
  productId: 0xc092,
  busType: 1,
  interfaceNumber: 1,
  usagePage: 0xff00,
  usage: 2,
  model: HIDPP_MODELS[0xc092]
} as const;

/** Native reports need actual Data bits, one owner, and no protected ancestry. */
export function admitNativeHidppDescriptor(bytes: Uint8Array): {
  collections: HidCollection[];
  inputMask: number;
  outputMask: number;
} {
  const { collections, mainItems } = parseNativeDescriptor(bytes);
  const refuse = (): never => {
    throw new Error('Native HID++ descriptor is unsupported or malformed.');
  };
  function channel(
    reportId: number,
    direction: 'inputReports' | 'outputReports',
    usage: number,
    bits: number
  ): boolean {
    const reports = mainItems.filter(item => item.reportId === reportId && item.direction === direction);
    if (!reports.length) return false;
    const owner = reports[0].owner;
    if (
      owner.usagePage !== 0xff00 ||
      owner.usage !== usage ||
      reports.some(
        item =>
          item.owner !== owner ||
          item.flags & 1 ||
          item.ancestors.some(
            c => protectedCollection(c) || (c.usagePage === 1 && (c.usage === 1 || c.usage === 2))
          )
      ) ||
      reports.reduce((sum, item) => sum + item.bits, 0) !== bits ||
      mainItems.some(item => item.reportId === reportId && item.direction === 'featureReports')
    )
      refuse();
    return true;
  }
  if (!channel(0x11, 'inputReports', 2, 152) || !channel(0x11, 'outputReports', 2, 152)) refuse();
  const long = mainItems.filter(item => item.reportId === 0x11);
  if (long.some(item => item.owner !== long[0].owner)) refuse();
  const short = mainItems.filter(item => item.reportId === 0x10);
  if (short.some(item => item.owner !== short[0].owner)) refuse();
  return {
    collections,
    inputMask: 2 | (channel(0x10, 'inputReports', 1, 48) ? 1 : 0),
    outputMask: 2 | (channel(0x10, 'outputReports', 1, 48) ? 1 : 0)
  };
}
