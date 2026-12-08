import type { HidDevice } from '../hid-browser';
import type { RuntimeAdapterMatch } from './runtime';

export interface MouseDriverDefinition {
  readonly id: string;
  readonly adapterIds: readonly string[];
  readonly match: (device: HidDevice) => RuntimeAdapterMatch | null;
  /** Only interfaces from one browser chooser result can be grouped. */
  readonly groupSelection?: (devices: readonly HidDevice[]) => HidDevice | null;
}

export function createDriverResolver<T extends MouseDriverDefinition>(drivers: readonly T[]) {
  function prepareMouseChooserSelection(devices: readonly HidDevice[]): HidDevice[] {
    for (const driver of drivers) {
      const grouped = driver.groupSelection?.(devices);
      if (grouped) return [grouped, ...devices];
    }
    return [...devices];
  }

  function resolveMouseDriver(device: HidDevice) {
    if (!device || ![device.vendorId, device.productId].every(id => Number.isInteger(id) && id >= 0 && id <= 0xffff)) return null;
    for (const driver of drivers) {
      const match = driver.match(device);
      if (match) return { driver, match };
    }
    return null;
  }

  function matchRuntimeAdapter(device: HidDevice) {
    return resolveMouseDriver(device)?.match ?? null;
  }

  return { resolveMouseDriver, matchRuntimeAdapter, prepareMouseChooserSelection };
}
