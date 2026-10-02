import { build } from 'esbuild';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  allowedEvidenceUrl,
  connectionOf,
  normalizeName,
  sha256,
  stableJson,
  textValue,
  uint16
} from './core.mjs';

export const COVERAGE_VERSION = 'driver-coverage-v1';
export const INPUT_PATHS = [
  'research/openmouse-live-observation.json',
  'research/sources/openmouse-supported.json',
  'data/upstream/openmouse-catalog.json',
  'data/upstream/vendor-catalog.json'
];
export const DEFAULT_REVIEW_PATH = 'research/protocol-extraction/openmouse/current-driver-reviews.json';
const STATUS = new Set([
  'Supported',
  'Test Needed',
  'Driver Needed',
  'Unknown',
  'Requested',
  'Needs Bridge',
  'PR pending',
  'Quick Win',
  'supported',
  'likely',
  'driver',
  'unknown',
  'pending',
  'bridge',
  'pr',
  'quickwin',
  'verified',
  'unverified',
  'not-stated'
]);
const REVIEW_HOSTS = new Set([
  'github.com',
  'raw.githubusercontent.com',
  'openmouse.app',
  'www.logitechg.com',
  'support.logi.com',
  'www.razer.com',
  'mysupport.razer.com',
  'synapse.razer.com',
  'www.keychron.com',
  'launcher.keychron.com',
  'www.pulsar.gg',
  'support.pulsar.gg',
  'bbb.pulsar.gg',
  'lamzu.com',
  'www.lamzu.net',
  'www.ninjaforce.co',
  'ninjutso.com',
  'www.mouse.fit',
  'zaunkoenig.co',
  'www.endgamegear.com',
  'endgamegear.com',
  'www.gloriousgaming.com',
  'www.corsair.com',
  'steelseries.com',
  'support.steelseries.com',
  'hyperx.com',
  'support.turtlebeach.com',
  'xpanel.finalmouse.com'
]);
const MODEL_KEY = row => stableJson([normalizeName(row.brand), normalizeName(row.model)]);
const unique = values => [...new Map(values.map(value => [stableJson(value), value])).values()];
const usbKey = usb =>
  `${uint16(usb.vendorId).toString(16).padStart(4, '0')}:${uint16(usb.productId).toString(16).padStart(4, '0')}`;
const object = value => value && typeof value === 'object' && !Array.isArray(value);

// Bundle local, reviewed metadata only; vendor artifacts are never executed.
const metadataBuild = await build({
  entryPoints: [new URL('../../lib/protocols/adapter-metadata.ts', import.meta.url).pathname],
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  metafile: true
});
const { ADAPTER_CANDIDATES } = await import(
  `data:text/javascript;base64,${Buffer.from(metadataBuild.outputFiles[0].text).toString('base64')}`
);
export const ADAPTER_INPUT_PATHS = Object.keys(metadataBuild.metafile.inputs).sort();
export const ADAPTER_INPUTS = await Promise.all(
  ADAPTER_INPUT_PATHS.map(async file => ({ path: file, sha256: sha256(await readFile(file)) }))
);
const adapterRequirements = {
  'incott-gseries-config': [
    'incott-session.ts',
    '093A:622C/522C, unique FF05 usage1 Feature9 eight-byte payload; actual internal model, sensor, profile and receiver identity gate writes, with independent readback.'
  ],
  'pwnage-stormbreaker-v2': [
    'pwnage-session.ts',
    '3662:2001 through 2008 exact model/transport pairs; unique vendor Feature0 64-byte payload; valid profile and settings readback gate scoped writes.'
  ],
  'aula-native-eeprom': [
    'aula-session.ts',
    '3554:F511/F5D5/FB36/FB35, unique FF02 usage2 Input8/Output8 sixteen-byte payload; CID132 and reviewed MID/type required, preserve current profile and independently read back writes; no DPI editing.'
  ],
  'gwolves-htm-readback': [
    'gwolves-htm-session.ts',
    'Reviewed 258A:0027 or 33E4:6101/6102, separate FF00 usage1 collections with Feature6 payload519 and Feature5 payload5 on one selected physical device; readback only, no writes.'
  ],
  'steelseries-aerox3': [
    'steelseries-aerox-session.ts',
    '1038:1836 wired, exact FFC0 usage1 Input0/Output0 64-byte and Feature0 514-byte channel; firmware 1.0.22 +1922679c, independent full settings verification after writes.'
  ],
  'endgame-profile-config': [
    'endgame-profile-session.ts',
    'XM1r 3367:1903, OP1 3367:1906 and OP1 RGB 3367:1905 wired only; unique FFA1/00A5 Feature report0 with 64-byte payload. Read active-profile page headers and preserve complete six-page configuration. Write pages1,2,3,4,6,0 once each, then independently read the complete profile twice; partial failures terminate without retries.'
  ],
  'valkyrie-m5-config': [
    'valkyrie-session.ts',
    'M5/M5 Lite/M5 Pro 374A:A321/A318/A328 wired only; unique FFFF usage2 Feature0 64-byte channel. Actual 8F runtime model and 82 profile queries; repeated full eight-slot DPI/color reads, six-slot write scope only when slots7/8 are empty, model-specific rates and optional sensor fields. Preserve independent Y and colors; one SET followed by independent identity/profile/settings readback.'
  ],
  'scyrox-config': [
    'scyrox-session.ts',
    'Scyrox 3554:F5F4/F5F7/F517 receivers or F5F6/F515 wired transports; unique vendor report8 16-byte input/output channel. Actual CID62 and reviewed MID select 3950/3955 layouts; receiver operations confirm the connected mouse. Full preserved configuration and independent post-write readback.'
  ],
  'darmoshark-config': [
    'darmoshark-session.ts',
    'Official Darmoshark product definitions bind reviewed wired 1915 USB PIDs; actual power replies select dms/dms_v2 layout. Unique FF0A usage1 report0 64-byte input/output channel, outgoing checksum and actual device rate limit. Preserve complete configuration and independently reread after writes; receiver forwarding and firmware update routes are excluded.'
  ],
  'asus-wired-config': [
    'asus-session.ts',
    'Wired Keris 0B05:195C or Gladius II Origin 1877/18CD; unique vendor Input0/Output0 64-byte channel (Keris FF01/1). Source-defined model ranges, actual current profile, complete repeated settings GETs, one field SET and SAVE then independent readback; no receiver or inferred SETTINGS_V2 family.'
  ],
  'roccat-kone-emp-config': [
    'roccat-session.ts',
    'Kone EMP 1E7D:2E24 only; unique vendor Feature4/5 payload2 and Feature6 payload40 channel. Actual active profile and checksummed full settings; Feature4 selects a read bank, Feature6 writes one complete preserved record, followed by independent profile/settings readback.'
  ],
  'rapoo-vt-config': [
    'rapoo-session.ts',
    'VT_nrf54L wired 24AE:4610/4611/4612; unique FF00/000E Output6 and Feature8 channel. Source-defined EEPROM replies, repeated current-profile/settings reads, scoped field writes and independent readback after each write; receivers and other Rapoo protocol families are excluded.'
  ],
  'corsair-nxp-config': [
    'corsair-session.ts',
    'NIGHTSWORD 1B1C:1B5C; unique FFC2 usage4 Feature0 with 64-byte capacity; correlated independent GETs confirm identity, enabled stages, RGB and raw optional fields. Live writes preserve independent Y and RGB; Sniper and USB-reenumerating polling writes are not exposed.'
  ],
  'mchose-mhub-config': [
    'mchose-session.ts',
    'M HUB 3837/5253 FF01 usage1 Feature11 capacity20..64 and Feature12 capacity64; actual GET06 model/link identity and repeated GET67 configuration determine controls. Preserve complete63-byte settings and independent Y; unknown models remain read-only.'
  ],
  'pulsar-cmouse-config': [
    'pulsar-cmouse-session.ts',
    'Official Pulsar3710 cMouse USB candidate with report8 input/output; actual CID/MID identity chooses x1/3950/3955 data format and connection. Repeated checksummed configuration reads and independent post-write readback; no firmware allowlist.'
  ],
  'logitech-hidpp20-receiver': [
    'hidpp-session.ts',
    'Reviewed receiver USB transport and HID++ input/output channel; probe paired slots1..6, require one supported active sensor, confirm live device identity and feature support. Live edits verify attached mouse/settings; no onboard sector writes.'
  ],
  'logitech-hidpp20-discovered': [
    'hidpp-session.ts',
    'Reviewed cable USB transport or HID++ descriptor discovery; discover actual protocol address, mouse identity and sensor features. Device-returned DPI/rate capabilities determine available controls.'
  ],
  'ksnake-x11-config': [
    'ksnake-session.ts',
    'X11 USB A8A4:2255 or receiver A8A5:2255; unique FF01:0010 Input0 56–64-byte and Output0 64-byte channel; repeated valid configuration GETs, source-defined write layout and independent readback, without a firmware allowlist or invented header echo.'
  ],
  'zaunkoenig-m2k-m3k-config': [
    'zaunkoenig-session.ts',
    'M2K 0483:A3CF or M3K 0483:A462; unique vendor FF00 Feature2 firmware and Feature3 configuration roles, valid declared byte lengths when present, parawizard new v0.8 firmware and stable model-valid configuration word; isolated field writes preserve the other bits and require independent complete-word readback.'
  ],
  'logitech-hidpp20-wired': [
    'hidpp-session.ts',
    'Unique FF00/0002 input/output report 11 with 19 payload bytes; discover supported features.'
  ],
  'koone-wired-config': [
    'koone-session.ts',
    'Unique FFFF/0000 feature report 0 with 64 bytes; target 2; writes require model marker 0,106 and profile 1, not an exact firmware version; actual sensor and settings readback determine controls.'
  ],
  'koone-receiver-config': [
    'koone-session.ts',
    'Unique FFFF/0000 feature report 0 with 64 bytes; target 2; writes require model marker 0,106 and profile 1, not an exact firmware version; actual sensor and settings readback determine controls.'
  ],
  'compx-page-config': [
    'compx-session.ts',
    'Unique vendor-page feature report 0 with 64 bytes; INCA requires FFFF/0000; receiver companion identity and independent readback required.'
  ],
  'finalmouse-xpanel-config': [
    'finalmouse-session.ts',
    'Unique vendor collection; ULX output/input 4/5, SLX FF00 output/input 1/2, each 63 bytes.'
  ],
  'razer-viper-v4-config': [
    'razer-session.ts',
    'Known V4 identity; Feature0 configuration transport with correlated 90-byte replies and captured V4 command profile.'
  ],
  'razer-mouse-config': [
    'razer-session.ts',
    'Known model command profile; declared 90-byte Feature0 on Mouse, Consumer or vendor collection, or a sole Mouse interface confirmed through actual configuration GETs. Chromium permits Mouse Feature reports; a stored DPI table is optional.'
  ],
  'pulsar-vmouse-config': [
    'pulsar-vmouse-session.ts',
    'Unique FF05/0001 feature report 14 with 63 bytes; reply must identify mouse PID 9604.'
  ],
  'ninjutso-sora-v2': [
    'ninjutso-session.ts',
    'Unique shared vendor collection with feature 5/31 bytes and feature 4/73 or 703 bytes; validate reply identity.'
  ],
  'atk-eeprom-config': [
    'eeprom16-session.ts',
    'Unique FF02 or FF04 usage 2 input/output report 8 with 16 bytes; validate internal model identity, online receiver identity and checksum.'
  ],
  'vgn-eeprom-config': [
    'eeprom16-session.ts',
    'Unique FF02 or FF04 usage 2 input/output report 8 with 16 bytes; validate internal model identity, online receiver identity and checksum.'
  ],
  'endgame-op1-config': [
    'endgame-session.ts',
    'Unique top-level FF01/0002; feature A0 with 1040 bytes and A1 with 63 bytes; reject conflicting report IDs; stored DPI stages only, no inferred active stage.'
  ],
  'keychron-m6-config': [
    'keychron-session.ts',
    'Unique FFC1/0001 collection; B3 output/B4 input each 63 bytes, B5 output 20..63 bytes, B6 input wired 1..63 or receiver 17..63 bytes; B5 sends the evidenced 20-byte payload; D029 receiver B5/03 must identify exactly one active 3434:D060 before and after each B4 status; full identity/settings snapshots bind writes.'
  ],
  'gwolves-htx-config': [
    'gwolves-session.ts',
    'HTX Ultra wired 33E4:5618 only; unique FF02 input/output report 8 with 16-byte payload; checksummed EEPROM readback required; shared 3854 receiver excluded.'
  ],
  'steelseries-rival3': [
    'steelseries-session.ts',
    'Rival 3 wired 1038:1824 only; sole childless FFC0/0001 collection with report 0 input/output 32 bytes and feature 514 bytes; firmware must be 51 00; firmware-proven GET14, complete DPI/DCPI preflight and independent readback.'
  ],
  'keychron-nape-pro': [
    'nape-session.ts',
    'Nape Pro 3434:0440 or D026 receiver only; unique FF60/0061 report 0 input/output 32 bytes; receiver B2 must identify exactly one active 3434:0440; compare complete layer/orientation/DPI/polling snapshots and preserve the other transport polling exponent.'
  ],
  'glorious-eternal-config': [
    'glorious-session.ts',
    'Model O Eternal 3794:A000 only; unique FF01/0001 Feature4 519-byte and FF00/0001 Feature5 5-byte channels on one HIDDevice or interfaces returned together by a single physical-device chooser action; explicitly selected stored profiles 1–3, complete record preservation and independent readback; no active-profile query or grouping of restored devices by name/VID/PID.'
  ]
};
export const LOCAL_ADAPTERS = ADAPTER_CANDIDATES.map(candidate => {
  const requirement = adapterRequirements[candidate.adapterId];
  if (!requirement) throw new Error(`Missing coverage descriptor scope: ${candidate.adapterId}`);
  return {
    adapterId: candidate.adapterId,
    vendorId: candidate.vendorId,
    productId: candidate.productId,
    connection: candidate.connection,
    mode: candidate.writeMode,
    sourcePath: `lib/protocols/${requirement[0]}`,
    requiredDescriptor: requirement[1]
  };
});

function strictKeys(value, keys, label) {
  if (
    !object(value) ||
    Object.keys(value).some(key => !keys.includes(key)) ||
    keys.some(key => !(key in value))
  )
    throw new Error(`Invalid ${label} fields`);
}

function reviewUrl(value) {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      REVIEW_HOSTS.has(url.hostname) &&
      !/\/(?:zh|zh-cn|zh-hans)(?:\/|$)/i.test(url.pathname)
    );
  } catch {
    return false;
  }
}

export function validateReviews(document, rows, artifactBytes = new Map()) {
  strictKeys(document, ['schemaVersion', 'kind', 'reviews'], 'review document');
  if (
    document.schemaVersion !== 1 ||
    document.kind !== 'driver-coverage-review' ||
    !Array.isArray(document.reviews) ||
    document.reviews.length > 10000
  )
    throw new Error('Invalid review document');
  const byId = new Map(rows.map(row => [row.id, row]));
  const ids = new Set();
  for (const review of document.reviews) {
    strictKeys(review, ['id', 'stage', 'outcome', 'source', 'models', 'observedAt', 'notes'], 'review');
    if (!/^[a-z0-9][a-z0-9-]{0,100}$/.test(review.id) || ids.has(review.id))
      throw new Error('Invalid or duplicate review ID');
    ids.add(review.id);
    if (!['source-located', 'artifact-inspected', 'protocol-reviewed', 'blocked'].includes(review.stage))
      throw new Error('Invalid review stage');
    if (
      !['candidate', 'requires-native-bridge', 'not-enough-evidence', 'source-unavailable'].includes(
        review.outcome
      )
    )
      throw new Error('Invalid review outcome');
    if (!Number.isFinite(Date.parse(review.observedAt))) throw new Error('Invalid review timestamp');
    textValue(review.notes, 2000);
    strictKeys(review.source, ['kind', 'url', 'language', 'sha256', 'localPath'], 'review source');
    if (
      !['official-web-driver', 'official-offline-driver', 'official-support', 'upstream-protocol'].includes(
        review.source.kind
      ) ||
      review.source.language !== 'en' ||
      !reviewUrl(review.source.url)
    )
      throw new Error('Review source is outside the reviewed English source policy');
    const inspected = ['artifact-inspected', 'protocol-reviewed'].includes(review.stage);
    if (inspected) {
      const relative = review.source.localPath;
      if (
        typeof relative !== 'string' ||
        !/^research\/artifacts\/[a-zA-Z0-9_./-]+$/.test(relative) ||
        relative.split('/').some(part => part === '..') ||
        !/^[a-f0-9]{64}$/.test(review.source.sha256)
      )
        throw new Error('Inspected review requires a local artifact and SHA256');
      const bytes = artifactBytes.get(relative);
      if (!bytes || sha256(bytes) !== review.source.sha256)
        throw new Error('Reviewed artifact is unavailable or its hash differs');
    } else if (review.source.sha256 !== null || review.source.localPath !== null)
      throw new Error('Uninspected review cannot claim downloaded bytes');
    if (!Array.isArray(review.models) || !review.models.length || review.models.length > 10000)
      throw new Error('Review requires explicit source rows');
    const modelIds = new Set();
    for (const model of review.models) {
      strictKeys(model, ['sourceRowId', 'brand', 'model', 'locator'], 'review model');
      const row = byId.get(model.sourceRowId);
      if (!row || row.brand !== model.brand || row.model !== model.model || modelIds.has(model.sourceRowId))
        throw new Error('Review model must exactly identify one retained source row');
      modelIds.add(model.sourceRowId);
      textValue(model.locator, 500);
    }
  }
  return document.reviews;
}

function baseRow(record, index, source, kind) {
  textValue(record.brand);
  textValue(record.model);
  if (!STATUS.has(record.upstreamStatus)) throw new Error('Unknown upstream status');
  const identifiers = (record.identifiers ?? []).map(identifier => ({
    vendorId: uint16(identifier.vendorId),
    productId: uint16(identifier.productId),
    usagePage: identifier.usagePage ?? record.usagePage ?? record.capabilities?.usagePage ?? null,
    usage: identifier.usage ?? record.usage ?? record.capabilities?.usage ?? null
  }));
  for (const usb of identifiers) {
    if (usb.usagePage !== null) uint16(usb.usagePage);
    if (usb.usage !== null) uint16(usb.usage);
  }
  const revision =
    source.commit ?? sha256(source.observedAt ?? source.fetchedAt ?? stableJson(source.records)).slice(0, 16);
  const id = `${source.id}:${revision}:row-${index + 1}`;
  const sourceUrl =
    record.sourceUrl ?? (kind === 'static' ? `${source.sourceUrl}#L${record.line}` : source.sourceUrl);
  if (!allowedEvidenceUrl(sourceUrl)) throw new Error('An OpenMouse source row has an unapproved source URL');
  return {
    id,
    source: {
      sourceId: source.id,
      recordId: record.id ?? null,
      rowIndex: index + 1,
      kind,
      url: sourceUrl,
      commit: source.commit ?? null,
      observedAt: source.observedAt ?? source.fetchedAt ?? null
    },
    brand: record.brand,
    model: record.model,
    declaredConnection: record.declaredConnection ?? record.capabilities?.declaredConnection ?? null,
    connection: connectionOf(record),
    connectionLabel: record.model,
    wirelessCapability: record.capabilities?.wireless ?? null,
    identifiers,
    knownProductIds: [...(record.pids ?? [])].map(uint16),
    identityKind: record.identityKind ?? 'label-only',
    protocolIdentity:
      record.protocolIdentity ??
      record.capabilities?.protocolIdentity ??
      record.capabilities?.cidMid ??
      record.capabilities?.deviceId ??
      null,
    upstreamStatus: record.upstreamStatus,
    upstreamClaimsSupport: ['Supported', 'supported', 'verified'].includes(record.upstreamStatus),
    displayedVotes: kind === 'live' ? record.displayedVotes : null,
    protocolClues: record.protocol && record.protocol !== 'not-declared' ? [record.protocol] : [],
    inMouseScope: !(
      /keyboard/i.test(record.identityKind ?? '') || record.capabilities?.deviceType === 'keyboard'
    ),
    relatedSourceRows: [],
    vendorSources: [],
    brandSourceLeads: [],
    localAdapterCandidates: [],
    reviewIds: [],
    reviewedSources: [],
    identityReview: [],
    investigationStage: 'catalog-triaged',
    hardwareVerified: false,
    runtimeEnabledByCoverage: false,
    missingEvidence: [],
    nextAction: ''
  };
}

function vendorReference(record, relationship) {
  return {
    recordId: record.id,
    brand: record.brand,
    model: record.model,
    relationship,
    url: record.sourceUrl,
    panelUrl: allowedEvidenceUrl(record.source?.panelUrl) ? record.source.panelUrl : null,
    artifactSha256: record.source?.artifactSha256 ?? null,
    declaredConnection: record.declaredConnection ?? null,
    identifiers: (record.identifiers ?? []).map(({ vendorId, productId }) => ({ vendorId, productId })),
    verification: 'historical-vendor-declaration-not-model-verification'
  };
}

export function buildCoverage({
  live,
  supported,
  catalog,
  vendor,
  inputs = [],
  reviewDocument = null,
  artifactBytes = new Map()
}) {
  if (
    [live, supported, catalog, vendor].some(input => input.schemaVersion !== 1) ||
    !Array.isArray(live.rows) ||
    ![supported, catalog, vendor].every(input => Array.isArray(input.records))
  )
    throw new Error('Unsupported coverage inputs');
  const sources = [
    { ...live, id: 'openmouse-live-observation', kind: 'live', records: live.rows },
    { ...supported, kind: 'static' },
    { ...catalog, kind: 'protocol-catalog' }
  ];
  const rows = sources.flatMap(source =>
    source.records.map((record, index) => baseRow(record, index, source, source.kind))
  );
  const labels = new Map();
  const usbRows = new Map();
  for (const row of rows) {
    if (/(?:firefox|browser please|add.*support|please.*support)/i.test(`${row.brand} ${row.model}`))
      row.identityReview.push('possible-feature-request-needs-manual-classification');
    if (['glodious', 'razor'].includes(normalizeName(row.brand)))
      row.identityReview.push('unconfirmed-brand-spelling-do-not-autocorrect');
    const key = MODEL_KEY(row);
    labels.set(key, [...(labels.get(key) ?? []), row]);
    for (const usb of row.identifiers) {
      const key = usbKey(usb);
      usbRows.set(key, [...(usbRows.get(key) ?? []), row]);
    }
  }
  const permittedVendor = vendor.records.filter(record => allowedEvidenceUrl(record.sourceUrl));
  for (const row of rows) {
    const peers = labels.get(MODEL_KEY(row)).filter(peer => peer.id !== row.id);
    row.relatedSourceRows = peers.map(peer => ({
      id: peer.id,
      relationship: 'equal-label-only',
      connection: peer.connection,
      identityKind: peer.identityKind
    }));
    row.vendorSources = permittedVendor
      .filter(record => MODEL_KEY(record) === MODEL_KEY(row))
      .map(record => vendorReference(record, 'equal-label-only'));
    row.brandSourceLeads = unique(
      permittedVendor
        .filter(record => normalizeName(record.brand) === normalizeName(row.brand))
        .map(record => ({
          url:
            record.source?.panelUrl && allowedEvidenceUrl(record.source.panelUrl)
              ? record.source.panelUrl
              : record.sourceUrl,
          scope: 'brand-only-not-model-checked',
          kind: 'official-web-driver'
        }))
    );
    for (const usb of row.identifiers) {
      const candidate = LOCAL_ADAPTERS.find(
        adapter => adapter.vendorId === usb.vendorId && adapter.productId === usb.productId
      );
      if (candidate)
        row.localAdapterCandidates.push({
          ...candidate,
          basis: 'exact-source-row-vid-pid',
          descriptorValidated: false,
          firmwareValidated: false,
          modelIdentityValidated: false
        });
      const shared = usbRows.get(usbKey(usb)).filter(peer => MODEL_KEY(peer) !== MODEL_KEY(row));
      if (shared.length) row.missingEvidence.push('shared-usb-identity-needs-model-disambiguation');
    }
    if (!row.inMouseScope) {
      row.investigationStage = 'non-mouse-source-row-retained';
      row.nextAction = 'Classify separately; this source row is preserved in total coverage.';
      continue;
    }
    if (!row.identifiers.length) row.missingEvidence.push('exact-vid-pid-not-established');
    if (row.identityReview.length) row.missingEvidence.push('form-entry-identity-needs-manual-review');
    if (row.connection === 'unknown') row.missingEvidence.push('connection-not-established');
    row.missingEvidence.push(
      'descriptor-and-report-layout-not-hardware-verified',
      'firmware-variant-not-hardware-verified',
      'independent-readback-not-hardware-verified',
      'pairing-protocol-not-implemented'
    );
    if (!row.localAdapterCandidates.length) row.missingEvidence.push('local-exact-adapter-not-listed');
    if (!row.vendorSources.length) row.missingEvidence.push('official-model-driver-not-established');
    row.missingEvidence.push('per-model-download-and-inspection-not-recorded');
    row.missingEvidence = unique(row.missingEvidence);
    row.nextAction = row.localAdapterCandidates.length
      ? 'Obtain a consented descriptor; compare the exact report layout, then test the reviewed adapter read-only on this firmware.'
      : ['Needs Bridge', 'bridge'].includes(row.upstreamStatus)
        ? 'Check the model-specific native driver and OS HID restrictions; establish whether a local bridge is needed.'
        : row.identifiers.length
          ? 'Inspect the cited protocol and exact official driver; establish descriptor, packet framing and read-only replies before implementing.'
          : 'Find the exact official model page and driver; establish VID/PID, connection, firmware revision and HID collection before adaptation.';
    row.suggestedSearch = `${row.brand} ${row.model} official mouse driver download web configurator`;
  }
  const reviews = reviewDocument ? validateReviews(reviewDocument, rows, artifactBytes) : [];
  const stageOrder = [
    'catalog-triaged',
    'blocked',
    'source-located',
    'artifact-inspected',
    'protocol-reviewed'
  ];
  for (const review of reviews)
    for (const model of review.models) {
      const row = rows.find(row => row.id === model.sourceRowId);
      row.reviewIds.push(review.id);
      row.reviewedSources.push({
        reviewId: review.id,
        stage: review.stage,
        kind: review.source.kind,
        url: review.source.url,
        sha256: review.source.sha256,
        locator: model.locator,
        outcome: review.outcome
      });
      if (row.inMouseScope && stageOrder.indexOf(review.stage) > stageOrder.indexOf(row.investigationStage))
        row.investigationStage = review.stage;
      if (['artifact-inspected', 'protocol-reviewed'].includes(review.stage))
        row.missingEvidence = row.missingEvidence.filter(
          value => value !== 'per-model-download-and-inspection-not-recorded'
        );
      if (row.inMouseScope && !row.localAdapterCandidates.length)
        row.nextAction = row.identifiers.length
          ? 'Continue the scoped source review; resolve remaining packet semantics, obtain a consented descriptor and implement independent read-only queries.'
          : 'Use the scoped source review to establish this row’s VID/PID, connection, firmware and HID collection before adaptation.';
    }
  const brands = [...new Set(rows.map(row => normalizeName(row.brand)))].sort();
  const counts = {
    sourceRows: rows.length,
    mappedSourceRows: rows.length,
    omittedSourceRows: 0,
    sources: Object.fromEntries(sources.map(source => [source.id, source.records.length])),
    distinctExactNormalizedLabels: labels.size,
    normalizedBrands: brands.length,
    nonMouseSourceRows: rows.filter(row => !row.inMouseScope).length,
    upstreamSupportClaimRows: rows.filter(row => row.upstreamClaimsSupport).length,
    localExactUsbCandidateRows: rows.filter(row => row.localAdapterCandidates.length).length,
    localAdapterUsbIdentities: LOCAL_ADAPTERS.length,
    rowsWithExactLabelVendorReferences: rows.filter(row => row.vendorSources.length).length,
    rowsWithBrandOnlySourceLeads: rows.filter(row => row.brandSourceLeads.length).length,
    excludedVendorPolicyRows: vendor.records.length - permittedVendor.length,
    reviewEntries: reviews.length,
    reviewedSourceRows: rows.filter(row => row.reviewIds.length).length,
    inspectedArtifactSourceRows: rows.filter(row =>
      ['artifact-inspected', 'protocol-reviewed'].includes(row.investigationStage)
    ).length,
    protocolReviewedSourceRows: rows.filter(row => row.investigationStage === 'protocol-reviewed').length,
    manualIdentityReviewRows: rows.filter(row => row.identityReview.length).length,
    unresolvedMouseSourceRows: rows.filter(row => row.inMouseScope && !row.hardwareVerified).length,
    hardwareVerifiedSourceRows: 0,
    directlyUsableGuarantees: 0
  };
  const byBrand = brands.map(brand => {
    const group = rows.filter(row => normalizeName(row.brand) === brand);
    return {
      brand,
      sourceRows: group.length,
      exactLabels: new Set(group.map(MODEL_KEY)).size,
      upstreamSupportClaimRows: group.filter(row => row.upstreamClaimsSupport).length,
      localExactUsbCandidateRows: group.filter(row => row.localAdapterCandidates.length).length,
      reviewedSourceRows: group.filter(row => row.reviewIds.length).length,
      unresolvedMouseSourceRows: group.filter(row => row.inMouseScope).length
    };
  });
  return {
    schemaVersion: 1,
    policyVersion: COVERAGE_VERSION,
    scope:
      'All retained OpenMouse source rows, including duplicates, spelling variants, connection variants and non-mouse exceptions. Catalog triage is not per-model driver download or hardware verification.',
    knownGaps: [
      'This ledger uses the protocol catalog commit recorded in its inputs and row provenance. Catalog refresh and review-pointer migration do not establish per-model hardware support; shared transport and protocol reply identities remain distinct. The historical 340-row snapshot is preserved separately under research/protocol-extraction/openmouse/locked-catalog.'
    ],
    safety: {
      hardwareWrites: false,
      pairingCommands: false,
      runtimePromotion: false,
      downloadedCodeExecution: false
    },
    inputDigest: sha256(stableJson(inputs)),
    inputs,
    counts,
    byBrand,
    localAdapterManifest: LOCAL_ADAPTERS,
    reviews,
    rows
  };
}

const cell = value =>
  String(value ?? '')
    .replace(/\|/g, '\\|')
    .replace(/[\r\n]/g, ' ')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
export function coverageMarkdown(report) {
  const out = [
    '# Driver coverage ledger',
    '',
    'Every retained OpenMouse snapshot row is included. Rows from different snapshots overlap and must not be added together as a unique model count.',
    '',
    `Source rows: **${report.counts.sourceRows}**. Mapped: **${report.counts.mappedSourceRows}**. Omitted: **${report.counts.omittedSourceRows}**. Exact normalized labels: **${report.counts.distinctExactNormalizedLabels}**.`,
    '',
    `Rows with local exact VID/PID candidates: **${report.counts.localExactUsbCandidateRows}**. Explicit source review entries: **${report.counts.reviewEntries}**, covering **${report.counts.reviewedSourceRows}** source rows. Rows with imported inspected artifact bytes: **${report.counts.inspectedArtifactSourceRows}**. Unresolved mouse rows: **${report.counts.unresolvedMouseSourceRows}**. Hardware-verified rows: **0**.`,
    '',
    '未逐型号下载核验。This is complete snapshot catalog coverage; inspection evidence is counted separately. Upstream supported status, an equal label, a brand download page, and a matching VID/PID do not establish a working Driverless adapter. No native pairing support is claimed.',
    '',
    ...report.knownGaps.map(gap => `Known coverage gap: ${gap}`),
    '',
    'The JSON ledger includes exact source pointers, USB declarations, connection distinctions, unresolved evidence, official source leads, review IDs and next actions for each row. The default sidecar records actual source research with explicit model and variant scope. Its notes retain download hashes and static-analysis limits; source-located entries do not claim original vendor bytes are included or hardware is verified.',
    '',
    '## Brands',
    '',
    '| Brand | Source rows | Exact labels | Upstream support claims | Local USB candidate rows | Reviewed | Unresolved mouse rows |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: |'
  ];
  for (const b of report.byBrand)
    out.push(
      `| ${cell(b.brand)} | ${b.sourceRows} | ${b.exactLabels} | ${b.upstreamSupportClaimRows} | ${b.localExactUsbCandidateRows} | ${b.reviewedSourceRows} | ${b.unresolvedMouseSourceRows} |`
    );
  out.push(
    '',
    '## Every source row',
    '',
    '| Source row | Brand | Model as listed | Connection declaration | Upstream status | Local exact USB candidate | Official source relation | Inspection stage | Next action |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |'
  );
  for (const row of report.rows) {
    const adapter =
      row.localAdapterCandidates
        .map(
          candidate => `${usbKey(candidate)} ${candidate.adapterId} (${candidate.mode}; descriptor pending)`
        )
        .join('; ') || 'None';
    const official = row.reviewedSources.length
      ? `[Scoped source review](${row.reviewedSources[0].url})`
      : row.vendorSources.length
        ? `${row.vendorSources.length} equal-label vendor declarations`
        : row.brandSourceLeads.length
          ? `${row.brandSourceLeads.length} brand leads only`
          : 'Unresolved';
    out.push(
      `| [${cell(row.id)}](${row.source.url}) | ${cell(row.brand)} | ${cell(row.model)} | ${cell(row.declaredConnection ?? row.connection)} | ${cell(row.upstreamStatus)} | ${cell(adapter)} | ${official} | ${row.investigationStage} | ${cell(row.nextAction)} |`
    );
  }
  return out.join('\n') + '\n';
}

// Keep byte-for-byte validation, but do not print two multi-megabyte ledgers
// through assert.equal's actual/expected fields when provenance changes.
export function assertCoverageOutput(actual, expected, target = 'research/generated/driver-coverage.json') {
  if (actual === expected) return;
  let changed = [];
  try {
    const oldInputs = new Map(JSON.parse(actual).inputs.map(input => [input.path, input.sha256]));
    const newInputs = new Map(JSON.parse(expected).inputs.map(input => [input.path, input.sha256]));
    changed = [...new Set([...oldInputs.keys(), ...newInputs.keys()])]
      .filter(file => oldInputs.get(file) !== newInputs.get(file))
      .sort();
  } catch {
    /* Malformed JSON or Markdown must still fail exact comparison. */
  }
  const detail = changed.length
    ? ` Changed inputs (${changed.length}): ${changed
        .slice(0, 12)
        .map(file => String(file).slice(0, 160))
        .join(', ')}${changed.length > 12 ? ', ...' : ''}.`
    : ' Content differs (including possible formatting or descriptor-scope changes).';
  throw new Error(
    `Coverage output is stale: ${target}. Committed SHA256=${sha256(actual)}; expected SHA256=${sha256(expected)}.${detail} After all source edits, run npm run driver:coverage, review both generated files, then npm run driver:coverage:check.`
  );
}

async function main(args) {
  let check = false;
  let reviewPath = DEFAULT_REVIEW_PATH;
  let outDir = 'research/generated';
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--check') check = true;
    else if (args[i] === '--reviews' && args[i + 1]) reviewPath = args[++i];
    else if (args[i] === '--out' && args[i + 1]) outDir = args[++i];
    else throw new Error(`Unknown argument: ${args[i]}`);
  }
  const buffers = await Promise.all(INPUT_PATHS.map(file => readFile(file)));
  const [live, supported, catalog, vendor] = buffers.map(buffer => JSON.parse(buffer));
  const inputs = [
    ...INPUT_PATHS.map((file, index) => ({ path: file, sha256: sha256(buffers[index]) })),
    ...ADAPTER_INPUTS
  ];
  let reviewDocument = null;
  const artifactBytes = new Map();
  if (reviewPath) {
    const bytes = await readFile(reviewPath);
    reviewDocument = JSON.parse(bytes);
    inputs.push({ path: reviewPath, sha256: sha256(bytes) });
    for (const review of reviewDocument.reviews ?? [])
      if (review.source?.localPath) {
        const file = review.source.localPath;
        if (
          !/^research\/artifacts\/[a-zA-Z0-9_./-]+$/.test(file) ||
          file.split('/').some(part => part === '..')
        )
          throw new Error('Invalid review artifact path');
        artifactBytes.set(file, await readFile(file));
      }
  }
  const report = buildCoverage({ live, supported, catalog, vendor, inputs, reviewDocument, artifactBytes });
  const files = {
    'driver-coverage.json': stableJson(report),
    'DRIVER-COVERAGE.md': coverageMarkdown(report)
  };
  if (!check) await mkdir(outDir, { recursive: true });
  for (const [filename, contents] of Object.entries(files)) {
    const target = path.join(outDir, filename);
    if (check) assertCoverageOutput(await readFile(target, 'utf8'), contents, target);
    else await writeFile(target, contents);
  }
  console.log(JSON.stringify({ check, ...report.counts }));
}

if (
  process.argv[1] &&
  [import.meta.url, new URL('../driver-coverage.mjs', import.meta.url).href].includes(
    pathToFileURL(path.resolve(process.argv[1])).href
  )
)
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
