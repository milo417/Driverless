import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, readFile, writeFile, rm, symlink, link} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {compareCatalogs, readSnapshot, main} from '../scripts/research/openmouse-snapshot-diff.mjs';

const repository = 'https://github.com/OpenMouse-Project/mouse-protocol';
const row = (id, commit, overrides = {}) => ({id, brand: 'Example', model: id, protocol: 'example', identifiers: [],
  identityKind: 'protocol-identity', sourceUrl: `${repository}/blob/${commit}/src/example/index.ts#L10`,
  upstreamVerified: null, upstreamStatus: 'not-stated', mouseLabStatus: 'catalog-only', ...overrides});
const catalog = (commit, entries) => ({schemaVersion: 1, repository, commit, records: entries.map(([id, fields]) => row(id, commit, fields)),
  counts: {records: entries.length, driverRegistryEntries: 0, discoveryFilters: 0}});
const a = 'a'.repeat(40), b = 'b'.repeat(40);

test('new, removed and semantic changes balance separately from source relocations', () => {
  const before = catalog(a, [['same'], ['gone'], ['range', {capabilities: {maxDpi: 26000}}], ['claim']]);
  const after = catalog(b, [['claim', {upstreamVerified: true, upstreamStatus: 'verified'}], ['range', {capabilities: {maxDpi: 42000}}], ['new'], ['same', {source: {line: 80}}]]);
  const result = compareCatalogs(before, after);
  assert.deepEqual(result.counts, {added: 1, removed: 1, changed: 2, unchanged: 1});
  assert.equal(result.changed.find(item => item.id === 'claim').after.mouseLabStatus, undefined);
  assert.deepEqual(result.changed.find(item => item.id === 'claim').fields, ['upstreamStatus', 'upstreamVerified']);
  assert.equal(result.counts.unchanged + result.counts.changed + result.counts.removed, before.records.length);
  assert.equal(result.counts.unchanged + result.counts.changed + result.counts.added, after.records.length);
  assert.ok(Object.values(result.safety).every(value => value === false));
  const reordered = structuredClone(after); reordered.records.reverse();
  assert.deepEqual(compareCatalogs(before, reordered), result);
});

test('shared USB identities remain separate and object key order does not create changes', () => {
  const before = catalog(a, [['one', {identifiers: [{vendorId: 1, productId: 2}], capabilities: {receiver: true, sensor: 'X'}}], ['two', {identifiers: [{vendorId: 1, productId: 2}]}]]);
  const after = catalog(b, [['one', {identifiers: [{productId: 2, vendorId: 1}], capabilities: {sensor: 'X', receiver: true}}], ['two', {identifiers: [{vendorId: 1, productId: 2}]}]]);
  assert.deepEqual(compareCatalogs(before, after).counts, {added: 0, removed: 0, changed: 0, unchanged: 2});
});

test('duplicate identities, wrong source commits and local support promotion cannot enter a snapshot diff', () => {
  const good = catalog(a, [['one']]);
  for (const change of [
    value => {value.records.push(value.records[0]); value.counts.records++;},
    value => {value.records[0].sourceUrl = `${repository}/blob/main/src/example.ts`;},
    value => {value.records[0].mouseLabStatus = 'verified';},
    value => {value.records[0].hardwareVerified = true;},
    value => {value.counts.records++;},
  ]) {
    const bad = structuredClone(good); change(bad);
    assert.throws(() => compareCatalogs(good, bad));
  }
});

test('CLI checks three-file lineage, hashes original bytes and preserves snapshot inputs', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'openmouse-snapshot-'));
  try {
    const before = path.join(root, 'before'), after = path.join(root, 'after');
    async function save(directory, data) {
      await mkdir(directory);
      for (const [name, document] of Object.entries({
        'openmouse-catalog.json': data,
        'openmouse-discovery.json': {schemaVersion: 1, repository, commit: data.commit, driverRegistry: [], filters: []},
        'openmouse-provenance.json': {schemaVersion: 1, repository, commit: data.commit, counts: data.counts},
      })) await writeFile(path.join(directory, name), `${JSON.stringify(document)}\n`);
    }
    await save(before, catalog(a, [['one']])); await save(after, catalog(b, [['one'], ['two']]));
    const input = await readFile(path.join(after, 'openmouse-catalog.json'));
    const out = path.join(root, 'diff.json');
    const result = await main(['--before', before, '--after', after, '--out', out]);
    assert.equal(result.counts.added, 1);
    assert.equal(result.inputFiles.after.length, 3);
    assert.match(result.inputFiles.after[0].sha256, /^[a-f0-9]{64}$/);
    assert.deepEqual(await readFile(path.join(after, 'openmouse-catalog.json')), input);
    await assert.rejects(main(['--before', before, '--after', after, '--out', path.join(after, 'openmouse-catalog.json')]), /overwrite/);
    const alias = path.join(root, 'alias.json');
    await symlink(path.join(after, 'openmouse-catalog.json'), alias);
    await assert.rejects(main(['--before', before, '--after', after, '--out', alias]), /overwrite/);
    const parentAlias = path.join(root, 'linked-directory');
    await symlink(after, parentAlias, 'junction');
    await assert.rejects(main(['--before', before, '--after', after, '--out', path.join(parentAlias, 'openmouse-catalog.json')]), /overwrite/);
    const hardAlias = path.join(root, 'hard-alias.json');
    await link(path.join(after, 'openmouse-catalog.json'), hardAlias);
    await main(['--before', before, '--after', after, '--out', hardAlias]);
    assert.deepEqual(await readFile(path.join(after, 'openmouse-catalog.json')), input);
    const discoveryFile = path.join(after, 'openmouse-discovery.json');
    const discovery = JSON.parse(await readFile(discoveryFile)); discovery.commit = a;
    await writeFile(discoveryFile, JSON.stringify(discovery));
    await assert.rejects(readSnapshot(after), /disagree/);
  } finally {await rm(root, {recursive: true, force: true});}
});

test('committed September snapshot keeps source claims separate and its exact diff reproducible', async () => {
  const root = path.resolve(import.meta.dirname, '..');
  const directory = path.join(root, 'research/protocol-extraction/openmouse/snapshots/2026-09-22');
  const before = await readSnapshot(path.join(root, 'data/upstream'));
  const after = await readSnapshot(directory);
  const saved = JSON.parse(await readFile(path.join(directory, 'diff.json')));
  assert.deepEqual(saved, {...compareCatalogs(before.catalog, after.catalog), inputFiles: {before: before.files, after: after.files}});
  assert.deepEqual(saved.counts, {added: 65, removed: 0, changed: 2, unchanged: 343});
  assert.equal(after.catalog.counts.records, 410);
  assert.equal(after.catalog.counts.driverRegistryEntries, 61);
  assert.deepEqual([after.catalog.counts.mouseDriverRegistryEntries, after.catalog.counts.keyboardDriverRegistryEntries,
    after.catalog.counts.excludedControllerRegistryEntries], [58, 2, 1]);
  assert.equal(after.catalog.counts.discoveryFilters, 424);
  const provenance = JSON.parse(await readFile(path.join(directory, 'openmouse-provenance.json')));
  assert.equal(provenance.identityVerification, 'exact-commit-archive');
  assert.equal(provenance.dependencies[0].commit, '52c7a36e133aa1c5b621fed6b388205f91eeeb26');
  for (const source of [provenance, ...provenance.dependencies]) {
    assert.match(source.archiveSha256, /^[a-f0-9]{64}$/);
    assert.ok(source.sourceFiles.some(file => file.path === 'package.json'));
  }
  assert.ok(after.catalog.records.every(record => record.mouseLabStatus === 'catalog-only' && record.brand !== 'Sony'));
  for (const productId of [0x1014, 0x1016, 0x1018]) assert.ok(after.catalog.records.some(record =>
    record.identityKind === 'receiver-or-accessory' && record.identifiers.some(id => id.vendorId === 0x3837 && id.productId === productId)));
});
