import type { HidApi, HidDevice } from './hid';

export type CatalogConnectTarget = {
  name: string;
  identifiers: Array<{ vendorId: number; productId: number }>;
};

/** A catalog name is a chooser hint, never a device identity or capability. */
export async function requestCatalogDevices(
  hid: Pick<HidApi, 'requestDevice'>,
  target: CatalogConnectTarget
): Promise<{ devices: HidDevice[]; identificationOnly: boolean }> {
  const filters = target.identifiers.map(({ vendorId, productId }) => ({ vendorId, productId }));
  // Keep requestDevice before the first await so the caller's click grants the
  // chooser its transient user activation. Never open the chooser from an effect.
  const devices = await hid.requestDevice({ filters });
  return { devices, identificationOnly: filters.length === 0 };
}
