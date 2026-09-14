import type { CatalogFeature, CatalogGroup, CatalogOption, SupportStatus } from './catalog-view';

export type CatalogFeatureCoverage = 'adjustable' | 'read-only' | 'conditional' | 'none';
export type CatalogSupportCounts = {
  total: number;
  adjustable: number;
  readonly: number;
  unadapted: number;
  supported: number;
  experimental: number;
};

export function getCatalogOptionStatus(options: readonly CatalogOption[]): SupportStatus {
  const available = options.filter(option => option.status !== 'not-adapted');
  if (!available.length) return 'not-adapted';
  // A row with mixed connection scopes is experimental: no uncertain cell is
  // presented as an unconditional supported feature.
  if (available.length !== options.length || available.some(option => option.status === 'experimental-support')) return 'experimental-support';
  const featureNames = new Set(options.flatMap(option => option.matches.flatMap(match => [...match.features, ...(match.conditionalFeatures ?? [])])));
  if ([...featureNames].some(feature => getCatalogFeatureCoverage(options, feature) === 'conditional')) return 'experimental-support';
  return available.some(option => option.status === 'supported') ? 'supported' : 'read-only';
}

export function getCatalogSupportCounts(groups: readonly CatalogGroup[]): CatalogSupportCounts {
  const counts: CatalogSupportCounts = { total: groups.length, adjustable: 0, readonly: 0, unadapted: 0, supported: 0, experimental: 0 };
  for (const group of groups) {
    switch (getCatalogOptionStatus(group.options)) {
      case 'supported': counts.adjustable++; break;
      case 'experimental-support': counts.experimental++; break;
      case 'read-only': counts.readonly++; break;
      case 'not-adapted': counts.unadapted++; break;
    }
  }
  counts.supported = counts.adjustable + counts.experimental + counts.readonly;
  return counts;
}

export function getCatalogFeatureCoverage(options: readonly CatalogOption[], feature: CatalogFeature): CatalogFeatureCoverage {
  const states: CatalogFeatureCoverage[] = [];
  for (const option of options) {
    if (!option.matches.length) states.push('none');
    for (const match of option.matches) {
      if (match.conditionalFeatures?.includes(feature)) states.push('conditional');
      else if (!match.features.includes(feature)) states.push('none');
      else states.push(match.readOnlyFeatures?.includes(feature) ? 'read-only' : 'adjustable');
    }
  }
  if (!states.length || states.every(state => state === 'none')) return 'none';
  if (states.every(state => state === 'adjustable')) return 'adjustable';
  if (states.every(state => state === 'read-only')) return 'read-only';
  return 'conditional';
}
