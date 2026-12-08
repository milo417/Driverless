import type { HidDevice } from '../hid-browser';
import type { MouseSession, MouseSessionOptions } from './runtime';
import { SteelSeriesWirelessReader } from './steelseries-wireless-reader';
import { singleAxisWirelessProjection } from './steelseries-wireless-telemetry';
import { matchSteelSeriesAerox9WirelessAdapter } from './steelseries-aerox9-wireless-match';
import {
  AEROX9_WIRELESS, AEROX9_WIRELESS_SEQUENCE,
  aerox9WirelessRead, aerox9WirelessDecode, aerox9WirelessSnapshot, aerox9WirelessSameSnapshot,
  aerox9WirelessNominalDpi, aerox9WirelessNominalPolling, aerox9WirelessCachedBattery,
  type Aerox9WirelessSnapshot,
} from './steelseries-aerox9-wireless-codec';

export { matchSteelSeriesAerox9WirelessAdapter };
export interface Aerox9WirelessReadOnlySession extends MouseSession {
  getRawSnapshot(): Aerox9WirelessSnapshot | null;
}

const protocol = {
  name: 'Aerox 9 Wireless',
  closeLabel: 'Aerox9Wireless',
  device: AEROX9_WIRELESS,
  match: matchSteelSeriesAerox9WirelessAdapter,
  sequence: AEROX9_WIRELESS_SEQUENCE,
  read: aerox9WirelessRead,
  decode: aerox9WirelessDecode,
  snapshot: aerox9WirelessSnapshot,
  sameSnapshot: aerox9WirelessSameSnapshot,
  project: singleAxisWirelessProjection({
    firmware: AEROX9_WIRELESS.firmware,
    nominalDpi: aerox9WirelessNominalDpi,
    nominalPolling: aerox9WirelessNominalPolling,
    cachedBattery: aerox9WirelessCachedBattery,
  }),
};

export function createSteelSeriesAerox9WirelessSession(
  device: HidDevice, options: MouseSessionOptions = {},
): Aerox9WirelessReadOnlySession {
  return new SteelSeriesWirelessReader(device, options, protocol);
}
