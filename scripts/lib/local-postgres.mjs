import EmbeddedPostgres from 'embedded-postgres';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

// Local-only credentials: the server listens on 127.0.0.1 and holds dev or test data.
const LOCAL_USER = 'postgres';
const LOCAL_PASSWORD = 'driverless-local';
const LOOPBACK_ONLY = ['-c', 'listen_addresses=127.0.0.1', '-c', 'unix_socket_directories='];
// A throwaway test cluster does not need crash safety; skipping fsync makes it fast.
const THROWAWAY = ['-c', 'fsync=off', '-c', 'synchronous_commit=off', '-c', 'full_page_writes=off'];

/**
 * Starts a real PostgreSQL 18 server from the embedded-postgres npm binaries, as a
 * child process of this one. No Docker and no system install are needed.
 *
 * With dataDir the cluster persists there and is created on first use. Without
 * it the cluster lives in a temporary directory that stop() deletes.
 */
export async function startLocalPostgres({ dataDir } = {}) {
  const persistent = Boolean(dataDir);
  const databaseDir = dataDir ?? join(await mkdtemp(join(tmpdir(), 'driverless-postgres-')), 'data');
  const port = await freeLoopbackPort();
  const log = [];
  const server = new EmbeddedPostgres({
    databaseDir,
    port,
    user: LOCAL_USER,
    password: LOCAL_PASSWORD,
    persistent,
    // The C locale gives the same byte-order sorting on every developer machine and CI.
    initdbFlags: ['--locale=C', '--encoding=UTF8'],
    postgresFlags: persistent ? LOOPBACK_ONLY : [...LOOPBACK_ONLY, ...THROWAWAY],
    onLog: message => keepTail(log, message),
    onError: error => keepTail(log, String(error)),
  });
  try {
    if (!(await exists(join(databaseDir, 'PG_VERSION')))) await server.initialise();
    await server.start();
  } catch (error) {
    if (!persistent) await rm(dirname(databaseDir), { recursive: true, force: true });
    throw new Error(`Local PostgreSQL did not start. Last server output:\n${log.join('')}`, { cause: error });
  }
  return {
    url: `postgresql://${LOCAL_USER}:${LOCAL_PASSWORD}@127.0.0.1:${port}/postgres`,
    async stop() {
      await server.stop();
      if (!persistent) await rm(dirname(databaseDir), { recursive: true, force: true });
    },
  };
}

export async function freeLoopbackPort() {
  const probe = createServer();
  await new Promise((resolve, reject) => {
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', resolve);
  });
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  return port;
}

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function keepTail(lines, message) {
  lines.push(message);
  if (lines.length > 40) lines.shift();
}
