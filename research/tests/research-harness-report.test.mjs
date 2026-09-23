import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAllResearchReport, allResearchMarkdown } from '../../scripts/research/harness-report.mjs';

const row = (sourceKey, extra = {}) => ({
  sourceKey, sourceKind: 'catalog', scope: 'current', brand: 'Fixture', model: sourceKey,
  classification: 'mouse-candidate', identityKind: 'usb-product', identifiers: [], protocolClues: [], runtimeCandidates: [], ...extra,
});
const inventory = rows => ({ rows, groups: [], counts: { rows: rows.length, sourceRows: rows.filter(item => item.sourceKind !== 'local-adapter').length, localAdapterRows: rows.filter(item => item.sourceKind === 'local-adapter').length, bySource: {} } });

test('shared component results preserve every model candidate without granting model or hardware coverage', () => {
  const candidate = { adapterId: 'koone-wired-config', vendorId: 0x373e, productId: 0x006a };
  const input = inventory([
    row('model-a', { identifiers: [candidate], runtimeCandidates: [candidate] }),
    row('model-b', { sourceKind: 'local-adapter', identifiers: [candidate], runtimeCandidates: [candidate] }),
  ]);
  const result = buildAllResearchReport(input, [{ id: 'koone', status: 'passed', value: { counts: { tests: 3 } } }], []);
  assert.equal(result.workItems.length, 2);
  assert.equal(result.models.length, 2);
  assert.equal(result.components.find(item => item.id === 'koone').result.value.counts.tests, 3);
  assert.equal(result.components.find(item => item.id === 'koone').linkedRows, 2);
  assert.equal(result.counts.plannedRows, 2);
  assert.equal(result.counts.plannedSourceRows, 1);
  for (const item of result.workItems) {
    assert.equal(item.stage, 'runtime-candidate-unverified');
    assert.equal(item.components[0].checkStatus, 'passed');
    assert.equal(item.components[0].modelIdentityVerified, false);
    assert.equal(item.hardwareVerifiedByThisRun, false);
    assert.equal(item.runtimePromotedByThisRun, false);
  }
});

test('source protocol names, unknown labels and non-mouse rows cannot become runtime components', () => {
  const input = inventory([
    row('clue-only', { protocolClues: ['koone-wired-config'] }),
    row('unclassified', { classification: 'unknown' }),
    row('keyboard', { classification: 'non-mouse' }),
  ]);
  const result = buildAllResearchReport(input, [{ id: 'koone', status: 'passed' }], []);
  assert.ok(result.workItems.every(item => item.components.length === 0));
  assert.deepEqual(result.workItems.map(item => item.stage), ['identity-needed', 'classification-needed', 'non-mouse-retained']);
  assert.equal(result.sourceDeclaredProtocols[0].basis, 'source-declaration-only');
  assert.equal(result.counts.plannedSourceRows, 3);
  assert.equal(result.counts.omittedSourceRows, 0);
  assert.match(allResearchMarkdown(result), /keyboard/);
});

test('a newly registered runtime adapter without a harness component cannot be silently omitted', () => {
  const input = inventory([row('new-adapter', { runtimeCandidates: [{ adapterId: 'unregistered-family' }] })]);
  assert.throws(() => buildAllResearchReport(input, [], []), /no harness component/);
});

test('duplicate source provenance is rejected rather than counted twice', () => {
  assert.throws(() => buildAllResearchReport(inventory([row('same'), row('same')]), [], []), /source keys must be unique/);
});

test('protocol identifiers remain identity work and failed evidence is not labeled unrun', () => {
  const input = inventory([row('protocol-only', { identityKind: 'protocol-identity', identifiers: [{ vendorId: 0x3434, productId: 0xd029 }] })]);
  const result = buildAllResearchReport(input, [], [{ id: 'mchose-a7-v2-pro', error: 'Missing source' }]);
  assert.equal(result.workItems[0].stage, 'identity-needed');
  assert.ok(result.workItems[0].missing.includes('exact-usb-and-connection-needed'));
  assert.equal(result.researchVariants.find(item => item.caseId === 'mchose-a7-v2-pro').checkStage, 'check-failed');
});
