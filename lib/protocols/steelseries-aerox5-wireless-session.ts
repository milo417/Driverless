import type { HidDevice } from '../hid-browser';
import type { MouseSession, MouseSessionOptions } from './runtime';
import { SteelSeriesWirelessReader } from './steelseries-wireless-reader';
import { singleAxisWirelessProjection } from './steelseries-wireless-telemetry';
import { matchSteelSeriesAerox5WirelessAdapter } from './steelseries-aerox5-wireless-match';
import {
  AEROX5_WIRELESS, AEROX5_WIRELESS_SEQUENCE,
  aerox5WirelessRead, aerox5WirelessDecode, aerox5WirelessSnapshot, aerox5WirelessSameSnapshot,
  aerox5WirelessNominalDpi, aerox5WirelessNominalPolling, aerox5WirelessCachedBattery,
  type Aerox5WirelessSnapshot,
} from './steelseries-aerox5-wireless-codec';

export { matchSteelSeriesAerox5WirelessAdapter };
export interface Aerox5WirelessReadOnlySession extends MouseSession {
  getRawSnapshot(): Aerox5WirelessSnapshot | null;
}

const protocol = {
  name: 'Aerox 5 Wireless',
  closeLabel: 'Aerox5Wireless',
  device: AEROX5_WIRELESS,
  match: matchSteelSeriesAerox5WirelessAdapter,
  sequence: AEROX5_WIRELESS_SEQUENCE,
  read: aerox5WirelessRead,
  decode: aerox5WirelessDecode,
  snapshot: aerox5WirelessSnapshot,
  sameSnapshot: aerox5WirelessSameSnapshot,
  project: singleAxisWirelessProjection({
    firmware: AEROX5_WIRELESS.firmware,
    nominalDpi: aerox5WirelessNominalDpi,
    nominalPolling: aerox5WirelessNominalPolling,
    cachedBattery: aerox5WirelessCachedBattery,
  }),
};

export function createSteelSeriesAerox5WirelessSession(
  device: HidDevice, options: MouseSessionOptions = {},
): Aerox5WirelessReadOnlySession {
  return new SteelSeriesWirelessReader(device, options, protocol);
}
