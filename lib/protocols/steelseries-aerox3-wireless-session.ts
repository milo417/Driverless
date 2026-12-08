import type { HidDevice } from '../hid-browser';
import type { MouseSession, MouseSessionOptions } from './runtime';
import { SteelSeriesWirelessReader } from './steelseries-wireless-reader';
import { singleAxisWirelessProjection } from './steelseries-wireless-telemetry';
import { matchSteelSeriesAerox3WirelessAdapter } from './steelseries-aerox3-wireless-match';
import {
  AEROX3_WIRELESS, AEROX3_WIRELESS_SEQUENCE,
  aerox3WirelessRead, aerox3WirelessDecode, aerox3WirelessSnapshot, aerox3WirelessSameSnapshot,
  aerox3WirelessNominalDpi, aerox3WirelessNominalPolling, aerox3WirelessCachedBattery,
  type Aerox3WirelessSnapshot,
} from './steelseries-aerox3-wireless-codec';

export { matchSteelSeriesAerox3WirelessAdapter };
export interface Aerox3WirelessReadOnlySession extends MouseSession {
  getRawSnapshot(): Aerox3WirelessSnapshot | null;
}

const protocol = {
  name: 'Aerox 3 Wireless',
  closeLabel: 'Aerox3Wireless',
  device: AEROX3_WIRELESS,
  match: matchSteelSeriesAerox3WirelessAdapter,
  sequence: AEROX3_WIRELESS_SEQUENCE,
  read: aerox3WirelessRead,
  decode: aerox3WirelessDecode,
  snapshot: aerox3WirelessSnapshot,
  sameSnapshot: aerox3WirelessSameSnapshot,
  project: singleAxisWirelessProjection({
    firmware: AEROX3_WIRELESS.firmware,
    nominalDpi: aerox3WirelessNominalDpi,
    nominalPolling: aerox3WirelessNominalPolling,
    cachedBattery: aerox3WirelessCachedBattery,
  }),
};

export function createSteelSeriesAerox3WirelessSession(
  device: HidDevice, options: MouseSessionOptions = {},
): Aerox3WirelessReadOnlySession {
  return new SteelSeriesWirelessReader(device, options, protocol);
}
