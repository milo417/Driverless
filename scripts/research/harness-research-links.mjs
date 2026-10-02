const freeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
};

const noGrant = evidenceLevel => ({
  evidenceLevel,
  modelCovered: false,
  hardwareVerified: false,
  runtimeGranted: false
});

export const RESEARCH_VARIANTS = freeze([
  {
    caseId: 'mchose-a7-v2-pro',
    componentId: 'mchose-a7-v2-pro',
    brand: 'MCHOSE',
    model: 'A7 V2 Pro',
    catalogDisposition: 'linked-protocol-identity',
    usb: [{ vendorId: 0x3837, productId: 0x4018, connection: 'wired-candidate' }],
    internalIdentity: {
      kind: 'protocol-reply-product-id',
      mouseProductId: 16408,
      hardwareEstablished: false
    },
    collection: { usagePages: [0xff01, 0xff0b], exactDescriptorEstablished: false },
    provenance: {
      artifactPath: 'research/artifacts/mchose-component.json',
      sourceSha256: 'ec61056f775349abd7e650466836c714d026d36ef314ef6b70b0de5d563e70b7'
    },
    boundary: noGrant('offline-codec')
  },
  {
    caseId: 'glorious-model-o-eternal',
    componentId: 'glorious-eternal',
    brand: 'Glorious',
    model: 'Model O Eternal',
    catalogDisposition: 'standalone-research-variant',
    usb: [{ vendorId: 0x3794, productId: 0xa000, connection: 'unknown' }],
    internalIdentity: null,
    collection: {
      profileData: { usagePage: 0xff01, usage: 1, reportId: 4, nativeBytes: 520 },
      profileQuery: { usagePage: 0xff00, usage: 1, reportId: 5, nativeBytes: 6 },
      notifications: { usagePage: 0xff02, usage: 1 }
    },
    provenance: {
      artifactPath: 'research/artifacts/glorious-framing-component.json',
      sourceSha256: '6b262a242637c5dd157a092106884a24430c44c1236e2e9a888b5728fcec5057'
    },
    boundary: noGrant('offline-framing-codec')
  },
  {
    caseId: 'attackshark-x3-pro-ch585',
    componentId: 'attackshark-ch585',
    brand: 'Attack Shark',
    model: 'Attack Shark X3 Pro',
    catalogDisposition: 'standalone-research-variant',
    variant: 'CH585/RY6608',
    usb: [{ vendorId: 0x3151, productId: 0x503a, connection: 'unknown' }],
    internalIdentity: { kind: 'command-8f-uint32le', value: 3015, required: true },
    collection: { usagePage: 0xffff, usage: 2, interfaceNumber: 2, reportId: 0, bodyBytes: 64 },
    provenance: {
      artifactPath: 'research/artifacts/attackshark-component.json',
      sourceSha256: '24b4e84d32aa65eaf8c2674541a66967c689ceb321d831cbbc8ef78bdc86ad6c'
    },
    boundary: noGrant('offline-codec')
  },
  {
    caseId: 'attackshark-x3-pro-pan1080',
    componentId: 'attackshark-pan1080',
    brand: 'Attack Shark',
    model: 'Attack Shark X3 Pro',
    catalogDisposition: 'standalone-research-variant',
    variant: 'Pan1080-8K',
    usb: [{ vendorId: 0x3151, productId: 0x402a, connection: 'unknown' }],
    internalIdentity: { kind: 'command-8f-uint32le', value: 1660, required: true },
    collection: { usagePage: 0xffff, usage: 2, interfaceNumber: 2, reportId: 0, bodyBytes: 64 },
    provenance: {
      artifactPath: 'research/artifacts/attackshark-pan1080-component.json',
      sourceSha256: '753069ef5049ab9780973f0a567dbd2403536729fed94867013d4b03da2ff3e5'
    },
    boundary: noGrant('offline-codec')
  },
  {
    caseId: 'gwolves-shared-receiver',
    brand: 'G-Wolves',
    model: 'Shared receiver identity',
    catalogDisposition: 'negative-evidence-only',
    usb: [{ vendorId: 0x33e4, productId: 0x3854, connection: 'shared-wireless-identity' }],
    internalIdentity: { kind: 'model-routing-identity', value: null, unresolved: true },
    collection: { exactDescriptorEstablished: false },
    provenance: {
      artifactPath: 'research/artifacts/gwolves-native-round2.json',
      sourceSha256: '661c2d2f1ceb16ae343091bf53447b516533c05fa72d9f4a62f3f2670ff7c477'
    },
    boundary: noGrant('negative-evidence-different-protocol-generation')
  },
  {
    caseId: 'steelseries-aerox-3',
    brand: 'SteelSeries',
    model: 'Aerox 3',
    catalogDisposition: 'linked-usb-product',
    usb: [{ vendorId: 0x1038, productId: 0x1836, connection: 'wired' }],
    internalIdentity: null,
    collection: {
      usagePage: 0xffc0,
      usage: 1,
      reportId: 0,
      inputBytes: 64,
      outputBytes: 64,
      featureBytes: 514
    },
    provenance: {
      artifactPath: 'research/artifacts/steelseries-aerox-component.json',
      sourceSha256: 'e7497935a528db2e4df740e57fb74e760e8ccfe272965d145aaaf288f689a7b1'
    },
    boundary: noGrant('source-byte-check-only')
  }
]);

const legacyArtifactPath = 'research/artifacts/gwolves-native-round2.json';
const legacyRecords = [
  [
    'vendor-public-catalog',
    'vendor-gwolves-6724b5b801567b',
    'HSK Lite',
    'vendor-declared-transport',
    0x7204,
    'wired',
    'wired'
  ],
  [
    'openmouse-mouse-protocol',
    'openmouse-ef14b7043b59d23ea8bb',
    'HTS Plus',
    'usb-product',
    0x5408,
    null,
    'wired'
  ],
  [
    'vendor-public-catalog',
    'vendor-gwolves-1a53cc60a40ec9',
    'HTS Plus',
    'vendor-declared-transport',
    0x5408,
    'wired',
    'wired'
  ],
  [
    'openmouse-mouse-protocol',
    'openmouse-9d9d5950b94ab4b13faf',
    'HTS Plus ACE',
    'usb-product',
    0x5404,
    null,
    'wired'
  ],
  [
    'vendor-public-catalog',
    'vendor-gwolves-015fc8be8962e6',
    'HTS Plus ACE',
    'vendor-declared-transport',
    0x5404,
    'wired',
    'wired'
  ],
  [
    'openmouse-mouse-protocol',
    'openmouse-5cd5d4c49d4153cf9476',
    'HSK Pro ACE',
    'usb-product',
    0x5804,
    null,
    'wired'
  ],
  [
    'vendor-public-catalog',
    'vendor-gwolves-d3c7343e06c914',
    'HSK Pro ACE',
    'vendor-declared-transport',
    0x5804,
    'wired',
    'wired'
  ],
  [
    'openmouse-mouse-protocol',
    'openmouse-b13245299f22efd595ce',
    'HSK Pro',
    'usb-product',
    0x5808,
    null,
    'wired'
  ],
  [
    'vendor-public-catalog',
    'vendor-gwolves-04fcc57db71ece',
    'HSK Pro',
    'vendor-declared-transport',
    0x5808,
    'wired',
    'wired'
  ],
  [
    'openmouse-mouse-protocol',
    'openmouse-5b5d08fdb1fb16f0bdeb',
    'HSK Plus',
    'usb-product',
    0x5908,
    null,
    'wired'
  ],
  [
    'vendor-public-catalog',
    'vendor-gwolves-c1ace926df15de',
    'HSK Plus',
    'vendor-declared-transport',
    0x5908,
    'wired',
    'wired'
  ],
  [
    'openmouse-mouse-protocol',
    'openmouse-b7ea0c4691a8c8f5d30a',
    'HTX ACE',
    'usb-product',
    0x5704,
    null,
    'wired'
  ],
  [
    'vendor-public-catalog',
    'vendor-gwolves-ff02bc8c971a04',
    'HTX ACE',
    'vendor-declared-transport',
    0x5704,
    'wired',
    'wired'
  ],
  ['openmouse-mouse-protocol', 'openmouse-b0913dbd20f9077fd458', 'HTX', 'usb-product', 0x5708, null, 'wired'],
  [
    'vendor-public-catalog',
    'vendor-gwolves-4f0ee8a75f21da',
    'HTX',
    'vendor-declared-transport',
    0x5708,
    'wired',
    'wired'
  ],
  [
    'vendor-public-catalog',
    'vendor-gwolves-3d342bbb6cb492',
    'HSK Lite',
    'vendor-declared-transport',
    0x7203,
    'wireless',
    'wireless'
  ],
  [
    'openmouse-mouse-protocol',
    'openmouse-678cc5685a736a71e07b',
    'HTS Plus ACE',
    'usb-product',
    0x5403,
    null,
    'wireless'
  ],
  [
    'vendor-public-catalog',
    'vendor-gwolves-6615b3771a3b4a',
    'HTS Plus ACE',
    'vendor-declared-transport',
    0x5403,
    'wireless-high-rate',
    'wireless'
  ],
  [
    'vendor-public-catalog',
    'vendor-gwolves-c6768e8a9fd8bd',
    'HTS Plus ACE',
    'vendor-declared-transport',
    0x5403,
    'wireless',
    'wireless'
  ],
  [
    'openmouse-mouse-protocol',
    'openmouse-4aded8c0a5ba988e4b89',
    'HSK Pro ACE',
    'usb-product',
    0x5803,
    null,
    'wireless'
  ],
  [
    'vendor-public-catalog',
    'vendor-gwolves-5a0b8a53a7dc3a',
    'HSK Pro ACE',
    'vendor-declared-transport',
    0x5803,
    'wireless',
    'wireless'
  ],
  [
    'vendor-public-catalog',
    'vendor-gwolves-6fd8d27f9512da',
    'HSK Pro ACE',
    'vendor-declared-transport',
    0x5803,
    'wireless-high-rate',
    'wireless'
  ],
  [
    'openmouse-mouse-protocol',
    'openmouse-50bdc52b97d4a40c7ef7',
    'HTX ACE',
    'usb-product',
    0x5703,
    null,
    'wireless'
  ],
  [
    'vendor-public-catalog',
    'vendor-gwolves-7ed1665dcfb8df',
    'HTX ACE',
    'vendor-declared-transport',
    0x5703,
    'wireless-high-rate',
    'wireless'
  ],
  [
    'vendor-public-catalog',
    'vendor-gwolves-a666142978dfa0',
    'HTX ACE',
    'vendor-declared-transport',
    0x5703,
    'wireless',
    'wireless'
  ]
].map(([sourceId, recordId, model, identityKind, productId, declaredConnection, endpointConnection]) => ({
  sourceId,
  recordId,
  brand: 'G-Wolves',
  model,
  identityKind,
  productId,
  declaredConnection,
  endpointConnection
}));

const sharedRecords = [
  ['openmouse-mouse-protocol', 'openmouse-884ec7470b04be948dac', 'HTX Ultra', 'usb-product', null],
  [
    'vendor-public-catalog',
    'vendor-gwolves-2ada7faf4c3a58',
    'Fenrir Pro',
    'vendor-declared-transport',
    'wireless'
  ],
  [
    'vendor-public-catalog',
    'vendor-gwolves-8bd534278d27a0',
    'Fenrir Pro',
    'vendor-declared-transport',
    'wireless-high-rate'
  ],
  [
    'vendor-public-catalog',
    'vendor-gwolves-3a3c3dda3b896b',
    'HTS Plus',
    'vendor-declared-transport',
    'wireless-high-rate'
  ],
  [
    'vendor-public-catalog',
    'vendor-gwolves-727b54f9aba33c',
    'HTS Plus',
    'vendor-declared-transport',
    'wireless'
  ],
  [
    'vendor-public-catalog',
    'vendor-gwolves-80b3324776fb45',
    'HTS Plus',
    'vendor-declared-transport',
    'wireless-high-rate'
  ],
  [
    'vendor-public-catalog',
    'vendor-gwolves-899d14dcdefefa',
    'HTS Plus',
    'vendor-declared-transport',
    'wireless'
  ],
  [
    'vendor-public-catalog',
    'vendor-gwolves-b8d2d3a7da7bd0',
    'HTS Plus Pro',
    'vendor-declared-transport',
    'wireless'
  ],
  [
    'vendor-public-catalog',
    'vendor-gwolves-d689033b7e4504',
    'HTS Plus Pro',
    'vendor-declared-transport',
    'wireless-high-rate'
  ],
  [
    'vendor-public-catalog',
    'vendor-gwolves-7021e6649bf8f7',
    'HTX Mini',
    'vendor-declared-transport',
    'wireless-high-rate'
  ],
  [
    'vendor-public-catalog',
    'vendor-gwolves-80e7c896529822',
    'HTX Mini',
    'vendor-declared-transport',
    'wireless'
  ],
  ['vendor-public-catalog', 'vendor-gwolves-10a9f9aec56385', 'HTXU', 'vendor-declared-transport', 'wireless'],
  [
    'vendor-public-catalog',
    'vendor-gwolves-50c067f5299076',
    'HTXU',
    'vendor-declared-transport',
    'wireless-high-rate'
  ],
  ['vendor-public-catalog', 'vendor-gwolves-db536079070306', 'HTXU', 'vendor-declared-transport', 'wireless'],
  [
    'vendor-public-catalog',
    'vendor-gwolves-e766cbc857bd38',
    'HTXU',
    'vendor-declared-transport',
    'wireless-high-rate'
  ],
  [
    'vendor-public-catalog',
    'vendor-gwolves-2c73498a413c7f',
    'Lycan',
    'vendor-declared-transport',
    'wireless'
  ],
  [
    'vendor-public-catalog',
    'vendor-gwolves-83a385c168ea53',
    'Lycan',
    'vendor-declared-transport',
    'wireless'
  ],
  [
    'vendor-public-catalog',
    'vendor-gwolves-8e777be857f84e',
    'Lycan',
    'vendor-declared-transport',
    'wireless-high-rate'
  ],
  [
    'vendor-public-catalog',
    'vendor-gwolves-d2a1d957c9a4b2',
    'Lycan',
    'vendor-declared-transport',
    'wireless-high-rate'
  ],
  ['vendor-public-catalog', 'vendor-gwolves-345cd3a6a3054b', 'WARG', 'vendor-declared-transport', 'wireless'],
  [
    'vendor-public-catalog',
    'vendor-gwolves-56e1815ebc89e0',
    'WARG',
    'vendor-declared-transport',
    'wireless-high-rate'
  ]
].map(([sourceId, recordId, model, identityKind, declaredConnection]) => ({
  sourceId,
  recordId,
  brand: 'G-Wolves',
  model,
  identityKind,
  productId: 0x3854,
  declaredConnection
}));

const hasUsb = (row, vendorId, productId) =>
  Array.isArray(row.identifiers) &&
  row.identifiers.some(
    identifier => identifier?.vendorId === vendorId && identifier?.productId === productId
  );
const matches = (row, spec) =>
  row?.sourceId === spec.sourceId &&
  row.recordId === spec.recordId &&
  row.brand === spec.brand &&
  row.model === spec.model &&
  row.identityKind === spec.identityKind &&
  row.declaredConnection === spec.declaredConnection &&
  hasUsb(row, 0x33e4, spec.productId);
const link = fields =>
  freeze({
    ...fields,
    scope: 'research-evidence-only',
    provenance: { artifactPath: fields.artifactPath },
    modelCovered: false,
    hardwareVerified: false,
    runtimeGranted: false
  });

/** Return immutable evidence links for one retained inventory source row. */
export function researchLinksForRow(row) {
  const links = [];
  if (
    row?.sourceId === 'openmouse-mouse-protocol' &&
    row.recordId === 'openmouse-fb62eab9b7e5bbe85e13' &&
    row.brand === 'MCHOSE' &&
    row.model === 'A7 V2 Pro' &&
    row.identityKind === 'protocol-identity' &&
    Array.isArray(row.identifiers) &&
    row.identifiers.length === 0 &&
    row.protocolIdentity?.mouseProductId === 16408
  ) {
    links.push(
      link({
        caseId: 'mchose-a7-v2-pro',
        componentId: 'mchose-a7-v2-pro',
        artifactPath: 'research/artifacts/mchose-component.json',
        basis: 'source-product-link',
        identityBasis: 'protocol-identity-16408-not-usb'
      })
    );
  }
  if (
    row?.sourceId === 'openmouse-mouse-protocol' &&
    row.recordId === 'openmouse-210ad3ce6de391d0d918' &&
    row.brand === 'SteelSeries' &&
    row.model === 'Aerox 3' &&
    row.identityKind === 'usb-product' &&
    hasUsb(row, 0x1038, 0x1836)
  ) {
    links.push(
      link({
        caseId: 'steelseries-aerox-3',
        artifactPath: 'research/artifacts/steelseries-aerox-component.json',
        basis: 'source-product-link',
        identityBasis: 'exact-brand-model-usb'
      })
    );
  }
  const legacy = legacyRecords.find(spec => matches(row, spec));
  if (legacy)
    links.push(
      link({
        caseId: 'gwolves-shared-receiver',
        artifactPath: legacyArtifactPath,
        basis: 'legacy-protocol-endpoint-only',
        endpointConnection: legacy.endpointConnection
      })
    );
  const shared = sharedRecords.find(spec => matches(row, spec));
  if (shared)
    links.push(
      link({
        caseId: 'gwolves-shared-receiver',
        artifactPath: legacyArtifactPath,
        basis: 'negative-evidence/shared-identity-unresolved'
      })
    );
  return freeze(links);
}
