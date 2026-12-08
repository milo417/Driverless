import type { HidDevice } from '../hid-browser';
import type { MouseSession, MouseSessionOptions } from './runtime';
import { SteelSeriesWirelessReader } from './steelseries-wireless-reader';
import { singleAxisWirelessProjection } from './steelseries-wireless-telemetry';
import { matchSteelSeriesAerox5WirelessDestiny2Adapter } from './steelseries-aerox5-wireless-destiny2-match';
import {
  AEROX5_WIRELESS_DESTINY2, AEROX5_WIRELESS_DESTINY2_SEQUENCE,
  aerox5WirelessDestiny2Read, aerox5WirelessDestiny2Decode, aerox5WirelessDestiny2Snapshot, aerox5WirelessDestiny2SameSnapshot,
  aerox5WirelessDestiny2NominalDpi, aerox5WirelessDestiny2NominalPolling, aerox5WirelessDestiny2CachedBattery,
  type Aerox5WirelessDestiny2Snapshot,
} from './steelseries-aerox5-wireless-destiny2-codec';

export { matchSteelSeriesAerox5WirelessDestiny2Adapter };
export interface Aerox5WirelessDestiny2ReadOnlySession extends MouseSession {
  getRawSnapshot(): Aerox5WirelessDestiny2Snapshot | null;
}

const protocol = {
  name: 'Aerox 5 Wireless Destiny 2',
  closeLabel: 'Aerox5WirelessDestiny2',
  device: AEROX5_WIRELESS_DESTINY2,
  match: matchSteelSeriesAerox5WirelessDestiny2Adapter,
  sequence: AEROX5_WIRELESS_DESTINY2_SEQUENCE,
  read: aerox5WirelessDestiny2Read,
  decode: aerox5WirelessDestiny2Decode,
  snapshot: aerox5WirelessDestiny2Snapshot,
  sameSnapshot: aerox5WirelessDestiny2SameSnapshot,
  project: singleAxisWirelessProjection({
    firmware: AEROX5_WIRELESS_DESTINY2.firmware,
    nominalDpi: aerox5WirelessDestiny2NominalDpi,
    nominalPolling: aerox5WirelessDestiny2NominalPolling,
    cachedBattery: aerox5WirelessDestiny2CachedBattery,
  }),
};

export function createSteelSeriesAerox5WirelessDestiny2Session(
  device: HidDevice, options: MouseSessionOptions = {},
): Aerox5WirelessDestiny2ReadOnlySession {
  return new SteelSeriesWirelessReader(device, options, protocol);
}
