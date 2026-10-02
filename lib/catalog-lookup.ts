import { api } from './hid';
import { getCatalogOptionStatus } from './catalog-support-view';
import { hex } from '../shared/device-schema.mjs';
import {
  EMPTY_CATALOG_FILTERS,
  buildCatalogView,
  filterCatalogGroups,
  groupCatalogEntries,
  loadCompleteCatalog,
  type CompatibilityData,
  type CompatibilityRecord,
  type SupportStatus
} from './catalog-view';

let publicCatalog: Promise<CompatibilityData> | null = null;

/**
 * The whole public device catalog, loaded once per page for both the Device
 * support tab and the device result card. The requests carry nothing about a
 * connected device; matching happens in this browser. A failed load is
 * retried next time.
 */
export function loadPublicCatalog(): Promise<CompatibilityData> {
  publicCatalog ??= loadCompleteCatalog(params => api<CompatibilityData>(`/compatibility?${params}`)).catch(
    error => {
      publicCatalog = null;
      throw error;
    }
  );
  return publicCatalog;
}

export type CatalogListing = { name: string; status: SupportStatus };

/**
 * Products the catalog lists under this USB ID, with their support status.
 * Driverless's own driver candidates are included, so with no records at all
 * this still says whether a driver knows the USB ID.
 */
export function catalogListingsFor(
  records: readonly CompatibilityRecord[],
  vendorId: number,
  productId: number
): CatalogListing[] {
  const query = `${hex(vendorId)}:${hex(productId)}`;
  const groups = filterCatalogGroups(groupCatalogEntries(buildCatalogView(records)), {
    ...EMPTY_CATALOG_FILTERS,
    query
  });
  return groups.map(group => ({
    name: group.name.toLowerCase().startsWith(group.brand.toLowerCase())
      ? group.name
      : `${group.brand} ${group.name}`,
    status: getCatalogOptionStatus(group.options)
  }));
}
