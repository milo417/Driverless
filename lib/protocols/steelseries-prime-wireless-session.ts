import type { HidDevice } from '../hid-browser';
import type { MouseSession, MouseSessionOptions } from './runtime';
import { SteelSeriesWirelessReader } from './steelseries-wireless-reader';
import { singleAxisWirelessProjection } from './steelseries-wireless-telemetry';
import { matchSteelSeriesPrimeWirelessAdapter } from './steelseries-prime-wireless-match';
import {
  PRIME_WIRELESS, PRIME_WIRELESS_SEQUENCE,
  primeWirelessRead, primeWirelessDecode, primeWirelessSnapshot, primeWirelessSameSnapshot,
  primeWirelessNominalDpi, primeWirelessNominalPolling, primeWirelessCachedBattery,
  type PrimeWirelessSnapshot,
} from './steelseries-prime-wireless-codec';

export { matchSteelSeriesPrimeWirelessAdapter };
export interface PrimeWirelessReadOnlySession extends MouseSession {
  getRawSnapshot(): PrimeWirelessSnapshot | null;
}

const protocol = {
  name: 'Prime Wireless',
  closeLabel: 'PrimeWireless',
  device: PRIME_WIRELESS,
  match: matchSteelSeriesPrimeWirelessAdapter,
  sequence: PRIME_WIRELESS_SEQUENCE,
  read: primeWirelessRead,
  decode: primeWirelessDecode,
  snapshot: primeWirelessSnapshot,
  sameSnapshot: primeWirelessSameSnapshot,
  project: singleAxisWirelessProjection({
    firmware: PRIME_WIRELESS.firmware,
    nominalDpi: primeWirelessNominalDpi,
    nominalPolling: primeWirelessNominalPolling,
    cachedBattery: primeWirelessCachedBattery,
  }),
};

export function createSteelSeriesPrimeWirelessSession(
  device: HidDevice, options: MouseSessionOptions = {},
): PrimeWirelessReadOnlySession {
  return new SteelSeriesWirelessReader(device, options, protocol);
}
