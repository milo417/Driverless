import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  chmod,
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  rm,
  stat,
  symlink,
  writeFile
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTestDatabase } from './helpers/test-database.mjs';
import { copyDependencyClosure } from '../scripts/lib/runtime-dependency-closure.mjs';
import { API_PACKAGES } from '../scripts/build-website-release.mjs';
import { assertDeployable, remoteDeployScript } from '../scripts/deploy-website.mjs';

// Runs the exact script the VPS receives, locally, inside a temporary directory
// tree. systemctl, runuser, chown and flock are stand-ins; migrations and
// catalog imports are real and run against a test PostgreSQL database. Nothing
// here contacts a server.

const root = fileURLToPath(new URL('..', import.meta.url));
const release = 'release-20260923T120000000Z';
const commit = 'a'.repeat(40);
const secret = 'deploy-test-origin-secret-000000000000000001';
let workspace, releaseTemplate;

const catalog = id => ({
  schemaVersion: 1,
  id,
  repository: 'https://example.test/catalog',
  commit: 'b'.repeat(40),
  fetchedAt: '2026-09-01T00:00:00.000Z',
  license: { status: 'fixture' },
  records: [
    {
      id: 'mouse',
      brand: 'Fixture',
      model: 'Mouse',
      protocol: 'fixture',
      identifiers: [{ vendorId: 1, productId: 2 }],
      sourceUrl: 'https://example.test/catalog',
      upstreamStatus: 'not-stated',
      upstreamVerified: null,
      mouseLabStatus: 'catalog-only'
    }
  ]
});

const STUBS = {
  // Records each call and where /opt/mouselab/current pointed at that moment.
  systemctl:
    '#!/bin/sh\nprintf \'%s | current=%s\\n\' "$*" "$(readlink "$SANDBOX_ROOT/current")" >> "$SYSTEMCTL_LOG"\n',
  // Runs the command after "--" as the current user.
  runuser: '#!/bin/sh\nwhile [ "$#" -gt 0 ] && [ "$1" != "--" ]; do shift; done\nshift\nexec "$@"\n',
  chown: '#!/bin/sh\nexit 0\n',
  // util-linux flock(1), only the "flock -n FD" form the script uses; macOS has
  // no flock command. Perl's flock is the same flock(2) system call.
  flock:
    [
      '#!/usr/bin/env perl',
      'use Fcntl qw(:flock);',
      'open(my $handle, ">&=", $ARGV[1]) or die "flock: $!";',
      'exit(flock($handle, LOCK_EX | LOCK_NB) ? 0 : 1);'
    ].join('\n') + '\n'
};

// A small release with the real database code, units and catalog import.
before(async () => {
  workspace = await mkdtemp(join(tmpdir(), 'driverless-deploy-'));
  releaseTemplate = join(workspace, 'template');
  for (const path of [
    'server/migrate.mjs',
    'server/postgres.mjs',
    'server/migrations',
    'server/import-compatibility.mjs',
    'server/compatibility.mjs',
    'shared',
    'deployment/mouselab-api.service',
    'deployment/mouselab-website.service'
  ]) {
    await cp(join(root, path), join(releaseTemplate, path), { recursive: true });
  }
  await mkdir(join(releaseTemplate, 'data/upstream'), { recursive: true });
  await writeFile(
    join(releaseTemplate, 'data/upstream/openmouse-catalog.json'),
    JSON.stringify(catalog('openmouse-fixture'))
  );
  await writeFile(
    join(releaseTemplate, 'data/upstream/vendor-catalog.json'),
    JSON.stringify(catalog('vendor-fixture'))
  );
  await writeFile(join(releaseTemplate, 'package.json'), '{"type":"module"}\n');
  await copyDependencyClosure(API_PACKAGES, releaseTemplate, root);
});
after(() => rm(workspace, { recursive: true, force: true }));

async function sandbox(
  name,
  { releaseCheckExitCode = 0, extraMigration, brokenCatalog = false, previousWebsiteUnit = true } = {}
) {
  const base = join(workspace, name);
  const paths = {
    root: join(base, 'opt'),
    systemd: join(base, 'systemd'),
    config: join(base, 'etc'),
    logs: join(base, 'log'),
    archives: join(base, 'archives')
  };
  const stubs = join(base, 'bin');
  for (const directory of [
    ...Object.values(paths),
    stubs,
    join(paths.root, 'releases/previous'),
    join(paths.systemd, 'mouselab-api.service.d')
  ]) {
    await mkdir(directory, { recursive: true });
  }
  paths.lock = join(base, 'deploy.lock');
  for (const [command, source] of Object.entries(STUBS)) {
    await writeFile(join(stubs, command), source);
    await chmod(join(stubs, command), 0o755);
  }
  // The server as the previous deploys left it. Before the website service
  // existed, a server had neither its unit nor website.env.
  await symlink(join(paths.root, 'releases/previous'), join(paths.root, 'current'));
  await writeFile(join(paths.systemd, 'mouselab-api.service'), 'previous api unit\n');
  await writeFile(join(paths.systemd, 'mouselab-api.service.d/website.conf'), 'previous drop-in\n');
  if (previousWebsiteUnit) {
    await writeFile(join(paths.systemd, 'mouselab-website.service'), 'previous website unit\n');
    await writeFile(join(paths.config, 'website.env'), 'previous website env\n');
  }

  const database = await createTestDatabase();
  await writeFile(
    join(paths.config, 'api.env'),
    [
      `DATABASE_URL='${database.url}'`,
      "PUBLIC_ORIGIN='https://driverless.test'",
      `ORIGIN_SHARED_SECRET='${secret}'`,
      "ADMIN_TOKEN='deploy-test-admin-token-0000000000000000000001'",
      "RATE_LIMIT_SALT='deploy-test-rate-salt'"
    ].join('\n') + '\n'
  );

  const releaseRoot = join(base, 'release');
  await cp(releaseTemplate, releaseRoot, { recursive: true });
  await writeFile(join(releaseRoot, 'server/release-check.mjs'), `process.exit(${releaseCheckExitCode});\n`);
  if (extraMigration)
    await writeFile(join(releaseRoot, 'server/migrations/postgres/0005_fixture.sql'), extraMigration);
  if (brokenCatalog)
    await writeFile(join(releaseRoot, 'data/upstream/vendor-catalog.json'), '{"schemaVersion":1}');
  const tar = spawn('tar', ['-czf', join(paths.archives, `${release}.tgz`), '-C', releaseRoot, '.']);
  assert.equal((await once(tar, 'exit'))[0], 0);
  return { paths, stubs, database, systemctlLog: join(base, 'systemctl.log') };
}

async function deploy({ paths, stubs, systemctlLog }) {
  const child = spawn('bash', ['-s'], {
    env: {
      PATH: `${stubs}:${process.env.PATH}`,
      SANDBOX_ROOT: paths.root,
      SYSTEMCTL_LOG: systemctlLog,
      HOME: process.env.HOME
    },
    stdio: ['pipe', 'pipe', 'pipe']
  });
  let output = '';
  child.stdout.on('data', chunk => {
    output += chunk;
  });
  child.stderr.on('data', chunk => {
    output += chunk;
  });
  child.stdin.end(remoteDeployScript({ release, commit }, paths));
  const [code] = await once(child, 'exit');
  return { code, output };
}

const readIfPresent = path =>
  readFile(path, 'utf8').catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
const exists = path =>
  stat(path).then(
    () => true,
    () => false
  );
const systemctlCalls = async box =>
  ((await readIfPresent(box.systemctlLog)) ?? '').trim().split('\n').filter(Boolean);

// The rollback backup holds a copy of website.env, so none may be left behind.
async function rollbackBackups(box) {
  return (await readdir(box.paths.archives)).filter(name => name.includes('-rollback.'));
}

// Asserts the server is exactly as the previous deploys left it.
async function assertUntouched(box) {
  assert.equal(await readlink(join(box.paths.root, 'current')), join(box.paths.root, 'releases/previous'));
  assert.deepEqual(await systemctlCalls(box), []);
  assert.equal(
    await readFile(join(box.paths.systemd, 'mouselab-api.service'), 'utf8'),
    'previous api unit\n'
  );
  assert.equal(
    await readFile(join(box.paths.systemd, 'mouselab-api.service.d/website.conf'), 'utf8'),
    'previous drop-in\n'
  );
  assert.equal(await readFile(join(box.paths.config, 'website.env'), 'utf8'), 'previous website env\n');
}

async function ledgerCount(database) {
  const DB = await database.open().catch(() => null);
  if (!DB) return 0;
  try {
    return (await DB.query('SELECT COUNT(*) AS count FROM _mouselab_migrations')).rows[0].count;
  } finally {
    await DB.close();
  }
}

test(
  'deploy migrates, then switches API and website together and keeps the logs',
  { timeout: 60_000 },
  async () => {
    const box = await sandbox('success');
    try {
      const { code, output } = await deploy(box);
      assert.equal(code, 0, output);
      const target = join(box.paths.root, 'releases', release);
      assert.equal(await readlink(join(box.paths.root, 'current')), target);
      const calls = (await readFile(box.systemctlLog, 'utf8')).trim().split('\n');
      assert.deepEqual(
        calls.map(call => call.split(' | ')[0]),
        ['daemon-reload', 'enable mouselab-api mouselab-website', 'restart mouselab-api mouselab-website']
      );
      // Nothing restarted before the switch, and the switch came after the migration.
      assert.ok(calls.every(call => call.endsWith(`current=${target}`)));
      const deployLog = await readFile(join(box.paths.logs, 'deploys.log'), 'utf8');
      assert.ok(deployLog.indexOf('migrating the database') < deployLog.indexOf('switching'));
      assert.match(deployLog, /release release-20260923T120000000Z is live/);
      // Every line in both logs names the release; migration lines also the commit.
      for (const line of deployLog.trim().split('\n'))
        assert.match(line, /^\[deploy \S+Z release-20260923T120000000Z\] /);
      const migrationLog = await readFile(join(box.paths.logs, 'migrations.log'), 'utf8');
      for (const line of migrationLog.trim().split('\n'))
        assert.match(line, /^\[release-20260923T120000000Z aaaaaaaaaaaa\] /);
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
      assert.doesNotMatch(websiteEnv, /DATABASE_URL|ADMIN_TOKEN|RATE_LIMIT_SALT/);
      assert.equal(await readIfPresent(join(box.paths.archives, `${release}.tgz`)), null);
      assert.deepEqual(await rollbackBackups(box), []);
    } finally {
      await box.database.drop();
    }
  }
);

test(
  'a failed migration stops the deploy before anything is switched or restarted',
  { timeout: 60_000 },
  async () => {
    const box = await sandbox('migration-failure', {
      extraMigration: 'SELECT * FROM table_that_does_not_exist;\n'
    });
    try {
      const { code, output } = await deploy(box);
      assert.equal(code, 1, output);
      await assertUntouched(box);
      assert.match(await readFile(join(box.paths.logs, 'migrations.log'), 'utf8'), /FAILED \(42P01\)/);
      assert.match(await readFile(join(box.paths.logs, 'deploys.log'), 'utf8'), /FAILED: database migration/);
      // The whole migration run rolled back, including the four valid files.
      assert.equal(await ledgerCount(box.database), 0);
    } finally {
      await box.database.drop();
    }
  }
);

test(
  'a failed catalog import stops the deploy before anything is switched or restarted',
  { timeout: 60_000 },
  async () => {
    const box = await sandbox('import-failure', { brokenCatalog: true });
    try {
      const { code, output } = await deploy(box);
      assert.equal(code, 1, output);
      await assertUntouched(box);
      assert.match(await readFile(join(box.paths.logs, 'deploys.log'), 'utf8'), /FAILED: catalog import/);
      // The migrations committed before the import; they must suit the running release.
      assert.equal(await ledgerCount(box.database), 4);
    } finally {
      await box.database.drop();
    }
  }
);

// Holds the deploy lock the way a concurrent deploy's flock would, until release().
async function holdLock(path) {
  const holder = spawn('perl', ['-MFcntl=:flock', '-e', LOCK_HOLDER, path], {
    stdio: ['pipe', 'pipe', 'inherit']
  });
  await once(holder.stdout, 'data');
  return {
    async release() {
      holder.stdin.end();
      await once(holder, 'exit');
    }
  };
}
const LOCK_HOLDER =
  'open(my $h, ">>", $ARGV[0]) or die $!; flock($h, LOCK_EX) or die $!; $| = 1; print "locked\\n"; <STDIN>;';

test('a deploy that finds another one running changes nothing', { timeout: 60_000 }, async () => {
  const box = await sandbox('locked');
  const lock = await holdLock(box.paths.lock);
  try {
    const { code, output } = await deploy(box);
    assert.equal(code, 1, output);
    assert.match(output, /another deploy holds \S+deploy\.lock\. Nothing was changed/);
    await assertUntouched(box);
    assert.equal(await exists(join(box.paths.root, 'releases', release)), false);
    assert.equal(await ledgerCount(box.database), 0);
  } finally {
    await lock.release();
    await box.database.drop();
  }
});

test(
  'a failed release check restores the previous release, units and website environment',
  { timeout: 60_000 },
  async () => {
    const box = await sandbox('check-failure', { releaseCheckExitCode: 1 });
    try {
      const { code, output } = await deploy(box);
      assert.equal(code, 1, output);
      assert.equal(
        await readlink(join(box.paths.root, 'current')),
        join(box.paths.root, 'releases/previous')
      );
      assert.equal(
        await readFile(join(box.paths.systemd, 'mouselab-api.service'), 'utf8'),
        'previous api unit\n'
      );
      assert.equal(
        await readFile(join(box.paths.systemd, 'mouselab-website.service'), 'utf8'),
        'previous website unit\n'
      );
      assert.equal(
        await readFile(join(box.paths.systemd, 'mouselab-api.service.d/website.conf'), 'utf8'),
        'previous drop-in\n'
      );
      assert.equal(await readFile(join(box.paths.config, 'website.env'), 'utf8'), 'previous website env\n');
      const previous = join(box.paths.root, 'releases/previous');
      assert.deepEqual((await systemctlCalls(box)).slice(-3), [
        `daemon-reload | current=${previous}`,
        `restart mouselab-api | current=${previous}`,
        `restart mouselab-website | current=${previous}`
      ]);
      assert.match(
        await readFile(join(box.paths.logs, 'deploys.log'), 'utf8'),
        /FAILED: node server\/release-check\.mjs\. Restoring the previous release/
      );
      assert.deepEqual(await rollbackBackups(box), []);
    } finally {
      await box.database.drop();
    }
  }
);

test(
  'a rollback on a server that had no website service removes the new one',
  { timeout: 60_000 },
  async () => {
    const box = await sandbox('first-website', { releaseCheckExitCode: 1, previousWebsiteUnit: false });
    try {
      const { code, output } = await deploy(box);
      assert.equal(code, 1, output);
      const previous = join(box.paths.root, 'releases/previous');
      assert.equal(await readlink(join(box.paths.root, 'current')), previous);
      assert.equal(await readIfPresent(join(box.paths.systemd, 'mouselab-website.service')), null);
      assert.equal(await readIfPresent(join(box.paths.config, 'website.env')), null);
      assert.equal(
        await readFile(join(box.paths.systemd, 'mouselab-api.service'), 'utf8'),
        'previous api unit\n'
      );
      // The new unit is stopped and disabled while its file exists; only the API restarts.
      assert.deepEqual((await systemctlCalls(box)).slice(-3), [
        `disable --now mouselab-website | current=${previous}`,
        `daemon-reload | current=${previous}`,
        `restart mouselab-api | current=${previous}`
      ]);
      assert.deepEqual(await rollbackBackups(box), []);
    } finally {
      await box.database.drop();
    }
  }
);

test('only a clean build of the checked-out commit can be deployed', () => {
  const manifest = { release, file: join(root, 'outputs', `${release}.tgz`), commit, dirty: false };
  assert.doesNotThrow(() => assertDeployable(manifest, { commit, dirty: false }));
  assert.throws(
    () => assertDeployable(manifest, { commit, dirty: true }),
    /working tree has uncommitted changes/
  );
  assert.throws(
    () => assertDeployable({ ...manifest, dirty: true }, { commit, dirty: false }),
    /uncommitted changes/
  );
  assert.throws(
    () => assertDeployable(manifest, { commit: 'c'.repeat(40), dirty: false }),
    /built from aaaaaaaaaaaa but HEAD is cccccccccccc/
  );
});

test('a release name or commit unsafe in the server paths or shell is refused', () => {
  for (const unsafe of [
    { release: '../../root/.ssh/authorized_keys' },
    { release: `${release}'; reboot; '` },
    { commit: 'HEAD' }
  ]) {
    assert.throws(() => remoteDeployScript({ release, commit, ...unsafe }), /Invalid release manifest/);
  }
});
