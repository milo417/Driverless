import type { HidDevice } from '../hid-browser';
import type { MouseSession, MouseSessionOptions } from './runtime';
import { SteelSeriesWirelessReader } from './steelseries-wireless-reader';
import { singleAxisWirelessProjection } from './steelseries-wireless-telemetry';
import { matchSteelSeriesAerox9WirelessWeAdapter } from './steelseries-aerox9-wireless-we-match';
import {
  AEROX9_WIRELESS_WE, AEROX9_WIRELESS_WE_SEQUENCE,
  aerox9WirelessWeRead, aerox9WirelessWeDecode, aerox9WirelessWeSnapshot, aerox9WirelessWeSameSnapshot,
  aerox9WirelessWeNominalDpi, aerox9WirelessWeNominalPolling, aerox9WirelessWeCachedBattery,
  type Aerox9WirelessWeSnapshot,
} from './steelseries-aerox9-wireless-we-codec';

export { matchSteelSeriesAerox9WirelessWeAdapter };
export interface Aerox9WirelessWeReadOnlySession extends MouseSession {
  getRawSnapshot(): Aerox9WirelessWeSnapshot | null;
}

const protocol = {
  name: 'Aerox 9 Wireless WE',
  closeLabel: 'Aerox9WirelessWe',
  device: AEROX9_WIRELESS_WE,
  match: matchSteelSeriesAerox9WirelessWeAdapter,
  sequence: AEROX9_WIRELESS_WE_SEQUENCE,
  read: aerox9WirelessWeRead,
  decode: aerox9WirelessWeDecode,
  snapshot: aerox9WirelessWeSnapshot,
  sameSnapshot: aerox9WirelessWeSameSnapshot,
  project: singleAxisWirelessProjection({
    firmware: AEROX9_WIRELESS_WE.firmware,
    nominalDpi: aerox9WirelessWeNominalDpi,
    nominalPolling: aerox9WirelessWeNominalPolling,
    cachedBattery: aerox9WirelessWeCachedBattery,
  }),
};

export function createSteelSeriesAerox9WirelessWeSession(
  device: HidDevice, options: MouseSessionOptions = {},
): Aerox9WirelessWeReadOnlySession {
  return new SteelSeriesWirelessReader(device, options, protocol);
}
