import { createReadStream } from 'node:fs';
import { mkdir, open, stat, link, unlink, readdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';

const MAX_BYTES = 32 * 1024 * 1024;
const FILE_PATTERN = /^mouselab-\d{8}T\d{6}Z\.dump$/;
const directory = process.env.BACKUP_DIR || '/var/lib/mouselab/backups';
const connection = process.env.DATABASE_URL;
const token = process.env.BACKUP_TOKEN;
let stage = 'configuration',
  temporary;
const required = (condition, message) => {
  if (!condition) throw new Error(message);
};

async function dump(filename) {
  const database = new URL(connection);
  await new Promise((resolve, reject) => {
    // Credentials stay in the child environment, never in process arguments.
    // Pass only the database credential; the R2 upload credential is not inherited.
    const child = spawn(
      'pg_dump',
      [
        '--format=custom',
        '--compress=gzip:6',
        '--no-owner',
        '--no-privileges',
        '--lock-wait-timeout=10s',
        '--file',
        filename
      ],
      {
        env: {
          PATH: process.env.PATH,
          LANG: 'C.UTF-8',
          PGHOST: database.hostname.replace(/^\[|\]$/g, ''),
          PGPORT: database.port || '5432',
          PGDATABASE: decodeURIComponent(database.pathname.slice(1)),
          PGUSER: decodeURIComponent(database.username),
          PGPASSWORD: decodeURIComponent(database.password),
          PGCONNECT_TIMEOUT: '10',
          ...(database.searchParams.has('sslmode') ? { PGSSLMODE: database.searchParams.get('sslmode') } : {})
        },
        stdio: ['ignore', 'ignore', 'ignore']
      }
    );
    let timedOut = false,
      killTimer;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
      killTimer = setTimeout(() => child.kill('SIGKILL'), 5000);
      killTimer.unref();
    }, 120000);
    timer.unref();
    child.once('error', () => {
      clearTimeout(timer);
      clearTimeout(killTimer);
      reject(new Error('Unable to start pg_dump.'));
    });
    child.once('close', code => {
      clearTimeout(timer);
      clearTimeout(killTimer);
      if (code === 0) resolve();
      else
        reject(
          new Error(
            timedOut
              ? 'pg_dump exceeded its 120 second time limit.'
              : `pg_dump failed with exit code ${code}.`
          )
        );
    });
  });
}
async function hashFile(filename) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filename)) hash.update(chunk);
  return hash.digest('hex');
}
async function verifyDownload(url, expectedBytes, expectedHash) {
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    redirect: 'manual',
    signal: AbortSignal.timeout(120000)
  });
  required(
    response.status === 200 && response.body,
    `R2 verification download failed with HTTP ${response.status}.`
  );
  const reader = response.body.getReader(),
    hash = createHash('sha256');
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BYTES || bytes > expectedBytes) {
        await reader.cancel().catch(() => {});
        throw new Error('R2 verification download exceeded the expected length.');
      }
      hash.update(value);
    }
  } finally {
    reader.releaseLock();
  }
  required(
    bytes === expectedBytes && hash.digest('hex') === expectedHash,
    'R2 verification SHA-256 or length mismatch.'
  );
}
async function pruneVerifiedBackups() {
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  let removed = 0;
  for (const name of await readdir(directory)) {
    if (!FILE_PATTERN.test(name)) continue;
    const filename = join(directory, name),
      metadata = await stat(filename);
    if (metadata.mtimeMs >= cutoff) continue;
    // Keep unsynced local dumps even beyond seven days: an upload failure must
    // never cause the only copy of a backup to be aged out automatically.
    let receipt;
    try {
      receipt = JSON.parse(await readFile(`${filename}.json`, 'utf8'));
    } catch {
      continue;
    }
    if (receipt.remoteVerified !== true || receipt.filename !== name) continue;
    await unlink(filename);
    await unlink(`${filename}.json`);
    removed++;
  }
  return removed;
}

try {
  required(
    connection?.startsWith('postgresql://') || connection?.startsWith('postgres://'),
    'A PostgreSQL DATABASE_URL is required.'
  );
  required(token && token.length >= 32, 'BACKUP_TOKEN must contain at least 32 characters.');
  const base = new URL(
    process.env.BACKUP_BASE_URL || 'https://mouselab.litheria.workers.dev/internal/backups/'
  );
  required(
    base.protocol === 'https:' &&
      !base.username &&
      !base.password &&
      !base.search &&
      !base.hash &&
      base.pathname === '/internal/backups/',
    'BACKUP_BASE_URL must be an HTTPS /internal/backups/ URL.'
  );
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const createdAt = new Date().toISOString();
  const filename = `mouselab-${createdAt
    .replaceAll('-', '')
    .replaceAll(':', '')
    .replace(/\.\d{3}/, '')}.dump`;
  const destination = join(directory, filename);
  temporary = join(directory, `.${filename}.${randomUUID()}.partial`);
  const reservation = await open(temporary, 'wx', 0o600);
  await reservation.close();
  stage = 'pg_dump';
  await dump(temporary);
  stage = 'local-save';
  const handle = await open(temporary, 'r+');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
  // link() publishes the completed file atomically and refuses to overwrite an
  // existing timestamp. The partial and final file are on the same filesystem.
  await link(temporary, destination);
  await unlink(temporary);
  temporary = undefined;
  const directoryHandle = await open(directory, 'r');
  try {
    await directoryHandle.sync();
  } finally {
    await directoryHandle.close();
  }
  const { size: bytes } = await stat(destination);
  required(
    bytes > 0 && bytes <= MAX_BYTES,
    'Completed local backup exceeds the 32 MB remote upload limit; local copy retained.'
  );
  const sha256 = await hashFile(destination),
    url = new URL(filename, base);
  stage = 'upload';
  const response = await fetch(url, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(bytes)
    },
    body: Readable.toWeb(createReadStream(destination)),
    duplex: 'half',
    redirect: 'manual',
    signal: AbortSignal.timeout(120000)
  });
  required(response.status === 201, `R2 upload failed with HTTP ${response.status}; local copy retained.`);
  await response.body?.cancel();
  stage = 'download-verification';
  await verifyDownload(url, bytes, sha256);
  const receipt = {
    filename,
    createdAt,
    bytes,
    sha256,
    remoteKey: `backups/${filename}`,
    remoteVerified: true,
    verifiedAt: new Date().toISOString()
  };
  stage = 'receipt';
  temporary = `${destination}.json.${randomUUID()}.partial`;
  await writeFile(temporary, JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  await rename(temporary, `${destination}.json`);
  temporary = undefined;
  stage = 'retention';
  const pruned = await pruneVerifiedBackups();
  console.log(JSON.stringify({ ...receipt, localBackupsPruned: pruned }));
} catch (error) {
  if (temporary) await unlink(temporary).catch(() => {});
  // Our own messages contain no credentials. Network/URL errors can include
  // sensitive input, so report only their type instead of their raw message.
  const safe =
    error instanceof Error && !['TypeError', 'DOMException'].includes(error.name)
      ? error.message
      : 'Operation failed; check connectivity and configuration.';
  console.error(JSON.stringify({ ok: false, stage, error: safe }));
  process.exitCode = 1;
}
