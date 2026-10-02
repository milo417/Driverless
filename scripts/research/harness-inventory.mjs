import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const HARNESS_INVENTORY_INPUT_PATHS = Object.freeze({
  catalogs: ['data/upstream/openmouse-catalog.json', 'data/upstream/vendor-catalog.json'],
  live: 'research/openmouse-live-observation.json',
  supported: 'research/sources/openmouse-supported.json',
  discovery: '.mouselab-local/pipelines/eloshapes-20260907/discovery/catalog.json'
});
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const copy = value => structuredClone(value);
const unique = values => [...new Set(values)];
const usbKey = value => `${value.vendorId}:${value.productId}`;
const recordKey = record => JSON.stringify([record.sourceId || 'catalog', record.id]);
const label = (value, name) => {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Inventory ${name} is missing.`);
  return value;
};
function uint16(value, name) {
  if (!Number.isInteger(value) || value < 0 || value > 65535)
    throw new Error(`Inventory ${name} is not a uint16.`);
  return value;
}
function requiredRows(document, field, name) {
  if (!document || document.schemaVersion !== 1 || !Array.isArray(document[field]))
    throw new Error(`Inventory requires the ${name} snapshot (${field}).`);
  return document[field];
}
function classify(record, sourceKind) {
  if (/keyboard/i.test(record.identityKind ?? '') || record.capabilities?.deviceType === 'keyboard')
    return 'non-mouse';
  if (sourceKind === 'live-observation' || sourceKind === 'static-list') return 'unknown';
  return [
    'usb-product',
    'receiver-or-accessory',
    'vendor-declared-transport',
    'protocol-identity',
    'discovery-model'
  ].includes(record.identityKind)
    ? 'mouse-candidate'
    : 'unknown';
}
function sourceDetails(record, document, relative, rowIndex) {
  return {
    path: relative,
    rowIndex,
    url: record.sourceUrl ?? document.sourceUrl ?? null,
    commit: document.commit ?? null,
    revision: document.revision ?? document.observedAt ?? document.fetchedAt ?? null,
    locator:
      record.source?.locator ??
      (record.line
        ? `line:${record.line}`
        : record.source?.line
          ? `${record.source.path ?? ''}:${record.source.line}`
          : null)
  };
}
function rowFields(record, sourceKind) {
  return {
    brand: label(record.brand, 'brand'),
    model: label(record.model, 'model'),
    identityKind: record.identityKind ?? 'label-only',
    classification: classify(record, sourceKind),
    protocolClues: record.protocol && record.protocol !== 'not-declared' ? [record.protocol] : [],
    protocolIdentity: copy(
      record.protocolIdentity ??
        record.capabilities?.protocolIdentity ??
        record.capabilities?.cidMid ??
        record.capabilities?.deviceId ??
        null
    ),
    declaredConnection: record.declaredConnection ?? record.capabilities?.declaredConnection ?? null,
    upstreamStatus: record.upstreamStatus ?? null,
    upstreamVerified: record.upstreamVerified ?? null,
    evidence: copy(record.evidence ?? []),
    hardwareVerified: false,
    runtimeEnabledByInventory: false
  };
}
function validateDiscovery(document) {
  const rows = requiredRows(document, 'records', 'fixed EloShapes discovery');
  const coverage = document.coverage;
  if (
    !coverage?.complete ||
    document.recordCount !== rows.length ||
    ['expectedCount', 'receivedCount', 'uniqueIds', 'uniqueSlugs'].some(key => coverage[key] !== rows.length)
  )
    throw new Error('Inventory EloShapes discovery coverage is incomplete or inconsistent.');
  const ids = new Set(),
    slugs = new Set();
  for (const record of rows) {
    if (
      (typeof record.sourceId !== 'string' && typeof record.sourceId !== 'number') ||
      String(record.sourceId).trim() === '' ||
      ids.has(String(record.sourceId))
    )
      throw new Error('Inventory EloShapes discovery source ID is missing or duplicated.');
    label(record.slug, 'discovery slug');
    if (slugs.has(record.slug)) throw new Error('Inventory EloShapes discovery slug is duplicated.');
    ids.add(String(record.sourceId));
    slugs.add(record.slug);
  }
  return rows;
}

/**
 * Pure construction from snapshots and the local catalog-view functions.
 * groups contains current UI groups only; historical/discovery rows stay explicit.
 * No URL/language policy removes a source row, and no identity is inferred from a label.
 */
export function buildHarnessInventory({
  catalogs,
  live,
  supported,
  discovery,
  catalogView,
  lineage = [],
  inputPaths = HARNESS_INVENTORY_INPUT_PATHS
}) {
  if (!Array.isArray(catalogs) || !catalogs.length || catalogs.length !== inputPaths.catalogs.length)
    throw new Error('Inventory requires every current catalog snapshot and its path.');
  if (
    typeof catalogView?.buildCatalogView !== 'function' ||
    typeof catalogView?.groupCatalogEntries !== 'function'
  )
    throw new Error('Inventory requires the local catalog-view functions.');
  const liveRows = requiredRows(live, 'rows', 'OpenMouse live observation');
  const staticRows = requiredRows(supported, 'records', 'OpenMouse supported list');
  const discoveryRows = validateDiscovery(discovery);
  const originals = new Map(),
    currentRecords = [];
  for (const [sourceIndex, document] of catalogs.entries()) {
    label(document?.id, 'catalog source ID');
    for (const [index, record] of requiredRows(document, 'records', 'current catalog').entries()) {
      label(record.id, 'catalog record ID');
      const input = { ...copy(record), sourceId: document.id };
      const key = recordKey(input);
      if (originals.has(key)) throw new Error(`Duplicate inventory source key: ${key}`);
      originals.set(key, { document, relative: inputPaths.catalogs[sourceIndex], rowIndex: index + 1 });
      currentRecords.push(input);
    }
  }
  const entries = catalogView.buildCatalogView(currentRecords, true);
  const currentRows = entries.map(entry => {
    const record = entry.record,
      sourceKey = recordKey(record),
      original = originals.get(sourceKey);
    const sourceKind = original ? 'catalog' : 'local-adapter';
    if (!original && record.sourceId !== 'driverless-adapters')
      throw new Error(`Unexpected synthesized inventory source: ${sourceKey}`);
    const identifiers = (record.identifiers ?? []).map(identifier => ({
      ...copy(identifier),
      vendorId: uint16(identifier.vendorId, 'VID'),
      productId: uint16(identifier.productId, 'PID')
    }));
    return {
      sourceKey,
      scope: 'current',
      sourceKind,
      sourceId: record.sourceId,
      recordId: record.id,
      ...rowFields(record, sourceKind),
      identifiers,
      knownProductIds: [],
      source: original
        ? sourceDetails(record, original.document, original.relative, original.rowIndex)
        : {
            path: 'lib/protocols/adapter-metadata.ts',
            rowIndex: null,
            url: record.sourceUrl ?? null,
            commit: null,
            revision: null,
            locator: record.protocol
          },
      runtimeCandidates: copy(entry.support.matches),
      supportStatus: entry.status
    };
  });
  const groups = catalogView.groupCatalogEntries(entries).map(group => ({
    key: group.key,
    name: group.name,
    brand: group.brand,
    brandKey: group.brandKey,
    sourceKeys: group.entries.map(entry => recordKey(entry.record)),
    options: group.options.map(option => ({
      key: option.key,
      connection: option.connection,
      identifier: copy(option.identifier),
      sourceKeys: unique(option.entries.map(entry => recordKey(entry.record))),
      runtimeCandidates: copy(option.matches),
      status: option.status
    }))
  }));
  const groupedKeys = groups.flatMap(group => group.sourceKeys),
    currentKeys = new Set(currentRows.map(row => row.sourceKey));
  if (
    currentKeys.size !== currentRows.length ||
    groupedKeys.length !== currentRows.length ||
    new Set(groupedKeys).size !== currentRows.length ||
    groupedKeys.some(key => !currentKeys.has(key)) ||
    [...originals.keys()].some(key => !currentKeys.has(key))
  )
    throw new Error('Inventory current grouping omitted or duplicated a source row.');
  for (const group of groups) {
    const groupKeys = new Set(group.sourceKeys),
      optionKeys = new Set(group.options.flatMap(option => option.sourceKeys));
    if (
      [...optionKeys].some(key => !groupKeys.has(key)) ||
      group.sourceKeys.some(key => !optionKeys.has(key))
    )
      throw new Error('Inventory current options omitted or misattributed a source row.');
  }
  function historicalRows(records, document, sourceId, sourceKind, relative) {
    const revision = document.commit ?? document.observedAt ?? document.fetchedAt;
    label(revision, `${sourceKind} snapshot revision`);
    return records.map((record, index) => ({
      sourceKey: JSON.stringify([sourceId, revision, `row-${index + 1}`]),
      scope: 'historical',
      sourceKind,
      sourceId,
      recordId: `row-${index + 1}`,
      ...rowFields(
        {
          ...record,
          identityKind: 'label-only',
          protocol: undefined,
          protocolIdentity: null,
          capabilities: {}
        },
        sourceKind
      ),
      classification: classify(record, sourceKind),
      identifiers: [],
      knownProductIds:
        sourceKind === 'static-list'
          ? unique((record.pids ?? []).map(value => uint16(value, 'historical PID')))
          : [],
      source: sourceDetails(record, document, relative, index + 1),
      runtimeCandidates: [],
      supportStatus: 'research-only'
    }));
  }
  const historical = [
    ...historicalRows(
      liveRows,
      live,
      live.id ?? 'openmouse-live-observation',
      'live-observation',
      inputPaths.live
    ),
    ...historicalRows(
      staticRows,
      supported,
      supported.id ?? 'openmouse-supported-list',
      'static-list',
      inputPaths.supported
    )
  ];
  const discovered = discoveryRows.map((record, index) => ({
    sourceKey: JSON.stringify(['eloshapes-mouse-discovery', String(record.sourceId), record.slug]),
    scope: 'discovery',
    sourceKind: 'discovery-index',
    sourceId: 'eloshapes-mouse-discovery',
    recordId: String(record.sourceId),
    ...rowFields(
      { brand: record.brand, model: record.model, identityKind: 'discovery-model' },
      'discovery-index'
    ),
    identifiers: [],
    knownProductIds: [],
    protocolClues: [],
    protocolIdentity: null,
    source: {
      ...sourceDetails(record, discovery, inputPaths.discovery, index + 1),
      slug: record.slug,
      discoveryId: record.sourceId,
      compareUrl: record.compareUrl ?? null
    },
    runtimeCandidates: [],
    supportStatus: 'research-only'
  }));
  const rows = [...currentRows, ...historical, ...discovered];
  if (new Set(rows.map(row => row.sourceKey)).size !== rows.length)
    throw new Error('Inventory contains duplicate source keys.');
  const localAdapterRows = currentRows.filter(row => row.sourceKind === 'local-adapter').length;
  const expectedSourceRows =
    currentRecords.length + liveRows.length + staticRows.length + discoveryRows.length;
  if (rows.length - localAdapterRows !== expectedSourceRows)
    throw new Error('Inventory source coverage is incomplete.');
  const options = groups.flatMap(group => group.options);
  const countBy = key =>
    Object.fromEntries(
      unique(rows.map(row => row[key]))
        .sort()
        .map(value => [value, rows.filter(row => row[key] === value).length])
    );
  return {
    schemaVersion: 1,
    scope:
      'Current UI catalog groups plus every retained historical and discovery source row. Display groups and declared VID/PID options are not unique physical mice or verified HID endpoints.',
    lineage: copy(lineage),
    rows,
    groups,
    currentCatalogCounts: {
      sourceRows: currentRecords.length,
      localAdapterRows,
      entries: currentRows.length,
      groups: groups.length,
      options: options.length,
      usbOptions: options.filter(option => option.identifier).length,
      identityOnlyOptions: options.filter(option => !option.identifier).length,
      distinctUsbIdentities: new Set(
        options.filter(option => option.identifier).map(option => usbKey(option.identifier))
      ).size,
      optionsWithRuntimeCandidates: options.filter(option => option.runtimeCandidates.length).length,
      groupsWithRuntimeCandidates: groups.filter(group =>
        group.options.some(option => option.runtimeCandidates.length)
      ).length,
      groupsWithoutRuntimeCandidates: groups.filter(group =>
        group.options.every(option => !option.runtimeCandidates.length)
      ).length
    },
    counts: {
      rows: rows.length,
      sourceRows: expectedSourceRows,
      mappedSourceRows: rows.length - localAdapterRows,
      omittedSourceRows: 0,
      currentRows: currentRows.length,
      currentSourceRows: currentRecords.length,
      localAdapterRows,
      historicalRows: historical.length,
      liveObservationRows: liveRows.length,
      staticListRows: staticRows.length,
      discoveryRows: discovered.length,
      bySource: countBy('sourceId'),
      byClassification: countBy('classification')
    },
    safety: { vendorCodeExecuted: false, hardwareAccessed: false, runtimePromotion: false }
  };
}

/** Read fixed local inputs and bundle only the project's reviewed catalog metadata. */
export async function loadHarnessInventory(root = DEFAULT_ROOT) {
  const projectRoot = path.resolve(root),
    inputs = HARNESS_INVENTORY_INPUT_PATHS;
  const definitions = [
    ...inputs.catalogs.map(relative => [relative, 'current-catalog']),
    [inputs.live, 'historical-live'],
    [inputs.supported, 'historical-static'],
    [inputs.discovery, 'discovery']
  ];
  const loaded = await Promise.all(
    definitions.map(async ([relative, kind]) => {
      let bytes;
      try {
        bytes = await readFile(path.join(projectRoot, relative));
      } catch (error) {
        throw new Error(
          `Required harness inventory input unavailable: ${relative} (${error.code ?? error.message}).`,
          { cause: error }
        );
      }
      return {
        document: JSON.parse(bytes),
        lineage: { path: relative, kind, bytes: bytes.length, sha256: hash(bytes) }
      };
    })
  );
  const bundle = await build({
    absWorkingDir: projectRoot,
    entryPoints: ['lib/catalog-view.ts'],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
    metafile: true
  });
  const catalogView = await import(
    `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`
  );
  const metadataLineage = await Promise.all(
    Object.keys(bundle.metafile.inputs)
      .sort()
      .map(async filename => {
        const absolute = path.resolve(projectRoot, filename),
          relative = path.relative(projectRoot, absolute);
        if (relative.startsWith('..') || path.isAbsolute(relative))
          throw new Error(`Catalog view dependency escapes the project: ${filename}`);
        const bytes = await readFile(absolute);
        return { path: relative, kind: 'catalog-view-source', bytes: bytes.length, sha256: hash(bytes) };
      })
  );
  return buildHarnessInventory({
    catalogs: loaded.slice(0, inputs.catalogs.length).map(item => item.document),
    live: loaded[2].document,
    supported: loaded[3].document,
    discovery: loaded[4].document,
    catalogView,
    lineage: [...loaded.map(item => item.lineage), ...metadataLineage]
  });
}
