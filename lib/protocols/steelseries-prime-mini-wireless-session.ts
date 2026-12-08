import type { HidDevice } from '../hid-browser';
import type { MouseSession, MouseSessionOptions } from './runtime';
import { SteelSeriesWirelessReader } from './steelseries-wireless-reader';
import { singleAxisWirelessProjection } from './steelseries-wireless-telemetry';
import { matchSteelSeriesPrimeMiniWirelessAdapter } from './steelseries-prime-mini-wireless-match';
import {
  PRIME_MINI_WIRELESS, PRIME_MINI_WIRELESS_SEQUENCE,
  primeMiniWirelessRead, primeMiniWirelessDecode, primeMiniWirelessSnapshot, primeMiniWirelessSameSnapshot,
  primeMiniWirelessNominalDpi, primeMiniWirelessNominalPolling, primeMiniWirelessCachedBattery,
  type PrimeMiniWirelessSnapshot,
} from './steelseries-prime-mini-wireless-codec';

export { matchSteelSeriesPrimeMiniWirelessAdapter };
export interface PrimeMiniWirelessReadOnlySession extends MouseSession {
  getRawSnapshot(): PrimeMiniWirelessSnapshot | null;
}

const protocol = {
  name: 'Prime Mini Wireless',
  closeLabel: 'PrimeMiniWireless',
  device: PRIME_MINI_WIRELESS,
  match: matchSteelSeriesPrimeMiniWirelessAdapter,
  sequence: PRIME_MINI_WIRELESS_SEQUENCE,
  read: primeMiniWirelessRead,
  decode: primeMiniWirelessDecode,
  snapshot: primeMiniWirelessSnapshot,
  sameSnapshot: primeMiniWirelessSameSnapshot,
  project: singleAxisWirelessProjection({
    firmware: PRIME_MINI_WIRELESS.firmware,
    nominalDpi: primeMiniWirelessNominalDpi,
    nominalPolling: primeMiniWirelessNominalPolling,
    cachedBattery: primeMiniWirelessCachedBattery,
  }),
};

export function createSteelSeriesPrimeMiniWirelessSession(
  device: HidDevice, options: MouseSessionOptions = {},
): PrimeMiniWirelessReadOnlySession {
  return new SteelSeriesWirelessReader(device, options, protocol);
}
