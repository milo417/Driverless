import type { HidDevice } from '../hid-browser';
import type { MouseSession, MouseSessionOptions } from './runtime';
import { SteelSeriesWirelessReader } from './steelseries-wireless-reader';
import { singleAxisWirelessProjection } from './steelseries-wireless-telemetry';
import { matchSteelSeriesAerox3WirelessDleAdapter } from './steelseries-aerox3-wireless-dle-match';
import {
  AEROX3_WIRELESS_DLE, AEROX3_WIRELESS_DLE_SEQUENCE,
  aerox3WirelessDleRead, aerox3WirelessDleDecode, aerox3WirelessDleSnapshot, aerox3WirelessDleSameSnapshot,
  aerox3WirelessDleNominalDpi, aerox3WirelessDleNominalPolling, aerox3WirelessDleCachedBattery,
  type Aerox3WirelessDleSnapshot,
} from './steelseries-aerox3-wireless-dle-codec';

export { matchSteelSeriesAerox3WirelessDleAdapter };
export interface Aerox3WirelessDleReadOnlySession extends MouseSession {
  getRawSnapshot(): Aerox3WirelessDleSnapshot | null;
}

const protocol = {
  name: 'Aerox 3 Wireless DLE',
  closeLabel: 'Aerox3WirelessDle',
  device: AEROX3_WIRELESS_DLE,
  match: matchSteelSeriesAerox3WirelessDleAdapter,
  sequence: AEROX3_WIRELESS_DLE_SEQUENCE,
  read: aerox3WirelessDleRead,
  decode: aerox3WirelessDleDecode,
  snapshot: aerox3WirelessDleSnapshot,
  sameSnapshot: aerox3WirelessDleSameSnapshot,
  project: singleAxisWirelessProjection({
    firmware: AEROX3_WIRELESS_DLE.firmware,
    nominalDpi: aerox3WirelessDleNominalDpi,
    nominalPolling: aerox3WirelessDleNominalPolling,
    cachedBattery: aerox3WirelessDleCachedBattery,
  }),
};

export function createSteelSeriesAerox3WirelessDleSession(
  device: HidDevice, options: MouseSessionOptions = {},
): Aerox3WirelessDleReadOnlySession {
  return new SteelSeriesWirelessReader(device, options, protocol);
}
