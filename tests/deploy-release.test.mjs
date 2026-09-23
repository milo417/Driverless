import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmod, cp, mkdir, mkdtemp, readFile, readlink, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTestDatabase } from './helpers/test-database.mjs';
import { copyDependencyClosure } from '../scripts/lib/runtime-dependency-closure.mjs';
import { API_PACKAGES } from '../scripts/build-website-release.mjs';
import { assertDeployable, remoteDeployScript } from '../scripts/deploy-website.mjs';

// Runs the exact script the VPS receives, locally, inside a temporary directory
// tree. systemctl, runuser and chown are stand-ins; migrations and catalog
// imports are real and run against a test PostgreSQL database. Nothing here
// contacts a server.

const root = fileURLToPath(new URL('..', import.meta.url));
const release = 'release-20260923T120000000Z';
const commit = 'a'.repeat(40);
const secret = 'deploy-test-origin-secret-000000000000000001';
let workspace, releaseTemplate;

const catalog = id => ({ schemaVersion: 1, id, repository: 'https://example.test/catalog', commit: 'b'.repeat(40),
  fetchedAt: '2026-09-01T00:00:00.000Z', license: { status: 'fixture' },
  records: [{ id: 'mouse', brand: 'Fixture', model: 'Mouse', protocol: 'fixture', identifiers: [{ vendorId: 1, productId: 2 }],
    sourceUrl: 'https://example.test/catalog', upstreamStatus: 'not-stated', upstreamVerified: null, mouseLabStatus: 'catalog-only' }] });

const STUBS = {
  // Records each call and where /opt/mouselab/current pointed at that moment.
  systemctl: '#!/bin/sh\nprintf \'%s | current=%s\\n\' "$*" "$(readlink "$SANDBOX_ROOT/current")" >> "$SYSTEMCTL_LOG"\n',
  // Runs the command after "--" as the current user.
  runuser: '#!/bin/sh\nwhile [ "$#" -gt 0 ] && [ "$1" != "--" ]; do shift; done\nshift\nexec "$@"\n',
  chown: '#!/bin/sh\nexit 0\n',
};

// A small release with the real database code, units and catalog import.
before(async () => {
  workspace = await mkdtemp(join(tmpdir(), 'driverless-deploy-'));
  releaseTemplate = join(workspace, 'template');
  for (const path of ['server/migrate.mjs', 'server/postgres.mjs', 'server/migrations', 'server/import-compatibility.mjs',
    'server/compatibility.mjs', 'shared', 'deployment/mouselab-api.service', 'deployment/mouselab-website.service']) {
    await cp(join(root, path), join(releaseTemplate, path), { recursive: true });
  }
  await mkdir(join(releaseTemplate, 'data/upstream'), { recursive: true });
  await writeFile(join(releaseTemplate, 'data/upstream/openmouse-catalog.json'), JSON.stringify(catalog('openmouse-fixture')));
  await writeFile(join(releaseTemplate, 'data/upstream/vendor-catalog.json'), JSON.stringify(catalog('vendor-fixture')));
  await writeFile(join(releaseTemplate, 'package.json'), '{"type":"module"}\n');
  await copyDependencyClosure(API_PACKAGES, releaseTemplate, root);
});
after(() => rm(workspace, { recursive: true, force: true }));

async function sandbox(name, { releaseCheckExitCode = 0, extraMigration } = {}) {
  const base = join(workspace, name);
  const paths = { root: join(base, 'opt'), systemd: join(base, 'systemd'), config: join(base, 'etc'), logs: join(base, 'log'), archives: join(base, 'archives') };
  const stubs = join(base, 'bin');
  for (const directory of [...Object.values(paths), stubs, join(paths.root, 'releases/previous'), join(paths.systemd, 'mouselab-api.service.d')]) {
    await mkdir(directory, { recursive: true });
  }
  for (const [command, source] of Object.entries(STUBS)) {
    await writeFile(join(stubs, command), source);
    await chmod(join(stubs, command), 0o755);
  }
  // The server as the previous deploys left it.
  await symlink(join(paths.root, 'releases/previous'), join(paths.root, 'current'));
  await writeFile(join(paths.systemd, 'mouselab-api.service'), 'previous api unit\n');
  await writeFile(join(paths.systemd, 'mouselab-website.service'), 'previous website unit\n');
  await writeFile(join(paths.systemd, 'mouselab-api.service.d/website.conf'), 'previous drop-in\n');
  await writeFile(join(paths.config, 'website.env'), 'previous website env\n');

  const database = await createTestDatabase();
  await writeFile(join(paths.config, 'api.env'), [
    `DATABASE_URL='${database.url}'`, "PUBLIC_ORIGIN='https://driverless.test'", `ORIGIN_SHARED_SECRET='${secret}'`,
    "ADMIN_TOKEN='deploy-test-admin-token-0000000000000000000001'",
  ].join('\n') + '\n');

  const releaseRoot = join(base, 'release');
  await cp(releaseTemplate, releaseRoot, { recursive: true });
  await writeFile(join(releaseRoot, 'server/release-check.mjs'), `process.exit(${releaseCheckExitCode});\n`);
  if (extraMigration) await writeFile(join(releaseRoot, 'server/migrations/postgres/0005_fixture.sql'), extraMigration);
  const tar = spawn('tar', ['-czf', join(paths.archives, `${release}.tgz`), '-C', releaseRoot, '.']);
  assert.equal((await once(tar, 'exit'))[0], 0);
  return { paths, stubs, database, systemctlLog: join(base, 'systemctl.log') };
}

async function deploy({ paths, stubs, systemctlLog }) {
  const child = spawn('bash', ['-s'], {
    env: { PATH: `${stubs}:${process.env.PATH}`, SANDBOX_ROOT: paths.root, SYSTEMCTL_LOG: systemctlLog, HOME: process.env.HOME },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { output += chunk; });
  child.stdin.end(remoteDeployScript({ release, commit }, paths));
  const [code] = await once(child, 'exit');
  return { code, output };
}

const readIfPresent = path => readFile(path, 'utf8').catch(error => { if (error.code === 'ENOENT') return null; throw error; });

async function ledgerCount(database) {
  const DB = await database.open().catch(() => null);
  if (!DB) return 0;
  try { return (await DB.prepare('SELECT COUNT(*) AS count FROM _mouselab_migrations').first()).count; }
  finally { await DB.close(); }
}

test('deploy migrates, then switches API and website together and keeps the logs', { timeout: 60_000 }, async () => {
  const box = await sandbox('success');
  try {
    const { code, output } = await deploy(box);
    assert.equal(code, 0, output);
    const target = join(box.paths.root, 'releases', release);
    assert.equal(await readlink(join(box.paths.root, 'current')), target);
    const calls = (await readFile(box.systemctlLog, 'utf8')).trim().split('\n');
    assert.deepEqual(calls.map(call => call.split(' | ')[0]), ['daemon-reload', 'enable mouselab-api mouselab-website', 'restart mouselab-api mouselab-website']);
    // Nothing restarted before the switch, and the switch came after the migration.
    assert.ok(calls.every(call => call.endsWith(`current=${target}`)));
    const deployLog = await readFile(join(box.paths.logs, 'deploys.log'), 'utf8');
    assert.ok(deployLog.indexOf('migrating the database') < deployLog.indexOf('switching'));
    assert.match(deployLog, /release release-20260923T120000000Z is live/);
    const migrationLog = await readFile(join(box.paths.logs, 'migrations.log'), 'utf8');
    assert.match(migrationLog, /Applying 0001_devices\.sql/);
    assert.match(migrationLog, /"sourceId":"vendor-fixture"/);
    assert.equal(await ledgerCount(box.database), 4);
    // Both units come from the release and run it from the same directory.
    for (const unit of ['mouselab-api.service', 'mouselab-website.service']) {
      const installed = await readFile(join(box.paths.systemd, unit), 'utf8');
      assert.equal(installed, await readFile(join(root, 'deployment', unit), 'utf8'));
      assert.match(installed, /^WorkingDirectory=\/opt\/mouselab\/current$/m);
    }
    assert.equal(await readIfPresent(join(box.paths.systemd, 'mouselab-api.service.d/website.conf')), null);
    const websiteEnv = await readFile(join(box.paths.config, 'website.env'), 'utf8');
    assert.match(websiteEnv, /^BACKEND_ORIGIN="http:\/\/127\.0\.0\.1:3000"$/m);
    assert.doesNotMatch(websiteEnv, /DATABASE_URL|ADMIN_TOKEN/);
    assert.equal(await readIfPresent(join(box.paths.archives, `${release}.tgz`)), null);
  } finally { await box.database.drop(); }
});

test('a failed migration stops the deploy before anything is switched or restarted', { timeout: 60_000 }, async () => {
  const box = await sandbox('migration-failure', { extraMigration: 'SELECT * FROM table_that_does_not_exist;\n' });
  try {
    const { code, output } = await deploy(box);
    assert.equal(code, 1, output);
    assert.equal(await readlink(join(box.paths.root, 'current')), join(box.paths.root, 'releases/previous'));
    assert.equal(await readIfPresent(box.systemctlLog), null);
    assert.equal(await readFile(join(box.paths.systemd, 'mouselab-api.service'), 'utf8'), 'previous api unit\n');
    assert.equal(await readFile(join(box.paths.systemd, 'mouselab-api.service.d/website.conf'), 'utf8'), 'previous drop-in\n');
    assert.equal(await readFile(join(box.paths.config, 'website.env'), 'utf8'), 'previous website env\n');
    assert.match(await readFile(join(box.paths.logs, 'migrations.log'), 'utf8'), /FAILED \(42P01\)/);
    assert.match(await readFile(join(box.paths.logs, 'deploys.log'), 'utf8'), /FAILED: database migration/);
    // The whole migration run rolled back, including the four valid files.
    assert.equal(await ledgerCount(box.database), 0);
  } finally { await box.database.drop(); }
});

test('a failed release check restores the previous release, units and website environment', { timeout: 60_000 }, async () => {
  const box = await sandbox('check-failure', { releaseCheckExitCode: 1 });
  try {
    const { code, output } = await deploy(box);
    assert.equal(code, 1, output);
    assert.equal(await readlink(join(box.paths.root, 'current')), join(box.paths.root, 'releases/previous'));
    assert.equal(await readFile(join(box.paths.systemd, 'mouselab-api.service'), 'utf8'), 'previous api unit\n');
    assert.equal(await readFile(join(box.paths.systemd, 'mouselab-website.service'), 'utf8'), 'previous website unit\n');
    assert.equal(await readFile(join(box.paths.systemd, 'mouselab-api.service.d/website.conf'), 'utf8'), 'previous drop-in\n');
    assert.equal(await readFile(join(box.paths.config, 'website.env'), 'utf8'), 'previous website env\n');
    const calls = (await readFile(box.systemctlLog, 'utf8')).trim().split('\n');
    assert.equal(calls.at(-1), `restart mouselab-api mouselab-website | current=${join(box.paths.root, 'releases/previous')}`);
    assert.match(await readFile(join(box.paths.logs, 'deploys.log'), 'utf8'), /FAILED: node server\/release-check\.mjs\. Restoring the previous release/);
  } finally { await box.database.drop(); }
});

test('only a clean build of the checked-out commit can be deployed', () => {
  const manifest = { release, file: join(root, 'outputs', `${release}.tgz`), commit, dirty: false };
  assert.doesNotThrow(() => assertDeployable(manifest, { commit, dirty: false }, root));
  assert.throws(() => assertDeployable({ ...manifest, dirty: true }, { commit, dirty: false }, root), /uncommitted changes/);
  assert.throws(() => assertDeployable({ ...manifest, commit: null }, { commit, dirty: false }, root), /uncommitted changes/);
  assert.throws(() => assertDeployable(manifest, { commit: 'c'.repeat(40), dirty: false }, root), /built from aaaaaaaaaaaa but HEAD is cccccccccccc/);
  assert.throws(() => assertDeployable({ ...manifest, file: '/tmp/elsewhere.tgz' }, { commit, dirty: false }, root), /outputs/);
  assert.throws(() => assertDeployable({ ...manifest, release: 'website-20260923T120000000Z' }, { commit, dirty: false }, root), /Invalid release name/);
  assert.throws(() => remoteDeployScript({ release: `${release}'; reboot; '`, commit }), /Invalid release manifest/);
  assert.throws(() => remoteDeployScript({ release, commit: 'HEAD' }), /Invalid release manifest/);
});
