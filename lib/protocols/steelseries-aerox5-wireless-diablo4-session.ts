import type { HidDevice } from '../hid-browser';
import type { MouseSession, MouseSessionOptions } from './runtime';
import { SteelSeriesWirelessReader } from './steelseries-wireless-reader';
import { singleAxisWirelessProjection } from './steelseries-wireless-telemetry';
import { matchSteelSeriesAerox5WirelessDiablo4Adapter } from './steelseries-aerox5-wireless-diablo4-match';
import {
  AEROX5_WIRELESS_DIABLO4, AEROX5_WIRELESS_DIABLO4_SEQUENCE,
  aerox5WirelessDiablo4Read, aerox5WirelessDiablo4Decode, aerox5WirelessDiablo4Snapshot, aerox5WirelessDiablo4SameSnapshot,
  aerox5WirelessDiablo4NominalDpi, aerox5WirelessDiablo4NominalPolling, aerox5WirelessDiablo4CachedBattery,
  type Aerox5WirelessDiablo4Snapshot,
} from './steelseries-aerox5-wireless-diablo4-codec';

export { matchSteelSeriesAerox5WirelessDiablo4Adapter };
export interface Aerox5WirelessDiablo4ReadOnlySession extends MouseSession {
  getRawSnapshot(): Aerox5WirelessDiablo4Snapshot | null;
}

const protocol = {
  name: 'Aerox 5 Wireless Diablo IV',
  closeLabel: 'Aerox5WirelessDiablo4',
  device: AEROX5_WIRELESS_DIABLO4,
  match: matchSteelSeriesAerox5WirelessDiablo4Adapter,
  sequence: AEROX5_WIRELESS_DIABLO4_SEQUENCE,
  read: aerox5WirelessDiablo4Read,
  decode: aerox5WirelessDiablo4Decode,
  snapshot: aerox5WirelessDiablo4Snapshot,
  sameSnapshot: aerox5WirelessDiablo4SameSnapshot,
  project: singleAxisWirelessProjection({
    firmware: AEROX5_WIRELESS_DIABLO4.firmware,
    nominalDpi: aerox5WirelessDiablo4NominalDpi,
    nominalPolling: aerox5WirelessDiablo4NominalPolling,
    cachedBattery: aerox5WirelessDiablo4CachedBattery,
  }),
};

export function createSteelSeriesAerox5WirelessDiablo4Session(
  device: HidDevice, options: MouseSessionOptions = {},
): Aerox5WirelessDiablo4ReadOnlySession {
  return new SteelSeriesWirelessReader(device, options, protocol);
}
