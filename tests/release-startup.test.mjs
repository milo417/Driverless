import assert from 'node:assert/strict';
import { fork, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

test('fresh standalone startup seeds the public catalogs and preserves support data on restart', { timeout: 20000 }, async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'driverless-release-'));
  const root = resolve(import.meta.dirname, '..');
  const seedCatalogs=await Promise.all(['openmouse-catalog','vendor-catalog'].map(async name=>JSON.parse(await readFile(join(root,'data/upstream',`${name}.json`),'utf8'))));
  const expectedSeedRecords=seedCatalogs.reduce((total,source)=>total+source.records.length,0);
  assert.equal(seedCatalogs[0].records.length,345);
  const token = 'test-only-driverless-release-token-000000000000';
  const origin = 'http://127.0.0.1';
  let child;
  let exited;
  async function start(originSecret = '') {
    child = fork(join(root, 'server/vps.mjs'), [], {
      cwd: root,
      env: { ...process.env, DATABASE_URL: '', ORIGIN_SHARED_SECRET: originSecret, API_ONLY: '0',
        PORT: '0', HOST: '127.0.0.1', DB_PATH: join(temporary, 'test.sqlite'),
        PUBLIC_ORIGIN: origin, ADMIN_TOKEN: token, RATE_LIMIT_SALT: 'test-only-salt', SEED_PUBLIC_CATALOG: '1' },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    exited = once(child, 'exit');
    let diagnostics = '';
    child.stderr.on('data', bytes => { diagnostics += bytes; });
    const [ready] = await Promise.race([once(child, 'message'), exited.then(() => { throw new Error(diagnostics || 'Startup failed'); })]);
    return `http://127.0.0.1:${ready.port}`;
  }
  async function stop() {
    if (child?.exitCode === null) child.kill('SIGTERM');
    if (exited) await exited;
  }
  try {
    let base = await start();
    const catalog = await (await fetch(base + '/api/v1/compatibility')).json();
    assert.equal(catalog.stats.devices, expectedSeedRecords);
    assert.equal(catalog.stats.sources, 2);
    const report = { schemaVersion: 1, consentVersion: 'device-report-v1', consent: true,
      submissionId: crypto.randomUUID(), device: { vendorId: 0x1234, productId: 0x5678, productName: 'Private fixture',
        collections: [{ path: '0', usagePage: 0xff00, usage: 2, input: [], output: [], feature: [] }] },
      context: { model: '', connection: 'wired', firmware: '', notes: 'Private fixture note' } };
    const response = await fetch(base + '/api/v1/reports', { method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(report) });
    assert.equal(response.status, 201);
    const result = await response.json();
    assert.equal(result.support.knownDescriptor, true);
    await stop();
    base = await start();
    const publicData = await (await fetch(base + '/api/v1/devices')).json();
    assert.equal(publicData.stats.reports, 1);
    assert.ok(!JSON.stringify(publicData).includes('Private fixture'));
    const queue = await (await fetch(base + '/api/v1/admin/research-queue', { headers: { Authorization: `Bearer ${token}` } })).json();
    assert.equal(queue.privacy.privateContextIncluded, false);
    assert.ok(!JSON.stringify(queue).includes('Private fixture'));
    assert.equal((await (await fetch(base + '/api/v1/compatibility')).json()).stats.devices, expectedSeedRecords);
    await stop();
    const originSecret = 'test-only-origin-secret-000000000000000000000';
    base = await start(originSecret);
    assert.equal((await fetch(base + '/api/v1/health')).status, 401);
    const dockerfile = await readFile(join(root, 'Dockerfile'), 'utf8');
    const healthCommand = dockerfile.match(/^HEALTHCHECK[^\n]* CMD node -e "([^"\n]+)"$/m)?.[1];
    assert.ok(healthCommand);
    const health = spawnSync(process.execPath, ['-e', healthCommand], {
      env: { ...process.env, PORT: new URL(base).port, ORIGIN_SHARED_SECRET: originSecret },
      timeout: 5000, encoding: 'utf8',
    });
    assert.equal(health.status, 0, health.stderr);
    assert.equal(health.stdout, '');
    assert.ok(!health.stderr.includes(originSecret));
  } finally { await stop(); await rm(temporary, { recursive: true, force: true }); }
});

test('container packaging includes locked PostgreSQL dependencies and omits local credentials', async () => {
  const dockerfile = await readFile(new URL('../Dockerfile', import.meta.url), 'utf8');
  const ignore = await readFile(new URL('../.dockerignore', import.meta.url), 'utf8');
  assert.match(dockerfile, /COPY deployment\/api\/package\.json deployment\/api\/package-lock\.json/);
  assert.match(dockerfile, /COPY --from=api-dependencies \/api\/node_modules/);
  assert.match(dockerfile, /SEED_PUBLIC_CATALOG=1/);
  assert.match(ignore, /^\.mouselab-local$/m);
  assert.match(ignore, /^research\/private$/m);
});
