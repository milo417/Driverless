import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { openTestDatabase } from './helpers/test-database.mjs';
import { importCompatibility, listCompatibility } from '../server/compatibility.mjs';
import { handleApi } from '../server/api.mjs';

// Loader logic is real; unrelated adapter imports are not needed here.
const source =
  readFileSync(new URL('../lib/catalog-view.ts', import.meta.url), 'utf8').replace(/^import .*$/gm, '') +
  '\n';
const compiled = ts.transpileModule('const ADAPTER_CANDIDATES=[];\n' + source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 }
}).outputText;
const { loadCompleteCatalog } = await import(
  `data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`
);
const fixture = (id, count = 1) => ({
  schemaVersion: 1,
  id,
  repository: 'https://example.test/catalog',
  commit: 'a'.repeat(40),
  fetchedAt: '2026-09-01T00:00:00.000Z',
  license: { notice: 'x'.repeat(2048) },
  records: Array.from({ length: count }, (_, index) => ({
    id: `record-${index}`,
    brand: 'Example',
    model: `Mouse ${String(index).padStart(4, '0')}`,
    protocol: 'fixture',
    identifiers: [{ vendorId: 1, productId: index }],
    sourceUrl: 'https://example.test/source',
    upstreamStatus: 'not-stated',
    upstreamVerified: null,
    mouseLabStatus: 'catalog-only'
  }))
});
const page = (values = {}) => new URLSearchParams({ limit: '1', ...values });
// A two-page catalog: 201 devices under one revision.
const revision = `sha256:${'a'.repeat(64)}`;
const records = Array.from({ length: 201 }, (_, id) => ({ id: String(id), sourceId: 'a' }));
const response = offset => ({
  devices: records.slice(offset, offset + 200),
  catalogRevision: revision,
  stats: { devices: 201, sources: 1, upstreamVerified: 0 },
  pagination: { offset, limit: 200, total: 201, hasMore: offset === 0 }
});

test('B04-010: catalog pages carry the revision and global source count but no source metadata', async () => {
  const DB = await openTestDatabase();
  try {
    for (let i = 0; i < 12; i++)
      await importCompatibility(DB, fixture(`source-${String(i).padStart(2, '0')}`, i === 11 ? 0 : 1));
    const first = await listCompatibility(DB, page());
    assert.equal(first.stats.sources, 12);
    assert.equal(first.pagination.total, 11);
    assert.match(first.catalogRevision, /^sha256:[a-f0-9]{64}$/);
    assert.deepEqual(Object.keys(first).sort(), ['catalogRevision', 'devices', 'pagination', 'stats']);
    const size = Buffer.byteLength(JSON.stringify(first));
    for (let i = 12; i < 36; i++)
      await importCompatibility(DB, fixture(`source-${String(i).padStart(2, '0')}`));
    const larger = await listCompatibility(DB, page());
    assert.equal(larger.stats.sources, 36);
    assert.ok(Buffer.byteLength(JSON.stringify(larger)) < size + 200);
    console.log(
      JSON.stringify({
        smallSources: 12,
        largeSources: 36,
        smallResponseBytes: size,
        largeResponseBytes: Buffer.byteLength(JSON.stringify(larger))
      })
    );
  } finally {
    await DB.close();
  }
});

test('B04-010: an invalid revision is rejected and only /api/v1/compatibility serves the catalog', async () => {
  const DB = await openTestDatabase();
  try {
    await importCompatibility(DB, fixture('fixture'));
    await assert.rejects(listCompatibility(DB, new URLSearchParams('catalogRevision=bad')), { status: 400 });
    const response = await handleApi(new Request(`https://example.test/api/v1/compatibility?${page()}`), {
      DB
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).stats.sources, 1);
    assert.equal(
      (await handleApi(new Request(`https://example.test/api/compatibility?${page()}`), { DB })).status,
      404
    );
  } finally {
    await DB.close();
  }
});

test('B04-010: filtered pages retain global source count and unseen-source changes invalidate the revision', async () => {
  const DB = await openTestDatabase();
  try {
    await importCompatibility(DB, fixture('a'));
    await importCompatibility(DB, fixture('z-empty', 0));
    const first = await listCompatibility(DB, page({ query: 'absent' }));
    assert.equal(first.devices.length, 0);
    assert.equal(first.stats.sources, 2);
    const change = fixture('z-empty', 0);
    change.license.notice = 'changed';
    await importCompatibility(DB, change);
    const second = await listCompatibility(DB, page({ query: 'absent' }));
    assert.notEqual(first.catalogRevision, second.catalogRevision);
    await assert.rejects(listCompatibility(DB, page({ catalogRevision: first.catalogRevision })), {
      status: 409
    });
  } finally {
    await DB.close();
  }
});

test('B04-010: revision fencing rejects an import during page construction', async () => {
  const DB = await openTestDatabase();
  try {
    await importCompatibility(DB, fixture('a'));
    let changed = false;
    const wrapped = {
      async query(sql, values) {
        const result = await DB.query(sql, values);
        if (sql.includes('SELECT d.source_id,d.record_json') && !changed) {
          changed = true;
          await importCompatibility(DB, { ...fixture('a'), commit: 'b'.repeat(40) });
        }
        return result;
      }
    };
    await assert.rejects(listCompatibility(wrapped, page()), { status: 409 });
  } finally {
    await DB.close();
  }
});

test('B04-010: the loader pins the first page revision and rejects revision changes', async () => {
  const DB = await openTestDatabase();
  try {
    await importCompatibility(DB, fixture('many', 205));
    await importCompatibility(DB, fixture('z-empty', 0));
    const calls = [];
    const complete = await loadCompleteCatalog(params => {
      calls.push(params);
      return listCompatibility(DB, params);
    });
    assert.equal(complete.devices.length, 205);
    assert.equal(complete.stats.sources, 2);
    assert.equal(complete.pagination.hasMore, false);
    assert.deepEqual(
      calls.map(p => [...p.keys()]),
      [
        ['limit', 'offset'],
        ['limit', 'offset', 'catalogRevision']
      ]
    );
    assert.equal(calls[1].get('catalogRevision'), complete.catalogRevision);
    let calls2 = 0;
    await assert.rejects(
      loadCompleteCatalog(async params => {
        if (calls2++) await importCompatibility(DB, { ...fixture('z-empty', 0), commit: 'c'.repeat(40) });
        return listCompatibility(DB, params);
      }),
      /changed|变更|变化|改变|更新/i
    );
  } finally {
    await DB.close();
  }
  for (const kind of ['duplicate', 'gap', 'revision', 'offset'])
    await assert.rejects(
      loadCompleteCatalog(async params => {
        const offset = Number(params.get('offset'));
        const r = response(offset);
        if (offset) {
          if (kind === 'duplicate') r.devices = [records[0]];
          if (kind === 'gap') r.devices = [];
          if (kind === 'revision') r.catalogRevision = `sha256:${'b'.repeat(64)}`;
          if (kind === 'offset') r.pagination.offset++;
        }
        return r;
      }),
      /Incomplete|changed/,
      kind
    );
});
