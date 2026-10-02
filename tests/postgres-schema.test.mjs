import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createTestDatabase, openTestDatabase } from './helpers/test-database.mjs';
import { handleApi } from '../server/api.mjs';
import { listMigrations, MIGRATIONS_DIRECTORY } from '../server/postgres.mjs';

// These replace the SQLite/D1 migration tests: the USB ID ranges and foreign
// keys they protected are checked here on PostgreSQL, together with the
// explicit migration step that deploys run before a release starts.

const root = fileURLToPath(new URL('..', import.meta.url));
const insertDevice =
  "INSERT INTO devices (fingerprint,vendor_id,product_id,display_name,descriptor_json,first_seen,last_seen) VALUES ($1,$2,$3,'Fixture','{}','first','last')";
// Each statement binds (id, fingerprint).
const childRows = {
  reports:
    "INSERT INTO reports VALUES ($1,$2,'Product','Model','wired','1','Note','device-report-v1','first')",
  review_events: "INSERT INTO review_events VALUES ($1,$2,'new','analyzing','Evidence','first')",
  feature_evidence:
    "INSERT INTO feature_evidence VALUES ($1,$2,'fixture','1','dpi','pass','offline-fixture','wired','1',NULL,'Note','first','first','hash')"
};
const CHECK_VIOLATION = '23514';
const FOREIGN_KEY_VIOLATION = '23503';

async function count(DB, table) {
  return (await DB.query(`SELECT COUNT(*) AS count FROM ${table}`)).rows[0].count;
}

// A copy of the real migrations plus extra fixture files, as a migration directory.
async function migrationFixture(t, extra) {
  const directory = await mkdtemp(join(tmpdir(), 'driverless-migrations-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const name of await listMigrations())
    await copyFile(new URL(name, MIGRATIONS_DIRECTORY), join(directory, name));
  for (const [name, sql] of Object.entries(extra)) await writeFile(join(directory, name), sql);
  return pathToFileURL(`${directory}/`);
}

function runMigrateCli(databaseUrl) {
  const child = spawn(process.execPath, ['server/migrate.mjs'], {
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
  return once(child, 'exit').then(([code]) => ({ code, output }));
}

test('devices enforce USB ID ranges on direct inserts and updates', async () => {
  const DB = await openTestDatabase();
  try {
    for (const [vendorId, productId] of [
      [0, 0],
      [65535, 65535],
      [0, 65535],
      [65535, 0]
    ]) {
      await DB.query(insertDevice, [`${vendorId}:${productId}`, vendorId, productId]);
    }
    for (const [vendorId, productId] of [
      [-1, 0],
      [65536, 0],
      [0, -1],
      [0, 65536]
    ]) {
      await assert.rejects(DB.query(insertDevice, ['bad', vendorId, productId]), { code: CHECK_VIOLATION });
      await assert.rejects(
        DB.query('UPDATE devices SET vendor_id=$1,product_id=$2 WHERE fingerprint=$3', [
          vendorId,
          productId,
          '0:0'
        ]),
        { code: CHECK_VIOLATION }
      );
    }
    assert.equal(await count(DB, 'devices'), 4);
  } finally {
    await DB.close();
  }
});

test('a device with reports, reviews or evidence cannot be deleted', async () => {
  const DB = await openTestDatabase();
  try {
    for (const [table, sql] of Object.entries(childRows)) {
      const fingerprint = `device-with-${table}`;
      await DB.query(insertDevice, [fingerprint, 1, 2]);
      await DB.query(sql, [`${table}-row`, fingerprint]);
      await assert.rejects(DB.query('DELETE FROM devices WHERE fingerprint=$1', [fingerprint]), {
        code: FOREIGN_KEY_VIOLATION
      });
      await assert.rejects(DB.query(sql, [`${table}-orphan`, 'missing-device']), {
        code: FOREIGN_KEY_VIOLATION
      });
    }
    assert.equal(await count(DB, 'devices'), 3);
  } finally {
    await DB.close();
  }
});

test('the report API accepts boundary USB IDs and rejects out-of-range IDs', async () => {
  const DB = await openTestDatabase();
  const origin = 'https://example.test';
  try {
    for (const [vendorId, productId, status] of [
      [0, 65535, 201],
      [65535, 0, 201],
      [-1, 1, 400],
      [1, 65536, 400]
    ]) {
      const body = {
        schemaVersion: 1,
        consentVersion: 'device-report-v1',
        consent: true,
        submissionId: crypto.randomUUID(),
        device: {
          vendorId,
          productId,
          productName: 'Fixture',
          collections: [{ path: '0', usagePage: 65535, usage: 1, input: [], output: [], feature: [] }]
        },
        context: { model: '', connection: 'wired', firmware: '', notes: '' }
      };
      const request = new Request(origin + '/api/v1/reports', {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json' },
        body: JSON.stringify(body)
      });
      assert.equal((await handleApi(request, { DB, PUBLIC_ORIGIN: origin })).status, status);
    }
    assert.equal(await count(DB, 'devices'), 2);
  } finally {
    await DB.close();
  }
});

test('startup refuses an unmigrated schema; the migration step is idempotent', async () => {
  const database = await createTestDatabase();
  let DB;
  try {
    const names = await listMigrations();
    await assert.rejects(
      database.open(),
      new RegExp(`missing migrations: ${names.join(', ').replaceAll('.', '\\.')}`)
    );
    assert.deepEqual((await database.migrate()).applied, names);
    assert.deepEqual((await database.migrate()).applied, []);
    DB = await database.open();
    assert.equal(await count(DB, '_mouselab_migrations'), names.length);
  } finally {
    await DB?.close();
    await database.drop();
  }
});

test('concurrent migration runs apply each migration exactly once', async () => {
  const database = await createTestDatabase();
  let DB;
  try {
    const results = await Promise.all([database.migrate(), database.migrate(), database.migrate()]);
    assert.deepEqual(results.flatMap(result => result.applied).sort(), await listMigrations());
    DB = await database.open();
    assert.equal(await count(DB, '_mouselab_migrations'), (await listMigrations()).length);
  } finally {
    await DB?.close();
    await database.drop();
  }
});

test('a failing migration rolls back every pending migration, rows and ledger; a repaired database then migrates', async t => {
  const directory = await migrationFixture(t, {
    '0005_fixture_audit.sql':
      "CREATE TABLE fixture_audit (id TEXT PRIMARY KEY); INSERT INTO fixture_audit VALUES ('created');",
    '0006_fixture_check.sql':
      'ALTER TABLE devices ADD CONSTRAINT devices_reports_count_nonnegative CHECK (reports_count >= 0);'
  });
  const database = await createTestDatabase();
  let DB;
  try {
    await database.migrate();
    DB = await database.open();
    await DB.query(insertDevice, ['legacy', 1, 2]);
    await DB.query('UPDATE devices SET reports_count=-1');
    for (let attempt = 0; attempt < 2; attempt++) {
      await assert.rejects(database.migrate({ directory }), { code: CHECK_VIOLATION });
      assert.equal(await count(DB, '_mouselab_migrations'), 4);
      assert.equal((await DB.query("SELECT to_regclass('fixture_audit') AS name")).rows[0].name, null);
      assert.equal((await DB.query('SELECT reports_count FROM devices')).rows[0].reports_count, -1);
    }
    await assert.rejects(
      database.open({ directory }),
      /missing migrations: 0005_fixture_audit\.sql, 0006_fixture_check\.sql/
    );
    await DB.query('UPDATE devices SET reports_count=0');
    assert.deepEqual((await database.migrate({ directory })).applied, [
      '0005_fixture_audit.sql',
      '0006_fixture_check.sql'
    ]);
    assert.equal(await count(DB, 'fixture_audit'), 1);
    await assert.rejects(DB.query('UPDATE devices SET reports_count=-1'), { code: CHECK_VIOLATION });
  } finally {
    await DB?.close();
    await database.drop();
  }
});

test('an older release still starts on a schema that is ahead of it', async t => {
  const database = await createTestDatabase();
  let DB;
  try {
    const newer = await migrationFixture(t, {
      '0005_fixture_newer.sql': 'CREATE TABLE fixture_newer (id TEXT);'
    });
    await database.migrate({ directory: newer });
    DB = await database.open();
    assert.equal(await count(DB, '_mouselab_migrations'), 5);
  } finally {
    await DB?.close();
    await database.drop();
  }
});

test('the migrate CLI logs each migration, is idempotent and fails loudly without leaking credentials', async () => {
  const database = await createTestDatabase();
  try {
    const first = await runMigrateCli(database.url);
    assert.equal(first.code, 0, first.output);
    for (const name of await listMigrations())
      assert.match(first.output, new RegExp(`Applying ${name.replace('.', '\\.')}`));
    assert.match(first.output, /Committed 4 migration\(s\)/);
    const second = await runMigrateCli(database.url);
    assert.equal(second.code, 0, second.output);
    assert.match(second.output, /Schema already current \(4 migrations\)\. Nothing applied\./);
    const unreachable = await runMigrateCli('postgresql://migrator:do-not-print-me@127.0.0.1:1/driverless');
    assert.equal(unreachable.code, 1);
    assert.match(unreachable.output, /FAILED \(ECONNREFUSED\)/);
    assert.match(unreachable.output, /Migrating 127\.0\.0\.1:1\/driverless/);
    assert.doesNotMatch(unreachable.output, /do-not-print-me/);
  } finally {
    await database.drop();
  }
});
