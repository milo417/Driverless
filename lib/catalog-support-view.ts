import type { CatalogFeature, CatalogGroup, CatalogOption, SupportStatus } from './catalog-view';

export type CatalogFeatureCoverage = 'available' | 'partial' | 'unavailable';
export type CatalogSupportCounts = {
  total: number;
  adjustable: number;
  readonly: number;
  unadapted: number;
  verified: number;
};

export function getCatalogOptionStatus(options: readonly CatalogOption[]): SupportStatus {
  if (options.some(option => option.status === 'experimental-controls')) return 'experimental-controls';
  if (options.some(option => option.status === 'supported')) return 'supported';
  if (options.some(option => option.status === 'experimental-readonly')) return 'experimental-readonly';
  return 'not-adapted';
}

export function getCatalogSupportCounts(groups: readonly CatalogGroup[]): CatalogSupportCounts {
  const counts: CatalogSupportCounts = { total: groups.length, adjustable: 0, readonly: 0, unadapted: 0, verified: 0 };
  for (const group of groups) {
    switch (getCatalogOptionStatus(group.options)) {
      case 'experimental-controls': counts.adjustable++; break;
      case 'supported': counts.verified++; break;
      case 'experimental-readonly': counts.readonly++; break;
      case 'not-adapted': counts.unadapted++; break;
    }
  }
  return counts;
}

export function getCatalogFeatureCoverage(options: readonly CatalogOption[], feature: CatalogFeature): CatalogFeatureCoverage {
  let anyAvailable = false;
  let allAvailable = options.length > 0;
  for (const option of options) {
    if (!option.matches.length) allAvailable = false;
    for (const match of option.matches) {
      if (match.features.includes(feature)) anyAvailable = true;
      else allAvailable = false;
    }
  }
  return allAvailable ? 'available' : anyAvailable ? 'partial' : 'unavailable';
}
