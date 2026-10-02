import test from 'node:test';
import assert from 'node:assert/strict';
import { openTestDatabase } from '../tests/helpers/test-database.mjs';
import { importCompatibility, listCompatibility } from './compatibility.mjs';
import { handleApi } from './api.mjs';

export const catalogFixture = () => ({
  schemaVersion: 1,
  id: 'test-public-source',
  repository: 'https://github.com/example/protocol',
  commit: 'a'.repeat(40),
  fetchedAt: '2026-09-06T00:00:00.000Z',
  license: { status: 'not-declared' },
  records: [
    {
      id: 'model-1',
      brand: 'Example',
      model: '100% mouse',
      protocol: 'test-protocol',
      identifiers: [
        { vendorId: 1234, productId: 1 },
        { vendorId: 1234, productId: 2 }
      ],
      sourceUrl: 'https://github.com/example/protocol/blob/main/catalog.ts',
      upstreamStatus: 'verified',
      upstreamVerified: true,
      mouseLabStatus: 'catalog-only',
      capabilities: { dpi: true },
      evidence: [],
      source: {}
    },
    {
      id: 'model-2',
      brand: 'Other',
      model: 'Mouse B',
      protocol: 'test-protocol',
      identifiers: [{ vendorId: 1234, productId: 1 }],
      sourceUrl: 'https://github.com/example/protocol/blob/main/catalog.ts',
      upstreamStatus: 'not-stated',
      upstreamVerified: null,
      mouseLabStatus: 'catalog-only',
      capabilities: {},
      evidence: [],
      source: {}
    }
  ]
});

// The source metadata an import stored, which the catalog API does not return.
async function storedSource(DB, id) {
  return JSON.parse(
    (await DB.query('SELECT metadata_json FROM compatibility_sources WHERE id=$1', [id])).rows[0]
      .metadata_json
  );
}

test('catalog import is idempotent, separately attributed, and never creates reports', async () => {
  const DB = await openTestDatabase();
  try {
    const fixture = catalogFixture();
    assert.equal((await importCompatibility(DB, fixture)).unchanged, false);
    assert.equal((await importCompatibility(DB, fixture)).unchanged, true);
    const catalog = await listCompatibility(DB);
    assert.equal(catalog.devices.length, 2);
    assert.equal(catalog.stats.upstreamVerified, 1);
    const source = await storedSource(DB, fixture.id);
    assert.equal(source.license.status, 'not-declared');
    assert.equal(source.commit, fixture.commit);
    assert.equal((await DB.query('SELECT COUNT(*) AS count FROM devices')).rows[0].count, 0);
    assert.equal((await DB.query('SELECT COUNT(*) AS count FROM reports')).rows[0].count, 0);
    const publicResponse = await handleApi(new Request('https://example.test/api/v1/compatibility'), { DB });
    assert.equal(publicResponse.status, 200);
  } finally {
    await DB.close();
  }
});

test('catalog updates replace only that source; invalid snapshots leave prior data intact', async () => {
  const DB = await openTestDatabase();
  try {
    const first = catalogFixture();
    const second = { ...catalogFixture(), id: 'second-source' };
    await importCompatibility(DB, first);
    await importCompatibility(DB, second);
    first.records.pop();
    first.commit = 'b'.repeat(40);
    await importCompatibility(DB, first);
    assert.equal((await listCompatibility(DB)).stats.devices, 3);
    await assert.rejects(
      importCompatibility(DB, { ...first, records: [first.records[0], first.records[0]] }),
      /Duplicate/
    );
    await assert.rejects(
      importCompatibility(DB, { ...first, records: [{ ...first.records[0], mouseLabStatus: 'validated' }] })
    );
    assert.equal((await listCompatibility(DB)).stats.devices, 3);
  } finally {
    await DB.close();
  }
});

test('catalog search, USB ambiguity, pagination and literal wildcard handling', async () => {
  const DB = await openTestDatabase();
  try {
    await importCompatibility(DB, catalogFixture());
    const search = query => listCompatibility(DB, new URLSearchParams(query));
    assert.equal((await search('vendorId=1234&productId=1')).devices.length, 2);
    assert.equal((await search('vendorId=0x04D2&productId=2')).devices.length, 1);
    assert.equal((await search('query=100%25')).devices.length, 1);
    assert.equal((await search('query=%25')).devices.length, 1);
    assert.equal((await search('query=_')).devices.length, 0);
    assert.equal((await search('brand=EXAMPLE&verified=true')).devices.length, 1);
    assert.equal((await search('limit=1')).pagination.hasMore, true);
    assert.equal((await search('limit=1&offset=1')).pagination.hasMore, false);
    for (const query of [
      'limit=0',
      'offset=-1',
      'verified=yes',
      'vendorId=65536',
      'limit=999999',
      'brand=' + 'a'.repeat(241)
    ])
      await assert.rejects(search(query), { status: 400 });
  } finally {
    await DB.close();
  }
});

test('vendor snapshots carry a content revision without fabricating a Git repository or commit', async () => {
  const DB = await openTestDatabase();
  try {
    const fixture = {
      ...catalogFixture(),
      id: 'vendor-source',
      sourceKind: 'vendor-public-snapshot',
      repository: null,
      commit: null,
      revision: `sha256:${'b'.repeat(64)}`,
      sourceUrls: ['https://vendor.example/driver']
    };
    assert.equal((await importCompatibility(DB, fixture)).commit, null);
    const source = await storedSource(DB, fixture.id);
    assert.equal(source.repository, null);
    assert.equal(source.commit, null);
    assert.equal(source.revision, fixture.revision);
    assert.equal((await importCompatibility(DB, fixture)).unchanged, true);
    await assert.rejects(importCompatibility(DB, { ...fixture, revision: undefined }));
    await assert.rejects(importCompatibility(DB, { ...fixture, commit: 'c'.repeat(40) }));
    await assert.rejects(importCompatibility(DB, { ...fixture, sourceKind: 'git-repository' }));
    assert.equal((await listCompatibility(DB)).stats.devices, 2);
  } finally {
    await DB.close();
  }
});
