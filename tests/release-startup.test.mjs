import assert from 'node:assert/strict';
import { fork, spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { createTestDatabase } from './helpers/test-database.mjs';
import { checkRelease } from '../server/release-check.mjs';

const root = resolve(import.meta.dirname, '..');
const token = 'test-only-driverless-release-token-000000000000';
const originSecret = 'test-only-origin-secret-000000000000000000000';

// Runs a release step the way the deploy does and returns its output.
async function releaseStep(args, databaseUrl) {
  const child = spawn(process.execPath, args, {
    cwd: root,
    env: { PATH: process.env.PATH, DATABASE_URL: databaseUrl },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let output = '';
  child.stdout.on('data', chunk => {
    output += chunk;
  });
  child.stderr.on('data', chunk => {
    output += chunk;
  });
  const [code] = await once(child, 'exit');
  assert.equal(code, 0, output);
  return output;
}

async function startApi(env) {
  const child = fork(join(root, 'server/vps.mjs'), [], {
    cwd: root,
    env: {
      ...process.env,
      PORT: '0',
      HOST: '127.0.0.1',
      ADMIN_TOKEN: token,
      RATE_LIMIT_SALT: 'test-only-salt',
      ...env
    },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc']
  });
  const exited = once(child, 'exit');
  let diagnostics = '';
  child.stderr.on('data', bytes => {
    diagnostics += bytes;
  });
  const [ready] = await Promise.race([
    once(child, 'message'),
    exited.then(() => {
      throw new Error(diagnostics || 'Startup failed');
    })
  ]);
  return {
    base: `http://127.0.0.1:${ready.port}`,
    async stop() {
      if (child.exitCode === null) child.kill('SIGTERM');
      await exited;
    }
  };
}

test(
  'a database prepared by the deploy steps serves the catalogs and keeps support data across restarts',
  { timeout: 30000 },
  async () => {
    const database = await createTestDatabase();
    const seedCatalogs = await Promise.all(
      ['openmouse-catalog', 'vendor-catalog'].map(async name =>
        JSON.parse(await readFile(join(root, 'data/upstream', `${name}.json`), 'utf8'))
      )
    );
    const expectedSeedRecords = seedCatalogs.reduce((total, source) => total + source.records.length, 0);
    assert.equal(seedCatalogs[0].records.length, 345);
    const origin = 'http://127.0.0.1';
    let api;
    try {
      await releaseStep(['server/migrate.mjs'], database.url);
      for (const catalog of ['openmouse-catalog.json', 'vendor-catalog.json']) {
        assert.match(
          await releaseStep(['server/import-compatibility.mjs', `data/upstream/${catalog}`], database.url),
          /"unchanged":false/
        );
        // A redeploy of the same snapshot changes nothing.
        assert.match(
          await releaseStep(['server/import-compatibility.mjs', `data/upstream/${catalog}`], database.url),
          /"unchanged":true/
        );
      }
      api = await startApi({ DATABASE_URL: database.url, PUBLIC_ORIGIN: origin, ORIGIN_SHARED_SECRET: '' });
      const catalog = await (await fetch(api.base + '/api/v1/compatibility')).json();
      assert.equal(catalog.stats.devices, expectedSeedRecords);
      assert.equal(catalog.stats.sources, 2);
      const report = {
        schemaVersion: 1,
        consentVersion: 'device-report-v1',
        consent: true,
        submissionId: crypto.randomUUID(),
        device: {
          vendorId: 0x1234,
          productId: 0x5678,
          productName: 'Private fixture',
          collections: [{ path: '0', usagePage: 0xff00, usage: 2, input: [], output: [], feature: [] }]
        },
        context: { model: '', connection: 'wired', firmware: '', notes: 'Private fixture note' }
      };
      const response = await fetch(api.base + '/api/v1/reports', {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify(report)
      });
      assert.equal(response.status, 201);
      assert.equal((await response.json()).support.knownDescriptor, true);
      await api.stop();

      api = await startApi({ DATABASE_URL: database.url, PUBLIC_ORIGIN: origin, ORIGIN_SHARED_SECRET: '' });
      const publicData = await (await fetch(api.base + '/api/v1/devices')).json();
      assert.equal(publicData.stats.reports, 1);
      assert.ok(!JSON.stringify(publicData).includes('Private fixture'));
      const queue = await (
        await fetch(api.base + '/api/v1/admin/research-queue', {
          headers: { Authorization: `Bearer ${token}` }
        })
      ).json();
      assert.equal(queue.privacy.privateContextIncluded, false);
      assert.ok(!JSON.stringify(queue).includes('Private fixture'));
      assert.equal(
        (await (await fetch(api.base + '/api/v1/compatibility')).json()).stats.devices,
        expectedSeedRecords
      );
      await api.stop();

      api = await startApi({
        DATABASE_URL: database.url,
        PUBLIC_ORIGIN: 'https://driverless.test',
        ORIGIN_SHARED_SECRET: originSecret
      });
      assert.equal((await fetch(api.base + '/api/v1/health')).status, 401);
      assert.equal(
        (await fetch(api.base + '/api/v1/health', { headers: { 'x-mouselab-origin-token': originSecret } }))
          .status,
        200
      );
    } finally {
      await api?.stop();
      await database.drop();
    }
  }
);

// Stands in for the SSR service: it requires the shared secret like the real one.
async function startWebsite(page) {
  const server = createServer((req, res) => {
    if (req.headers['x-mouselab-origin-token'] !== originSecret) {
      res.writeHead(401).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(page);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    close: () =>
      new Promise(done => {
        server.closeAllConnections();
        server.close(done);
      })
  };
}

test(
  'the release check passes only when website, API and the rendered catalog all answer',
  { timeout: 30000 },
  async () => {
    const database = await createTestDatabase();
    await database.migrate();
    const healthy = await startWebsite(
      '<title>Driverless</title><details class="compatibility-brand-group"></details>'
    );
    const noCatalog = await startWebsite('<title>Driverless</title><p>Catalog unavailable</p>');
    let api;
    const quick = { attempts: 2, delayMs: 20 };
    try {
      api = await startApi({
        DATABASE_URL: database.url,
        PUBLIC_ORIGIN: 'https://driverless.test',
        ORIGIN_SHARED_SECRET: originSecret,
        WEBSITE_ORIGIN: healthy.origin
      });
      const lines = [];
      assert.equal(
        await checkRelease({
          secret: originSecret,
          apiOrigin: api.base,
          websiteOrigin: healthy.origin,
          ...quick,
          log: line => lines.push(line)
        }),
        true
      );
      assert.deepEqual(lines, [
        '[release-check] ok: website renders',
        '[release-check] ok: API is healthy',
        '[release-check] ok: support catalog is served through the API ingress'
      ]);

      const wrongSecret = [];
      const guess = 'wrong-secret-that-must-not-be-logged-000000000';
      assert.equal(
        await checkRelease({
          secret: guess,
          apiOrigin: api.base,
          websiteOrigin: healthy.origin,
          ...quick,
          log: line => wrongSecret.push(line)
        }),
        false
      );
      assert.deepEqual(wrongSecret, ['[release-check] FAILED: website renders (2 attempts)']);
      assert.ok(!wrongSecret.join('\n').includes(guess));
      await api.stop();

      api = await startApi({
        DATABASE_URL: database.url,
        PUBLIC_ORIGIN: 'https://driverless.test',
        ORIGIN_SHARED_SECRET: originSecret,
        WEBSITE_ORIGIN: noCatalog.origin
      });
      const missingCatalog = [];
      assert.equal(
        await checkRelease({
          secret: originSecret,
          apiOrigin: api.base,
          websiteOrigin: noCatalog.origin,
          ...quick,
          log: line => missingCatalog.push(line)
        }),
        false
      );
      assert.equal(
        missingCatalog.at(-1),
        '[release-check] FAILED: support catalog is served through the API ingress (2 attempts)'
      );
    } finally {
      await api?.stop();
      await Promise.all([healthy.close(), noCatalog.close()]);
      await database.drop();
    }
  }
);
