import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer as createPortProbe } from 'node:net';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'vite';
import { importCompatibility } from '../server/compatibility.mjs';
import { migratePostgres, openPostgres } from '../server/postgres.mjs';
import { startLocalPostgres } from './lib/local-postgres.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const host = '127.0.0.1';
const requestedPort = Number(process.env.MOUSELAB_DEV_PORT || 4173);
if (!Number.isInteger(requestedPort) || requestedPort < 1 || requestedPort > 65535) {
  throw new Error('MOUSELAB_DEV_PORT must be a port between 1 and 65535.');
}

// Find an available UI port before configuring the API's exact origin check.
async function choosePort() {
  for (let port = requestedPort; port <= Math.min(requestedPort + 20, 65535); port++) {
    const probe = createPortProbe();
    try {
      probe.listen(port, host);
      await once(probe, 'listening');
      await new Promise(resolveClose => probe.close(resolveClose));
      return port;
    } catch (error) {
      if (error.code !== 'EADDRINUSE' || process.env.MOUSELAB_DEV_PORT) throw error;
    }
  }
  throw new Error('No free local UI port. Set MOUSELAB_DEV_PORT to an available port.');
}

const port = await choosePort();
const origin = `http://${host}:${port}`;
const localDirectory = resolve(root, '.mouselab-local');
await mkdir(localDirectory, { recursive: true, mode: 0o700 });
const tokenPath = resolve(localDirectory, 'admin-token.txt');
const adminToken = randomBytes(32).toString('hex');
const originSecret = randomBytes(32).toString('hex');
await writeFile(tokenPath, adminToken + '\n', { mode: 0o600 });
await chmod(tokenPath, 0o600);
const databaseDirectory = resolve(localDirectory, 'postgres');

// The same steps a deploy runs: migrate, then import the public catalogs.
async function prepareDatabase(url) {
  await migratePostgres(url, { log: message => console.log(`[migrate] ${message}`) });
  const localDb = await openPostgres(url);
  try {
    for (const filename of ['openmouse-catalog.json', 'vendor-catalog.json']) {
      await importCompatibility(
        localDb,
        JSON.parse(await readFile(resolve(root, 'data/upstream', filename), 'utf8'))
      );
    }
  } finally {
    await localDb.close();
  }
}

const database = await startLocalPostgres({ dataDir: databaseDirectory });
try {
  await prepareDatabase(database.url);
} catch (error) {
  await database.stop();
  throw error;
}
const api = spawn(process.execPath, ['server/vps.mjs'], {
  cwd: root,
  env: {
    ...process.env,
    // Local development must never inherit production database/origin access.
    DATABASE_URL: database.url,
    ORIGIN_SHARED_SECRET: originSecret,
    HOST: host,
    PORT: '0',
    PUBLIC_ORIGIN: origin,
    ADMIN_TOKEN: adminToken,
    RATE_LIMIT_SALT: randomBytes(32).toString('hex')
  },
  stdio: ['ignore', 'ignore', 'inherit', 'ipc']
});

let vite;
let stopping = false;
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  await vite?.close();
  if (api.exitCode === null && api.signalCode === null) {
    const exited = once(api, 'exit');
    api.kill('SIGTERM');
    const timeout = setTimeout(() => api.kill('SIGKILL'), 5000);
    timeout.unref();
    await exited;
    clearTimeout(timeout);
  }
  await database.stop();
  process.exit(code);
}
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => void stop());
api.on('exit', code => {
  if (!stopping) void stop(code || 1);
});

try {
  const ready = await new Promise((resolveReady, reject) => {
    const timeout = setTimeout(() => reject(new Error('Local API startup timed out.')), 10000);
    api.once('error', reject);
    api.once('exit', () => reject(new Error('Local API stopped before it was ready.')));
    api.once('message', message => {
      clearTimeout(timeout);
      if (message?.type === 'ready') resolveReady(message);
      else reject(new Error('Unexpected local API startup response.'));
    });
  });
  // SSR and browser requests use the same local API. These settings are only
  // read by server modules; the Vite proxy supplies the private origin token.
  process.env.BACKEND_ORIGIN = `http://${host}:${ready.port}`;
  process.env.ORIGIN_SHARED_SECRET = originSecret;
  vite = await createServer({
    configFile: resolve(root, 'vite.ssr.config.ts'),
    server: {
      host,
      port,
      strictPort: true,
      proxy: {
        '/api': {
          target: process.env.BACKEND_ORIGIN,
          headers: { 'x-mouselab-origin-token': originSecret }
        }
      }
    }
  });
  await vite.listen();
  console.log(`Driverless local: ${origin}`);
  console.log(`Storage: local PostgreSQL in ${databaseDirectory}. Local admin credentials are ephemeral.`);
  console.log(`Local admin token file: ${tokenPath} (rotates on restart; never use in production).`);
} catch (error) {
  console.error(error.message);
  await stop(1);
}
