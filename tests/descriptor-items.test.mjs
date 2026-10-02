import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false }
});
after(() => vite.close());
const { reportItemBytes, reportBytes } = await vite.ssrLoadModule('/lib/protocols/core/descriptor.ts');
const report = (reportSize, reportCount) => ({ items: [{ reportSize, reportCount }] });

test('family item capacity retains the fixed 4096 per-item count bound', () => {
  assert.equal(reportItemBytes(report(32, 4096)), 16384);
  assert.equal(reportItemBytes(report(8, 1025)), 1025);
  assert.equal(reportBytes(report(8, 1025)), -1, 'the existing 1024 contract stays separate');
  assert.equal(
    reportItemBytes({
      items: [
        { reportSize: 1, reportCount: 7 },
        { reportSize: 1, reportCount: 1 }
      ]
    }),
    1
  );
  assert.equal(reportItemBytes(report(1, 7)), -1);
  for (const value of [0, -1, 4097, 1.5, NaN, Infinity, '1', undefined]) {
    assert.equal(reportItemBytes(report(8, value)), -1);
  }
  for (const value of [0, -1, 33, 1.5, NaN, Infinity, '8', undefined]) {
    assert.equal(reportItemBytes(report(value, 1)), -1);
  }
  assert.equal(reportItemBytes({ items: [null] }), -1);
  assert.equal(reportItemBytes({ items: new Array(1) }), -1);
});

test('item validation short circuits before subsequent metadata is read', () => {
  const log = [];
  const item = new Proxy(
    { reportSize: 0, reportCount: 1 },
    {
      get(target, key) {
        log.push(key);
        return target[key];
      }
    }
  );
  assert.equal(
    reportItemBytes({
      items: [
        item,
        {
          get reportSize() {
            throw new Error('later item');
          }
        }
      ]
    }),
    -1
  );
  assert.deepEqual(log, ['reportSize', 'reportCount', 'reportSize']);
});

test('item arithmetic retains field read order and live getter behavior', () => {
  const log = [];
  const item = new Proxy(
    { reportSize: 8, reportCount: 1 },
    {
      get(target, key) {
        log.push(key);
        return target[key];
      }
    }
  );
  assert.equal(
    reportItemBytes({
      get items() {
        log.push('items');
        return [item];
      }
    }),
    1
  );
  assert.deepEqual(log, [
    'items',
    'reportSize',
    'reportCount',
    'reportSize',
    'reportSize',
    'reportCount',
    'reportCount',
    'reportSize',
    'reportCount'
  ]);
  let reads = 0;
  assert.ok(
    Number.isNaN(
      reportItemBytes({
        items: [
          {
            get reportSize() {
              return ++reads === 4 ? NaN : 8;
            },
            reportCount: 1
          }
        ]
      })
    )
  );
  assert.equal(reads, 4, 'arithmetic does not cache an earlier validated field');
});
