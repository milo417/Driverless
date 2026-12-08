import type { HidDevice } from '../hid-browser';
import type { MouseSession, MouseSessionOptions } from './runtime';
import { SteelSeriesWirelessReader } from './steelseries-wireless-reader';
import { projectWirelessReadings } from './steelseries-wireless-telemetry';
import { matchSteelSeriesAerox3WirelessGen2Adapter } from './steelseries-aerox3-wireless-gen2-match';
import {
  AEROX3_WIRELESS_GEN2, AEROX3_WIRELESS_GEN2_SEQUENCE,
  aerox3WirelessGen2Read, aerox3WirelessGen2Decode, aerox3WirelessGen2Snapshot, aerox3WirelessGen2SameSnapshot,
  aerox3WirelessGen2NominalDpi, aerox3WirelessGen2NominalWiredPolling, aerox3WirelessGen2CachedBattery,
  type Aerox3WirelessGen2Snapshot,
} from './steelseries-aerox3-wireless-gen2-codec';

export { matchSteelSeriesAerox3WirelessGen2Adapter };
export interface Aerox3WirelessGen2ReadOnlySession extends MouseSession {
  getRawSnapshot(): Aerox3WirelessGen2Snapshot | null;
}

const protocol = {
  name: 'Aerox 3 Wireless Gen2',
  closeLabel: 'Aerox3WirelessGen2',
  device: AEROX3_WIRELESS_GEN2,
  match: matchSteelSeriesAerox3WirelessGen2Adapter,
  sequence: AEROX3_WIRELESS_GEN2_SEQUENCE,
  read: aerox3WirelessGen2Read,
  decode: aerox3WirelessGen2Decode,
  snapshot: aerox3WirelessGen2Snapshot,
  sameSnapshot: aerox3WirelessGen2SameSnapshot,
  project: (raw: Aerox3WirelessGen2Snapshot) => projectWirelessReadings({
    firmware: AEROX3_WIRELESS_GEN2.firmware,
    countRaw: raw.countRaw,
    activeRaw: raw.activeRaw,
    stages: raw.stageRaw.map(row => ({ x: aerox3WirelessGen2NominalDpi(row.x), y: aerox3WirelessGen2NominalDpi(row.y) })),
    polling: aerox3WirelessGen2NominalWiredPolling(raw.wiredPollingRaw),
    battery: aerox3WirelessGen2CachedBattery(raw.batteryStatusRaw, raw.batteryValueRaw),
  }, 'gen2'),
};

export function createSteelSeriesAerox3WirelessGen2Session(
  device: HidDevice, options: MouseSessionOptions = {},
): Aerox3WirelessGen2ReadOnlySession {
  return new SteelSeriesWirelessReader(device, options, protocol);
}
