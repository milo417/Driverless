import { createHash } from 'node:crypto';

export const POLICY_VERSION = 'research-v1';
export const UPSTREAM_STATUSES = new Set([
  'supported',
  'pr',
  'quickwin',
  'likely',
  'driver',
  'unknown',
  'bridge',
  'pending',
  'verified',
  'unverified',
  'not-stated'
]);
const CONNECTIONS = new Set(['wired', 'wireless', 'receiver', 'bluetooth', 'unknown']);
const PUBLIC_HOSTS = new Set([
  'github.com',
  'openmouse.app',
  'developer.chrome.com',
  'wicg.github.io',
  'www.ninjaforce.co',
  'ninjutso.com',
  'www.lamzu.net',
  'lamzu.com',
  'www.mouse.fit',
  'zaunkoenig.co',
  'www.keychron.com',
  'keychron.com',
  'support.razer.com',
  'mysupport.razer.com',
  'www.razer.com',
  'support.logi.com',
  'support.logitech.com',
  'www.logitechg.com',
  'support.turtlebeach.com',
  'www.redragonzone.com',
  'hyperx.com'
]);
const nullableNumber = value => (value == null ? null : uint16(value));
export const sha256 = value => createHash('sha256').update(value).digest('hex');
export const stableJson = value => JSON.stringify(canonical(value), null, 2) + '\n';
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map(key => [key, canonical(value[key])])
    );
  return value;
}
export function uint16(value) {
  if (!Number.isInteger(value) || value < 0 || value > 65535)
    throw new Error('Expected a 16-bit unsigned integer');
  return value;
}
export function textValue(value, max = 200) {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > max ||
    /[\u0000-\u001f\u007f]/u.test(value)
  )
    throw new Error('Invalid research text');
  return value.normalize('NFKC').trim().replace(/\s+/gu, ' ');
}
export function allowedEvidenceUrl(value) {
  try {
    const url = new URL(value);
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.port ||
      !PUBLIC_HOSTS.has(url.hostname)
    )
      return false;
    return !/\/(?:zh|zh-cn|zh-hans)(?:\/|$)/i.test(url.pathname);
  } catch {
    return false;
  }
}
export function normalizeName(value) {
  return textValue(value).toLowerCase();
}
export function connectionOf(record) {
  const declared = record.declaredConnection ?? record.capabilities?.declaredConnection;
  if (declared && CONNECTIONS.has(declared)) return declared;
  if (record.capabilities?.receiver === true) return 'receiver';
  if (record.capabilities?.receiver === false) return 'wired';
  return 'unknown';
}
export function candidateIdentity(candidate) {
  return stableJson({
    brand: normalizeName(candidate.brand),
    model: normalizeName(candidate.model),
    connection: candidate.connection,
    usb: candidate.usb ?? null,
    protocolIdentity: candidate.protocolIdentity ?? null
  });
}
function sourceEvidence(record, sourceId, commit) {
  const entries = [{ kind: 'catalog-declaration', url: record.sourceUrl }, ...(record.evidence ?? [])];
  return unique(
    entries
      .filter(e => allowedEvidenceUrl(e.url))
      .map(e => ({
        sourceId,
        kind: e.kind,
        url: e.url,
        commit: e.url.includes('github.com/')
          ? (e.url.match(/\/blob\/([0-9a-f]{40})\//)?.[1] ?? commit ?? null)
          : null,
        sha256: e.sha256 ?? null,
        locator: e.locator ?? null
      }))
  );
}
function unique(values) {
  return [...new Map(values.map(v => [stableJson(v), v])).entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'en'))
    .map(([, value]) => value);
}
function protocolIdentity(record) {
  const cap = record.capabilities ?? {};
  const identity = record.protocolIdentity ?? cap.protocolIdentity ?? cap.cidMid ?? cap.deviceId ?? null;
  return identity == null ? null : typeof identity === 'object' ? canonical(identity) : String(identity);
}
function blankCandidate(record, source, usb) {
  const status = record.upstreamStatus ?? 'not-stated';
  if (!UPSTREAM_STATUSES.has(status)) throw new Error('Unknown upstream status');
  const result = {
    id: '',
    brand: textValue(record.brand),
    model: textValue(record.model),
    connection: connectionOf(record),
    usb,
    protocolIdentity: protocolIdentity(record),
    protocolFamilies: record.protocol && record.protocol !== 'not-declared' ? [record.protocol] : [],
    originRecords: [{ sourceId: source.id, recordId: record.id }],
    evidence: sourceEvidence(record, source.id, source.commit),
    upstreamClaims: [
      { sourceId: source.id, status, basis: record.verificationBasis ?? 'catalog-declaration' }
    ],
    supportStatus: 'research-only',
    hardwareVerified: false,
    writeEnabled: false,
    confidence: 'catalog-declaration',
    priority: { score: 0, reasons: [] },
    warnings: [],
    actualReportCount: 0
  };
  if (record.ambiguousIdentity || record.identityKind === 'receiver-or-accessory')
    result.warnings.push('receiver-or-ambiguous-identity');
  if (record.identityKind === 'protocol-identity') result.warnings.push('internal-identity-required');
  if (!usb) result.warnings.push('usb-identity-not-established');
  if (usb && usb.usagePage == null) result.warnings.push('collection-not-established');
  if (source.license?.status === 'not-declared') result.warnings.push('implementation-license-not-declared');
  if (record.capabilities?.wireless != null && result.connection === 'unknown')
    result.warnings.push('wireless-capability-does-not-establish-connection');
  if (result.evidence.some(e => e.kind.includes('testing')))
    result.warnings.push('testing-document-may-cover-other-variants');
  result.id = 'candidate-' + sha256(candidateIdentity(result)).slice(0, 24);
  return result;
}
export function normalizeCatalog(catalog) {
  if (catalog.schemaVersion !== 1 || !Array.isArray(catalog.records))
    throw new Error('Unsupported catalog schema');
  const candidates = [],
    excluded = [];
  for (const record of catalog.records) {
    if (!allowedEvidenceUrl(record.sourceUrl)) {
      excluded.push({ sourceId: catalog.id, recordId: record.id, reason: 'source-policy' });
      continue;
    }
    if (/keyboard/i.test(record.identityKind ?? '') || record.capabilities?.deviceType === 'keyboard') {
      excluded.push({ sourceId: catalog.id, recordId: record.id, reason: 'non-mouse' });
      continue;
    }
    const identifiers = record.identifiers?.length ? record.identifiers : [null];
    for (const identifier of identifiers) {
      const usb = identifier
        ? {
            vendorId: uint16(identifier.vendorId),
            productId: uint16(identifier.productId),
            usagePage: nullableNumber(
              identifier.usagePage ?? record.usagePage ?? record.capabilities?.usagePage
            ),
            usage: nullableNumber(identifier.usage ?? record.usage ?? record.capabilities?.usage)
          }
        : null;
      candidates.push(blankCandidate(record, catalog, usb));
    }
  }
  return { candidates, excluded };
}
export function normalizeSupportedList(snapshot) {
  if (
    snapshot.schemaVersion !== 1 ||
    !/^[a-f0-9]{40}$/.test(snapshot.commit) ||
    !Array.isArray(snapshot.records)
  )
    throw new Error('Invalid supported list snapshot');
  return snapshot.records.map((row, index) => {
    if (!UPSTREAM_STATUSES.has(row.upstreamStatus) || !Array.isArray(row.pids))
      throw new Error('Invalid supported list row');
    row.pids.forEach(uint16);
    const candidate = blankCandidate(
      {
        id: `row-${index + 1}`,
        brand: row.brand,
        model: row.model,
        upstreamStatus: row.upstreamStatus,
        sourceUrl: `${snapshot.sourceUrl}#L${row.line}`,
        verificationBasis: 'static-list-claim'
      },
      snapshot,
      null
    );
    candidate.knownProductIds = [...row.pids].sort((a, b) => a - b);
    candidate.warnings.push('static-status-is-not-current-live-state');
    return candidate;
  });
}
export function normalizeLiveObservation(snapshot) {
  const statuses = {
    Supported: 'supported',
    'Test Needed': 'likely',
    'Driver Needed': 'driver',
    Unknown: 'unknown',
    Requested: 'pending',
    'Needs Bridge': 'bridge',
    'PR pending': 'pr',
    'Quick Win': 'quickwin'
  };
  if (
    snapshot.schemaVersion !== 1 ||
    snapshot.sourceUrl !== 'https://openmouse.app/supported' ||
    !Array.isArray(snapshot.rows) ||
    !Number.isFinite(Date.parse(snapshot.observedAt))
  )
    throw new Error('Invalid live observation');
  return snapshot.rows.map((row, index) => {
    const upstreamStatus = statuses[row.upstreamStatus];
    if (
      !upstreamStatus ||
      (row.displayedVotes !== null && (!Number.isSafeInteger(row.displayedVotes) || row.displayedVotes < 0))
    )
      throw new Error('Invalid live observation row');
    const candidate = blankCandidate(
      {
        id: `row-${index + 1}`,
        brand: row.brand,
        model: row.model,
        upstreamStatus,
        sourceUrl: snapshot.sourceUrl,
        verificationBasis: 'rendered-public-page-observation'
      },
      { id: 'openmouse-live-observation' },
      null
    );
    candidate.liveObservations = [
      { observedAt: snapshot.observedAt, displayedVotes: row.displayedVotes, status: upstreamStatus }
    ];
    candidate.warnings.push('public-page-votes-are-upstream-only');
    return candidate;
  });
}
function mergeCandidates(candidates) {
  const byIdentity = new Map();
  for (const candidate of [...candidates].sort((a, b) => stableJson(a).localeCompare(stableJson(b), 'en'))) {
    const key = candidateIdentity(candidate);
    const previous = byIdentity.get(key);
    if (!previous) {
      const copy = structuredClone(candidate);
      for (const field of ['evidence', 'upstreamClaims', 'originRecords', 'warnings', 'protocolFamilies'])
        copy[field] = unique(copy[field]);
      byIdentity.set(key, copy);
      continue;
    }
    for (const field of ['evidence', 'upstreamClaims', 'originRecords', 'warnings', 'protocolFamilies'])
      previous[field] = unique([...previous[field], ...candidate[field]]);
    if (candidate.knownProductIds)
      previous.knownProductIds = unique([...(previous.knownProductIds ?? []), ...candidate.knownProductIds]);
    if (candidate.liveObservations)
      previous.liveObservations = unique([
        ...(previous.liveObservations ?? []),
        ...candidate.liveObservations
      ]);
  }
  return [...byIdentity.values()];
}
export function validateQueue(queue) {
  if (queue.schemaVersion !== 1 || !Array.isArray(queue.devices) || queue.devices.length > 10000)
    throw new Error('Invalid research queue export');
  if (queue.privacy?.privateContextIncluded !== false)
    throw new Error('Only privacy-filtered queue exports are accepted');
  for (const device of queue.devices) {
    uint16(device.vendorId);
    uint16(device.productId);
    if (typeof device.fingerprint !== 'string' || !/^[a-f0-9]{32,128}$/i.test(device.fingerprint))
      throw new Error('Invalid descriptor fingerprint');
    if (!Number.isSafeInteger(device.reportsCount) || device.reportsCount < 0)
      throw new Error('Invalid report count');
    if (!Array.isArray(device.descriptor?.collections)) throw new Error('Descriptor collections required');
    if (device.descriptor.vendorId !== device.vendorId || device.descriptor.productId !== device.productId)
      throw new Error('Descriptor USB identity mismatch');
    for (const collection of device.descriptor.collections) {
      uint16(collection.usagePage);
      uint16(collection.usage);
    }
  }
  return queue;
}
function mergeQueue(candidates, queue) {
  const unmatched = [];
  if (!queue) return unmatched;
  validateQueue(queue);
  for (const device of queue.devices) {
    const matching = candidates.filter(
      c => c.usb?.vendorId === device.vendorId && c.usb?.productId === device.productId
    );
    for (const candidate of matching) {
      candidate.actualReportCount += device.reportsCount;
      candidate.warnings.push('community-usb-match-does-not-identify-model');
      candidate.communityDescriptors = unique([
        ...(candidate.communityDescriptors ?? []),
        { fingerprint: device.fingerprint, reports: device.reportsCount, match: 'vid-pid-only' }
      ]);
    }
    if (!matching.length)
      unmatched.push({
        fingerprint: device.fingerprint,
        vendorId: device.vendorId,
        productId: device.productId,
        reports: device.reportsCount,
        status: 'unmatched',
        nextAction: 'collect-consented-descriptor-and-find-public-protocol-evidence'
      });
  }
  return unmatched.sort((a, b) => a.fingerprint.localeCompare(b.fingerprint, 'en'));
}
function rank(candidate) {
  const reasons = [];
  const add = (value, reason) => reasons.push({ value, reason });
  if (candidate.usb) add(15, 'exact-usb-declaration');
  if (candidate.protocolFamilies.length) add(10, 'protocol-family-declared');
  if (candidate.evidence.some(e => e.kind.includes('testing'))) add(20, 'upstream-test-document');
  if (candidate.upstreamClaims.some(c => ['verified', 'supported'].includes(c.status)))
    add(10, 'upstream-support-claim-needs-independent-validation');
  if (candidate.upstreamClaims.some(c => ['pr', 'quickwin'].includes(c.status)))
    add(15, 'upstream-near-term-research-candidate');
  if (candidate.actualReportCount)
    add(
      Math.min(20, Math.ceil(Math.log2(candidate.actualReportCount + 1) * 4)),
      'consented-community-report-count'
    );
  if (candidate.warnings.includes('receiver-or-ambiguous-identity')) add(-15, 'receiver-identity-ambiguity');
  if (candidate.upstreamClaims.some(c => c.status === 'bridge'))
    add(-25, 'upstream-webhid-settings-channel-blocked');
  if (candidate.usb?.usagePage != null) add(10, 'collection-declared');
  candidate.priority = {
    score: Math.max(
      0,
      reasons.reduce((sum, r) => sum + r.value, 0)
    ),
    reasons
  };
  candidate.confidence = candidate.evidence.some(e => e.kind.includes('testing'))
    ? 'upstream-reference-available'
    : 'catalog-declaration';
  candidate.warnings = unique(candidate.warnings);
  candidate.nextAction = candidate.upstreamClaims.some(c => c.status === 'bridge')
    ? 'verify-native-bridge-requirement'
    : candidate.warnings.includes('receiver-or-ambiguous-identity')
      ? 'identify-paired-model-with-reviewed-read-only-probe'
      : candidate.usb
        ? 'collect-descriptor-and-test-reviewed-read-only-adapter'
        : 'establish-usb-and-collection-identities';
}
export function buildResearch({
  catalogs,
  supported,
  queue = null,
  inputs = [],
  references = null,
  live = null
}) {
  let candidates = [],
    excluded = [];
  for (const catalog of catalogs) {
    const normalized = normalizeCatalog(catalog);
    candidates.push(...normalized.candidates);
    excluded.push(...normalized.excluded);
  }
  candidates.push(...normalizeSupportedList(supported));
  if (live) candidates.push(...normalizeLiveObservation(live));
  candidates = mergeCandidates(candidates);
  const usbModels = new Map();
  for (const candidate of candidates)
    if (candidate.usb) {
      const key = `${candidate.usb.vendorId}:${candidate.usb.productId}`;
      const models = usbModels.get(key) ?? new Set();
      models.add(`${normalizeName(candidate.brand)}:${normalizeName(candidate.model)}`);
      usbModels.set(key, models);
    }
  for (const candidate of candidates)
    if (candidate.usb && usbModels.get(`${candidate.usb.vendorId}:${candidate.usb.productId}`).size > 1)
      candidate.warnings.push('shared-usb-identity-multiple-models');
  const unmatchedDevices = mergeQueue(candidates, queue);
  for (const candidate of candidates) rank(candidate);
  candidates.sort((a, b) => b.priority.score - a.priority.score || a.id.localeCompare(b.id, 'en'));
  const snapshotCounts = supported.records.reduce((out, row) => {
    out[row.upstreamStatus] = (out[row.upstreamStatus] ?? 0) + 1;
    return out;
  }, {});
  return {
    schemaVersion: 1,
    policyVersion: POLICY_VERSION,
    safety: {
      supportPromotion: false,
      hardwareWrites: false,
      upstreamCodeExecution: false,
      pairingCommands: false,
      liveOpenMouseApiFetched: false,
      publicPageObserved: Boolean(live)
    },
    inputDigest: sha256(stableJson(unique(inputs))),
    inputs: unique(inputs),
    counts: {
      candidates: candidates.length,
      excluded: excluded.length,
      sourceStaticListRows: supported.records.length,
      staticUpstreamStatuses: snapshotCounts,
      ambiguousUsbCandidates: candidates.filter(c =>
        c.warnings.includes('shared-usb-identity-multiple-models')
      ).length,
      withCommunityReports: candidates.filter(c => c.actualReportCount > 0).length,
      unmatchedCommunityDevices: unmatchedDevices.length
    },
    liveObservation: live
      ? {
          sourceUrl: live.sourceUrl,
          observedAt: live.observedAt,
          rows: live.rows.length,
          statusCounts: live.rows.reduce(
            (counts, row) => ({ ...counts, [row.upstreamStatus]: (counts[row.upstreamStatus] ?? 0) + 1 }),
            {}
          ),
          votesUsedInPriority: false
        }
      : null,
    references,
    candidates,
    excluded: unique(excluded),
    unmatchedDevices
  };
}
const cell = value =>
  String(value)
    .replace(/[\r\n]/g, ' ')
    .replace(/[\\`*_{}[\]()!|]/g, '\\$&')
    .replace(/[<>]/g, '');
const hex = n => (n == null ? '?' : n.toString(16).padStart(4, '0'));
export function renderReport(result) {
  const lines = [
    '# Driverless protocol research',
    '',
    `Input digest: \`${result.inputDigest}\``,
    '',
    `${result.counts.candidates} identity candidates. ${result.counts.excluded} source-policy or non-mouse exclusions. These are research records, not working Driverless adapters.`,
    '',
    'No device writes, pairing commands, firmware operations or automatic support promotions are performed.',
    '',
    '## Snapshot coverage',
    '',
    'The static source list contains historical baseline counts. A separate public-page snapshot can preserve displayed votes; neither influences this ranking. The live catalog API is never called by this pipeline.',
    '',
    '| Upstream static claim | Rows |',
    '| --- | ---: |',
    ...Object.entries(result.counts.staticUpstreamStatuses)
      .sort(([a], [b]) => a.localeCompare(b, 'en'))
      .map(([s, n]) => `| ${s} | ${n} |`),
    '',
    '## Research queue',
    '',
    'Priority estimates evidence readiness. A higher score does not assert compatibility. Model names, connection variants, internal identities and HID collections are kept separate.',
    '',
    '| Candidate | Connection | USB / collection | Score | Upstream claims | Next step | Evidence |',
    '| --- | --- | --- | ---: | --- | --- | --- |'
  ];
  if (result.liveObservation)
    lines.splice(
      6,
      0,
      `Public page observation: ${result.liveObservation.rows} rows at ${result.liveObservation.observedAt}. Displayed votes are preserved as upstream observations and do not authorize compatibility or affect priority.`,
      ''
    );
  for (const c of result.candidates) {
    const usb = c.usb
      ? `${hex(c.usb.vendorId)}:${hex(c.usb.productId)} / ${hex(c.usb.usagePage)}:${hex(c.usb.usage)}`
      : 'Not established';
    lines.push(
      `| ${cell(c.brand)} ${cell(c.model)} | ${c.connection} | ${usb} | ${c.priority.score} | ${cell([...new Set(c.upstreamClaims.map(x => x.status))].join(', '))} | ${cell(c.nextAction)} | ${c.evidence[0] ? `[source](${c.evidence[0].url})` : 'None'} |`
    );
  }
  lines.push(
    '',
    '## Acceptance boundaries',
    '',
    '1. Source declarations and upstream tests remain distinct from Driverless hardware validation.',
    '2. A shared receiver USB ID cannot identify its paired mouse. Never create or authorize pairing packets from this report.',
    '3. A new candidate requires descriptor matching, independently implemented packet fixtures, read-only hardware tests, then a separately reviewed per-feature write plan.',
    '4. This artifact contains public facts and optional aggregate queue metadata only. Manufacturer bundles and upstream driver implementations are not included.',
    '5. The pinned local protocol snapshot can be older than the latest branch. Re-collecting the static list does not refresh or validate every protocol record.',
    ''
  );
  return lines.join('\n');
}
