import { hex } from '../shared/device-schema.mjs';
import { getCatalogOptionStatus } from './catalog-support-view';
import {
  ADAPTER_CANDIDATES,
  catalogSupport,
  USB_IDENTITY_KINDS,
  type AdapterCandidate,
  type AdapterFeature
} from './protocols/adapter-metadata';

export interface CompatibilityRecord {
  id: string;
  sourceId?: string;
  brand: string;
  model: string;
  protocol: string;
  identifiers: Array<{ vendorId: number; productId: number; vendorIdHex?: string; productIdHex?: string }>;
  identityKind: string;
  sourceUrl: string;
  identifierRelationship?: string;
  ambiguousIdentity?: boolean;
  declaredConnection?: string;
  note?: string;
  upstreamStatus: string;
  upstreamVerified: boolean | null;
  mouseLabStatus: string;
  capabilities?: Record<string, unknown>;
}
export interface CompatibilityData {
  devices: CompatibilityRecord[];
  catalogRevision: string;
  stats: { devices: number; sources: number; upstreamVerified: number };
  pagination: { offset: number; limit: number; total: number; hasMore: boolean };
}
export type SupportStatus = 'supported' | 'experimental-support' | 'read-only' | 'not-adapted';
export type CatalogFeature = AdapterFeature;
export type CatalogConnection = 'wired' | 'receiver' | 'wireless' | 'bluetooth' | 'unknown';
export type CatalogFilters = {
  query: string;
  brand: string;
  status: SupportStatus | 'all' | 'available';
  connection: CatalogConnection | 'all';
  feature: CatalogFeature | 'all';
  source: 'all' | 'verified' | 'unverified' | 'unmarked' | 'local';
};
export const EMPTY_CATALOG_FILTERS: CatalogFilters = {
  query: '',
  brand: 'all',
  status: 'all',
  connection: 'all',
  feature: 'all',
  source: 'all'
};
export const recordKey = (record: CompatibilityRecord) =>
  JSON.stringify([record.sourceId || 'catalog', record.id]);
const usbKey = (id: { vendorId: number; productId: number }) => `${id.vendorId}:${id.productId}`;
const brandKey = (brand: string) => brand.trim().toLowerCase();
const localBrands = new Map(
  ADAPTER_CANDIDATES.map(adapter => {
    const name = adapter.model.split(' ')[0];
    return [brandKey(name), name];
  })
);
export function adapterFeatures(adapter: AdapterCandidate): readonly CatalogFeature[] {
  return [...new Set([...adapter.features, ...(adapter.conditionalFeatures ?? [])])];
}
function supportStatus(matches: readonly AdapterCandidate[]): SupportStatus {
  // Support describes implemented controls, independently of hardware validation.
  // Source-only records still need a matching runtime adapter.
  if (!matches.length) return 'not-adapted';
  const writable = matches.filter(adapter => adapter.writeMode !== 'read-only');
  if (!writable.length) return 'read-only';
  return matches.some(adapter => adapter.knownIssues?.length) ? 'experimental-support' : 'supported';
}
function declaredConnection(record: CompatibilityRecord): CatalogConnection {
  if (record.declaredConnection === 'wired' || record.declaredConnection === 'receiver')
    return record.declaredConnection;
  if (record.declaredConnection === 'bluetooth') return 'bluetooth';
  if (record.declaredConnection === 'wireless' || record.declaredConnection === 'wireless-high-rate')
    return 'wireless';
  return 'unknown';
}
export type CatalogEntry = {
  record: CompatibilityRecord;
  brand: string;
  brandKey: string;
  status: SupportStatus;
  identifiers: CompatibilityRecord['identifiers'];
  support: ReturnType<typeof catalogSupport>;
};
export type CatalogOption = {
  key: string;
  connection: CatalogConnection;
  identifier: { vendorId: number; productId: number } | null;
  entries: CatalogEntry[];
  matches: AdapterCandidate[];
  status: SupportStatus;
};
export type CatalogGroup = {
  key: string;
  name: string;
  brand: string;
  brandKey: string;
  entries: CatalogEntry[];
  options: CatalogOption[];
};
function entry(record: CompatibilityRecord): CatalogEntry {
  const support = catalogSupport(record),
    key = brandKey(record.brand);
  return {
    record,
    brand: localBrands.get(key) || record.brand.trim(),
    brandKey: key,
    status: supportStatus(support.matches),
    identifiers: record.identifiers,
    support
  };
}
export function buildCatalogView(
  records: readonly CompatibilityRecord[],
  includeMissingAdapters = true
): CatalogEntry[] {
  // Preserve all source records, including records sharing an identifier.
  const entries = records.map(entry);
  if (includeMissingAdapters) {
    const covered = new Set(entries.flatMap(item => item.support.matches.map(usbKey)));
    for (const adapter of ADAPTER_CANDIDATES) {
      if (covered.has(usbKey(adapter))) continue;
      for (const model of adapter.catalogModels ?? [adapter.model])
        entries.push(
          entry({
            id: adapter.catalogModels ? `${usbKey(adapter)}:${model}` : usbKey(adapter),
            sourceId: 'driverless-adapters',
            brand: adapter.model.split(' ')[0],
            model,
            protocol: adapter.adapterId,
            identifiers: [{ vendorId: adapter.vendorId, productId: adapter.productId }],
            identityKind: 'usb-product',
            declaredConnection: adapter.connection,
            sourceUrl: '/docs/compatibility',
            upstreamStatus: 'not-applicable',
            upstreamVerified: null,
            mouseLabStatus: 'experimental'
          })
        );
    }
  }
  return entries.sort(
    (a, b) =>
      a.brandKey.localeCompare(b.brandKey, 'en') ||
      a.record.model.localeCompare(b.record.model, 'en') ||
      recordKey(a.record).localeCompare(recordKey(b.record), 'en')
  );
}

const connectionOrder: Record<CatalogConnection, number> = {
  wired: 0,
  receiver: 1,
  wireless: 2,
  bluetooth: 3,
  unknown: 4
};
const normalizedLabel = (value: string) => value.trim().replace(/\s+/g, ' ').normalize('NFKC').toLowerCase();
function displayName(brand: string, model: string) {
  const atk = model.match(/^ATK\s*\/\s*VXE\s+ATK\s+(.+)$/i);
  if (atk) return atk[1].trim();
  const prefix = `${brand.trim()} `;
  const remainder = model.slice(prefix.length).trim();
  return model.toLowerCase().startsWith(prefix.toLowerCase()) && !remainder.startsWith('/')
    ? remainder
    : model.trim();
}
function hasUsbIdentity(item: CatalogEntry, vendorId: number, productId: number) {
  return (
    USB_IDENTITY_KINDS.has(item.record.identityKind) &&
    item.record.identifiers.some(
      identifier => identifier.vendorId === vendorId && identifier.productId === productId
    )
  );
}
function productIdentity(item: CatalogEntry) {
  const brand = item.brand.trim(),
    brandId = item.brandKey,
    model = normalizedLabel(item.record.model);
  let name = displayName(brand, item.record.model),
    canonical = normalizedLabel(name);
  if (
    brandId === 'ninjutso' &&
    ['sora v2', 'ninjutso sora v2', 'ninjutso sora v2 receiver'].includes(model)
  ) {
    canonical = 'sora v2';
    name = 'Sora V2';
  } else if (
    brandId === 'keychron' &&
    (['m6', 'm6 receiver', 'keychron m6', 'keychron m6 / link-km receiver candidate'].includes(model) ||
      (model === 'keychron link-km type c' && hasUsbIdentity(item, 0x3434, 0xd029)))
  ) {
    canonical = 'm6';
    name = 'M6';
  } else if (
    brandId === 'keychron' &&
    (['nape pro', 'keychron nape pro', 'keychron nape pro receiver candidate'].includes(model) ||
      (model === 'keychron link-km' && hasUsbIdentity(item, 0x3434, 0xd026)))
  ) {
    canonical = 'nape pro';
    name = 'Nape Pro';
  }
  return { key: JSON.stringify([brandId, canonical]), name, brand, brandKey: brandId };
}
function optionConnection(
  item: CatalogEntry,
  identifier: { vendorId: number; productId: number } | null
): CatalogConnection {
  if (identifier) {
    const match = item.support.matches.find(
      adapter => adapter.vendorId === identifier.vendorId && adapter.productId === identifier.productId
    );
    if (match) return match.connection;
  }
  return declaredConnection(item.record);
}
function optionIdentity(
  item: CatalogEntry,
  identifier: { vendorId: number; productId: number } | null,
  connection: CatalogConnection
) {
  const originalIds = identifier ? usbKey(identifier) : item.record.identifiers.map(usbKey).sort().join(',');
  const identity = USB_IDENTITY_KINDS.has(item.record.identityKind)
    ? 'usb-endpoint'
    : item.record.identityKind;
  return JSON.stringify([
    identity,
    connection,
    identity === 'usb-endpoint' ? originalIds : `non-usb:${originalIds}`
  ]);
}
export function groupCatalogEntries(entries: readonly CatalogEntry[]): CatalogGroup[] {
  const groups = new Map<string, CatalogGroup>();
  for (const item of entries) {
    const identity = productIdentity(item);
    const group = groups.get(identity.key) || { ...identity, entries: [], options: [] };
    group.entries.push(item);
    groups.set(identity.key, group);
  }
  for (const group of groups.values()) {
    const options = new Map<string, CatalogOption>();
    for (const item of group.entries) {
      const identifiers =
        USB_IDENTITY_KINDS.has(item.record.identityKind) && item.identifiers.length
          ? item.identifiers
          : [null];
      for (const identifier of identifiers) {
        const connection = optionConnection(item, identifier),
          localKey = optionIdentity(item, identifier, connection);
        const key = `${group.key}:${localKey}`;
        const option = options.get(localKey) || {
          key,
          connection,
          identifier: identifier ? { vendorId: identifier.vendorId, productId: identifier.productId } : null,
          entries: [],
          matches: [],
          status: 'not-adapted' as SupportStatus
        };
        option.entries.push(item);
        const exact = identifier
          ? item.support.matches.filter(
              adapter =>
                adapter.vendorId === identifier.vendorId &&
                adapter.productId === identifier.productId &&
                adapter.connection === connection
            )
          : [];
        for (const match of exact)
          if (
            !option.matches.some(
              existing =>
                existing.vendorId === match.vendorId &&
                existing.productId === match.productId &&
                existing.adapterId === match.adapterId &&
                existing.connection === match.connection
            )
          )
            option.matches.push(match);
        option.status = supportStatus(option.matches);
        options.set(localKey, option);
      }
    }
    group.entries.sort((a, b) => recordKey(a.record).localeCompare(recordKey(b.record), 'en'));
    group.options = [...options.values()]
      .map(option => ({
        ...option,
        entries: option.entries.sort((a, b) => recordKey(a.record).localeCompare(recordKey(b.record), 'en')),
        matches: option.matches.sort(
          (a, b) =>
            a.vendorId - b.vendorId ||
            a.productId - b.productId ||
            a.adapterId.localeCompare(b.adapterId, 'en')
        )
      }))
      .sort(
        (a, b) =>
          connectionOrder[a.connection] - connectionOrder[b.connection] ||
          (a.identifier?.vendorId ?? -1) - (b.identifier?.vendorId ?? -1) ||
          (a.identifier?.productId ?? -1) - (b.identifier?.productId ?? -1) ||
          a.key.localeCompare(b.key, 'en')
      );
  }
  return [...groups.values()].sort(
    (a, b) =>
      a.brandKey.localeCompare(b.brandKey, 'en') ||
      a.name.localeCompare(b.name, 'en') ||
      a.key.localeCompare(b.key, 'en')
  );
}
/** The vendor and product hex digits of a `VID:PID` query, or null for any other query. */
export const usbQuery = (query: string) =>
  query.trim().match(/^(?:0x)?([0-9a-f]{4})\s*[:/]\s*(?:0x)?([0-9a-f]{4})$/i);
function filterGroupOptions(options: readonly CatalogOption[], filters: CatalogFilters): CatalogOption[] {
  return options.flatMap(option => {
    if (filters.connection !== 'all' && option.connection !== filters.connection) return [];
    let matches = option.matches;
    if (filters.feature !== 'all') {
      matches = matches.filter(adapter =>
        adapterFeatures(adapter).includes(filters.feature as CatalogFeature)
      );
      if (!matches.length) return [];
    }
    if (filters.status === 'not-adapted')
      return option.status === 'not-adapted' && filters.feature === 'all'
        ? [{ ...option, matches: [], status: 'not-adapted' as SupportStatus }]
        : [];
    const status = supportStatus(matches);
    if (filters.status === 'available' && !matches.length) return [];
    if (filters.status !== 'all' && filters.status !== 'available' && status !== filters.status) return [];
    return [{ ...option, matches, status }];
  });
}
export function filterCatalogGroups(
  groups: readonly CatalogGroup[],
  filters: CatalogFilters
): CatalogGroup[] {
  const query = filters.query.trim(),
    exactUsb = usbQuery(query);
  const evidenceFilters = { ...EMPTY_CATALOG_FILTERS, brand: filters.brand, source: filters.source };
  return groups.flatMap(group => {
    const evidenceEntries = filterCatalog(group.entries, evidenceFilters);
    if (!evidenceEntries.length) return [];
    let selected = evidenceEntries;
    if (query) {
      const queryEntries = filterCatalog(evidenceEntries, { ...EMPTY_CATALOG_FILTERS, query });
      const canonicalMatch =
        !exactUsb && normalizedLabel(`${group.brand} ${group.name}`).includes(normalizedLabel(query));
      if (!queryEntries.length && !canonicalMatch) return [];
      if (exactUsb) selected = queryEntries;
    }
    const scoped = groupCatalogEntries(selected).find(candidate => candidate.key === group.key);
    if (!scoped) return [];
    const options = filterGroupOptions(scoped.options, { ...filters, status: 'all' });
    if (!options.length) return [];
    const status = getCatalogOptionStatus(options);
    if (filters.status === 'available' && status === 'not-adapted') return [];
    if (filters.status !== 'all' && filters.status !== 'available' && filters.status !== status) return [];
    return [{ ...scoped, options }];
  });
}
export function filterCatalog(entries: readonly CatalogEntry[], filters: CatalogFilters): CatalogEntry[] {
  const query = filters.query.trim().toLowerCase();
  const usb = usbQuery(query);
  const usbMatches = (id: { vendorId: number; productId: number }) =>
    !!usb && id.vendorId === parseInt(usb[1], 16) && id.productId === parseInt(usb[2], 16);
  return entries.flatMap(item => {
    const { record } = item;
    if (filters.brand !== 'all' && item.brandKey !== brandKey(filters.brand)) return [];
    const local = record.sourceId === 'driverless-adapters';
    if (filters.source === 'local' && !local) return [];
    if (filters.source === 'verified' && (local || record.upstreamVerified !== true)) return [];
    if (filters.source === 'unverified' && (local || record.upstreamVerified !== false)) return [];
    if (filters.source === 'unmarked' && (local || record.upstreamVerified !== null)) return [];
    if (
      usb
        ? !record.identifiers.some(usbMatches)
        : query &&
          !`${record.brand} ${record.model} ${record.protocol} ${record.identifiers.map(id => `${hex(id.vendorId)}:${hex(id.productId)}`).join(' ')}`
            .toLowerCase()
            .includes(query)
    )
      return [];
    const identifiers = usb ? record.identifiers.filter(usbMatches) : record.identifiers;
    const scope = catalogSupport({ ...record, identifiers });
    let matches = scope.matches;
    // USB, connection, feature and operation filters must describe the same
    // candidate; combining capabilities from different USB IDs is misleading.
    if (filters.connection !== 'all') {
      if (matches.length) matches = matches.filter(adapter => adapter.connection === filters.connection);
      else if (declaredConnection(record) !== filters.connection) return [];
      if (scope.matches.length && !matches.length) return [];
    }
    if (filters.feature !== 'all') {
      matches = matches.filter(adapter =>
        adapterFeatures(adapter).includes(filters.feature as CatalogFeature)
      );
      if (!matches.length) return [];
    }
    const status = supportStatus(matches);
    if (filters.status === 'available' && !matches.length) return [];
    if (filters.status !== 'all' && filters.status !== 'available' && status !== filters.status) return [];
    return [
      {
        ...item,
        identifiers,
        status,
        support: {
          matches,
          partial: matches.length > 0 && matches.length < new Set(identifiers.map(usbKey)).size
        }
      }
    ];
  });
}
export function isCompleteCatalog(data: CompatibilityData | null): data is CompatibilityData {
  return (
    !!data &&
    data.pagination.offset === 0 &&
    !data.pagination.hasMore &&
    data.devices.length === data.pagination.total &&
    data.pagination.total === data.stats.devices
  );
}
/**
 * Every page of the unfiltered catalog. Pages after the first ask for the first
 * page's revision, which the API refuses (409) once an import changed it.
 */
export async function loadCompleteCatalog(
  fetchPage: (params: URLSearchParams) => Promise<CompatibilityData>
): Promise<CompatibilityData> {
  const first = await fetchPage(new URLSearchParams({ limit: '200', offset: '0' }));
  const total = first.pagination.total;
  if (
    !Number.isSafeInteger(total) ||
    total < 0 ||
    total > 10000 ||
    first.pagination.offset !== 0 ||
    first.pagination.limit < 1
  )
    throw new Error('Invalid catalog pagination');
  const devices = [...first.devices];
  let page = first;
  while (page.pagination.hasMore) {
    if (!page.devices.length || devices.length >= total) throw new Error('Incomplete catalog page');
    page = await fetchPage(
      new URLSearchParams({
        limit: '200',
        offset: String(devices.length),
        catalogRevision: first.catalogRevision
      })
    );
    if (page.pagination.offset !== devices.length || page.catalogRevision !== first.catalogRevision)
      throw new Error('Catalog changed while loading');
    devices.push(...page.devices);
  }
  if (
    devices.length !== total ||
    new Set(devices.map(recordKey)).size !== total ||
    total !== first.stats.devices
  )
    throw new Error('Incomplete catalog snapshot');
  return { ...first, devices, pagination: { offset: 0, limit: devices.length, total, hasMore: false } };
}
