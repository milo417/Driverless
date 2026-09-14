import type { HidApi, HidDevice } from './hid';

export type CatalogConnectTarget = {
  name: string;
  identifiers: Array<{ vendorId: number; productId: number }>;
};

export class CatalogDeviceMismatchError extends Error {
  constructor() {
    super('The selected device does not match the catalog USB identifiers.');
    this.name = 'CatalogDeviceMismatchError';
  }
}

/** A catalog name is a chooser hint, never a device identity or capability. */
export async function requestCatalogDevices(hid: Pick<HidApi, 'requestDevice'>, target: CatalogConnectTarget): Promise<{ devices: HidDevice[]; identificationOnly: boolean }> {
  const filters: CatalogConnectTarget['identifiers'] = [];
  for (const { vendorId, productId } of target.identifiers) {
    if (![vendorId, productId].every(value => Number.isInteger(value) && value >= 0 && value <= 0xffff)) {
      throw new Error('Invalid catalog USB identifier.');
    }
    if (!filters.some(filter => filter.vendorId === vendorId && filter.productId === productId)) filters.push({ vendorId, productId });
  }
  // Keep requestDevice before the first await so the caller's click grants the
  // chooser its transient user activation. Never open the chooser from an effect.
  const selected = await hid.requestDevice({ filters });
  const devices = filters.length ? selected.filter(device => filters.some(filter => filter.vendorId === device.vendorId && filter.productId === device.productId)) : selected;
  if (selected.length && !devices.length) throw new CatalogDeviceMismatchError();
  return { devices, identificationOnly: filters.length === 0 };
}
