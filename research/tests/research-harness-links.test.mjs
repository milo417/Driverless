import assert from 'node:assert/strict';
import test from 'node:test';
import {RESEARCH_VARIANTS, researchLinksForRow} from '../../scripts/research/harness-research-links.mjs';

const usb = (vendorId, productId) => [{vendorId, productId}];
const base = overrides => ({
  sourceId: 'openmouse-mouse-protocol', recordId: 'irrelevant', brand: 'Fixture', model: 'Fixture',
  identityKind: 'usb-product', identifiers: [], protocolIdentity: null, declaredConnection: null,
  source: {path: 'data/upstream/openmouse-catalog.json'}, ...overrides,
});

test('six research variants retain distinct identities and grant no model, hardware or runtime coverage', () => {
  assert.equal(RESEARCH_VARIANTS.length, 6);
  assert.equal(new Set(RESEARCH_VARIANTS.map(item => item.caseId)).size, 6);
  const attack = RESEARCH_VARIANTS.filter(item => item.brand === 'Attack Shark');
  assert.equal(attack.length, 2);
  assert.equal(new Set(attack.map(item => item.variant)).size, 2);
  assert.equal(new Set(attack.map(item => item.usb[0].productId)).size, 2);
  assert.equal(new Set(attack.map(item => item.internalIdentity.value)).size, 2);
  assert.ok(RESEARCH_VARIANTS.every(item => item.boundary.modelCovered === false
    && item.boundary.hardwareVerified === false && item.boundary.runtimeGranted === false));
  assert.ok(Object.isFrozen(RESEARCH_VARIANTS));
  assert.ok(Object.isFrozen(RESEARCH_VARIANTS[0].usb));
});

test('MCHOSE joins only its exact protocol identity and never treats protocol PID as USB', () => {
  const row = base({
    recordId: 'openmouse-fb62eab9b7e5bbe85e13', brand: 'MCHOSE', model: 'A7 V2 Pro',
    identityKind: 'protocol-identity', protocolIdentity: {mouseProductId: 16408}, identifiers: [],
  });
  const links = researchLinksForRow(row);
  assert.equal(links.length, 1);
  assert.deepEqual(links[0], {
    caseId: 'mchose-a7-v2-pro', componentId: 'mchose-a7-v2-pro',
    artifactPath: 'research/artifacts/mchose-component.json', basis: 'source-product-link',
    identityBasis: 'protocol-identity-16408-not-usb', scope: 'research-evidence-only',
    provenance: {artifactPath: 'research/artifacts/mchose-component.json'},
    modelCovered: false, hardwareVerified: false, runtimeGranted: false,
  });
  assert.ok(Object.isFrozen(links));
  assert.deepEqual(researchLinksForRow({...row, identityKind: 'usb-product', identifiers: usb(0x3837, 0x4018)}), []);
  assert.deepEqual(researchLinksForRow({...row, protocolIdentity: {mouseProductId: 16419}}), []);
  assert.deepEqual(researchLinksForRow({...row, recordId: 'openmouse-1e586f5ad95c5824d5a1'}), []);
});

test('Aerox requires exact source product, label and USB while staying source-only', () => {
  const row = base({
    recordId: 'openmouse-210ad3ce6de391d0d918', brand: 'SteelSeries', model: 'Aerox 3',
    identityKind: 'usb-product', identifiers: usb(0x1038, 0x1836),
  });
  const [link] = researchLinksForRow(row);
  assert.equal(link.basis, 'source-product-link');
  assert.equal(Object.hasOwn(link, 'componentId'), false);
  assert.equal(link.hardwareVerified, false);
  assert.equal(link.runtimeGranted, false);
  assert.deepEqual(researchLinksForRow({...row, model: 'Aerox 5'}), []);
  assert.deepEqual(researchLinksForRow({...row, identifiers: usb(0x1038, 0x1837)}), []);
});

test('G-Wolves old-generation rows get endpoint evidence without linking the current HTX codec', () => {
  const legacy = base({
    recordId: 'openmouse-ef14b7043b59d23ea8bb', brand: 'G-Wolves', model: 'HTS Plus',
    identityKind: 'usb-product', identifiers: usb(0x33e4, 0x5408),
  });
  const [link] = researchLinksForRow(legacy);
  assert.equal(link.basis, 'legacy-protocol-endpoint-only');
  assert.equal(link.endpointConnection, 'wired');
  assert.equal(Object.hasOwn(link, 'componentId'), false);
  assert.equal(link.runtimeGranted, false);
  assert.deepEqual(researchLinksForRow({...legacy, identifiers: usb(0x33e4, 0x5618)}), []);
});

test('shared 3854 identities receive only unresolved negative evidence across generations', () => {
  const shared = base({
    recordId: 'openmouse-884ec7470b04be948dac', brand: 'G-Wolves', model: 'HTX Ultra',
    identityKind: 'usb-product', identifiers: usb(0x33e4, 0x3854),
  });
  const [link] = researchLinksForRow(shared);
  assert.equal(link.caseId, 'gwolves-shared-receiver');
  assert.equal(link.basis, 'negative-evidence/shared-identity-unresolved');
  assert.equal(Object.hasOwn(link, 'componentId'), false);
  assert.equal(link.modelCovered, false);
  assert.equal(link.hardwareVerified, false);
  assert.equal(link.runtimeGranted, false);
  assert.deepEqual(researchLinksForRow({...shared, identifiers: usb(0x33e4, 0x5618)}), []);
});

test('all 25 confirmed legacy source records link and unrelated or altered source rows do not', async () => {
  const {readFile} = await import('node:fs/promises');
  const openmouse = JSON.parse(await readFile(new URL('../../data/upstream/openmouse-catalog.json', import.meta.url)));
  const vendor = JSON.parse(await readFile(new URL('../../data/upstream/vendor-catalog.json', import.meta.url)));
  const rows = [openmouse, vendor].flatMap(document => document.records.map(record => base({
    sourceId: document.id, recordId: record.id, brand: record.brand, model: record.model,
    identityKind: record.identityKind, identifiers: record.identifiers ?? [],
    protocolIdentity: record.protocolIdentity ?? record.capabilities?.protocolIdentity ?? record.capabilities?.cidMid ?? record.capabilities?.deviceId ?? null,
    declaredConnection: record.declaredConnection ?? record.capabilities?.declaredConnection ?? null,
  })));
  const legacyLinks = rows.flatMap(row => researchLinksForRow(row)).filter(link => link.basis === 'legacy-protocol-endpoint-only');
  const sharedLinks = rows.flatMap(row => researchLinksForRow(row)).filter(link => link.basis === 'negative-evidence/shared-identity-unresolved');
  assert.equal(legacyLinks.length, 25);
  assert.equal(sharedLinks.length, 21);
  const sample = rows.find(row => row.recordId === 'vendor-gwolves-6fd8d27f9512da');
  assert.equal(researchLinksForRow(sample)[0].endpointConnection, 'wireless');
  assert.deepEqual(researchLinksForRow({...sample, declaredConnection: 'wireless'}), []);
  assert.deepEqual(researchLinksForRow({...sample, sourceId: 'lookalike-source'}), []);
});
